import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import {
  exportDatabaseBackup,
  importDatabaseBackup,
  importPgnAsGame,
} from '../../src/db/backupService';
import { saveCompletedGame, listGames } from '../../src/db/repositories/gamesRepo';
import { ChessMentorDB } from '../../src/db/schema';
import { categorizeMistakeFromFacts } from '../../src/review/postGameAnalyzer';

describe('M3 Backup, Restore, PGN Import & Migrations', () => {
  let dbA: ChessMentorDB;
  let dbB: ChessMentorDB;

  beforeEach(async () => {
    dbA = new ChessMentorDB(`BackupA-${Math.random().toString(36).slice(2)}`);
    dbB = new ChessMentorDB(`BackupB-${Math.random().toString(36).slice(2)}`);
    await Promise.all([dbA.open(), dbB.open()]);
  });

  it('exports valid JSON backup, restores into fresh DB, and deduplicates re-imports', async () => {
    await saveCompletedGame(
      {
        uuid: 'game-backup-uuid-1',
        playedAt: 1700000000000,
        mode: 'normal',
        difficultyLevel: 4,
        playerColor: 'w',
        result: '1-0',
        endReason: 'checkmate',
        initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        finalFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        pgn: '1. e4 e5 1-0',
        movesSan: ['e4', 'e5'],
        totalPlies: 2,
        timeControlLabel: '5+3',
        durationMs: 9000,
        engineBuildUsed: 'full-mt',
      },
      [
        { ply: 1, san: 'e4', uci: 'e2e4', fenBefore: 'f0', fenAfter: 'f1' },
        { ply: 2, san: 'e5', uci: 'e7e5', fenBefore: 'f1', fenAfter: 'f2' },
      ],
      dbA,
    );

    const envelope = await exportDatabaseBackup(dbA);
    const json = JSON.stringify(envelope);

    const firstImport = await importDatabaseBackup(json, dbB);
    expect(firstImport.ok).toBe(true);
    if (firstImport.ok) {
      expect(firstImport.importedGames).toBe(1);
      expect(firstImport.skippedDuplicates).toBe(0);
    }

    const secondImport = await importDatabaseBackup(json, dbB);
    expect(secondImport.ok).toBe(true);
    if (secondImport.ok) {
      expect(secondImport.importedGames).toBe(0);
      expect(secondImport.skippedDuplicates).toBe(1);
    }

    const restoredGames = await listGames(10, dbB);
    expect(restoredGames).toHaveLength(1);
  });

  it('recovers cleanly from malformed JSON or invalid backup schema', async () => {
    const badJson = await importDatabaseBackup('{broken json', dbA);
    expect(badJson.ok).toBe(false);

    const badSchema = await importDatabaseBackup(JSON.stringify({ wrong: true }), dbA);
    expect(badSchema.ok).toBe(false);
  });

  it('imports valid PGN into games and categorizes mistakes accurately', async () => {
    const res = await importPgnAsGame(
      '[Event "Test"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0',
      'w',
      dbA,
    );
    expect(res.ok).toBe(true);
    const games = await listGames(10, dbA);
    expect(games).toHaveLength(1);
    expect(games[0]?.movesSan).toEqual(['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#']);

    expect(
      categorizeMistakeFromFacts({
        ply: 6,
        fenBefore: 'fen',
        playedUci: 'g8f6',
        playedSan: 'Nf6',
        bestSan: 'g6',
        tacticsKinds: [],
        kingSafetyWarning: false,
        isEndgame: false,
      }),
    ).toBe('opening-mistake');

    expect(
      categorizeMistakeFromFacts({
        ply: 30,
        fenBefore: 'fen',
        playedUci: 'a1a2',
        playedSan: 'Ra2',
        bestSan: 'Nf3',
        tacticsKinds: ['fork'],
        kingSafetyWarning: false,
        isEndgame: false,
      }),
    ).toBe('missed-fork');
  });

  it('supports clean Dexie v1 -> v2 schema migration preserving existing rows', async () => {
    const migName = `MigTest-${Math.random().toString(36).slice(2)}`;
    const v1 = new Dexie(migName);
    v1.version(1).stores({ games: '++id, &uuid, playedAt' });
    await v1.open();
    await v1.table('games').add({ uuid: 'u1', playedAt: 100, extra: 'keep' });
    v1.close();

    const v2 = new Dexie(migName);
    v2.version(1).stores({ games: '++id, &uuid, playedAt' });
    v2.version(2)
      .stores({ games: '++id, &uuid, playedAt, migratedFlag' })
      .upgrade((tx) =>
        tx
          .table('games')
          .toCollection()
          .modify((row: { migratedFlag?: boolean }) => {
            row.migratedFlag = true;
          }),
      );
    await v2.open();
    const row = (await v2.table('games').where('uuid').equals('u1').first()) as
      | { migratedFlag?: boolean; extra?: string }
      | undefined;
    expect(row?.migratedFlag).toBe(true);
    expect(row?.extra).toBe('keep');
    v2.close();
  });
});
