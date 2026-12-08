import { scoreToExpectedScore, type EngineScore } from '../chess/evalUtils';
import type { DeviceSearchProfile, DifficultyLevel } from '../db/schema';
import type { EngineCapabilities } from './uciProtocol';

export interface HumanizedPolicyParams {
  multiPv: number;
  fixedNodes: number;
  /** Target Expected Score % drop center & maximum allowed drop */
  targetExpectedLoss: number;
  maxExpectedLoss: number;
  temperature: number;
}

export interface DifficultyLevelConfig {
  level: DifficultyLevel;
  approxTargetLabel: string;
  nameAr: string;
  nameEn: string;
  isUnrestricted: boolean;
  isCarlsenChallenge: boolean;
  /** For L1-L3 humanized selection */
  humanized?: HumanizedPolicyParams;
  /** For L4-L9 UCI_Elo */
  uciElo?: number;
  /** Base search movetime in ms under 'balanced' device profile (for L4-L10) */
  baseMovetimeMs: number;
}

export interface CandidateEval {
  uci: string;
  score: EngineScore; // mover perspective
  pv: string[];
}

export const LEVEL_CONFIGS: Record<DifficultyLevel, DifficultyLevelConfig> = {
  1: {
    level: 1,
    approxTargetLabel: '~800',
    nameAr: 'مبتدئ',
    nameEn: 'Beginner',
    isUnrestricted: false,
    isCarlsenChallenge: false,
    humanized: {
      multiPv: 14,
      fixedNodes: 2500,
      targetExpectedLoss: 16.0,
      maxExpectedLoss: 32.0,
      temperature: 6.5,
    },
    baseMovetimeMs: 300,
  },
  2: {
    level: 2,
    approxTargetLabel: '~1000',
    nameAr: 'هاوٍ',
    nameEn: 'Casual',
    isUnrestricted: false,
    isCarlsenChallenge: false,
    humanized: {
      multiPv: 12,
      fixedNodes: 5000,
      targetExpectedLoss: 10.0,
      maxExpectedLoss: 22.0,
      temperature: 4.5,
    },
    baseMovetimeMs: 350,
  },
  3: {
    level: 3,
    approxTargetLabel: '~1200',
    nameAr: 'مبتدئ متوسط',
    nameEn: 'Intermediate Beginner',
    isUnrestricted: false,
    isCarlsenChallenge: false,
    humanized: {
      multiPv: 10,
      fixedNodes: 9000,
      targetExpectedLoss: 5.5,
      maxExpectedLoss: 13.5,
      temperature: 3.0,
    },
    baseMovetimeMs: 400,
  },
  4: {
    level: 4,
    approxTargetLabel: '~1500',
    nameAr: 'لاعب نادي',
    nameEn: 'Club Player',
    isUnrestricted: false,
    isCarlsenChallenge: false,
    uciElo: 1500,
    baseMovetimeMs: 450,
  },
  5: {
    level: 5,
    approxTargetLabel: '~1800',
    nameAr: 'لاعب نادي قوي',
    nameEn: 'Strong Club Player',
    isUnrestricted: false,
    isCarlsenChallenge: false,
    uciElo: 1800,
    baseMovetimeMs: 650,
  },
  6: {
    level: 6,
    approxTargetLabel: '~2000',
    nameAr: 'متقدم',
    nameEn: 'Advanced',
    isUnrestricted: false,
    isCarlsenChallenge: false,
    uciElo: 2000,
    baseMovetimeMs: 850,
  },
  7: {
    level: 7,
    approxTargetLabel: '~2300',
    nameAr: 'خبير',
    nameEn: 'Expert',
    isUnrestricted: false,
    isCarlsenChallenge: false,
    uciElo: 2300,
    baseMovetimeMs: 1100,
  },
  8: {
    level: 8,
    approxTargetLabel: '~2600',
    nameAr: 'تحدي أستاذ كبير',
    nameEn: 'Grandmaster Challenge',
    isUnrestricted: false,
    isCarlsenChallenge: false,
    uciElo: 2600,
    baseMovetimeMs: 1500,
  },
  9: {
    level: 9,
    approxTargetLabel: '~2850',
    nameAr: 'تحدي كارلسن',
    nameEn: 'Carlsen Challenge',
    isUnrestricted: false,
    isCarlsenChallenge: true,
    uciElo: 2850,
    baseMovetimeMs: 2000,
  },
  10: {
    level: 10,
    approxTargetLabel: 'Full NNUE',
    nameAr: 'ستوكفيش الأقصى',
    nameEn: 'Stockfish Max',
    isUnrestricted: true,
    isCarlsenChallenge: false,
    baseMovetimeMs: 3000,
  },
};

