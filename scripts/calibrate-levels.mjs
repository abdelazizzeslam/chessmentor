import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { Chess } from 'chess.js';

const ENGINE_PATH = resolve(process.cwd(), 'node_modules', 'stockfish', 'bin', 'stockfish-19-single.js');

const POLICIES = {
  1: { multiPv: 14, fixedNodes: 2500, targetExpectedLoss: 16.0, maxExpectedLoss: 32.0, temperature: 6.5 },
  2: { multiPv: 12, fixedNodes: 5000, targetExpectedLoss: 10.0, maxExpectedLoss: 22.0, temperature: 4.5 },
  3: { multiPv: 10, fixedNodes: 9000, targetExpectedLoss: 5.5, maxExpectedLoss: 13.5, temperature: 3.0 },
};

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function cpToExpected(cp) {
  return 100 / (1 + Math.exp(-0.00368208 * clamp(cp, -1500, 1500)));
}

function scoreToExpected(score) {
  if (!score) return 50;
  if (score.type === 'mate') return score.moves > 0 ? 100 : 0;
  return cpToExpected(score.cp);
}

function scoreToCpApprox(score) {
  if (!score) return 0;
  if (score.type === 'cp') return clamp(score.cp, -1000, 1000);
  return score.moves > 0 ? 1000 : -1000;
}

function createMulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function selectHumanizedMove(candidates, policy, rng) {
  if (candidates.length === 1) return candidates[0];
  const sorted = [...candidates].sort((a, b) => scoreToExpected(b.score) - scoreToExpected(a.score));
  const best = sorted[0];
  const bestExp = scoreToExpected(best.score);

  if (best.score?.type === 'mate' && best.score.moves > 0 && best.score.moves <= 2) {
    return best;
  }

  const nonMateAgainstUs = sorted.filter((c) => !(c.score?.type === 'mate' && c.score.moves < 0));
  const safePool = nonMateAgainstUs.length > 0 ? nonMateAgainstUs : sorted;
  const withinCap = safePool.filter((c) => Math.max(0, bestExp - scoreToExpected(c.score)) <= policy.maxExpectedLoss);
  const pool = withinCap.length > 0 ? withinCap : [best];
  if (pool.length === 1) return pool[0];

  const weights = pool.map((c) => {
    const loss = Math.max(0, bestExp - scoreToExpected(c.score));
    const diff = Math.abs(loss - policy.targetExpectedLoss);
    return Math.exp(-diff / Math.max(0.5, policy.temperature));
  });
  const total = weights.reduce((s, w) => s + w, 0);
  if (total <= 0) return best;

  let t = rng() * total;
  for (let i = 0; i < pool.length; i += 1) {
    t -= weights[i];
    if (t <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

class NodeUciEngine {
  constructor() {
    this.proc = spawn(process.execPath, [ENGINE_PATH], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.buffer = '';
    this.listeners = [];
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        for (const fn of this.listeners) fn(trimmed);
      }
    });
  }

  send(cmd) {
    this.proc.stdin.write(cmd + '\n');
  }

  waitFor(predicate, timeoutMs = 15000) {
    return new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        this.listeners = this.listeners.filter((l) => l !== handler);
        reject(new Error('UCI timeout'));
      }, timeoutMs);
      const handler = (line) => {
        if (predicate(line)) {
          clearTimeout(timer);
          this.listeners = this.listeners.filter((l) => l !== handler);
          resolvePromise(line);
        }
      };
      this.listeners.push(handler);
    });
  }

  async init() {
    this.send('uci');
    await this.waitFor((l) => l === 'uciok');
    this.send('setoption name Hash value 32');
    this.send('isready');
    await this.waitFor((l) => l === 'readyok');
  }

  async search({ fen, multiPv = 1, nodes, movetimeMs, elo }) {
    this.send(`setoption name MultiPV value ${multiPv}`);
    if (elo) {
      this.send('setoption name UCI_LimitStrength value true');
      this.send(`setoption name UCI_Elo value ${elo}`);
    } else {
      this.send('setoption name UCI_LimitStrength value false');
      this.send('setoption name Skill Level value 20');
    }
    this.send(`position fen ${fen}`);

    const linesByPv = new Map();
    const collect = (line) => {
      if (!line.startsWith('info ') || line.startsWith('info string')) return;
      const tokens = line.split(/\s+/);
      let multipv = 1;
      let score = null;
      let pv = [];
      for (let i = 1; i < tokens.length; i += 1) {
        if (tokens[i] === 'multipv' && tokens[i + 1]) {
          multipv = Number.parseInt(tokens[i + 1], 10);
          i += 1;
        } else if (tokens[i] === 'score' && tokens[i + 2]) {
          const kind = tokens[i + 1];
          const val = Number.parseInt(tokens[i + 2], 10);
          score = kind === 'cp' ? { type: 'cp', cp: val } : { type: 'mate', moves: val };
          i += 2;
        } else if (tokens[i] === 'pv') {
          pv = tokens.slice(i + 1);
          break;
        }
      }
      if (pv.length > 0 && score) {
        linesByPv.set(multipv, { uci: pv[0], score, pv });
      }
    };

    this.listeners.push(collect);
    const goCmd = nodes ? `go nodes ${nodes}` : `go movetime ${movetimeMs ?? 200}`;
    this.send(goCmd);
    const bestLine = await this.waitFor((l) => l.startsWith('bestmove '));
    this.listeners = this.listeners.filter((l) => l !== collect);
    const bestmove = bestLine.split(/\s+/)[1];
    const candidates = [...linesByPv.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
    return { bestmove, candidates };
  }

  close() {
    try {
      this.send('quit');
      this.proc.kill();
    } catch {
      // ignore
    }
  }
}

