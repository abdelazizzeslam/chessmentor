import { create } from 'zustand';
import { Chess, type Color } from 'chess.js';
import {
  buildPositionFactsForCandidate,
  type PositionFacts,
} from '../chess/detectors/featureExtractor';
import {
  formatWhiteScore,
  scoreToExpectedScore,
  toMoverScore,
  toWhiteScore,
  type EngineScore,
} from '../chess/evalUtils';
import {
  classifyMove,
  type ClassificationResult,
} from '../chess/moveClassifier';
import {
  ensureOpeningDatasetsLoaded,
  isPositionInOpeningBook,
  recognizeOpeningFromMoves,
  type RecognizedOpening,
} from '../chess/openingRecognizer';
import { evaluateBlunderGuard, type BlunderGuardWarning } from '../coaching/blunderGuard';
import { generateProgressiveHint, type ProgressiveHint } from '../coaching/hintGenerator';
import {
  explainCandidateMove,
  explainInaccurateMove,
  type CandidateExplanation,
  type MistakeExplanation,
} from '../coaching/offlineExplainer';
import { explainOpponentMove, type OpponentMoveExplanation } from '../coaching/opponentExplainer';
import { engineManager } from '../engine/engineManager';
import { useSettingsStore } from './settingsStore';

export interface AnalyzedCandidate {
  rank: number;
  facts: PositionFacts;
  explanation: CandidateExplanation;
  whiteScoreLabel: string;
  expectedScoreMover: number;
  expectedResponseSan: string;
}

export interface PreviewLineState {
  startFen: string;
  pvSan: string[];
  pvUci: string[];
  stepIndex: number; // 0..pvUci.length
  previewFen: string;
  previewLastMove?: [string, string];
}

export interface LiveMoveFeedback {
  playedSan: string;
  classification: ClassificationResult;
  mistakeDetails: MistakeExplanation | null;
}

