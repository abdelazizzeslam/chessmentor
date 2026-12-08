export const MIN_429_COOLDOWN_MS = 60_000;

export function parseRetryAfterMs(retryAfterHeader: string | null, nowMs = Date.now()): number {
  if (!retryAfterHeader) return MIN_429_COOLDOWN_MS;
  const trimmed = retryAfterHeader.trim();
  const seconds = Number(trimmed);
  if (!Number.isNaN(seconds) && seconds >= 0) {
    return Math.max(MIN_429_COOLDOWN_MS, Math.ceil(seconds * 1000));
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    return Math.max(MIN_429_COOLDOWN_MS, dateMs - nowMs);
  }
  return MIN_429_COOLDOWN_MS;
}

export class LichessSequentialQueue {
  private chain: Promise<void> = Promise.resolve();
  private cooldownUntilMs = 0;

  isCoolingDown(nowMs = Date.now()): boolean {
    return nowMs < this.cooldownUntilMs;
  }

  getRemainingCooldownMs(nowMs = Date.now()): number {
    return Math.max(0, this.cooldownUntilMs - nowMs);
  }

  resetForTest(): void {
    this.cooldownUntilMs = 0;
    this.chain = Promise.resolve();
  }

  async enqueue<T>(
    task: (signal: AbortSignal) => Promise<{ status: number; retryAfter: string | null; data: T | null }>,
    options: { timeoutMs?: number; externalSignal?: AbortSignal; jitterMs?: number } = {},
  ): Promise<{ ok: true; data: T } | { ok: false; reason: 'cooldown' | 'aborted' | 'unauthorized' | 'rate-limited' | 'error'; status?: number }> {
    if (this.isCoolingDown()) {
      return { ok: false, reason: 'cooldown' };
    }
    if (options.externalSignal?.aborted) {
      return { ok: false, reason: 'aborted' };
    }

    const run = async (): Promise<
      { ok: true; data: T } | { ok: false; reason: 'cooldown' | 'aborted' | 'unauthorized' | 'rate-limited' | 'error'; status?: number }
    > => {
      if (this.isCoolingDown()) {
        return { ok: false, reason: 'cooldown' };
      }
      if (options.externalSignal?.aborted) {
        return { ok: false, reason: 'aborted' };
      }

      const controller = new AbortController();
      const timeoutMs = options.timeoutMs ?? 6000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onExternalAbort = () => controller.abort();
      options.externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

      try {
        const res = await task(controller.signal);
        if (res.status === 429) {
          const base = parseRetryAfterMs(res.retryAfter);
          const jitter = options.jitterMs ?? Math.floor(Math.random() * 750) + 250;
          this.cooldownUntilMs = Date.now() + base + jitter;
          return { ok: false, reason: 'rate-limited', status: 429 };
        }
        if (res.status === 401 || res.status === 403) {
          return { ok: false, reason: 'unauthorized', status: res.status };
        }
        if (res.status >= 200 && res.status < 300 && res.data !== null) {
          return { ok: true, data: res.data };
        }
        return { ok: false, reason: 'error', status: res.status };
      } catch {
        if (options.externalSignal?.aborted) {
          return { ok: false, reason: 'aborted' };
        }
        return { ok: false, reason: 'error' };
      } finally {
        clearTimeout(timer);
        options.externalSignal?.removeEventListener('abort', onExternalAbort);
      }
    };

    const nextPromise = this.chain.then(run, run);
    this.chain = nextPromise.then(
      () => undefined,
      () => undefined,
    );
    return nextPromise;
  }
}

export const lichessQueue = new LichessSequentialQueue();
