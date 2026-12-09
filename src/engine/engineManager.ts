import {
  computeRecommendedHashMb,
  computeRecommendedThreads,
  detectBrowserCapabilities,
  resolveEngineBuild,
  type BrowserCapabilities,
  type EngineBuildId,
} from './capabilityDetector';
import {
  buildUciStrengthOptions,
  LEVEL_CONFIGS,
  scaleMovetimeByProfile,
  selectHumanizedMove,
  type CandidateEval,
} from './difficultyPolicy';
import { loadEngineManifest } from './engineCache';
import { assetUrl } from '../utils/assetUrl';
import {
  buildSetOptionCommand,
  parseUciLine,
  type EngineCapabilities,
  type UciInfoData,
} from './uciProtocol';
import type { DeviceSearchProfile, DifficultyLevel, EngineBuildPreference } from '../db/schema';

export type JobPriority = 'move' | 'candidate' | 'blunder' | 'classify' | 'review';

const PRIORITY_RANK: Record<JobPriority, number> = {
  move: 5,
  candidate: 4,
  blunder: 3,
  classify: 2,
  review: 1,
};

export interface SearchRequest {
  fen: string;
  multiPv?: number;
  depth?: number;
  nodes?: number;
  movetimeMs?: number;
  priority: JobPriority;
  strengthOptions?: Array<{ name: string; value: string | number | boolean }>;
  onInfo?: (info: UciInfoData) => void;
}

export interface SearchResult {
  requestId: number;
  fen: string;
  bestmove: string;
  ponder?: string;
  lines: UciInfoData[];
  cancelled: boolean;
}

interface QueuedJob {
  requestId: number;
  req: SearchRequest;
  resolve: (res: SearchResult) => void;
  reject: (err: Error) => void;
}

export interface EngineManagerStatus {
  state: 'idle' | 'initializing' | 'ready' | 'searching' | 'error';
  activeBuild: EngineBuildId;
  fallbackReason: string | null;
  capabilities: EngineCapabilities | null;
  browserCaps: BrowserCapabilities;
  threadsInUse: number;
  hashMbInUse: number;
  errorMessage?: string;
}

type StatusListener = (status: EngineManagerStatus) => void;

export class StockfishEngineManager {
  private worker: Worker | null = null;
  private status: EngineManagerStatus;
  private statusListeners = new Set<StatusListener>();

  private activeRequestId = 0;
  private nextRequestId = 1;
  private currentJob: {
    job: QueuedJob;
    linesByMultiPv: Map<number, UciInfoData>;
    cancelled: boolean;
  } | null = null;
  private pendingQueue: QueuedJob[] = [];

  private initPromise: Promise<EngineCapabilities> | null = null;
  private uciWaiter: ((caps: EngineCapabilities) => void) | null = null;
  private readyWaiters: Array<() => void> = [];
  private buildingCaps: EngineCapabilities = { idName: 'Stockfish', options: new Map() };
  private stopWatchdog: ReturnType<typeof setTimeout> | null = null;

  private preferredBuild: EngineBuildPreference = 'auto';
  private configuredThreads = 0;
  private configuredHashMb = 0;
  private visibilityBound = false;

  constructor() {
    const browserCaps = detectBrowserCapabilities();
    const res = resolveEngineBuild(browserCaps, 'auto');
    this.status = {
      state: 'idle',
      activeBuild: res.buildId,
      fallbackReason: res.fallbackReason,
      capabilities: null,
      browserCaps,
      threadsInUse: 1,
      hashMbInUse: 32,
    };
  }

  getStatus(): EngineManagerStatus {
    return this.status;
  }

  subscribe(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private emitStatus(patch: Partial<EngineManagerStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const listener of this.statusListeners) {
      listener(this.status);
    }
  }

