import { Chess, type Color, type Move } from 'chess.js';
import {
  scoreToExpectedScore,
  toMoverScore,
  type EngineScore,
} from '../evalUtils';
import { extractPositionalFacts, type PositionalFactsSummary } from './positionalDetector';
import { detectTacticalMotifs, type TacticalMotif } from './tacticsDetector';

export type RiskAssessment = 'solid' | 'positional' | 'tactical' | 'sharp' | 'inaccurate';

export interface PositionFacts {
  moveSan: string;
  moveUci: string;
  moverColor: Color;
  fenBefore: string;
  fenAfter: string;
  isCapture: boolean;
  isCastle: boolean;
  isPromotion: boolean;
  isCheck: boolean;
  moverScore: EngineScore;
  expectedScoreMover: number;
  expectedScoreLossFromBest: number;
  pvSan: string[];
  pvUci: string[];
  tactics: TacticalMotif[];
  positional: PositionalFactsSummary;
  risk: RiskAssessment;
}

export function buildPositionFactsForCandidate(params: {
  fenBefore: string;
  pvUci: string[];
  scoreFromMover: EngineScore;
  bestExpectedScoreMover: number;
  multiPvSpread?: number;
}): PositionFacts | null {
  const firstUci = params.pvUci[0];
  if (!firstUci || firstUci.length < 4) return null;

  const chess = new Chess(params.fenBefore);
  const moverColor = chess.turn();
  const moved: Move | null = (() => {
    try {
      return chess.move({
        from: firstUci.slice(0, 2),
        to: firstUci.slice(2, 4),
        promotion: firstUci[4],
      });
    } catch {
      return null;
    }
  })();

  if (!moved) return null;

  const fenAfter = chess.fen();
  const pvSan: string[] = [moved.san];
  const lineChess = new Chess(fenAfter);
  for (let i = 1; i < params.pvUci.length; i += 1) {
    const u = params.pvUci[i];
    if (!u || u.length < 4) break;
    try {
      const m = lineChess.move({
        from: u.slice(0, 2),
        to: u.slice(2, 4),
        promotion: u[4],
      });
      pvSan.push(m.san);
    } catch {
      break;
    }
  }

  const moverScore = toMoverScore(params.scoreFromMover, moverColor);
  const expectedScoreMover = scoreToExpectedScore(moverScore);
  const expectedScoreLossFromBest = Math.max(0, params.bestExpectedScoreMover - expectedScoreMover);

  const tactics = detectTacticalMotifs(
    fenAfter,
    moverColor,
    moved.from,
    moved.to,
    params.fenBefore,
  );
  const positional = extractPositionalFacts(params.fenBefore, fenAfter, moverColor);

  let risk: RiskAssessment = 'positional';
  if (expectedScoreLossFromBest > 6.5) {
    risk = 'inaccurate';
  } else if (
    tactics.some(
      (t) =>
        t.kind === 'fork' ||
        t.kind === 'pin' ||
        t.kind === 'skewer' ||
        t.kind === 'discovered-attack' ||
        t.kind === 'double-attack',
    ) ||
    moved.isCapture()
  ) {
    risk =
      positional.kingSafetyWarning || (params.multiPvSpread ?? 0) > 12
        ? 'sharp'
        : 'tactical';
  } else if (moved.isKingsideCastle() || moved.isQueensideCastle() || expectedScoreLossFromBest <= 1.2) {
    risk = positional.kingSafetyWarning ? 'sharp' : 'solid';
  }

  return {
    moveSan: moved.san,
    moveUci: moved.lan,
    moverColor,
    fenBefore: params.fenBefore,
    fenAfter,
    isCapture: moved.isCapture(),
    isCastle: moved.isKingsideCastle() || moved.isQueensideCastle(),
    isPromotion: moved.isPromotion(),
    isCheck: chess.inCheck(),
    moverScore,
    expectedScoreMover,
    expectedScoreLossFromBest,
    pvSan,
    pvUci: params.pvUci,
    tactics,
    positional,
    risk,
  };
}
