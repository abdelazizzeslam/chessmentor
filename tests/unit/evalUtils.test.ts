import { describe, expect, it } from 'vitest';
import {
  centipawnsToExpectedScore,
  computeGameAccuracy,
  evaluateMateTransition,
  formatWhiteScore,
  moveAccuracyFromDelta,
  scoreToExpectedScore,
  toMoverScore,
  toWhiteScore,
  type EngineScore,
} from '../../src/chess/evalUtils';

describe('evalUtils (Expected Score Percentage & Game Accuracy)', () => {
  it('computes logistic Expected Score Percentage symmetrically', () => {
    expect(centipawnsToExpectedScore(0)).toBeCloseTo(50, 5);
    expect(centipawnsToExpectedScore(300)).toBeCloseTo(75.11, 1);
    expect(centipawnsToExpectedScore(-300)).toBeCloseTo(24.89, 1);
    expect(
      centipawnsToExpectedScore(400) + centipawnsToExpectedScore(-400),
    ).toBeCloseTo(100, 6);
  });

  it('normalizes scores cleanly between mover and white perspectives', () => {
    const blackMoverCp: EngineScore = { type: 'cp', cp: 150, perspective: 'mover' };
    const whiteView = toWhiteScore(blackMoverCp, 'b');
    expect(whiteView).toEqual({ type: 'cp', cp: -150, perspective: 'white' });

    const backToBlack = toMoverScore(whiteView, 'b');
    expect(backToBlack).toEqual({ type: 'cp', cp: 150, perspective: 'mover' });

    const mateScore: EngineScore = { type: 'mate', moves: 3, perspective: 'mover' };
    expect(toWhiteScore(mateScore, 'b')).toEqual({
      type: 'mate',
      moves: -3,
      perspective: 'white',
    });
    expect(formatWhiteScore({ type: 'mate', moves: -2, perspective: 'white' })).toBe('-M2');
  });

  it('handles forced mates independently from centipawns', () => {
    expect(scoreToExpectedScore({ type: 'mate', moves: 2, perspective: 'mover' })).toBe(100);
    expect(scoreToExpectedScore({ type: 'mate', moves: -4, perspective: 'mover' })).toBe(0);

    const missedWin = evaluateMateTransition(
      { type: 'mate', moves: 2, perspective: 'mover' },
      { type: 'cp', cp: 20, perspective: 'mover' },
    );
    expect(missedWin.kind).toBe('missed-mate-lost-advantage');

    const delayed = evaluateMateTransition(
      { type: 'mate', moves: 2, perspective: 'mover' },
      { type: 'mate', moves: 6, perspective: 'mover' },
    );
    expect(delayed.kind).toBe('delayed-mate');
    expect(delayed.mateDistanceDelta).toBe(4);

    const allowed = evaluateMateTransition(
      { type: 'cp', cp: 100, perspective: 'mover' },
      { type: 'mate', moves: -3, perspective: 'mover' },
    );
    expect(allowed.kind).toBe('allowed-opponent-mate');
  });

  it('computes ChessMentor Final Game Accuracy with book exclusion and volatility blend', () => {
    expect(computeGameAccuracy([{ expectedScoreBefore: 50, expectedScoreAfter: 50, isBook: true }])).toBeNull();

    const perfect = computeGameAccuracy([
      { expectedScoreBefore: 52, expectedScoreAfter: 52 },
      { expectedScoreBefore: 55, expectedScoreAfter: 55 },
      { expectedScoreBefore: 60, expectedScoreAfter: 60 },
    ]);
    expect(perfect).toBeCloseTo(100, 1);

    const withBlunder = computeGameAccuracy([
      { expectedScoreBefore: 52, expectedScoreAfter: 52 },
      { expectedScoreBefore: 55, expectedScoreAfter: 20 },
      { expectedScoreBefore: 20, expectedScoreAfter: 19 },
    ]);
    expect(withBlunder).not.toBeNull();
    expect(withBlunder!).toBeLessThan(65);
    expect(moveAccuracyFromDelta(0)).toBeCloseTo(100, 1);
    expect(moveAccuracyFromDelta(40)).toBeLessThan(20);
  });
});
