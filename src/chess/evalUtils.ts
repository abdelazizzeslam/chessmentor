import type { Color } from 'chess.js';

export type EvalPerspective = 'white' | 'mover';

export type EngineScore =
  | { type: 'cp'; cp: number; perspective: EvalPerspective }
  | { type: 'mate'; moves: number; perspective: EvalPerspective };

export interface MateTransitionResult {
  kind:
    | 'none'
    | 'created-mate'
    | 'preserved-mate'
    | 'delayed-mate'
    | 'missed-mate-still-winning'
    | 'missed-mate-lost-advantage'
    | 'allowed-opponent-mate'
    | 'worsened-opponent-mate';
  mateDistanceDelta: number | null;
}

export interface AccuracyMoveSample {
  expectedScoreBefore: number;
  expectedScoreAfter: number;
  isBook?: boolean;
  /** Optional explicit penalty override in Expected Score % points for forced-mate transitions */
  mateDeltaOverride?: number;
}

const CP_LOGISTIC_K = 0.00368208;
const CP_BOUND = 1500;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function invertScore(score: EngineScore, newPerspective: EvalPerspective): EngineScore {
  if (score.type === 'cp') {
    return { type: 'cp', cp: -score.cp, perspective: newPerspective };
  }
  return { type: 'mate', moves: -score.moves, perspective: newPerspective };
}

export function toWhiteScore(score: EngineScore, sideToMove: Color): EngineScore {
  if (score.perspective === 'white') return score;
  return sideToMove === 'w'
    ? { ...score, perspective: 'white' }
    : invertScore(score, 'white');
}

export function toMoverScore(score: EngineScore, moverColor: Color): EngineScore {
  if (score.perspective === 'mover') return score;
  return moverColor === 'w'
    ? { ...score, perspective: 'mover' }
    : invertScore(score, 'mover');
}

/**
 * Logistic Expected Score Percentage model (0..100).
 * Calibrated so 0 cp = 50.0% and +300 cp ≈ 75.1%.
 */
export function centipawnsToExpectedScore(cp: number): number {
  const bounded = clamp(cp, -CP_BOUND, CP_BOUND);
  return 100 / (1 + Math.exp(-CP_LOGISTIC_K * bounded));
}

/**
 * Converts an EngineScore into Expected Score Percentage (0..100) from the score's own perspective.
 * Forced mates are handled independently: mate > 0 => 100%, mate < 0 => 0%.
 */
export function scoreToExpectedScore(score: EngineScore): number {
  if (score.type === 'mate') {
    if (score.moves > 0) return 100;
    if (score.moves < 0) return 0;
    return 50;
  }
  return centipawnsToExpectedScore(score.cp);
}

/**
 * Evaluates forced-mate transitions separately from centipawn evaluations.
 * Both scores must already be normalized to the mover's perspective.
 */
export function evaluateMateTransition(
  bestMoverScore: EngineScore,
  playedMoverScore: EngineScore,
): MateTransitionResult {
  const bestIsWinMate = bestMoverScore.type === 'mate' && bestMoverScore.moves > 0;
  const bestIsLoseMate = bestMoverScore.type === 'mate' && bestMoverScore.moves < 0;
  const playedIsWinMate = playedMoverScore.type === 'mate' && playedMoverScore.moves > 0;
  const playedIsLoseMate = playedMoverScore.type === 'mate' && playedMoverScore.moves < 0;

  if (!bestIsWinMate && !bestIsLoseMate && !playedIsWinMate && !playedIsLoseMate) {
    return { kind: 'none', mateDistanceDelta: null };
  }

  if (bestIsWinMate && playedIsWinMate) {
    const delta = playedMoverScore.moves - bestMoverScore.moves;
    return {
      kind: delta > 2 ? 'delayed-mate' : 'preserved-mate',
      mateDistanceDelta: delta,
    };
  }

  if (bestIsWinMate && !playedIsWinMate) {
    const playedExp = scoreToExpectedScore(playedMoverScore);
    return {
      kind: playedExp >= 65 ? 'missed-mate-still-winning' : 'missed-mate-lost-advantage',
      mateDistanceDelta: null,
    };
  }

  if (!bestIsLoseMate && playedIsLoseMate) {
    return {
      kind: 'allowed-opponent-mate',
      mateDistanceDelta: null,
    };
  }

  if (bestIsLoseMate && playedIsLoseMate) {
    // Both negative; e.g. best is -5 (mate in 5), played is -2 (faster mate against us)
    const delta = Math.abs(bestMoverScore.moves) - Math.abs(playedMoverScore.moves);
    return {
      kind: delta > 1 ? 'worsened-opponent-mate' : 'preserved-mate',
      mateDistanceDelta: delta,
    };
  }

  if (!bestIsWinMate && playedIsWinMate) {
    return { kind: 'created-mate', mateDistanceDelta: null };
  }

  return { kind: 'none', mateDistanceDelta: null };
}