async function pickMoveForLevel(engine, fen, level, rng) {
  if (level <= 3) {
    const p = POLICIES[level];
    const res = await engine.search({ fen, multiPv: p.multiPv, nodes: p.fixedNodes });
    if (res.candidates.length === 0) return res.bestmove;
    return selectHumanizedMove(res.candidates, p, rng).uci;
  }
  const eloMap = { 4: 1500, 5: 1800, 6: 2000, 7: 2300, 8: 2600, 9: 2850 };
  const res = await engine.search({ fen, multiPv: 1, movetimeMs: 180, elo: eloMap[level] ?? 1500 });
  return res.bestmove;
}

const BENCHMARK_FENS = [
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
  'rnbqkb1r/pp2pppp/3p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 5',
  'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP2BPPP/R1BQ1RK1 w - - 4 8',
  'r2qk2r/pb1nbppp/1p2pn2/2pp4/3P4/2NBPN2/PP3PPP/R1BQ1RK1 w kq - 2 9',
  '2r2rk1/1p1bqppp/p2ppn2/8/3NP3/1BN1B3/PPP2PPP/R2Q1RK1 w - - 0 13',
  'r4rk1/pp1n1ppp/2p1pn2/q7/2BP4/2N1PQ2/PP3PPP/2R2RK1 w - - 2 14',
  '3r2k1/pp3ppp/2p1p3/4n3/4P3/2P2N2/PP3PPP/3R2K1 w - - 0 22',
  '8/5pk1/6p1/3R4/4P3/5P2/6PK/3r4 w - - 0 35',
  '8/4k3/3p4/p2P4/P3K3/8/8/8 w - - 0 40',
];

const OPENING_TABIYAS = [
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
  'rnbqkbnr/pppppppp/8/8/3P4/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
  'rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq - 0 2',
];

async function runAcplBenchmark(eng, refEng) {
  console.log('=== 1. Multi-Phase ACPL Benchmark (10 positions x 3 seeds for L1-L3, 10 pos for L4) ===');
  const results = {};

  // Precompute reference best scores & post-move evaluations
  for (const level of [1, 2, 3, 4]) {
    let totalLoss = 0;
    let count = 0;
    let severeBlunders = 0;
    const seeds = level <= 3 ? [101, 202, 303] : [101];

    for (const seed of seeds) {
      const rng = createMulberry32(seed + level * 17);
      for (const fen of BENCHMARK_FENS) {
        const refBest = await refEng.search({ fen, multiPv: 1, nodes: 60000 });
        const bestCp = scoreToCpApprox(refBest.candidates[0]?.score);

        const chosenUci = await pickMoveForLevel(eng, fen, level, rng);
        const chess = new Chess(fen);
        const moved = chess.move({
          from: chosenUci.slice(0, 2),
          to: chosenUci.slice(2, 4),
          promotion: chosenUci[4],
        });
        if (!moved) continue;

        let playedCp = bestCp;
        if (chess.isCheckmate()) {
          playedCp = 1000;
        } else if (chess.isDraw()) {
          playedCp = 0;
        } else {
          const postEval = await refEng.search({ fen: chess.fen(), multiPv: 1, nodes: 50000 });
          playedCp = -scoreToCpApprox(postEval.candidates[0]?.score);
        }

        const cpl = Math.max(0, bestCp - playedCp);
        totalLoss += cpl;
        if (cpl >= 300) severeBlunders += 1;
        count += 1;
      }
    }

    const acpl = totalLoss / Math.max(1, count);
    results[level] = { acpl: Number(acpl.toFixed(1)), samples: count, severeBlunders };
    console.log(
      `L${level}: ACPL = ${acpl.toFixed(1)} cp | Samples = ${count} | >=300cp Blunders = ${severeBlunders}`,
    );
  }
  return results;
}

