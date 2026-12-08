import { z } from 'zod';
import { importGamePgn, INITIAL_FEN } from '../chess/gameService';
import { db, type ChessMentorDB, type GameRecord, type MoveRecord } from './schema';

export const BACKUP_SCHEMA_VERSION = 1;

const gameBackupSchema = z.object({
  uuid: z.string().min(1),
  playedAt: z.number(),
  mode: z.enum(['normal', 'teacher', 'carlsen', 'max', 'odds', 'blindfold']),
  difficultyLevel: z.number().int().min(1).max(10) as z.ZodType<GameRecord['difficultyLevel']>,
  playerColor: z.enum(['w', 'b']),
  result: z.enum(['1-0', '0-1', '1/2-1/2']),
  endReason: z.string(),
  initialFen: z.string(),
  finalFen: z.string(),
  pgn: z.string(),
  movesSan: z.array(z.string()),
  totalPlies: z.number().int().min(0),
  timeControlLabel: z.string(),
  durationMs: z.number().min(0),
  openingEco: z.string().optional(),
  openingName: z.string().optional(),
  whiteAccuracy: z.number().nullable().optional(),
  blackAccuracy: z.number().nullable().optional(),
  engineBuildUsed: z.string(),
  id: z.number().optional(),
});

const backupEnvelopeSchema = z.object({
  schemaVersion: z.number().int().min(1),
  exportedAt: z.string(),
  appName: z.literal('ChessMentor'),
  tables: z.object({
    games: z.array(gameBackupSchema).default([]),
    moves: z.array(z.record(z.string(), z.unknown())).default([]),
    mistakes: z.array(z.record(z.string(), z.unknown())).default([]),
    puzzleProgress: z.array(z.record(z.string(), z.unknown())).default([]),
    repertoire: z.array(z.record(z.string(), z.unknown())).default([]),
    endgames: z.array(z.record(z.string(), z.unknown())).default([]),
    trainingSessions: z.array(z.record(z.string(), z.unknown())).default([]),
    userSettings: z.array(z.object({ key: z.string(), value: z.unknown() })).default([]),
    notes: z.array(z.record(z.string(), z.unknown())).default([]),
    favorites: z.array(z.record(z.string(), z.unknown())).default([]),
    achievements: z
      .array(z.object({ id: z.string(), unlockedAt: z.number(), meta: z.record(z.string(), z.unknown()).optional() }))
      .default([]),
  }),
});

export type BackupEnvelope = z.infer<typeof backupEnvelopeSchema>;

export async function exportDatabaseBackup(database: ChessMentorDB = db): Promise<BackupEnvelope> {
  const [
    games,
    moves,
    mistakes,
    puzzleProgress,
    repertoire,
    endgames,
    trainingSessions,
    userSettings,
    notes,
    favorites,
    achievements,
  ] = await Promise.all([
    database.games.toArray(),
    database.moves.toArray(),
    database.mistakes.toArray(),
    database.puzzleProgress.toArray(),
    database.repertoire.toArray(),
    database.endgames.toArray(),
    database.trainingSessions.toArray(),
    database.userSettings.toArray(),
    database.notes.toArray(),
    database.favorites.toArray(),
    database.achievements.toArray(),
  ]);

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appName: 'ChessMentor',
    tables: {
      games,
      moves: moves as unknown as Record<string, unknown>[],
      mistakes: mistakes as unknown as Record<string, unknown>[],
      puzzleProgress: puzzleProgress as unknown as Record<string, unknown>[],
      repertoire: repertoire as unknown as Record<string, unknown>[],
      endgames: endgames as unknown as Record<string, unknown>[],
      trainingSessions: trainingSessions as unknown as Record<string, unknown>[],
      userSettings,
      notes: notes as unknown as Record<string, unknown>[],
      favorites: favorites as unknown as Record<string, unknown>[],
      achievements,
    },
  };
}

