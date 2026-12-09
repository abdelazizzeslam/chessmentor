import { Chess } from 'chess.js';
import { z } from 'zod';
import { db, type ChessMentorDB, type PuzzleRecord } from '../db/schema';
import { assetUrl } from '../utils/assetUrl';

const puzzleSchema = z.object({
  id: z.string(),
  packId: z.string(),
  fen: z.string(),
  movesUci: z.array(z.string()).min(1),
  rating: z.number().int().min(400).max(3200),
  themes: z.array(z.string()).min(1),
});

const packSchema = z.object({
  packId: z.string(),
  puzzles: z.array(puzzleSchema),
});

export function validatePuzzleSequence(puzzle: PuzzleRecord): boolean {
  try {
    const chess = new Chess(puzzle.fen);
    for (const uci of puzzle.movesUci) {
      chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4],
      });
    }
    return true;
  } catch {
    return false;
  }
}

export async function installPuzzlePackFromUrl(
  url: string,
  database: ChessMentorDB = db,
): Promise<{ installed: number; packId: string }> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load puzzle pack ${url} (${res.status})`);
  }
  const raw: unknown = await res.json();
  const parsed = packSchema.parse(raw);

  const validPuzzles = parsed.puzzles.filter(validatePuzzleSequence);
  if (validPuzzles.length > 0) {
    await database.puzzles.bulkPut(validPuzzles);
  }
  return { installed: validPuzzles.length, packId: parsed.packId };
}

export async function ensureStarterPuzzlesLoaded(database: ChessMentorDB = db): Promise<number> {
  const existing = await database.puzzles.where('packId').equals('starter-v1').count();
  if (existing > 0) return existing;
  const res = await installPuzzlePackFromUrl(assetUrl('datasets/puzzles-starter.json'), database);
  return res.installed;
}

export async function getPuzzleStats(database: ChessMentorDB = db): Promise<{
  totalAttempts: number;
  totalSolved: number;
  currentStreak: number;
  estimatedRating: number;
}> {
  const attempts = await database.puzzleProgress.orderBy('attemptedAt').toArray();
  let rating = 1100;
  let streak = 0;
  let totalSolved = 0;

  for (const a of attempts) {
    if (a.solved) {
      totalSolved += 1;
      streak += 1;
      const gain = a.hintsUsed > 0 ? 6 : 16;
      rating = Math.min(2600, rating + gain);
    } else {
      streak = 0;
      rating = Math.max(600, rating - 14);
    }
  }

  return {
    totalAttempts: attempts.length,
    totalSolved,
    currentStreak: streak,
    estimatedRating: rating,
  };
}

export async function recordPuzzleAttempt(
  puzzleId: string,
  solved: boolean,
  hintsUsed: number,
  database: ChessMentorDB = db,
): Promise<void> {
  await database.puzzleProgress.add({
    puzzleId,
    solved,
    attemptedAt: Date.now(),
    hintsUsed,
  });
  await database.trainingSessions.add({
    type: 'puzzles',
    startedAt: Date.now(),
    completedAt: Date.now(),
    score: solved ? 1 : 0,
    total: 1,
  });
}
