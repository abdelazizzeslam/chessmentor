import { db, type ChessMentorDB, type MistakeRecord } from '../db/schema';
import { computeNextReview } from './spacedRepetition';

export interface PrioritizedMistake {
  mistake: MistakeRecord;
  categoryCount: number;
  isDue: boolean;
}

export async function listPrioritizedMistakes(
  options: { category?: string; favoritesOnly?: boolean; nowMs?: number } = {},
  database: ChessMentorDB = db,
): Promise<PrioritizedMistake[]> {
  const nowMs = options.nowMs ?? Date.now();
  const all = await database.mistakes.toArray();

  const catCounts = new Map<string, number>();
  for (const m of all) {
    catCounts.set(m.category, (catCounts.get(m.category) ?? 0) + 1);
  }

  let filtered = all;
  if (options.category && options.category !== 'all') {
    filtered = filtered.filter((m) => m.category === options.category);
  }
  if (options.favoritesOnly) {
    filtered = filtered.filter((m) => m.isFavorite);
  }

  const enriched: PrioritizedMistake[] = filtered.map((m) => ({
    mistake: m,
    categoryCount: catCounts.get(m.category) ?? 1,
    isDue: m.nextReviewAt <= nowMs,
  }));

  // Prioritize due items first, then recurring weakness frequency, then evaluation loss
  enriched.sort((a, b) => {
    if (a.isDue !== b.isDue) return a.isDue ? -1 : 1;
    if (a.categoryCount !== b.categoryCount) return b.categoryCount - a.categoryCount;
    return b.mistake.expectedScoreLoss - a.mistake.expectedScoreLoss;
  });

  return enriched;
}

export async function recordMistakeAttempt(
  mistakeId: number,
  solvedCleanly: boolean,
  database: ChessMentorDB = db,
): Promise<MistakeRecord | null> {
  const existing = await database.mistakes.get(mistakeId);
  if (!existing) return null;

  const sameCatCount = await database.mistakes
    .where('category')
    .equals(existing.category)
    .count();

  const nextSchedule = computeNextReview(
    existing,
    solvedCleanly ? 5 : 1,
    Math.max(1, sameCatCount),
  );

  const updated: MistakeRecord = {
    ...existing,
    ...nextSchedule,
    solvedCount: solvedCleanly ? existing.solvedCount + 1 : existing.solvedCount,
  };
  await database.mistakes.put(updated);
  await database.trainingSessions.add({
    type: 'mistakes',
    startedAt: Date.now(),
    completedAt: Date.now(),
    score: solvedCleanly ? 1 : 0,
    total: 1,
  });
  return updated;
}

export async function toggleMistakeFavorite(
  mistakeId: number,
  database: ChessMentorDB = db,
): Promise<boolean> {
  const existing = await database.mistakes.get(mistakeId);
  if (!existing) return false;
  const nextVal = !existing.isFavorite;
  await database.mistakes.update(mistakeId, { isFavorite: nextVal });
  return nextVal;
}

export async function deleteMistake(
  mistakeId: number,
  database: ChessMentorDB = db,
): Promise<void> {
  await database.mistakes.delete(mistakeId);
}
