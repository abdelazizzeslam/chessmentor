import { db, type AchievementRecord, type ChessMentorDB } from '../schema';

export const ACHIEVEMENT_IDS = {
  CARLSEN_CHALLENGE_FIRST_WIN: 'carlsen-challenge-first-win',
  FIRST_GAME_COMPLETED: 'first-game-completed',
} as const;

export async function unlockAchievement(
  id: string,
  meta?: Record<string, unknown>,
  database: ChessMentorDB = db,
): Promise<{ unlockedNow: boolean; record: AchievementRecord }> {
  const existing = await database.achievements.get(id);
  if (existing) {
    return { unlockedNow: false, record: existing };
  }
  const record: AchievementRecord = {
    id,
    unlockedAt: Date.now(),
    meta,
  };
  await database.achievements.put(record);
  return { unlockedNow: true, record };
}

export async function listAchievements(
  database: ChessMentorDB = db,
): Promise<AchievementRecord[]> {
  return database.achievements.orderBy('unlockedAt').reverse().toArray();
}
