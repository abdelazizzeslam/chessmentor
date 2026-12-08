import { Chess, type PieceSymbol } from 'chess.js';
import {
  evaluateMateTransition,
  scoreToExpectedScore,
  type EngineScore,
} from './evalUtils';

export type MoveClassification =
  | 'brilliant'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder';

export interface ClassificationThresholds {
  bestMaxDelta: number;
  excellentMaxDelta: number;
  goodMaxDelta: number;
  inaccuracyMaxDelta: number;
  mistakeMaxDelta: number;
  bookMaxDelta: number;
  brilliantMaxDelta: number;
  brilliantMinUniquenessDelta: number;
  brilliantMaxExistingAdvantage: number;
  brilliantMinDepth: number;
}

export const DEFAULT_CLASSIFICATION_THRESHOLDS: ClassificationThresholds = {
  bestMaxDelta: 1.0,
  excellentMaxDelta: 3.0,
  goodMaxDelta: 6.5,
  inaccuracyMaxDelta: 13.0,
  mistakeMaxDelta: 24.0,
  bookMaxDelta: 3.0,
  brilliantMaxDelta: 1.5,
  brilliantMinUniquenessDelta: 12.0,
  brilliantMaxExistingAdvantage: 92.0,
  brilliantMinDepth: 14,
};

export interface ClassifyMoveInput {
  fenBefore: string;
  playedUci: string;
  bestUci: string;
  bestMoverScore: EngineScore;
  playedMoverScore: EngineScore;
  secondBestMoverScore?: EngineScore;
  isBookPosition: boolean;
  analysisDepth: number;
  pvLength?: number;
  legalMoveCount?: number;
  thresholds?: ClassificationThresholds;
}

export interface ClassificationResult {
  classification: MoveClassification;
  expectedScoreBest: number;
  expectedScorePlayed: number;
  expectedScoreLoss: number;
  isMaterialSacrifice: boolean;
  mateTransitionKind: string;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

/**
 * Verifies whether the played move objectively sacrifices material or leaves a
 * valuable piece (>= 3 pts) en prise for compensation (not a simple equal trade).
 */
export function isObjectiveMaterialSacrifice(fenBefore: string, playedUci: string): boolean {
  const chess = new Chess(fenBefore);
  const mover = chess.turn();
  const opp = mover === 'w' ? 'b' : 'w';
  let moved;
  try {
    moved = chess.move({
      from: playedUci.slice(0, 2),
      to: playedUci.slice(2, 4),
      promotion: playedUci[4],
    });
  } catch {
    return false;
  }

  // Promotions are not sacrifices
  if (moved.isPromotion()) return false;

  const movedVal = PIECE_VALUES[moved.piece];
  const capturedVal = moved.captured ? PIECE_VALUES[moved.captured] : 0;

  // Check if moved piece landed on a square attacked by a cheaper piece or undefended against capture
  const attackers = chess.attackers(moved.to, opp);
  const defenders = chess.attackers(moved.to, mover);

  if (attackers.length > 0) {
    let minAttackerVal = 99;
    for (const sq of attackers) {
      const p = chess.get(sq);
      if (p && p.type !== 'k') {
        minAttackerVal = Math.min(minAttackerVal, PIECE_VALUES[p.type]);
      }
    }
    const netGain = capturedVal - movedVal;
    // Left a valuable piece (>=3) undefended, or captured into a worse exchange (e.g. QxN, RxB)
    if (movedVal >= 3 && (defenders.length === 0 || minAttackerVal < movedVal) && netGain < -1) {
      return true;
    }
    if (movedVal >= 3 && capturedVal === 0 && defenders.length === 0) {
      return true;
    }
  }

  // Also check if mover left another valuable piece (>=3) hanging on the board after moving
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== mover || cell.type === 'k' || cell.type === 'p') continue;
      if (PIECE_VALUES[cell.type] < 3) continue;
      const att = chess.attackers(cell.square, opp);
      const def = chess.attackers(cell.square, mover);
      if (att.length > 0 && def.length === 0) {
        return true;
      }
    }
  }

  return false;
}