interface TeacherState {
  analyzing: boolean;
  analyzedFen: string | null;
  candidates: AnalyzedCandidate[];
  opening: RecognizedOpening | null;
  lastFeedback: LiveMoveFeedback | null;
  opponentSummary: OpponentMoveExplanation | null;
  activeHint: ProgressiveHint | null;
  hintLevel: 0 | 1 | 2 | 3;
  previewLine: PreviewLineState | null;
  blunderWarning: BlunderGuardWarning | null;
  pendingBlunderAction: { from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n' } | null;
  aiCommentaryText: string | null;
  aiCommentarySource: 'offline' | 'gemini' | 'claude' | 'cache' | null;

  resetTeacherState: () => void;
  analyzeTurn: (fen: string, movesSan: string[], initialFen: string) => Promise<void>;
  evaluateUserMoveAndClassify: (params: {
    fenBefore: string;
    fenAfter: string;
    playedSan: string;
    playedUci: string;
    movesSanAfter: string[];
    initialFen: string;
  }) => Promise<void>;
  checkBlunderBeforeMove: (params: {
    fenBefore: string;
    from: string;
    to: string;
    promotion?: 'q' | 'r' | 'b' | 'n';
  }) => Promise<boolean>; // returns true if blocked by modal
  clearBlunderWarning: () => void;
  updateOpponentExplanation: (params: {
    fenBefore: string;
    fenAfter: string;
    moveSan: string;
    moveFrom: string;
    moveTo: string;
    isFastTimeControl: boolean;
  }) => void;
  requestNextHint: () => void;
  startPreviewLine: (candidate: AnalyzedCandidate) => void;
  stepPreviewLine: (delta: number) => void;
  stopPreviewLine: () => void;
  setAiCommentary: (text: string | null, source: TeacherState['aiCommentarySource']) => void;
}

export const useTeacherStore = create<TeacherState>((set, get) => ({
  analyzing: false,
  analyzedFen: null,
  candidates: [],
  opening: null,
  lastFeedback: null,
  opponentSummary: null,
  activeHint: null,
  hintLevel: 0,
  previewLine: null,
  blunderWarning: null,
  pendingBlunderAction: null,
  aiCommentaryText: null,
  aiCommentarySource: null,

  resetTeacherState: () => {
    set({
      analyzing: false,
      analyzedFen: null,
      candidates: [],
      opening: null,
      lastFeedback: null,
      opponentSummary: null,
      activeHint: null,
      hintLevel: 0,
      previewLine: null,
      blunderWarning: null,
      pendingBlunderAction: null,
      aiCommentaryText: null,
      aiCommentarySource: null,
    });
  },

  analyzeTurn: async (fen, movesSan, initialFen) => {
    await ensureOpeningDatasetsLoaded();
    const opening = recognizeOpeningFromMoves(movesSan, initialFen);
    const { settings } = useSettingsStore.getState();

    set({
      analyzing: true,
      analyzedFen: fen,
      opening,
      activeHint: null,
      hintLevel: 0,
      previewLine: null,
      aiCommentaryText: null,
      aiCommentarySource: null,
    });

    try {
      const multiPv = Math.min(5, Math.max(3, settings.teacherCandidateCount));
      const res = await engineManager.searchPosition({
        fen,
        multiPv,
        depth: settings.deviceSearchProfile === 'battery' ? 10 : 12,
        movetimeMs: settings.deviceSearchProfile === 'deep' ? 1400 : 900,
        priority: 'candidate',
      });

      if (res.cancelled || get().analyzedFen !== fen) {
        set({ analyzing: false });
        return;
      }

      const chess = new Chess(fen);
      const turnColor: Color = chess.turn();

      const validLines = res.lines.filter((l) => l.pv.length > 0 && l.score);
      if (validLines.length === 0) {
        set({ analyzing: false, candidates: [] });
        return;
      }

      const bestLineScore = validLines[0]!.score!;
      const bestExp = scoreToExpectedScore(toMoverScore(bestLineScore, turnColor));
      const worstExp = scoreToExpectedScore(
        toMoverScore(validLines[validLines.length - 1]!.score!, turnColor),
      );
      const spread = Math.max(0, bestExp - worstExp);

      const previewLimit = Math.min(6, Math.max(3, settings.teacherPreviewPlies));
      const built: AnalyzedCandidate[] = [];

      for (let i = 0; i < validLines.length; i += 1) {
        const line = validLines[i]!;
        const pvSlice = line.pv.slice(0, previewLimit);
        const facts = buildPositionFactsForCandidate({
          fenBefore: fen,
          pvUci: pvSlice,
          scoreFromMover: line.score!,
          bestExpectedScoreMover: bestExp,
          multiPvSpread: spread,
        });
        if (!facts) continue;

        const explanation = explainCandidateMove(facts, settings.language);
        const whiteScore = toWhiteScore(line.score!, turnColor);
        built.push({
          rank: i + 1,
          facts,
          explanation,
          whiteScoreLabel: formatWhiteScore(whiteScore),
          expectedScoreMover: facts.expectedScoreMover,
          expectedResponseSan: facts.pvSan[1] ?? '—',
        });
      }

      set({ analyzing: false, candidates: built });
    } catch {
      set({ analyzing: false });
    }
  },

  evaluateUserMoveAndClassify: async ({
    fenBefore,
    fenAfter,
    playedSan,
    playedUci,
    movesSanAfter,
    initialFen,
  }) => {
    await ensureOpeningDatasetsLoaded();
    const { settings } = useSettingsStore.getState();
    const opening = recognizeOpeningFromMoves(movesSanAfter, initialFen);
    const isBook = Boolean(isPositionInOpeningBook(fenAfter));

    const prevCandidates = get().analyzedFen === fenBefore ? get().candidates : [];
    const bestCand = prevCandidates[0] ?? null;
    const secondCand = prevCandidates[1] ?? null;
    const matchedCand = prevCandidates.find((c) => c.facts.moveUci === playedUci) ?? null;

    let bestUci = bestCand?.facts.moveUci ?? playedUci;
    let bestScore: EngineScore = bestCand?.facts.moverScore ?? {
      type: 'cp',
      cp: 0,
      perspective: 'mover',
    };
    let secondScore = secondCand?.facts.moverScore;
    let playedScore: EngineScore | null = matchedCand?.facts.moverScore ?? null;
    let depthUsed = 12;

    if (!bestCand) {
      const preRes = await engineManager.searchPosition({
        fen: fenBefore,
        multiPv: 2,
        depth: 11,
        priority: 'classify',
      });
      if (!preRes.cancelled && preRes.lines[0]?.score) {
        bestUci = preRes.lines[0].pv[0] ?? playedUci;
        bestScore = preRes.lines[0].score;
        secondScore = preRes.lines[1]?.score;
        depthUsed = preRes.lines[0].depth ?? 11;
      }
    }

    if (!playedScore) {
      const postChess = new Chess(fenAfter);
      if (postChess.isCheckmate()) {
        playedScore = { type: 'mate', moves: 0, perspective: 'mover' };
      } else {
        const postRes = await engineManager.searchPosition({
          fen: fenAfter,
          multiPv: 1,
          depth: 10,
          priority: 'classify',
        });
        if (!postRes.cancelled && postRes.lines[0]?.score) {
          const oppScore = postRes.lines[0].score;
          // Negate opponent-to-move score to mover's perspective
          playedScore =
            oppScore.type === 'cp'
              ? { type: 'cp', cp: -oppScore.cp, perspective: 'mover' }
              : { type: 'mate', moves: -oppScore.moves, perspective: 'mover' };
        }
      }
    }

    if (!playedScore) {
      playedScore = bestScore;
    }

    const legalCount = new Chess(fenBefore).moves().length;
    const result = classifyMove({
      fenBefore,
      playedUci,
      bestUci,
      bestMoverScore: bestScore,
      playedMoverScore: playedScore,
      secondBestMoverScore: secondScore,
      isBookPosition: isBook,
      analysisDepth: depthUsed,
      pvLength: bestCand?.facts.pvUci.length ?? 4,
      legalMoveCount: legalCount,
    });

    let mistakeDetails: MistakeExplanation | null = null;
    if (
      result.classification === 'inaccuracy' ||
      result.classification === 'mistake' ||
      result.classification === 'blunder'
    ) {
      const playedFacts =
        matchedCand?.facts ??
        buildPositionFactsForCandidate({
          fenBefore,
          pvUci: [playedUci],
          scoreFromMover: playedScore,
          bestExpectedScoreMover: result.expectedScoreBest,
        });

      if (playedFacts) {
        mistakeDetails = explainInaccurateMove({
          playedFacts,
          bestFacts: bestCand?.facts ?? null,
          classification: result.classification,
          opponentReplySan: bestCand?.facts.pvSan[1],
          lang: settings.language,
        });
      }
    }

    set({
      opening: opening ?? get().opening,
      lastFeedback: {
        playedSan,
        classification: result,
        mistakeDetails,
      },
      activeHint: null,
      hintLevel: 0,
      previewLine: null,
    });
  },

  checkBlunderBeforeMove: async ({ fenBefore, from, to, promotion }) => {
    const { settings } = useSettingsStore.getState();
    if (!settings.teacherToggles.blunderGuard) return false;

    const bestCand = get().analyzedFen === fenBefore ? get().candidates[0] ?? null : null;
    if (!bestCand) return false;

    const warning = await evaluateBlunderGuard({
      fenBefore,
      from,
      to,
      promotion,
      bestCandidateFacts: bestCand.facts,
      lossThresholdPercent: settings.blunderGuardThreshold,
      lang: settings.language,
      searchPostMove: async (fenAfter) => {
        const chess = new Chess(fenAfter);
        if (chess.isCheckmate()) {
          return { score: { type: 'mate', moves: -1, perspective: 'mover' } };
        }
        const res = await engineManager.searchPosition({
          fen: fenAfter,
          multiPv: 1,
          depth: 9,
          priority: 'blunder',
        });
        return {
          score: res.lines[0]?.score ?? null,
          bestReplyUci: res.lines[0]?.pv[0],
        };
      },
    });

    if (!warning.triggered) return false;

    set({
      blunderWarning: warning,
      pendingBlunderAction: { from, to, promotion },
    });
    return true;
  },

  clearBlunderWarning: () => {
    set({ blunderWarning: null, pendingBlunderAction: null });
  },

  updateOpponentExplanation: (params) => {
    const { settings } = useSettingsStore.getState();
    const summary = explainOpponentMove({
      ...params,
      lang: settings.language,
    });
    set({ opponentSummary: summary });
  },

  requestNextHint: () => {
    const { settings } = useSettingsStore.getState();
    const best = get().candidates[0];
    if (!best) return;
    const nextLevel = Math.min(3, get().hintLevel + 1) as 1 | 2 | 3;
    const hint = generateProgressiveHint(best.facts, nextLevel, settings.language);
    set({ hintLevel: nextLevel, activeHint: hint });
  },

  startPreviewLine: (candidate) => {
    const startFen = candidate.facts.fenBefore;
    const pvUci = candidate.facts.pvUci;
    const pvSan = candidate.facts.pvSan;
    if (pvUci.length === 0) return;

    const chess = new Chess(startFen);
    const first = pvUci[0]!;
    let previewLastMove: [string, string] | undefined;
    try {
      const m = chess.move({
        from: first.slice(0, 2),
        to: first.slice(2, 4),
        promotion: first[4],
      });
      previewLastMove = [m.from, m.to];
    } catch {
      return;
    }

    set({
      previewLine: {
        startFen,
        pvSan,
        pvUci,
        stepIndex: 1,
        previewFen: chess.fen(),
        previewLastMove,
      },
    });
  },

  stepPreviewLine: (delta) => {
    const line = get().previewLine;
    if (!line) return;
    const nextIdx = Math.max(0, Math.min(line.pvUci.length, line.stepIndex + delta));
    const chess = new Chess(line.startFen);
    let lastMove: [string, string] | undefined;
    for (let i = 0; i < nextIdx; i += 1) {
      const u = line.pvUci[i];
      if (!u) break;
      try {
        const m = chess.move({
          from: u.slice(0, 2),
          to: u.slice(2, 4),
          promotion: u[4],
        });
        lastMove = [m.from, m.to];
      } catch {
        break;
      }
    }
    set({
      previewLine: {
        ...line,
        stepIndex: nextIdx,
        previewFen: chess.fen(),
        previewLastMove: lastMove,
      },
    });
  },

  stopPreviewLine: () => {
    set({ previewLine: null });
  },

  setAiCommentary: (text, source) => {
    set({ aiCommentaryText: text, aiCommentarySource: source });
  },
}));