export async function importDatabaseBackup(
  rawJson: string,
  database: ChessMentorDB = db,
): Promise<{
  ok: true;
  importedGames: number;
  skippedDuplicates: number;
  importedNotes: number;
} | {
  ok: false;
  error: string;
}> {
  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Malformed JSON file.' };
  }

  const validated = backupEnvelopeSchema.safeParse(parsedRaw);
  if (!validated.success) {
    return { ok: false, error: `Invalid backup schema: ${validated.error.issues[0]?.message ?? 'unknown'}` };
  }

  const envelope = validated.data;
  if (envelope.schemaVersion > BACKUP_SCHEMA_VERSION) {
    return { ok: false, error: `Unsupported newer backup version ${envelope.schemaVersion}.` };
  }

  let importedGames = 0;
  let skippedDuplicates = 0;
  let importedNotes = 0;

  await database.transaction(
    'rw',
    [
      database.games,
      database.moves,
      database.mistakes,
      database.userSettings,
      database.notes,
      database.favorites,
      database.achievements,
      database.trainingSessions,
      database.repertoire,
      database.endgames,
    ],
    async () => {
      const oldToNewGameId = new Map<number, number>();

      for (const g of envelope.tables.games) {
        const existing = await database.games.where('uuid').equals(g.uuid).first();
        if (existing?.id !== undefined) {
          skippedDuplicates += 1;
          if (g.id !== undefined) oldToNewGameId.set(g.id, existing.id);
          continue;
        }
        const clone: GameRecord = { ...g };
        const oldId = clone.id;
        delete clone.id;
        const newId = Number(await database.games.add(clone));
        importedGames += 1;
        if (oldId !== undefined) oldToNewGameId.set(oldId, newId);
      }

      for (const rawMove of envelope.tables.moves) {
        const oldGameId = typeof rawMove.gameId === 'number' ? rawMove.gameId : undefined;
        const mappedGameId = oldGameId !== undefined ? oldToNewGameId.get(oldGameId) : undefined;
        if (mappedGameId === undefined) continue;
        const ply = typeof rawMove.ply === 'number' ? rawMove.ply : 0;
        const existingMove = await database.moves
          .where('[gameId+ply]')
          .equals([mappedGameId, ply])
          .first();
        if (existingMove) continue;
        const mCopy: Record<string, unknown> = { ...rawMove, gameId: mappedGameId };
        delete mCopy.id;
        await database.moves.add(mCopy as unknown as MoveRecord);
      }

      for (const s of envelope.tables.userSettings) {
        if (s.key !== 'active_match_snapshot') {
          await database.userSettings.put({ key: s.key, value: s.value });
        }
      }

      for (const a of envelope.tables.achievements) {
        const exists = await database.achievements.get(a.id);
        if (!exists) {
          await database.achievements.put(a);
        }
      }

      for (const n of envelope.tables.notes) {
        if (typeof n.fen === 'string' && typeof n.content === 'string') {
          const nCopy = { ...n };
          delete nCopy.id;
          if (typeof nCopy.gameId === 'number') {
            nCopy.gameId = oldToNewGameId.get(nCopy.gameId);
          }
          await database.notes.add(nCopy as never);
          importedNotes += 1;
        }
      }
    },
  );

  return { ok: true, importedGames, skippedDuplicates, importedNotes };
}

export async function importPgnAsGame(
  pgnText: string,
  playerColor: 'w' | 'b' = 'w',
  database: ChessMentorDB = db,
): Promise<{ ok: true; gameId: number } | { ok: false; error: string }> {
  const parsed = importGamePgn(pgnText);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  if (parsed.moves.length === 0) {
    return { ok: false, error: 'PGN contains no moves.' };
  }

  const resHeader = parsed.headers.Result;
  const result: GameRecord['result'] =
    resHeader === '1-0' || resHeader === '0-1' || resHeader === '1/2-1/2'
      ? resHeader
      : '1/2-1/2';

  const uuid = `pgn-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const initialFen = parsed.headers.FEN ?? INITIAL_FEN;
  const movesSan = parsed.moves.map((m) => m.san);

  const gameId = await database.transaction('rw', database.games, database.moves, async () => {
    const gId = Number(
      await database.games.add({
        uuid,
        playedAt: Date.now(),
        mode: 'normal',
        difficultyLevel: 5,
        playerColor,
        result,
        endReason: parsed.headers.Termination ?? 'imported-pgn',
        initialFen,
        finalFen: parsed.chess.fen(),
        pgn: pgnText,
        movesSan,
        totalPlies: movesSan.length,
        timeControlLabel: parsed.headers.TimeControl ?? 'PGN',
        durationMs: 0,
        openingEco: parsed.headers.ECO,
        openingName: parsed.headers.Opening,
        engineBuildUsed: 'imported',
      }),
    );

    const moveRows: MoveRecord[] = parsed.moves.map((m, idx) => ({
      gameId: gId,
      ply: idx + 1,
      san: m.san,
      uci: m.lan,
      fenBefore: m.before,
      fenAfter: m.after,
    }));
    await database.moves.bulkAdd(moveRows);
    return gId;
  });

  return { ok: true, gameId };
}
