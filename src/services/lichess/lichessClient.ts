import { z } from 'zod';
import { db, type ChessMentorDB } from '../../db/schema';
import { lichessQueue } from './lichessQueue';

const cloudEvalSchema = z.object({
  fen: z.string(),
  knodes: z.number().optional(),
  depth: z.number(),
  pvs: z.array(
    z.object({
      moves: z.string(),
      cp: z.number().optional(),
      mate: z.number().optional(),
    }),
  ),
});

const explorerMoveSchema = z.object({
  uci: z.string(),
  san: z.string(),
  white: z.number(),
  draws: z.number(),
  black: z.number(),
  averageRating: z.number().optional(),
});

const explorerSchema = z.object({
  white: z.number(),
  draws: z.number(),
  black: z.number(),
  moves: z.array(explorerMoveSchema),
  opening: z
    .object({
      eco: z.string(),
      name: z.string(),
    })
    .nullable()
    .optional(),
});

const tablebaseSchema = z.object({
  category: z.string(),
  dtz: z.number().nullable().optional(),
  dtm: z.number().nullable().optional(),
  checkmate: z.boolean().optional(),
  stalemate: z.boolean().optional(),
  moves: z.array(
    z.object({
      uci: z.string(),
      san: z.string(),
      category: z.string(),
      dtz: z.number().nullable().optional(),
      dtm: z.number().nullable().optional(),
    }),
  ),
});

export type CloudEvalResult = z.infer<typeof cloudEvalSchema>;
export type OpeningExplorerResult = z.infer<typeof explorerSchema>;
export type TablebaseResult = z.infer<typeof tablebaseSchema>;

export function countPiecesInFen(fen: string): number {
  const boardPart = fen.split(' ')[0] ?? '';
  let count = 0;
  for (const ch of boardPart) {
    if (/[pnbrqkPNBRQK]/.test(ch)) count += 1;
  }
  return count;
}

async function getCachedPayload<T>(
  cacheKey: string,
  schema: z.ZodType<T>,
  database: ChessMentorDB = db,
): Promise<T | null> {
  const row = await database.cachedExplanations.get(cacheKey);
  if (!row) return null;
  const parsed = schema.safeParse(row.payload);
  return parsed.success ? parsed.data : null;
}

async function putCachedPayload(
  cacheKey: string,
  payload: unknown,
  database: ChessMentorDB = db,
): Promise<void> {
  await database.cachedExplanations.put({
    cacheKey,
    provider: 'offline',
    lang: 'en',
    payload,
    createdAt: Date.now(),
  });
}

export async function fetchLichessCloudEval(
  fen: string,
  multiPv = 3,
  options: { signal?: AbortSignal; fetcher?: typeof fetch; database?: ChessMentorDB } = {},
): Promise<{ ok: true; data: CloudEvalResult; fromCache: boolean } | { ok: false; reason: string }> {
  const cacheKey = `lichess:cloud-eval:${multiPv}:${fen}`;
  const cached = await getCachedPayload(cacheKey, cloudEvalSchema, options.database);
  if (cached) return { ok: true, data: cached, fromCache: true };

  const fetcher = options.fetcher ?? fetch;
  const res = await lichessQueue.enqueue(
    async (signal) => {
      const url = `https://lichess.org/api/cloud-eval?fen=${encodeURIComponent(fen)}&multiPv=${multiPv}`;
      const r = await fetcher(url, { signal, headers: { Accept: 'application/json' } });
      if (!r.ok) {
        return { status: r.status, retryAfter: r.headers.get('Retry-After'), data: null };
      }
      const parsed = cloudEvalSchema.safeParse(await r.json());
      return {
        status: r.status,
        retryAfter: r.headers.get('Retry-After'),
        data: parsed.success ? parsed.data : null,
      };
    },
    { externalSignal: options.signal },
  );

  if (!res.ok) return { ok: false, reason: res.reason };
  await putCachedPayload(cacheKey, res.data, options.database);
  return { ok: true, data: res.data, fromCache: false };
}

export async function fetchLichessExplorer(
  source: 'masters' | 'lichess',
  fen: string,
  options: {
    token?: string;
    signal?: AbortSignal;
    fetcher?: typeof fetch;
    database?: ChessMentorDB;
  } = {},
): Promise<
  | { ok: true; data: OpeningExplorerResult; fromCache: boolean }
  | { ok: false; reason: string; status?: number }
> {
  const cacheKey = `lichess:explorer:${source}:${fen}`;
  const cached = await getCachedPayload(cacheKey, explorerSchema, options.database);
  if (cached) return { ok: true, data: cached, fromCache: true };

  if (source === 'lichess' && !options.token?.trim()) {
    return { ok: false, reason: 'token-required', status: 401 };
  }

  const fetcher = options.fetcher ?? fetch;
  const res = await lichessQueue.enqueue(
    async (signal) => {
      const url = `https://explorer.lichess.org/${source}?fen=${encodeURIComponent(fen)}`;
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (options.token?.trim()) {
        headers.Authorization = `Bearer ${options.token.trim()}`;
      }
      const r = await fetcher(url, { signal, headers });
      if (!r.ok) {
        return { status: r.status, retryAfter: r.headers.get('Retry-After'), data: null };
      }
      const parsed = explorerSchema.safeParse(await r.json());
      return {
        status: r.status,
        retryAfter: r.headers.get('Retry-After'),
        data: parsed.success ? parsed.data : null,
      };
    },
    { externalSignal: options.signal },
  );

  if (!res.ok) return { ok: false, reason: res.reason, status: res.status };
  await putCachedPayload(cacheKey, res.data, options.database);
  return { ok: true, data: res.data, fromCache: false };
}

/**
 * Queries Lichess Syzygy 7-piece tablebase.
 * IMPORTANT: Never attaches Authorization headers (tablebase CORS allows public GET without Authorization).
 */
export async function fetchLichessTablebase(
  fen: string,
  options: { signal?: AbortSignal; fetcher?: typeof fetch; database?: ChessMentorDB } = {},
): Promise<{ ok: true; data: TablebaseResult; fromCache: boolean } | { ok: false; reason: string }> {
  if (countPiecesInFen(fen) > 7) {
    return { ok: false, reason: 'too-many-pieces' };
  }

  const cacheKey = `lichess:tablebase:${fen}`;
  const cached = await getCachedPayload(cacheKey, tablebaseSchema, options.database);
  if (cached) return { ok: true, data: cached, fromCache: true };

  const fetcher = options.fetcher ?? fetch;
  const res = await lichessQueue.enqueue(
    async (signal) => {
      const url = `https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`;
      const r = await fetcher(url, {
        signal,
        headers: { Accept: 'application/json' },
      });
      if (!r.ok) {
        return { status: r.status, retryAfter: r.headers.get('Retry-After'), data: null };
      }
      const parsed = tablebaseSchema.safeParse(await r.json());
      return {
        status: r.status,
        retryAfter: r.headers.get('Retry-After'),
        data: parsed.success ? parsed.data : null,
      };
    },
    { externalSignal: options.signal },
  );

  if (!res.ok) return { ok: false, reason: res.reason };
  await putCachedPayload(cacheKey, res.data, options.database);
  return { ok: true, data: res.data, fromCache: false };
}
