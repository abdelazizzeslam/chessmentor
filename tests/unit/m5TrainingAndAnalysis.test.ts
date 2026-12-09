/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Chess } from 'chess.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildOddsFen, ODDS_SPECS } from '../../src/chess/oddsPositions';
import { ChessMentorDB } from '../../src/db/schema';
import {
  deleteMistake,
  listPrioritizedMistakes,
  recordMistakeAttempt,
  toggleMistakeFavorite,
} from '../../src/training/mistakeBankService';
import {
  getPuzzleStats,
  installPuzzlePackFromUrl,
  recordPuzzleAttempt,
  validatePuzzleSequence,
} from '../../src/training/puzzleEngine';
import { computeNextReview } from '../../src/training/spacedRepetition';

interface RawPuzzleFile {
  packId: string;
  puzzles: Array<{
    id: string;
    packId: string;
    fen: string;
    movesUci: string[];
    rating: number;
    themes: string[];
  }>;
}

interface RawEndgameFile {
  lessons: Array<{
    id: string;
    category: string;
    difficulty: number;
    fen: string;
    demoMovesUci: string[];
    goalType: 'win' | 'draw';
  }>;
}

describe('M5 Training, Puzzles, Datasets & M6 Odds Generator', () => {
  let testDb: ChessMentorDB;

  beforeEach(async () => {
    testDb = new ChessMentorDB(`M5Test-${Math.random().toString(36).slice(2)}`);
    await testDb.open();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('computes SM-2 intervals and shortens interval under higher recurrenceWeight', () => {
    const baseNow = 1_700_000_000_000;
    const initial = { easeFactor: 2.5, intervalDays: 0, repetitions: 0, nextReviewAt: baseNow };

    const step1 = computeNextReview(initial, 5, 1, baseNow);
    expect(step1.repetitions).toBe(1);
    expect(step1.intervalDays).toBe(1);

    const step2 = computeNextReview(step1, 5, 1, baseNow);
    expect(step2.repetitions).toBe(2);
    expect(step2.intervalDays).toBe(4);

    const step3Normal = computeNextReview(step2, 5, 1, baseNow);
    const step3Frequent = computeNextReview(step2, 5, 4, baseNow);
    expect(step3Normal.intervalDays).toBeGreaterThan(step3Frequent.intervalDays);

    const failed = computeNextReview(step2, 1, 1, baseNow);
    expect(failed.repetitions).toBe(0);
    expect(failed.intervalDays).toBe(0);
    expect(failed.nextReviewAt).toBe(baseNow + 10 * 60 * 1000);
  });

  it('prioritizes due and recurring mistakes and updates schedule on attempts', async () => {
    const nowMs = 1_700_000_000_000;
    const m1 = await testDb.mistakes.add({
      gameId: 1,
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      ply: 2,
      playedMove: 'f5',
      bestMove: 'e7e5',
      expectedScoreLoss: 12,
      category: 'tacticalBlunder',
      severity: 'mistake',
      explanationAr: 'خطأ',
      explanationEn: 'Mistake',
      pvUci: ['e7e5'],
      createdAt: nowMs - 10_000,
      easeFactor: 2.5,
      intervalDays: 1,
      repetitions: 1,
      nextReviewAt: nowMs - 1000, // due
      isFavorite: false,
      solvedCount: 0,
    });

    const m2 = await testDb.mistakes.add({
      gameId: 1,
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      ply: 4,
      playedMove: 'g5',
      bestMove: 'g8f6',
      expectedScoreLoss: 25,
      category: 'kingSafety',
      severity: 'blunder',
      explanationAr: 'فادح',
      explanationEn: 'Blunder',
      pvUci: ['g8f6'],
      createdAt: nowMs - 5_000,
      easeFactor: 2.5,
      intervalDays: 3,
      repetitions: 2,
      nextReviewAt: nowMs + 100_000, // not due
      isFavorite: false,
      solvedCount: 0,
    });

    expect(m1).toBeDefined();
    expect(m2).toBeDefined();
    if (m1 === undefined || m2 === undefined) {
      throw new Error('Expected inserted mistake IDs');
    }

    const list = await listPrioritizedMistakes({ nowMs }, testDb);
    expect(list).toHaveLength(2);
    expect(list[0]?.isDue).toBe(true);
    expect(list[0]?.mistake.id).toBe(m1);

    await toggleMistakeFavorite(m2, testDb);
    const favs = await listPrioritizedMistakes({ favoritesOnly: true, nowMs }, testDb);
    expect(favs).toHaveLength(1);
    expect(favs[0]?.mistake.id).toBe(m2);

    const updated = await recordMistakeAttempt(m1, true, testDb);
    expect(updated?.solvedCount).toBe(1);
    expect(updated?.repetitions).toBe(2);

    await deleteMistake(m2, testDb);
    expect(await testDb.mistakes.count()).toBe(1);
  });

  it('validates all bundled puzzles and endgames and covers all 12 tactical themes', async () => {
    const starterRaw = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/datasets/puzzles-starter.json'), 'utf8'),
    ) as RawPuzzleFile;
    const advancedRaw = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/datasets/puzzles-pack-advanced.json'), 'utf8'),
    ) as RawPuzzleFile;
    const endgamesRaw = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/datasets/endgames-core.json'), 'utf8'),
    ) as RawEndgameFile;

    expect(starterRaw.puzzles).toHaveLength(18);
    expect(advancedRaw.puzzles).toHaveLength(4);
    expect(endgamesRaw.lessons).toHaveLength(12);

    const themesSeen = new Set<string>();
    for (const p of [...starterRaw.puzzles, ...advancedRaw.puzzles]) {
      expect(validatePuzzleSequence(p)).toBe(true);
      for (const th of p.themes) themesSeen.add(th);
    }

    const requiredThemes = [
      'fork',
      'pin',
      'skewer',
      'discoveredAttack',
      'doubleAttack',
      'deflection',
      'attraction',
      'backRankMate',
      'clearance',
      'mateIn2',
      'mateIn3',
      'defensiveMove',
    ];
    for (const req of requiredThemes) {
      expect(themesSeen.has(req)).toBe(true);
    }

    for (const lesson of endgamesRaw.lessons) {
      const chess = new Chess(lesson.fen);
      expect(lesson.demoMovesUci.length).toBeGreaterThan(0);
      for (const uci of lesson.demoMovesUci) {
        const move = chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci[4],
        });
        expect(move).toBeTruthy();
      }
    }

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(starterRaw), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const installed = await installPuzzlePackFromUrl('/datasets/puzzles-starter.json', testDb);
    expect(installed.installed).toBe(18);

    await recordPuzzleAttempt('st-fork-01', true, 0, testDb);
    await recordPuzzleAttempt('st-pin-01', true, 1, testDb);
    const stats = await getPuzzleStats(testDb);
    expect(stats.totalSolved).toBe(2);
    expect(stats.currentStreak).toBe(2);
    expect(stats.estimatedRating).toBe(1100 + 16 + 6);
  });

  it('builds legal odds FEN positions removing only the engine piece and valid castling rights', () => {
    expect(ODDS_SPECS.map((s) => s.id)).toEqual(['none', 'knight', 'rook', 'queen']);
    for (const playerColor of ['w', 'b'] as const) {
      for (const spec of ODDS_SPECS) {
        const fen = buildOddsFen(spec.id, playerColor);
        const chess = new Chess(fen);
        expect(chess.turn()).toBe('w');
        const enemyColor = playerColor === 'w' ? 'b' : 'w';
        const enemyPieces = chess
          .board()
          .flat()
          .filter((sq) => sq && sq.color === enemyColor);
        if (spec.id === 'none') {
          expect(enemyPieces).toHaveLength(16);
        } else {
          expect(enemyPieces).toHaveLength(15);
          if (spec.id === 'queen') {
            expect(enemyPieces.some((p) => p?.type === 'q')).toBe(false);
          } else if (spec.id === 'rook') {
            expect(enemyPieces.filter((p) => p?.type === 'r')).toHaveLength(1);
          } else if (spec.id === 'knight') {
            expect(enemyPieces.filter((p) => p?.type === 'n')).toHaveLength(1);
          }
        }
      }
    }
  });
});