export function classifyMove(input: ClassifyMoveInput): ClassificationResult {
  const t = input.thresholds ?? DEFAULT_CLASSIFICATION_THRESHOLDS;
  const expectedScoreBest = scoreToExpectedScore(input.bestMoverScore);
  const expectedScorePlayed = scoreToExpectedScore(input.playedMoverScore);
  const expectedScoreLoss = Math.max(0, expectedScoreBest - expectedScorePlayed);

  // 1. Book check (only if it doesn't drop significant expected score)
  if (input.isBookPosition && expectedScoreLoss <= t.bookMaxDelta) {
    return {
      classification: 'book',
      expectedScoreBest,
      expectedScorePlayed,
      expectedScoreLoss,
      isMaterialSacrifice: false,
      mateTransitionKind: 'none',
    };
  }

  // 2. Independent Forced-Mate transitions
  const mateTransition = evaluateMateTransition(input.bestMoverScore, input.playedMoverScore);
  if (mateTransition.kind === 'allowed-opponent-mate') {
    return {
      classification: expectedScoreBest >= 25 ? 'blunder' : 'mistake',
      expectedScoreBest,
      expectedScorePlayed,
      expectedScoreLoss,
      isMaterialSacrifice: false,
      mateTransitionKind: mateTransition.kind,
    };
  }
  if (mateTransition.kind === 'missed-mate-lost-advantage') {
    return {
      classification: 'blunder',
      expectedScoreBest,
      expectedScorePlayed,
      expectedScoreLoss,
      isMaterialSacrifice: false,
      mateTransitionKind: mateTransition.kind,
    };
  }
  if (mateTransition.kind === 'missed-mate-still-winning') {
    return {
      classification: 'mistake',
      expectedScoreBest,
      expectedScorePlayed,
      expectedScoreLoss,
      isMaterialSacrifice: false,
      mateTransitionKind: mateTransition.kind,
    };
  }
  if (mateTransition.kind === 'delayed-mate') {
    return {
      classification: 'good',
      expectedScoreBest,
      expectedScorePlayed,
      expectedScoreLoss,
      isMaterialSacrifice: false,
      mateTransitionKind: mateTransition.kind,
    };
  }
  if (mateTransition.kind === 'worsened-opponent-mate') {
    return {
      classification: 'inaccuracy',
      expectedScoreBest,
      expectedScorePlayed,
      expectedScoreLoss,
      isMaterialSacrifice: false,
      mateTransitionKind: mateTransition.kind,
    };
  }

  // 3. Strict 5-gate Brilliant classification
  const isMaterialSacrifice = isObjectiveMaterialSacrifice(input.fenBefore, input.playedUci);
  const secondExp = input.secondBestMoverScore
    ? scoreToExpectedScore(input.secondBestMoverScore)
    : expectedScoreBest - 15;
  const uniquenessGap = expectedScoreBest - secondExp;
  const hasMultipleMoves = (input.legalMoveCount ?? 2) > 1;
  const hasSufficientEvidence =
    input.analysisDepth >= t.brilliantMinDepth || (input.pvLength ?? 0) >= 4;

  if (
    hasMultipleMoves &&
    isMaterialSacrifice &&
    expectedScoreBest < t.brilliantMaxExistingAdvantage &&
    expectedScoreLoss <= t.brilliantMaxDelta &&
    uniquenessGap >= t.brilliantMinUniquenessDelta &&
    hasSufficientEvidence
  ) {
    return {
      classification: 'brilliant',
      expectedScoreBest,
      expectedScorePlayed,
      expectedScoreLoss,
      isMaterialSacrifice: true,
      mateTransitionKind: mateTransition.kind,
    };
  }

  // 4. Standard Expected Score Percentage thresholds
  if (input.playedUci === input.bestUci || expectedScoreLoss <= t.bestMaxDelta) {
    return {
      classification: 'best',
      expectedScoreBest,
      expectedScorePlayed,
      expectedScoreLoss,
      isMaterialSacrifice,
      mateTransitionKind: mateTransition.kind,
    };
  }
  if (expectedScoreLoss <= t.excellentMaxDelta) {
    return {
      classification: 'excellent',
      expectedScoreBest,
      expectedScorePlayed,
      expectedScoreLoss,
      isMaterialSacrifice,
      mateTransitionKind: mateTransition.kind,
    };
  }
  if (expectedScoreLoss <= t.goodMaxDelta) {
    return {
      classification: 'good',
      expectedScoreBest,
      expectedScorePlayed,
      expectedScoreLoss,
      isMaterialSacrifice,
      mateTransitionKind: mateTransition.kind,
    };
  }
  if (expectedScoreLoss <= t.inaccuracyMaxDelta) {
    return {
      classification: 'inaccuracy',
      expectedScoreBest,
      expectedScorePlayed,
      expectedScoreLoss,
      isMaterialSacrifice,
      mateTransitionKind: mateTransition.kind,
    };
  }
  if (expectedScoreLoss <= t.mistakeMaxDelta) {
    return {
      classification: 'mistake',
      expectedScoreBest,
      expectedScorePlayed,
      expectedScoreLoss,
      isMaterialSacrifice,
      mateTransitionKind: mateTransition.kind,
    };
  }

  return {
    classification: 'blunder',
    expectedScoreBest,
    expectedScorePlayed,
    expectedScoreLoss,
    isMaterialSacrifice,
    mateTransitionKind: mateTransition.kind,
  };
}