async function playMatchPair(engA, engB, levelA, levelB, pairs = 4) {
  let scoreA = 0;
  let scoreB = 0;
  let draws = 0;

  for (let i = 0; i < pairs * 2; i += 1) {
    const startFen = OPENING_TABIYAS[Math.floor(i / 2) % OPENING_TABIYAS.length];
    const aIsWhite = i % 2 === 0; // Alternating colors!
    const chess = new Chess(startFen);
    const rngA = createMulberry32(5000 + i * 31 + levelA);
    const rngB = createMulberry32(9000 + i * 37 + levelB);

    engA.send('ucinewgame');
    engB.send('ucinewgame');

    let plies = 0;
    while (!chess.isGameOver() && plies < 120) {
      const turnIsA = (chess.turn() === 'w') === aIsWhite;
      const moveUci = turnIsA
        ? await pickMoveForLevel(engA, chess.fen(), levelA, rngA)
        : await pickMoveForLevel(engB, chess.fen(), levelB, rngB);

      const ok = chess.move({
        from: moveUci.slice(0, 2),
        to: moveUci.slice(2, 4),
        promotion: moveUci[4],
      });
      if (!ok) break;
      plies += 1;
    }

    if (chess.isCheckmate()) {
      const whiteWon = chess.turn() === 'b';
      if ((whiteWon && aIsWhite) || (!whiteWon && !aIsWhite)) {
        scoreA += 1;
      } else {
        scoreB += 1;
      }
    } else {
      scoreA += 0.5;
      scoreB += 0.5;
      draws += 1;
    }
  }

  return { games: pairs * 2, scoreA, scoreB, draws };
}

async function main() {
  const engA = new NodeUciEngine();
  const engB = new NodeUciEngine();
  const refEng = new NodeUciEngine();

  try {
    await Promise.all([engA.init(), engB.init(), refEng.init()]);
    const acpl = await runAcplBenchmark(engA, refEng);

    console.log('\n=== 2. Reproducible Alternating-Color Matches (8 games per pair: 4W + 4B) ===');
    const l1vsl2 = await playMatchPair(engA, engB, 1, 2, 4);
    console.log(`L1 vs L2 (${l1vsl2.games} games): L1 = ${l1vsl2.scoreA} - L2 = ${l1vsl2.scoreB} (draws: ${l1vsl2.draws})`);

    const l2vsl3 = await playMatchPair(engA, engB, 2, 3, 4);
    console.log(`L2 vs L3 (${l2vsl3.games} games): L2 = ${l2vsl3.scoreA} - L3 = ${l2vsl3.scoreB} (draws: ${l2vsl3.draws})`);

    const l3vsl4 = await playMatchPair(engA, engB, 3, 4, 4);
    console.log(`L3 vs L4 (${l3vsl4.games} games): L3 = ${l3vsl4.scoreA} - L4 = ${l3vsl4.scoreB} (draws: ${l3vsl4.draws})`);

    const monotonicAcpl =
      acpl[1].acpl > acpl[2].acpl &&
      acpl[2].acpl > acpl[3].acpl &&
      acpl[3].acpl > acpl[4].acpl;
    const monotonicMatches =
      l1vsl2.scoreB >= l1vsl2.scoreA &&
      l2vsl3.scoreB >= l2vsl3.scoreA &&
      l3vsl4.scoreB >= l3vsl4.scoreA;

    console.log(`\nMonotonic ACPL ordering (L1 > L2 > L3 > L4): ${monotonicAcpl}`);
    console.log(`Monotonic Match ordering (L2>=L1, L3>=L2, L4>=L3): ${monotonicMatches}`);

    if (!monotonicAcpl || !monotonicMatches) {
      process.exitCode = 1;
    }
  } finally {
    engA.close();
    engB.close();
    refEng.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
