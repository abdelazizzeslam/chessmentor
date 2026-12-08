import { Chess } from 'chess.js';
import { z } from 'zod';
import { formatWhiteScore } from '../../chess/evalUtils';
import type { PositionFacts } from '../../chess/detectors/featureExtractor';
import type { RecognizedOpening } from '../../chess/openingRecognizer';
import { explainCandidateMove } from '../../coaching/offlineExplainer';
import { db, type ChessMentorDB, type LanguageCode } from '../../db/schema';

export interface StructuredChessPromptPayload {
  fen: string;
  language: LanguageCode;
  legalMovesSan: string[];
  candidateMoves: Array<{
    san: string;
    uci: string;
    evalWhite: string;
    expectedScorePct: number;
    pvSan: string[];
    detectedIdeas: string[];
  }>;
  opening?: {
    eco: string;
    name: string;
    inBook: boolean;
  };
}

export const aiOutputSchema = z.object({
  summary: z.string().min(4).max(800),
  strategicIdea: z.string().min(4).max(600),
  pros: z.array(z.string()).max(5).default([]),
  cons: z.array(z.string()).max(5).default([]),
  referencedMovesSan: z.array(z.string()).max(12).default([]),
});

export type ValidatedAiExplanation = z.infer<typeof aiOutputSchema>;

export interface AiExplainResult {
  source: 'gemini' | 'claude' | 'proxy' | 'cache' | 'offline';
  explanation: ValidatedAiExplanation;
  fallbackReason?: string;
}

export interface AiAdapterConfig {
  provider: 'none' | 'gemini' | 'claude';
  connectionMode: 'proxy' | 'direct';
  proxyUrl: string;
  directBrowserAck: boolean;
  apiKey: string;
  fetcher?: typeof fetch;
  database?: ChessMentorDB;
}

export function buildStructuredPromptPayload(params: {
  fen: string;
  candidates: PositionFacts[];
  opening: RecognizedOpening | null;
  lang: LanguageCode;
}): StructuredChessPromptPayload {
  const chess = new Chess(params.fen);
  const legalMovesSan = chess.moves();

  return {
    fen: params.fen,
    language: params.lang,
    legalMovesSan,
    candidateMoves: params.candidates.map((c) => {
      const whiteScore =
        c.moverScore.perspective === 'white'
          ? c.moverScore
          : c.moverColor === 'w'
            ? { ...c.moverScore, perspective: 'white' as const }
            : c.moverScore.type === 'cp'
              ? { type: 'cp' as const, cp: -c.moverScore.cp, perspective: 'white' as const }
              : { type: 'mate' as const, moves: -c.moverScore.moves, perspective: 'white' as const };
      const offline = explainCandidateMove(c, params.lang);
      return {
        san: c.moveSan,
        uci: c.moveUci,
        evalWhite: formatWhiteScore(whiteScore),
        expectedScorePct: Number(c.expectedScoreMover.toFixed(1)),
        pvSan: c.pvSan,
        detectedIdeas: offline.strategicIdeas,
      };
    }),
    opening: params.opening
      ? {
          eco: params.opening.eco,
          name: params.lang === 'ar' ? params.opening.nameAr : params.opening.nameEn,
          inBook: params.opening.inBook,
        }
      : undefined,
  };
}

/**
 * Validates AI JSON response strictly and checks that every referenced SAN move
 * belongs to the supplied legal moves or candidate principal variations.
 */