  private bindVisibilityHandler(): void {
    if (this.visibilityBound || typeof document === 'undefined') return;
    this.visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && this.currentJob) {
        const prio = this.currentJob.job.req.priority;
        if (prio === 'classify' || prio === 'review') {
          this.cancelActiveJob();
        }
      }
    });
  }

  async initialize(options?: {
    preference?: EngineBuildPreference;
    threads?: number;
    hashMb?: number;
  }): Promise<EngineCapabilities> {
    const pref = options?.preference ?? this.preferredBuild;
    const threads = options?.threads ?? this.configuredThreads;
    const hashMb = options?.hashMb ?? this.configuredHashMb;

    const browserCaps = detectBrowserCapabilities();
    const resolution = resolveEngineBuild(browserCaps, pref);

    const needsRestart =
      !this.worker ||
      resolution.buildId !== this.status.activeBuild ||
      pref !== this.preferredBuild ||
      threads !== this.configuredThreads ||
      hashMb !== this.configuredHashMb;

    if (this.initPromise && !needsRestart) {
      return this.initPromise;
    }

    if (this.worker && this.status.capabilities && !needsRestart) {
      return this.status.capabilities;
    }

    this.preferredBuild = pref;
    this.configuredThreads = threads;
    this.configuredHashMb = hashMb;

    this.dispose();
    this.bindVisibilityHandler();

    this.emitStatus({
      state: 'initializing',
      activeBuild: resolution.buildId,
      fallbackReason: resolution.fallbackReason,
      browserCaps,
      errorMessage: undefined,
    });

    this.initPromise = this.bootWorker(resolution.buildId, browserCaps);
    try {
      return await this.initPromise;
    } catch (err) {
      // Automatic fallback from full-mt to full-st if MT worker fails to spawn
      if (resolution.buildId === 'full-mt') {
        this.emitStatus({
          activeBuild: 'full-st',
          fallbackReason: 'mt-worker-init-failed',
        });
        this.initPromise = this.bootWorker('full-st', browserCaps);
        return await this.initPromise;
      }
      const msg = err instanceof Error ? err.message : 'Stockfish worker initialization failed';
      this.emitStatus({ state: 'error', errorMessage: msg });
      throw err;
    }
  }

  private async bootWorker(
    buildId: EngineBuildId,
    browserCaps: BrowserCapabilities,
  ): Promise<EngineCapabilities> {
    const manifest = await loadEngineManifest();
    const buildSpec = manifest.builds[buildId];
    const jsFile = buildSpec?.files.find((f) => f.name.endsWith('.js'));
    if (!jsFile) {
      throw new Error(`No JS worker file found for build "${buildId}".`);
    }

    const worker = new Worker(assetUrl(jsFile.path));
    this.worker = worker;
    this.buildingCaps = { idName: 'Stockfish 19', options: new Map() };

    worker.onmessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data === 'string') {
        this.handleWorkerLine(event.data);
      }
    };

    worker.onerror = (event: ErrorEvent) => {
      const msg = event.message || 'Stockfish worker error';
      this.emitStatus({ state: 'error', errorMessage: msg });
      if (this.currentJob) {
        const job = this.currentJob.job;
        this.currentJob = null;
        job.reject(new Error(msg));
      }
    };

    const caps = await new Promise<EngineCapabilities>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.uciWaiter = null;
        reject(new Error('Stockfish UCI initialization timed out.'));
      }, 30_000);

      this.uciWaiter = (parsedCaps) => {
        clearTimeout(timeout);
        resolve(parsedCaps);
      };
      worker.postMessage('uci');
    });

    const threadsSpec = caps.options.get('Threads');
    const hashSpec = caps.options.get('Hash');
    const threadsToUse = computeRecommendedThreads(
      browserCaps,
      this.configuredThreads,
      threadsSpec?.max ?? 1,
    );
    const hashToUse = computeRecommendedHashMb(
      browserCaps,
      this.configuredHashMb,
      hashSpec?.max ?? 128,
    );

    if (threadsSpec && threadsToUse > 1) {
      worker.postMessage(buildSetOptionCommand('Threads', threadsToUse));
    }
    if (hashSpec) {
      worker.postMessage(buildSetOptionCommand('Hash', hashToUse));
    }

    await this.sendIsReady();

    this.emitStatus({
      state: 'ready',
      activeBuild: buildId,
      capabilities: caps,
      threadsInUse: threadsSpec ? threadsToUse : 1,
      hashMbInUse: hashToUse,
    });

    return caps;
  }

  private sendIsReady(): Promise<void> {
    if (!this.worker) return Promise.reject(new Error('Worker not initialized'));
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Stockfish readyok timed out.'));
      }, 15_000);
      this.readyWaiters.push(() => {
        clearTimeout(timeout);
        resolve();
      });
      this.worker?.postMessage('isready');
    });
  }

  private handleWorkerLine(line: string): void {
    const evt = parseUciLine(line);

    switch (evt.type) {
      case 'id':
        if (evt.key === 'name') {
          this.buildingCaps.idName = evt.value;
        }
        break;
      case 'option':
        this.buildingCaps.options.set(evt.option.name, evt.option);
        break;
      case 'uciok': {
        const waiter = this.uciWaiter;
        this.uciWaiter = null;
        waiter?.(this.buildingCaps);
        break;
      }
      case 'readyok': {
        const waiters = this.readyWaiters.splice(0);
        for (const w of waiters) w();
        break;
      }
      case 'info': {
        if (!this.currentJob) break;
        if (this.currentJob.job.requestId !== this.activeRequestId) break;
        if (this.currentJob.cancelled) break;
        this.currentJob.linesByMultiPv.set(evt.info.multipv, evt.info);
        this.currentJob.job.req.onInfo?.(evt.info);
        break;
      }
      case 'bestmove': {
        if (this.stopWatchdog) {
          clearTimeout(this.stopWatchdog);
          this.stopWatchdog = null;
        }
        const active = this.currentJob;
        if (!active) break;
        this.currentJob = null;

        const sortedLines = [...active.linesByMultiPv.entries()]
          .sort((a, b) => a[0] - b[0])
          .map((entry) => entry[1]);

        active.job.resolve({
          requestId: active.job.requestId,
          fen: active.job.req.fen,
          bestmove: evt.bestmove,
          ponder: evt.ponder,
          lines: sortedLines,
          cancelled: active.cancelled || active.job.requestId !== this.activeRequestId,
        });

        this.emitStatus({ state: 'ready' });
        this.pumpQueue();
        break;
      }
      default:
        break;
    }
  }

  private cancelActiveJob(): void {
    if (!this.currentJob || !this.worker) return;
    this.currentJob.cancelled = true;
    this.worker.postMessage('stop');

    if (this.stopWatchdog) clearTimeout(this.stopWatchdog);
    const stalledRequestId = this.currentJob.job.requestId;
    this.stopWatchdog = setTimeout(() => {
      if (this.currentJob && this.currentJob.job.requestId === stalledRequestId) {
        const stuck = this.currentJob;
        this.currentJob = null;
        stuck.job.resolve({
          requestId: stalledRequestId,
          fen: stuck.job.req.fen,
          bestmove: '(none)',
          lines: [],
          cancelled: true,
        });
        void this.initialize({
          preference: this.preferredBuild,
          threads: this.configuredThreads,
          hashMb: this.configuredHashMb,
        });
      }
    }, 8_000);
  }

  cancelAll(): void {
    this.activeRequestId = this.nextRequestId;
    const queued = this.pendingQueue.splice(0);
    for (const q of queued) {
      q.resolve({
        requestId: q.requestId,
        fen: q.req.fen,
        bestmove: '(none)',
        lines: [],
        cancelled: true,
      });
    }
    this.cancelActiveJob();
  }

  async searchPosition(req: SearchRequest): Promise<SearchResult> {
    await this.initialize();

    const requestId = this.nextRequestId;
    this.nextRequestId += 1;
    this.activeRequestId = requestId;

    return new Promise<SearchResult>((resolve, reject) => {
      const job: QueuedJob = { requestId, req, resolve, reject };

      // Cancel lower-or-equal priority jobs for stale protection
      if (this.currentJob) {
        const activePrio = PRIORITY_RANK[this.currentJob.job.req.priority];
        const nextPrio = PRIORITY_RANK[req.priority];
        if (nextPrio >= activePrio) {
          this.cancelActiveJob();
        }
      }

      // Drop older queued jobs of same or lower priority to keep queue crisp
      this.pendingQueue = this.pendingQueue.filter((q) => {
        if (PRIORITY_RANK[q.req.priority] <= PRIORITY_RANK[req.priority]) {
          q.resolve({
            requestId: q.requestId,
            fen: q.req.fen,
            bestmove: '(none)',
            lines: [],
            cancelled: true,
          });
          return false;
        }
        return true;
      });

      this.pendingQueue.push(job);
      this.pendingQueue.sort(
        (a, b) => PRIORITY_RANK[b.req.priority] - PRIORITY_RANK[a.req.priority],
      );
      this.pumpQueue();
    });
  }

  private pumpQueue(): void {
    if (this.currentJob || this.pendingQueue.length === 0 || !this.worker) return;
    const next = this.pendingQueue.shift();
    if (!next) return;

    if (next.requestId !== this.activeRequestId && PRIORITY_RANK[next.req.priority] >= 3) {
      next.resolve({
        requestId: next.requestId,
        fen: next.req.fen,
        bestmove: '(none)',
        lines: [],
        cancelled: true,
      });
      this.pumpQueue();
      return;
    }

    this.currentJob = {
      job: next,
      linesByMultiPv: new Map(),
      cancelled: false,
    };

    this.emitStatus({ state: 'searching' });

    const caps = this.status.capabilities;
    const multiPvSpec = caps?.options.get('MultiPV');
    const desiredMultiPv = Math.max(
      1,
      Math.min(next.req.multiPv ?? 1, multiPvSpec?.max ?? 500),
    );

    if (multiPvSpec) {
      this.worker.postMessage(buildSetOptionCommand('MultiPV', desiredMultiPv));
    }

    if (next.req.strengthOptions) {
      for (const opt of next.req.strengthOptions) {
        if (caps?.options.has(opt.name)) {
          this.worker.postMessage(buildSetOptionCommand(opt.name, opt.value));
        }
      }
    }

    this.worker.postMessage(`position fen ${next.req.fen}`);

    const goParts = ['go'];
    if (next.req.depth) goParts.push('depth', String(next.req.depth));
    if (next.req.nodes) goParts.push('nodes', String(next.req.nodes));
    if (next.req.movetimeMs) goParts.push('movetime', String(next.req.movetimeMs));
    if (goParts.length === 1) {
      goParts.push('movetime', '1000');
    }

    this.worker.postMessage(goParts.join(' '));
  }

  async newGame(): Promise<void> {
    await this.initialize();
    this.worker?.postMessage('ucinewgame');
    await this.sendIsReady();
  }

  async computeOpponentMove(params: {
    fen: string;
    level: DifficultyLevel;
    deviceProfile: DeviceSearchProfile;
    l10SearchTimeMs: number;
    rng?: () => number;
  }): Promise<{ moveUci: string; score: CandidateEval['score'] | null; cancelled: boolean }> {
    const caps = await this.initialize();
    const cfg = LEVEL_CONFIGS[params.level];
    const strengthOptions = buildUciStrengthOptions(params.level, caps);

    if (cfg.humanized) {
      const result = await this.searchPosition({
        fen: params.fen,
        multiPv: cfg.humanized.multiPv,
        nodes: cfg.humanized.fixedNodes,
        priority: 'move',
        strengthOptions,
      });

      if (result.cancelled || result.bestmove === '(none)') {
        return { moveUci: '(none)', score: null, cancelled: true };
      }

      const candidates: CandidateEval[] = [];
      for (const line of result.lines) {
        const move = line.pv[0];
        if (move && line.score) {
          candidates.push({ uci: move, score: line.score, pv: line.pv });
        }
      }

      if (candidates.length === 0) {
        return { moveUci: result.bestmove, score: null, cancelled: false };
      }

      const chosen = selectHumanizedMove(candidates, cfg.humanized, params.rng);
      return { moveUci: chosen.uci, score: chosen.score, cancelled: false };
    }

    const movetimeMs = scaleMovetimeByProfile(
      cfg.baseMovetimeMs,
      params.deviceProfile,
      cfg.isUnrestricted,
      params.l10SearchTimeMs,
    );

    const result = await this.searchPosition({
      fen: params.fen,
      multiPv: 1,
      movetimeMs,
      priority: 'move',
      strengthOptions,
    });

    if (result.cancelled || result.bestmove === '(none)') {
      return { moveUci: '(none)', score: null, cancelled: true };
    }

    const topScore = result.lines[0]?.score ?? null;
    return { moveUci: result.bestmove, score: topScore, cancelled: false };
  }

  dispose(): void {
    if (this.stopWatchdog) {
      clearTimeout(this.stopWatchdog);
      this.stopWatchdog = null;
    }
    this.initPromise = null;
    this.uciWaiter = null;
    this.readyWaiters.splice(0);

    if (this.currentJob) {
      const job = this.currentJob.job;
      this.currentJob = null;
      job.resolve({
        requestId: job.requestId,
        fen: job.req.fen,
        bestmove: '(none)',
        lines: [],
        cancelled: true,
      });
    }

    const queued = this.pendingQueue.splice(0);
    for (const q of queued) {
      q.resolve({
        requestId: q.requestId,
        fen: q.req.fen,
        bestmove: '(none)',
        lines: [],
        cancelled: true,
      });
    }

    if (this.worker) {
      try {
        this.worker.postMessage('quit');
      } catch {
        // Ignore
      }
      this.worker.terminate();
      this.worker = null;
    }
    this.emitStatus({ state: 'idle', capabilities: null });
  }
}

export const engineManager = new StockfishEngineManager();
