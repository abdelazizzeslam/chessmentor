import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChessMentorDB } from '../../src/db/schema';
import {
  buildStructuredPromptPayload,
  requestGroundedAiExplanation,
  validateAiResponseAgainstFacts,
} from '../../src/services/ai/aiProvider';
import { buildPositionFactsForCandidate } from '../../src/chess/detectors/featureExtractor';
import {
  countPiecesInFen,
  fetchLichessCloudEval,
  fetchLichessExplorer,
  fetchLichessTablebase,
} from '../../src/services/lichess/lichessClient';
import {
  lichessQueue,
  MIN_429_COOLDOWN_MS,
  parseRetryAfterMs,
} from '../../src/services/lichess/lichessQueue';

describe('M4 Lichess Client, Rate Limiting & AI Grounding/Fallback', () => {
  let testDb: ChessMentorDB;

  beforeEach(async () => {
    lichessQueue.resetForTest();
    testDb = new ChessMentorDB(`M4Test-${Math.random().toString(36).slice(2)}`);
    await testDb.open();
  });

  it('enforces >=60s cooldown on HTTP 429 and respects longer Retry-After', async () => {
    expect(parseRetryAfterMs(null)).toBe(MIN_429_COOLDOWN_MS);
    expect(parseRetryAfterMs('15')).toBe(MIN_429_COOLDOWN_MS);
    expect(parseRetryAfterMs('120')).toBe(120_000);

    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      headers: new Headers({ 'Retry-After': '75' }),
    }) as unknown as typeof fetch;

    const r1 = await fetchLichessCloudEval(
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      3,
      { fetcher: mockFetch, database: testDb },
    );
    expect(r1.ok).toBe(false);
    expect(lichessQueue.isCoolingDown()).toBe(true);
    expect(lichessQueue.getRemainingCooldownMs()).toBeGreaterThanOrEqual(74_000);

    // Subsequent call during cooldown short-circuits without hitting network
    const r2 = await fetchLichessExplorer('masters', 'fen2', {
      fetcher: mockFetch,
      database: testDb,
    });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.reason).toBe('cooldown');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('omits Authorization header on tablebase and skips >7-piece positions', async () => {
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(countPiecesInFen(startFen)).toBe(32);

    const tooMany = await fetchLichessTablebase(startFen, { database: testDb });
    expect(tooMany.ok).toBe(false);

    const endFen = '4k3/6KP/8/8/8/8/7p/8 w - - 0 1';
    expect(countPiecesInFen(endFen)).toBe(4);

    const spyFetch = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: () =>
        Promise.resolve({
          category: 'win',
          dtz: 1,
          dtm: 1,
          moves: [{ uci: 'h7h8q', san: 'h8=Q+', category: 'loss', dtz: 0 }],
        }),
    } as Response);

    const tbRes = await fetchLichessTablebase(endFen, { fetcher: spyFetch, database: testDb });
    expect(tbRes.ok).toBe(true);
    const callInit = spyFetch.mock.calls[0]?.[1];
    const headers = callInit?.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it('rejects hallucinated/illegal moves in AI output and falls back cleanly to offline explainer + caches valid responses', async () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const facts = buildPositionFactsForCandidate({
      fenBefore: fen,
      pvUci: ['c7c5', 'g1f3', 'd7d6'],
      scoreFromMover: { type: 'cp', cp: -20, perspective: 'mover' },
      bestExpectedScoreMover: 48,
    })!;
    const payload = buildStructuredPromptPayload({
      fen,
      candidates: [facts],
      opening: null,
      lang: 'ar',
    });

    // Reject illegal move "Qh8#"
    const hallucinated = validateAiResponseAgainstFacts(
      JSON.stringify({
        summary: 'Bad summary',
        strategicIdea: 'Illegal move',
        pros: [],
        cons: [],
        referencedMovesSan: ['Qh8#'],
      }),
      payload,
    );
    expect(hallucinated).toBeNull();

    // Network failure -> falls back to offline explainer
    const failingFetch = vi.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
    const offlineFallback = await requestGroundedAiExplanation(payload, [facts], {
      provider: 'gemini',
      connectionMode: 'proxy',
      proxyUrl: 'https://proxy.example.com',
      directBrowserAck: false,
      apiKey: '',
      fetcher: failingFetch,
      database: testDb,
    });
    expect(offlineFallback.source).toBe('offline');
    expect(offlineFallback.explanation.referencedMovesSan).toContain('c5');

    // Valid proxy response -> accepted & cached in IndexedDB
    const validFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          text: JSON.stringify({
            summary: 'نقلة c5 تدخل الدفاع الصقلي بنشاط.',
            strategicIdea: 'تقاتل على المربع d4 وتفتح عمود c.',
            pros: ['مبادرة على جناح الوزير'],
            cons: ['بيدق d6 قد يحتاج حماية لاحقاً'],
            referencedMovesSan: ['c5'],
          }),
        }),
    }) as unknown as typeof fetch;

    const liveRes = await requestGroundedAiExplanation(payload, [facts], {
      provider: 'gemini',
      connectionMode: 'proxy',
      proxyUrl: 'https://proxy.example.com',
      directBrowserAck: false,
      apiKey: '',
      fetcher: validFetch,
      database: testDb,
    });
    expect(liveRes.source).toBe('proxy');

    // Second call hits IndexedDB cache without calling fetcher
    const cachedRes = await requestGroundedAiExplanation(payload, [facts], {
      provider: 'gemini',
      connectionMode: 'proxy',
      proxyUrl: 'https://proxy.example.com',
      directBrowserAck: false,
      apiKey: '',
      fetcher: failingFetch,
      database: testDb,
    });
    expect(cachedRes.source).toBe('cache');
  });
});