export function validateAiResponseAgainstFacts(
  rawText: string,
  payload: StructuredChessPromptPayload,
): ValidatedAiExplanation | null {
  let jsonCandidate = rawText.trim();
  const fenceMatch = jsonCandidate.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    jsonCandidate = fenceMatch[1].trim();
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(jsonCandidate);
  } catch {
    return null;
  }

  const parsed = aiOutputSchema.safeParse(parsedRaw);
  if (!parsed.success) return null;

  const allowedMoves = new Set<string>(payload.legalMovesSan);
  for (const c of payload.candidateMoves) {
    allowedMoves.add(c.san);
    for (const m of c.pvSan) allowedMoves.add(m);
  }

  for (const ref of parsed.data.referencedMovesSan) {
    const cleaned = ref.replace(/[!?+#]+$/g, '');
    const matchExists = [...allowedMoves].some(
      (a) => a === ref || a.replace(/[!?+#]+$/g, '') === cleaned,
    );
    if (!matchExists) {
      return null; // Reject hallucinated / illegal move reference
    }
  }

  return parsed.data;
}

export function buildOfflineFallbackExplanation(
  candidates: PositionFacts[],
  lang: LanguageCode,
): ValidatedAiExplanation {
  const top = candidates[0];
  if (!top) {
    return {
      summary:
        lang === 'ar'
          ? 'لا تتوفر بيانات تحليل محلية كافية لهذا الموقف بعد.'
          : 'Insufficient local engine facts for this position yet.',
      strategicIdea:
        lang === 'ar'
          ? 'استخدم محرك ستوكفيش المحلي لتحليل النقلات المرشحة.'
          : 'Use local Stockfish candidate analysis to inspect lines.',
      pros: [],
      cons: [],
      referencedMovesSan: [],
    };
  }
  const explained = explainCandidateMove(top, lang);
  return {
    summary:
      lang === 'ar'
        ? `النقلة المقترحة محلياً هي ${top.moveSan}. ${explained.verdict}`
        : `Top local engine move is ${top.moveSan}. ${explained.verdict}`,
    strategicIdea: explained.strategicIdeas[0] ?? '',
    pros: explained.pros,
    cons: explained.cons,
    referencedMovesSan: [top.moveSan],
  };
}

function buildSystemInstruction(lang: LanguageCode): string {
  return [
    'You are ChessMentor Coach. Output ONLY valid JSON matching:',
    '{"summary": string, "strategicIdea": string, "pros": string[], "cons": string[], "referencedMovesSan": string[]}.',
    `Write in clear ${lang === 'ar' ? 'Arabic (keep SAN moves in Latin like Nf3)' : 'English'} suitable for an intermediate player.`,
    'NEVER invent chess moves, evaluations, or tactical claims not grounded in the provided JSON facts.',
  ].join(' ');
}

export async function requestGroundedAiExplanation(
  payload: StructuredChessPromptPayload,
  candidates: PositionFacts[],
  config: AiAdapterConfig,
): Promise<AiExplainResult> {
  const database = config.database ?? db;
  const topUci = payload.candidateMoves[0]?.uci ?? 'none';
  const cacheKey = `ai:${config.provider}:${payload.language}:${payload.fen}:${topUci}`;

  const cached = await database.cachedExplanations.get(cacheKey);
  if (cached) {
    const parsedCache = aiOutputSchema.safeParse(cached.payload);
    if (parsedCache.success) {
      return { source: 'cache', explanation: parsedCache.data };
    }
  }

  const fallback = (reason: string): AiExplainResult => ({
    source: 'offline',
    explanation: buildOfflineFallbackExplanation(candidates, payload.language),
    fallbackReason: reason,
  });

  if (config.provider === 'none') {
    return fallback('provider-disabled');
  }

  const fetcher = config.fetcher ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    let rawResponseText = '';
    let usedSource: 'gemini' | 'claude' | 'proxy' = config.provider;

    if (config.connectionMode === 'proxy') {
      if (!config.proxyUrl.trim()) {
        return fallback('missing-proxy-url');
      }
      const r = await fetcher(config.proxyUrl.trim(), {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: config.provider,
          system: buildSystemInstruction(payload.language),
          facts: payload,
        }),
      });
      if (!r.ok) return fallback(`proxy-http-${r.status}`);
      const json = (await r.json()) as { text?: string };
      rawResponseText = json.text ?? JSON.stringify(json);
      usedSource = 'proxy';
    } else {
      if (!config.directBrowserAck || !config.apiKey.trim()) {
        return fallback('direct-mode-not-enabled-or-missing-key');
      }
      if (config.provider === 'gemini') {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;
        const r = await fetcher(url, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: buildSystemInstruction(payload.language) }] },
            contents: [{ role: 'user', parts: [{ text: JSON.stringify(payload) }] }],
            generationConfig: { responseMimeType: 'application/json' },
          }),
        });
        if (!r.ok) return fallback(`gemini-http-${r.status}`);
        const data = (await r.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        rawResponseText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      } else {
        const r = await fetcher('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': config.apiKey.trim(),
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          body: JSON.stringify({
            model: 'claude-sonnet-4-20250514',
            max_tokens: 600,
            system: buildSystemInstruction(payload.language),
            messages: [{ role: 'user', content: JSON.stringify(payload) }],
          }),
        });
        if (!r.ok) return fallback(`claude-http-${r.status}`);
        const data = (await r.json()) as {
          content?: Array<{ type: string; text?: string }>;
        };
        rawResponseText = data.content?.find((c) => c.type === 'text')?.text ?? '';
      }
    }

    const validated = validateAiResponseAgainstFacts(rawResponseText, payload);
    if (!validated) {
      return fallback('invalid-or-ungrounded-ai-output');
    }

    await database.cachedExplanations.put({
      cacheKey,
      provider: config.provider,
      lang: payload.language,
      payload: validated,
      createdAt: Date.now(),
    });

    return { source: usedSource, explanation: validated };
  } catch {
    return fallback('network-or-timeout');
  } finally {
    clearTimeout(timeout);
  }
}