export function scaleMovetimeByProfile(
  baseMs: number,
  profile: DeviceSearchProfile,
  isUnrestricted = false,
  l10ConfiguredMs = 3000,
): number {
  const raw = isUnrestricted ? l10ConfiguredMs : baseMs;
  const factor = profile === 'battery' ? 0.65 : profile === 'deep' ? 1.5 : 1.0;
  return Math.max(150, Math.round(raw * factor));
}

export function buildUciStrengthOptions(
  level: DifficultyLevel,
  caps: EngineCapabilities,
): Array<{ name: string; value: string | number | boolean }> {
  const cfg = LEVEL_CONFIGS[level];
  const opts: Array<{ name: string; value: string | number | boolean }> = [];

  const hasLimitStrength = caps.options.has('UCI_LimitStrength');
  const eloSpec = caps.options.get('UCI_Elo');
  const skillSpec = caps.options.get('Skill Level');

  if (cfg.humanized) {
    // L1-L3 use full MultiPV node search + humanized selector; never set invalid UCI_Elo < min
    if (hasLimitStrength) opts.push({ name: 'UCI_LimitStrength', value: false });
    if (skillSpec) opts.push({ name: 'Skill Level', value: skillSpec.max ?? 20 });
    return opts;
  }

  if (cfg.isUnrestricted) {
    if (hasLimitStrength) opts.push({ name: 'UCI_LimitStrength', value: false });
    if (skillSpec) opts.push({ name: 'Skill Level', value: skillSpec.max ?? 20 });
    return opts;
  }

  // L4-L9 use UCI_LimitStrength + clamped UCI_Elo (UCI_Elo overrides Skill Level in Stockfish)
  if (hasLimitStrength) opts.push({ name: 'UCI_LimitStrength', value: true });
  if (eloSpec && cfg.uciElo !== undefined) {
    const minElo = eloSpec.min ?? 1320;
    const maxElo = eloSpec.max ?? 3190;
    const clamped = Math.min(maxElo, Math.max(minElo, cfg.uciElo));
    opts.push({ name: 'UCI_Elo', value: clamped });
  }
  return opts;
}

/**
 * Selects a plausible, non-absurd weaker move for L1-L3 based on Expected Score % loss.
 * - Filters out moves allowing forced checkmate unless every candidate allows mate.
 * - Prefers moves near the level's targetExpectedLoss while capping extreme blunders.
 */
export function selectHumanizedMove(
  candidates: CandidateEval[],
  policy: HumanizedPolicyParams,
  rng: () => number = Math.random,
): CandidateEval {
  if (candidates.length === 0) {
    throw new Error('selectHumanizedMove called with zero candidates');
  }
  const first = candidates[0]!;
  if (candidates.length === 1) return first;

  const sorted = [...candidates].sort((a, b) => {
    const ea = scoreToExpectedScore(a.score);
    const eb = scoreToExpectedScore(b.score);
    return eb - ea;
  });

  const best = sorted[0]!;
  const bestExp = scoreToExpectedScore(best.score);

  // Forced mate for us: play cleanly at least reasonably often, and always avoid walking into mate
  if (best.score.type === 'mate' && best.score.moves > 0 && best.score.moves <= 2) {
    return best;
  }

  const nonMateAgainstUs = sorted.filter(
    (c) => !(c.score.type === 'mate' && c.score.moves < 0),
  );
  const safePool = nonMateAgainstUs.length > 0 ? nonMateAgainstUs : sorted;

  const withinCap = safePool.filter((c) => {
    const loss = Math.max(0, bestExp - scoreToExpectedScore(c.score));
    return loss <= policy.maxExpectedLoss;
  });

  const pool = withinCap.length > 0 ? withinCap : [best];
  if (pool.length === 1) return pool[0]!;

  // Weight candidates using a Gaussian-like preference around policy.targetExpectedLoss
  const weights = pool.map((c) => {
    const loss = Math.max(0, bestExp - scoreToExpectedScore(c.score));
    const diff = Math.abs(loss - policy.targetExpectedLoss);
    return Math.exp(-diff / Math.max(0.5, policy.temperature));
  });

  const sumWeights = weights.reduce((acc, w) => acc + w, 0);
  if (sumWeights <= 0) return best;

  let threshold = rng() * sumWeights;
  for (let i = 0; i < pool.length; i += 1) {
    threshold -= weights[i] ?? 0;
    if (threshold <= 0) {
      return pool[i] ?? best;
    }
  }
  return pool[pool.length - 1] ?? best;
}
