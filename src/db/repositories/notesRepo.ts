import { db, type ChessMentorDB, type FavoriteRecord, type NoteRecord } from '../schema';

export async function listNotesForGame(
  gameId: number,
  database: ChessMentorDB = db,
): Promise<NoteRecord[]> {
  return database.notes.where('gameId').equals(gameId).reverse().sortBy('updatedAt');
}

export async function listNotesForFen(
  fen: string,
  database: ChessMentorDB = db,
): Promise<NoteRecord[]> {
  return database.notes.where('fen').equals(fen).toArray();
}

export async function saveNote(
  note: { id?: number; fen: string; gameId?: number; content: string },
  database: ChessMentorDB = db,
): Promise<number> {
  const record: NoteRecord = {
    ...note,
    updatedAt: Date.now(),
  };
  if (note.id !== undefined) {
    await database.notes.put(record);
    return note.id;
  }
  const id = await database.notes.add(record);
  return Number(id);
}

export async function deleteNote(id: number, database: ChessMentorDB = db): Promise<void> {
  await database.notes.delete(id);
}

export async function toggleFavorite(
  params: {
    targetType: FavoriteRecord['targetType'];
    targetId: string;
    fen: string;
  },
  database: ChessMentorDB = db,
): Promise<boolean> {
  const existing = await database.favorites
    .where('targetType')
    .equals(params.targetType)
    .and((f) => f.targetId === params.targetId)
    .first();

  if (existing?.id !== undefined) {
    await database.favorites.delete(existing.id);
    return false;
  }
  await database.favorites.add({
    ...params,
    createdAt: Date.now(),
  });
  return true;
}

export async function listFavorites(
  targetType?: FavoriteRecord['targetType'],
  database: ChessMentorDB = db,
): Promise<FavoriteRecord[]> {
  if (!targetType) {
    return database.favorites.orderBy('createdAt').reverse().toArray();
  }
  return database.favorites.where('targetType').equals(targetType).toArray();
}
