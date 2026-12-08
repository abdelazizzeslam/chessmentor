import { describe, expect, it } from 'vitest';
import {
  buildUciStrengthOptions,
  LEVEL_CONFIGS,
  selectHumanizedMove,
  type CandidateEval,
} from '../../src/engine/difficultyPolicy';
import type { EngineCapabilities } from '../../src/engine/uciProtocol';

const mockCaps: EngineCapabilities = {
  idName: 'Stockfish 19',
  options: new Map([
    ['UCI_LimitStrength', { name: 'UCI_LimitStrength', type: 'check', defaultValue: false }],
    ['UCI_Elo', { name: 'UCI_Elo', type: 'spin', defaultValue: 1320, min: 1320, max: 3190 }],
    ['Skill Level', { name: 'Skill Level', type: 'spin', defaultValue: 20, min: 0, max: 20 }],
  ]),
};

describe('difficultyPolicy (L1-L10)', () => {
  it('never sends UCI_Elo for L1-L3, clamps L4-L9, and leaves L10 unrestricted', () => {
    for (const lvl of [1, 2, 3] as const) {
      const opts = buildUciStrengthOptions(lvl, mockCaps);
      expect(opts.some((o) => o.name === 'UCI_Elo')).toBe(false);
      expect(opts.find((o) => o.name === 'UCI_LimitStrength')?.value).toBe(false);
    }

    for (const lvl of [4, 5, 6, 7, 8, 9] as const) {
      const opts = buildUciStrengthOptions(lvl, mockCaps);
      expect(opts.find((o) => o.name === 'UCI_LimitStrength')?.value).toBe(true);
      const elo = opts.find((o) => o.name === 'UCI_Elo')?.value as number;
      expect(elo).toBeGreaterThanOrEqual(1320);
      expect(elo).toBeLessThanOrEqual(3190);
    }

    const l10Opts = buildUciStrengthOptions(10, mockCaps);
    expect(l10Opts.find((o) => o.name === 'UCI_LimitStrength')?.value).toBe(false);
    expect(l10Opts.find((o) => o.name === 'Skill Level')?.value).toBe(20);
  });

  it('selectHumanizedMove avoids self-mate and extreme blunders beyond maxExpectedLoss', () => {
    const candidates: CandidateEval[] = [
      { uci: 'e2e4', score: { type: 'cp', cp: 30, perspective: 'mover' }, pv: ['e2e4'] },
      { uci: 'd2d4', score: { type: 'cp', cp: 15, perspective: 'mover' }, pv: ['d2d4'] },
      { uci: 'a2a3', score: { type: 'cp', cp: -90, perspective: 'mover' }, pv: ['a2a3'] },
      { uci: 'f2f3', score: { type: 'cp', cp: -800, perspective: 'mover' }, pv: ['f2f3'] },
      { uci: 'g2g4', score: { type: 'mate', moves: -2, perspective: 'mover' }, pv: ['g2g4'] },
    ];

    const l3Policy = LEVEL_CONFIGS[3].humanized!;
    for (let i = 0; i < 40; i += 1) {
      const chosen = selectHumanizedMove(candidates, l3Policy, () => (i + 0.5) / 40);
      expect(['e2e4', 'd2d4', 'a2a3']).toContain(chosen.uci);
      expect(chosen.uci).not.toBe('f2f3');
      expect(chosen.uci).not.toBe('g2g4');
    }
  });
});
