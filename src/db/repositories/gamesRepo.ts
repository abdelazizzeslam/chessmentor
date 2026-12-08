import {
  db,
  type ChessMentorDB,
  type DifficultyLevel,
  type GameRecord,
  type MoveRecord,
} from '../schema';

export interface LevelStatsSummary {
  level: DifficultyLevel;
  games: number;
  wins: number;
  losses: number;
  draws: number;
}

export async function saveCompletedGame(
  game: GameRecord,
  moves: Omit<MoveRecord, 'id' | 'gameId'>[],
  database: ChessMentorDB = db,
): Promise<number> {
  return database.transaction('rw', database.games, database.moves, async () => {
    const existing = await database.games.where('uuid').equals(game.uuid).first();
    if (existing?.id !== undefined) {
      return existing.id;
    }
    const rawId = await database.games.add(game);
    if (rawId === undefined) {
      throw new Error('Failed to insert game record');
    }
    const gameId: number = rawId;
    if (moves.length > 0) {
      await database.moves.bulkAdd(moves.map((m) => ({ ...m, gameId })));
    }
    return gameId;
  });
}

export async function listGames(limit = 100, database: ChessMentorDB = db): Promise<GameRecord[]> {
  return database.games.orderBy('playedAt').reverse().limit(limit).toArray();
}

export async function getGameWithMoves(
  gameId: number,
  database: ChessMentorDB = db,
): Promise<{ game: GameRecord; moves: MoveRecord[] } | null> {
  const game = await database.games.get(gameId);
  if (!game) return null;
  const moves = await database.moves.where('gameId').equals(gameId).sortBy('ply');
  return { game, moves };
}

export async function deleteGame(gameId: number, database: ChessMentorDB = db): Promise<void> {
  await database.transaction('rw', database.games, database.moves, async () => {
    await database.moves.where('gameId').equals(gameId).delete();
    await database.games.delete(gameId);
  });
}

export async function getPerLevelStats(
  database: ChessMentorDB = db,
): Promise<Map<DifficultyLevel, LevelStatsSummary>> {
  const stats = new Map<DifficultyLevel, LevelStatsSummary>();
  for (let lvl = 1; lvl <= 10; lvl += 1) {
    const level = lvl as DifficultyLevel;
    stats.set(level, { level, games: 0, wins: 0, losses: 0, draws: 0 });
  }

  const allGames = await database.games.toArray();
  for (const g of allGames) {
    const entry = stats.get(g.difficultyLevel);
    if (!entry) continue;
    entry.games += 1;
    if (g.result === '1/2-1/2') {
      entry.draws += 1;
    } else if (
      (g.result === '1-0' && g.playerColor === 'w') ||
      (g.result === '0-1' && g.playerColor === 'b')
    ) {
      entry.wins += 1;
    } else {
      entry.losses += 1;
    }
  }

  return stats;
}
