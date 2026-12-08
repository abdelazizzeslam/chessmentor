import type { EngineBuildPreference } from '../db/schema';

export type EngineBuildId = 'full-mt' | 'full-st' | 'lite-st';

export interface BrowserCapabilities {
  wasmSupported: boolean;
  sharedArrayBufferSupported: boolean;
  crossOriginIsolated: boolean;
  hardwareConcurrency: number;
  deviceMemoryGb: number | null;
  cacheStorageSupported: boolean;
  serviceWorkerSupported: boolean;
}

export interface BuildResolution {
  buildId: EngineBuildId;
  fallbackReason: string | null;
  isLiteFallback: boolean;
}

export function detectBrowserCapabilities(): BrowserCapabilities {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const g = typeof globalThis !== 'undefined' ? globalThis : undefined;

  const wasmSupported = typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function';
  const sharedArrayBufferSupported = typeof SharedArrayBuffer !== 'undefined';
  const crossOriginIsolated = Boolean(g && 'crossOriginIsolated' in g && g.crossOriginIsolated === true);
  const hardwareConcurrency = nav?.hardwareConcurrency ? Math.max(1, nav.hardwareConcurrency) : 2;
  const deviceMemoryGb =
    nav && 'deviceMemory' in nav && typeof (nav as { deviceMemory?: unknown }).deviceMemory === 'number'
      ? (nav as { deviceMemory: number }).deviceMemory
      : null;
  const cacheStorageSupported = typeof caches !== 'undefined';
  const serviceWorkerSupported = Boolean(nav && 'serviceWorker' in nav);

  return {
    wasmSupported,
    sharedArrayBufferSupported,
    crossOriginIsolated,
    hardwareConcurrency,
    deviceMemoryGb,
    cacheStorageSupported,
    serviceWorkerSupported,
  };
}

export function resolveEngineBuild(
  caps: BrowserCapabilities,
  preference: EngineBuildPreference,
): BuildResolution {
  const canUseMultithread = caps.crossOriginIsolated && caps.sharedArrayBufferSupported;

  if (preference === 'lite-st') {
    return {
      buildId: 'lite-st',
      fallbackReason: 'explicit-lite-opt-in',
      isLiteFallback: true,
    };
  }

  if (preference === 'full-st') {
    return {
      buildId: 'full-st',
      fallbackReason: null,
      isLiteFallback: false,
    };
  }

  if (preference === 'full-mt') {
    if (canUseMultithread) {
      return {
        buildId: 'full-mt',
        fallbackReason: null,
        isLiteFallback: false,
      };
    }
    return {
      buildId: 'full-st',
      fallbackReason: 'missing-coi-or-shared-array-buffer',
      isLiteFallback: false,
    };
  }

  // 'auto'
  if (canUseMultithread) {
    return {
      buildId: 'full-mt',
      fallbackReason: null,
      isLiteFallback: false,
    };
  }

  return {
    buildId: 'full-st',
    fallbackReason: 'missing-coi-or-shared-array-buffer',
    isLiteFallback: false,
  };
}

export function computeRecommendedThreads(
  caps: BrowserCapabilities,
  configuredThreads: number,
  maxSupportedByEngine: number,
): number {
  if (!caps.crossOriginIsolated || !caps.sharedArrayBufferSupported) {
    return 1;
  }
  const upperBound = Math.max(1, maxSupportedByEngine);
  if (configuredThreads > 0) {
    return Math.min(configuredThreads, upperBound);
  }
  const isMobileLike =
    caps.deviceMemoryGb !== null && caps.deviceMemoryGb <= 4
      ? true
      : typeof window !== 'undefined' && window.innerWidth < 768;
  const autoCap = isMobileLike ? 2 : 4;
  const safeTarget = Math.max(1, Math.min(caps.hardwareConcurrency - 1, autoCap));
  return Math.min(safeTarget, upperBound);
}

export function computeRecommendedHashMb(
  caps: BrowserCapabilities,
  configuredHashMb: number,
  maxSupportedByEngine: number,
): number {
  const upperBound = Math.max(16, maxSupportedByEngine);
  if (configuredHashMb > 0) {
    return Math.min(configuredHashMb, upperBound);
  }
  const mem = caps.deviceMemoryGb ?? 4;
  const autoHash = mem <= 2 ? 16 : mem <= 4 ? 32 : 64;
  return Math.min(autoHash, upperBound);
}