/**
 * Per-move accuracy from Expected Score Percentage loss (0..100).
 * Zero loss => 100.0; larger drops decay exponentially.
 */
export function moveAccuracyFromDelta(deltaExpectedScore: number): number {
  const loss = Math.max(0, deltaExpectedScore);
  return clamp(103.1668 * Math.exp(-0.04354 * loss) - 3.1669, 0, 100);
}

function standardDeviation(values: number[]): number {
  if (values.length <= 1) return 0;
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * ChessMentor Final Game Accuracy:
 * 1. Exclude book moves.
 * 2. Compute per-move accuracy a_i = moveAccuracyFromDelta(deltaE_i).
 * 3. Compute sliding-window Expected Score volatility weights w_i in [0.5, 12.0],
 *    window size W = clamp(floor(n / 10), 2, 8).
 * 4. Blend volatility-weighted mean and harmonic mean: clamp((mu_vol + mu_harm) / 2, 0, 100).
 */
export function computeGameAccuracy(samples: AccuracyMoveSample[]): number | null {
  const filtered = samples.filter((s) => !s.isBook);
  const n = filtered.length;
  if (n === 0) return null;

  const accuracies = filtered.map((s) => {
    const delta =
      s.mateDeltaOverride !== undefined
        ? Math.max(0, s.mateDeltaOverride)
        : Math.max(0, s.expectedScoreBefore - s.expectedScoreAfter);
    return moveAccuracyFromDelta(delta);
  });

  const windowSize = clamp(Math.floor(n / 10), 2, 8);
  const weights: number[] = [];

  for (let i = 0; i < n; i += 1) {
    const start = Math.max(0, i - Math.floor(windowSize / 2));
    const end = Math.min(n, start + windowSize);
    const windowVals = filtered.slice(start, end).map((m) => m.expectedScoreBefore);
    const vol = standardDeviation(windowVals);
    weights.push(clamp(vol, 0.5, 12.0));
  }

  let weightedSum = 0;
  let totalWeight = 0;
  let reciprocalSum = 0;

  for (let i = 0; i < n; i += 1) {
    const a = accuracies[i] ?? 0;
    const w = weights[i] ?? 0.5;
    weightedSum += w * a;
    totalWeight += w;
    reciprocalSum += 1 / Math.max(a, 0.01);
  }

  const volatilityWeightedMean = totalWeight > 0 ? weightedSum / totalWeight : 0;
  const harmonicMean = n / reciprocalSum;

  return clamp((volatilityWeightedMean + harmonicMean) / 2, 0, 100);
}

export function formatWhiteScore(score: EngineScore): string {
  if (score.type === 'mate') {
    const prefix = score.moves >= 0 ? 'M' : '-M';
    return `${prefix}${Math.abs(score.moves)}`;
  }
  const pawns = score.cp / 100;
  const sign = pawns > 0 ? '+' : '';
  return `${sign}${pawns.toFixed(2)}`;
}
