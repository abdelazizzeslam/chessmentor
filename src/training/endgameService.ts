import { db, type ChessMentorDB, type EndgameProgressRecord } from '../db/schema';
import { assetUrl } from '../utils/assetUrl';

export interface EndgameLesson {
  id: string;
  category: string;
  difficulty: number;
  titleAr: string;
  titleEn: string;
  fen: string;
  objectiveAr: string;
  objectiveEn: string;
  explanationAr: string;
  explanationEn: string;
  demoMovesUci: string[];
  goalType: 'win' | 'draw';
}

export async function loadEndgameLessons(): Promise<EndgameLesson[]> {
  const res = await fetch(assetUrl('datasets/endgames-core.json'));
  if (!res.ok) return [];
  const data = (await res.json()) as { lessons?: EndgameLesson[] };
  return data.lessons ?? [];
}

export async function listEndgameProgress(
  database: ChessMentorDB = db,
): Promise<Map<string, EndgameProgressRecord>> {
  const rows = await database.endgames.toArray();
  const map = new Map<string, EndgameProgressRecord>();
  for (const r of rows) {
    map.set(r.id, r);
  }
  return map;
}

export async function markEndgameCompleted(
  lesson: EndgameLesson,
  database: ChessMentorDB = db,
): Promise<void> {
  await database.endgames.put({
    id: lesson.id,
    category: lesson.category,
    difficulty: lesson.difficulty,
    completed: true,
    bestMovesCount: lesson.demoMovesUci.length,
    updatedAt: Date.now(),
  });
  await database.trainingSessions.add({
    type: 'endgames',
    startedAt: Date.now(),
    completedAt: Date.now(),
    score: 1,
    total: 1,
  });
}
