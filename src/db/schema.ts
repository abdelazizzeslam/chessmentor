import Dexie, { type EntityTable } from 'dexie';
import type { EngineScore } from '../chess/evalUtils';

export type LanguageCode = 'ar' | 'en';
export type ThemeMode = 'dark' | 'light';
export type BoardThemeId = 'brown' | 'slate' | 'emerald' | 'walnut';
export type NetworkMode = 'auto' | 'online' | 'offline';
export type EngineBuildPreference = 'auto' | 'full-mt' | 'full-st' | 'lite-st';
export type DeviceSearchProfile = 'battery' | 'balanced' | 'deep';
export type DifficultyLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export interface TeacherToggles {
  candidateMoves: boolean;
  evaluation: boolean;
  prosAndCons: boolean;
  expectedResponse: boolean;
  liveClassification: boolean;
  hints: boolean;
  blunderGuard: boolean;
  evalBar: boolean;
  aiCommentary: boolean;
}

export interface UserSettings {
  language: LanguageCode;
  theme: ThemeMode;
  networkMode: NetworkMode;
  engineBuildPreference: EngineBuildPreference;
  deviceSearchProfile: DeviceSearchProfile;
  threads: number; // 0 = auto
  hashMb: number; // 0 = auto
  l10SearchTimeMs: number;
  moveConfirmation: boolean;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  evalBarEnabled: boolean; // Normal Play default: false
  takebackEnabled: boolean;
  animationMs: number;
  boardTheme: BoardThemeId;
  blindfoldEnabled: boolean;
  wakeLockEnabled: boolean;
  teacherCandidateCount: number; // 3..5
  teacherPreviewPlies: number; // 3..6
  blunderGuardThreshold: number; // Expected score % loss
  teacherToggles: TeacherToggles;
  lichessEnabled: boolean;
  lichessExplorerEnabled: boolean;
  aiProvider: 'none' | 'gemini' | 'claude';
  aiConnectionMode: 'proxy' | 'direct';
  aiProxyUrl: string;
  aiDirectBrowserAck: boolean;
  aiRememberKeyInDb: boolean;
}

export interface GameRecord {
  id?: number;
  uuid: string;
  playedAt: number;
  mode: 'normal' | 'teacher' | 'carlsen' | 'max' | 'odds' | 'blindfold';
  difficultyLevel: DifficultyLevel;
  playerColor: 'w' | 'b';
  result: '1-0' | '0-1' | '1/2-1/2';
  endReason: string;
  initialFen: string;
  finalFen: string;
  pgn: string;
  movesSan: string[];
  totalPlies: number;
  timeControlLabel: string;
  durationMs: number;
  openingEco?: string;
  openingName?: string;
  whiteAccuracy?: number | null;
  blackAccuracy?: number | null;
  engineBuildUsed: string;
}

export interface MoveRecord {
  id?: number;
  gameId: number;
  ply: number;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  clockRemainingMs?: number;
  evalBefore?: EngineScore;
  evalAfter?: EngineScore;
  classification?: string;
}

export interface AnalysisRecord {
  id?: number;
  fen: string;
  depth: number;
  source: 'local' | 'lichess';
  createdAt: number;
  score: EngineScore;
}

export interface CandidateLineRecord {
  id?: number;
  analysisId: number;
  rank: number;
  pvUci: string[];
  pvSan: string[];
  score: EngineScore;
  tags: string[];
}

export interface MistakeRecord {
  id?: number;
  gameId: number;
  fen: string;
  ply: number;
  playedMove: string;
  bestMove: string;
  expectedScoreLoss: number;
  category: string;
  severity: 'inaccuracy' | 'mistake' | 'blunder';
  explanationAr: string;
  explanationEn: string;
  pvUci: string[];
  createdAt: number;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: number;
  isFavorite: boolean;
  solvedCount: number;
}

export interface PuzzleRecord {
  id: string;
  packId: string;
  fen: string;
  movesUci: string[];
  rating: number;
  themes: string[];
}

