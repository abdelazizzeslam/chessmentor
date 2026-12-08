import { beforeEach, describe, expect, it } from 'vitest';
import { ChessMentorDB } from '../../src/db/schema';
import {
  getPerLevelStats,
  listGames,
  saveCompletedGame,
} from '../../src/db/repositories/gamesRepo';
import { loadSettings, saveSettings, DEFAULT_SETTINGS } from '../../src/db/repositories/settingsRepo';
import { ACHIEVEMENT_IDS, listAchievements, unlockAchievement } from '../../src/db/repositories/achievementsRepo';

describe('IndexedDB Dexie persistence', () => {
  let testDb: ChessMentorDB;

  beforeEach(async () => {
    testDb = new ChessMentorDB(`TestDB-${Math.random().toString(36).slice(2)}`);
    await testDb.open();
  });

  it('persists and retrieves settings cleanly', async () => {
    const initial = await loadSettings(testDb);
    expect(initial.language).toBe('ar');

    await saveSettings({ ...DEFAULT_SETTINGS, language: 'en', theme: 'light' }, testDb);
    const updated = await loadSettings(testDb);
    expect(updated.language).toBe('en');
    expect(updated.theme).toBe('light');
  });

  it('saves completed games atomically, prevents duplicate uuid, and aggregates level stats', async () => {
    const gameId = await saveCompletedGame(
      {
        uuid: 'uuid-test-1',
        playedAt: Date.now(),
        mode: 'carlsen',
        difficultyLevel: 9,
        playerColor: 'w',
        result: '1-0',
        endReason: 'checkmate',
        initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        finalFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        pgn: '1. e4 e5 1-0',
        movesSan: ['e4', 'e5'],
        totalPlies: 2,
        timeControlLabel: '5+3',
        durationMs: 12000,
        engineBuildUsed: 'full-mt',
      },
      [
        { ply: 1, san: 'e4', uci: 'e2e4', fenBefore: 'fen0', fenAfter: 'fen1' },
        { ply: 2, san: 'e5', uci: 'e7e5', fenBefore: 'fen1', fenAfter: 'fen2' },
      ],
      testDb,
    );
    expect(gameId).toBeGreaterThan(0);

    // Duplicate UUID returns existing ID without creating duplicate record
    const dupId = await saveCompletedGame(
      {
        uuid: 'uuid-test-1',
        playedAt: Date.now(),
        mode: 'carlsen',
        difficultyLevel: 9,
        playerColor: 'w',
        result: '1-0',
        endReason: 'checkmate',
        initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        finalFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        pgn: '1. e4 e5 1-0',
        movesSan: ['e4', 'e5'],
        totalPlies: 2,
        timeControlLabel: '5+3',
        durationMs: 12000,
        engineBuildUsed: 'full-mt',
      },
      [],
      testDb,
    );
    expect(dupId).toBe(gameId);

    const games = await listGames(10, testDb);
    expect(games).toHaveLength(1);

    const stats = await getPerLevelStats(testDb);
    expect(stats.get(9)?.wins).toBe(1);

    await unlockAchievement(ACHIEVEMENT_IDS.CARLSEN_CHALLENGE_FIRST_WIN, { gameId }, testDb);
    const ach = await listAchievements(testDb);
    expect(ach).toHaveLength(1);
    expect(ach[0]?.id).toBe(ACHIEVEMENT_IDS.CARLSEN_CHALLENGE_FIRST_WIN);
  });
});
