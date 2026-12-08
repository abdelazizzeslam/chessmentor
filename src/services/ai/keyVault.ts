import { db, type ChessMentorDB } from '../../db/schema';

export type SecretKind = 'aiKey' | 'lichessToken';

const SESSION_SECRETS: Record<SecretKind, string> = {
  aiKey: '',
  lichessToken: '',
};

const DB_KEY_MAP: Record<SecretKind, string> = {
  aiKey: 'personal_ai_key_optin',
  lichessToken: 'personal_lichess_token_optin',
};

export function getSessionSecret(kind: SecretKind): string {
  return SESSION_SECRETS[kind];
}

export async function loadSecret(
  kind: SecretKind,
  rememberInDb: boolean,
  database: ChessMentorDB = db,
): Promise<string> {
  if (SESSION_SECRETS[kind]) return SESSION_SECRETS[kind];
  if (!rememberInDb) return '';
  const row = await database.userSettings.get(DB_KEY_MAP[kind]);
  if (typeof row?.value === 'string') {
    SESSION_SECRETS[kind] = row.value;
    return row.value;
  }
  return '';
}

export async function saveSecret(
  kind: SecretKind,
  value: string,
  rememberInDb: boolean,
  database: ChessMentorDB = db,
): Promise<void> {
  SESSION_SECRETS[kind] = value.trim();
  if (rememberInDb && value.trim()) {
    await database.userSettings.put({ key: DB_KEY_MAP[kind], value: value.trim() });
  } else {
    await database.userSettings.delete(DB_KEY_MAP[kind]);
  }
}

export async function clearAllStoredSecrets(database: ChessMentorDB = db): Promise<void> {
  SESSION_SECRETS.aiKey = '';
  SESSION_SECRETS.lichessToken = '';
  await database.userSettings.delete(DB_KEY_MAP.aiKey);
  await database.userSettings.delete(DB_KEY_MAP.lichessToken);
}
