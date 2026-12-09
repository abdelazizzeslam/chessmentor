import { z } from 'zod';
import { db, type ChessMentorDB, type UserSettings } from '../schema';

export const DEFAULT_SETTINGS: UserSettings = {
  language: 'ar',
  theme: 'dark',
  networkMode: 'auto',
  engineBuildPreference: 'auto',
  deviceSearchProfile: 'balanced',
  threads: 0,
  hashMb: 0,
  l10SearchTimeMs: 3000,
  moveConfirmation: false,
  soundEnabled: true,
  hapticsEnabled: true,
  evalBarEnabled: false,
  takebackEnabled: true,
  animationMs: 200,
  boardTheme: 'brown',
  blindfoldEnabled: false,
  wakeLockEnabled: false,
  teacherCandidateCount: 3,
  teacherPreviewPlies: 4,
  blunderGuardThreshold: 13,
  lichessEnabled: true,
  lichessExplorerEnabled: false,
  aiProvider: 'none',
  aiConnectionMode: 'proxy',
  aiProxyUrl: '',
  aiDirectBrowserAck: false,
  aiRememberKeyInDb: false,
  teacherToggles: {
    candidateMoves: true,
    evaluation: true,
    prosAndCons: true,
    expectedResponse: true,
    liveClassification: true,
    hints: true,
    blunderGuard: true,
    evalBar: true,
    aiCommentary: false,
  },
};

const userSettingsSchema = z.object({
  language: z.enum(['ar', 'en']).default('ar'),
  theme: z.enum(['dark', 'light']).default('dark'),
  networkMode: z.enum(['auto', 'online', 'offline']).default('auto'),
  engineBuildPreference: z.enum(['auto', 'full-mt', 'full-st', 'lite-st']).default('auto'),
  deviceSearchProfile: z.enum(['battery', 'balanced', 'deep']).default('balanced'),
  threads: z.number().int().min(0).max(16).default(0),
  hashMb: z.number().int().min(0).max(1024).default(0),
  l10SearchTimeMs: z.number().int().min(1000).max(15000).default(3000),
  moveConfirmation: z.boolean().default(false),
  soundEnabled: z.boolean().default(true),
  hapticsEnabled: z.boolean().default(true),
  evalBarEnabled: z.boolean().default(false),
  takebackEnabled: z.boolean().default(true),
  animationMs: z.number().int().min(0).max(600).default(200),
  boardTheme: z.enum(['brown', 'slate', 'emerald', 'walnut']).default('brown'),
  blindfoldEnabled: z.boolean().default(false),
  wakeLockEnabled: z.boolean().default(false),
  teacherCandidateCount: z.number().int().min(3).max(5).default(3),
  teacherPreviewPlies: z.number().int().min(3).max(6).default(4),
  blunderGuardThreshold: z.number().min(5).max(35).default(13),
  lichessEnabled: z.boolean().default(true),
  lichessExplorerEnabled: z.boolean().default(false),
  aiProvider: z.enum(['none', 'gemini', 'claude']).default('none'),
  aiConnectionMode: z.enum(['proxy', 'direct']).default('proxy'),
  aiProxyUrl: z.string().default(''),
  aiDirectBrowserAck: z.boolean().default(false),
  aiRememberKeyInDb: z.boolean().default(false),
  teacherToggles: z
    .object({
      candidateMoves: z.boolean().default(true),
      evaluation: z.boolean().default(true),
      prosAndCons: z.boolean().default(true),
      expectedResponse: z.boolean().default(true),
      liveClassification: z.boolean().default(true),
      hints: z.boolean().default(true),
      blunderGuard: z.boolean().default(true),
      evalBar: z.boolean().default(true),
      aiCommentary: z.boolean().default(false),
    })
    .default(DEFAULT_SETTINGS.teacherToggles),
});

export interface ActiveMatchSnapshot {
  uuid: string;
  mode: 'normal' | 'teacher' | 'carlsen' | 'max' | 'odds' | 'blindfold';
  difficultyLevel: number;
  playerColor: 'w' | 'b';
  initialFen: string;
  movesSan: string[];
  movesUci: string[];
  whiteMs: number;
  blackMs: number;
  baseMs: number;
  incrementMs: number;
  isUnlimited: boolean;
  timeControlLabel: string;
  startedAt: number;
  updatedAt: number;
}

const SETTINGS_KEY = 'app_settings';
const ACTIVE_MATCH_KEY = 'active_match_snapshot';

export async function loadSettings(database: ChessMentorDB = db): Promise<UserSettings> {
  const row = await database.userSettings.get(SETTINGS_KEY);
  if (!row || typeof row.value !== 'object' || row.value === null) {
    return structuredClone(DEFAULT_SETTINGS);
  }
  const parsed = userSettingsSchema.safeParse(row.value);
  if (!parsed.success) {
    return structuredClone(DEFAULT_SETTINGS);
  }
  return parsed.data;
}

export async function saveSettings(
  settings: UserSettings,
  database: ChessMentorDB = db,
): Promise<UserSettings> {
  const validated = userSettingsSchema.parse(settings);
  await database.userSettings.put({ key: SETTINGS_KEY, value: validated });
  return validated;
}

export async function saveActiveMatchSnapshot(
  snapshot: ActiveMatchSnapshot | null,
  database: ChessMentorDB = db,
): Promise<void> {
  if (!snapshot) {
    await database.userSettings.delete(ACTIVE_MATCH_KEY);
    return;
  }
  await database.userSettings.put({ key: ACTIVE_MATCH_KEY, value: snapshot });
}

export async function loadActiveMatchSnapshot(
  database: ChessMentorDB = db,
): Promise<ActiveMatchSnapshot | null> {
  const row = await database.userSettings.get(ACTIVE_MATCH_KEY);
  if (!row || typeof row.value !== 'object' || row.value === null) return null;
  return row.value as ActiveMatchSnapshot;
}