export interface PuzzleProgressRecord {
  id?: number;
  puzzleId: string;
  solved: boolean;
  attemptedAt: number;
  hintsUsed: number;
}

export interface OpeningRecord {
  id: string;
  eco: string;
  epd: string;
  family: string;
  nameEn: string;
  nameAr: string;
  pgn: string;
}

export interface RepertoireRecord {
  id?: number;
  side: 'w' | 'b';
  openingId: string;
  epd: string;
  lineUci: string[];
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: number;
}

export interface EndgameProgressRecord {
  id: string;
  category: string;
  difficulty: number;
  completed: boolean;
  bestMovesCount: number;
  updatedAt: number;
}

export interface TrainingSessionRecord {
  id?: number;
  type: 'mistakes' | 'puzzles' | 'openings' | 'endgames' | 'coordinates';
  startedAt: number;
  completedAt: number;
  score: number;
  total: number;
}

export interface UserSettingsRow {
  key: string;
  value: unknown;
}

export interface NoteRecord {
  id?: number;
  fen: string;
  gameId?: number;
  content: string;
  updatedAt: number;
}

export interface FavoriteRecord {
  id?: number;
  targetType: 'game' | 'mistake' | 'puzzle' | 'position';
  targetId: string;
  fen: string;
  createdAt: number;
}

export interface CachedExplanationRecord {
  cacheKey: string;
  provider: 'gemini' | 'claude' | 'offline';
  lang: LanguageCode;
  payload: unknown;
  createdAt: number;
}

export interface AchievementRecord {
  id: string;
  unlockedAt: number;
  meta?: Record<string, unknown>;
}

export class ChessMentorDB extends Dexie {
  games!: EntityTable<GameRecord, 'id'>;
  moves!: EntityTable<MoveRecord, 'id'>;
  analyses!: EntityTable<AnalysisRecord, 'id'>;
  candidateLines!: EntityTable<CandidateLineRecord, 'id'>;
  mistakes!: EntityTable<MistakeRecord, 'id'>;
  puzzles!: EntityTable<PuzzleRecord, 'id'>;
  puzzleProgress!: EntityTable<PuzzleProgressRecord, 'id'>;
  openings!: EntityTable<OpeningRecord, 'id'>;
  repertoire!: EntityTable<RepertoireRecord, 'id'>;
  endgames!: EntityTable<EndgameProgressRecord, 'id'>;
  trainingSessions!: EntityTable<TrainingSessionRecord, 'id'>;
  userSettings!: EntityTable<UserSettingsRow, 'key'>;
  notes!: EntityTable<NoteRecord, 'id'>;
  favorites!: EntityTable<FavoriteRecord, 'id'>;
  cachedExplanations!: EntityTable<CachedExplanationRecord, 'cacheKey'>;
  achievements!: EntityTable<AchievementRecord, 'id'>;

  constructor(name = 'ChessMentorDB') {
    super(name);
    this.version(1).stores({
      games: '++id, &uuid, playedAt, mode, difficultyLevel, result, openingEco, playerColor',
      moves: '++id, [gameId+ply], gameId, ply, fenBefore, fenAfter, classification',
      analyses: '++id, fen, depth, source, createdAt',
      candidateLines: '++id, [analysisId+rank], analysisId',
      mistakes: '++id, gameId, fen, category, severity, nextReviewAt, isFavorite, solvedCount',
      puzzles: 'id, packId, rating, *themes',
      puzzleProgress: '++id, puzzleId, solved, attemptedAt, hintsUsed',
      openings: 'id, eco, epd, family',
      repertoire: '++id, side, openingId, epd, nextReviewAt',
      endgames: 'id, category, difficulty, completed',
      trainingSessions: '++id, type, startedAt, completedAt, score',
      userSettings: 'key',
      notes: '++id, fen, gameId, updatedAt',
      favorites: '++id, targetType, targetId, fen, createdAt',
      cachedExplanations: 'cacheKey, provider, lang, createdAt',
      achievements: 'id, unlockedAt',
    });
  }
}

export const db = new ChessMentorDB();
