import { z } from 'zod';
import type { EngineBuildId } from './capabilityDetector';
import { assetUrl } from '../utils/assetUrl';

export const ENGINE_CACHE_NAME = 'chessmentor-engine-v1';

const manifestFileSchema = z.object({
  name: z.string(),
  path: z.string(),
  size: z.number().int().positive(),
  sha256: z.string().length(64),
  contentType: z.string(),
});

const manifestBuildSchema = z.object({
  id: z.enum(['full-mt', 'full-st', 'lite-st']),
  label: z.string(),
  requiresCOI: z.boolean(),
  totalBytes: z.number().int().positive(),
  files: z.array(manifestFileSchema).min(1),
});

const engineManifestSchema = z.object({
  engineVersion: z.string(),
  generatedAt: z.string(),
  builds: z.object({
    'full-mt': manifestBuildSchema.optional(),
    'full-st': manifestBuildSchema,
    'lite-st': manifestBuildSchema.optional(),
  }),
});

export type EngineManifest = z.infer<typeof engineManifestSchema>;
export type EngineManifestBuild = z.infer<typeof manifestBuildSchema>;
export type EngineManifestFile = z.infer<typeof manifestFileSchema>;

export interface EngineDownloadProgress {
  buildId: EngineBuildId;
  fileName: string;
  fileIndex: number;
  totalFiles: number;
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  phase: 'downloading' | 'verifying' | 'storing';
}

export interface StorageQuotaStatus {
  usageBytes: number | null;
  quotaBytes: number | null;
  availableBytes: number | null;
  persisted: boolean | null;
}

export interface OfflineReadinessReport {
  ready: boolean;
  appShellCached: boolean;
  engineCached: boolean;
  activeBuild: EngineBuildId;
  engineVersion: string | null;
  missingFiles: string[];
  corruptedFiles: string[];
  verifiedBytes: number;
  expectedBytes: number;
  sha256Verified: boolean;
  persisted: boolean | null;
  quota: StorageQuotaStatus;
  error?: string;
}

export async function loadEngineManifest(): Promise<EngineManifest> {
  const response = await fetch(assetUrl('engine/manifest.json'), { cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(`Failed to fetch ${assetUrl('engine/manifest.json')} (${response.status})`);
  }
  const raw: unknown = await response.json();
  return engineManifestSchema.parse(raw);
}

export async function getStorageQuotaStatus(): Promise<StorageQuotaStatus> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { usageBytes: null, quotaBytes: null, availableBytes: null, persisted: null };
  }
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  let availableBytes: number | null = null;
  let persisted: boolean | null = null;

  try {
    if (typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate();
      usageBytes = typeof est.usage === 'number' ? est.usage : null;
      quotaBytes = typeof est.quota === 'number' ? est.quota : null;
      if (usageBytes !== null && quotaBytes !== null) {
        availableBytes = Math.max(0, quotaBytes - usageBytes);
      }
    }
  } catch {
    // Ignore unsupported estimate
  }

  try {
    if (typeof navigator.storage.persisted === 'function') {
      persisted = await navigator.storage.persisted();
    }
  } catch {
    // Ignore unsupported persisted check
  }

  return { usageBytes, quotaBytes, availableBytes, persisted };
}

/**
 * Best-effort request for persistent storage. Browsers (especially mobile WebKit)
 * may deny or later ignore persistence, so startup integrity checks always re-verify.
 */
export async function requestBestEffortPersistence(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, '0');
  }
  return hex;
}

async function fetchFileWithProgress(
  url: string,
  expectedSize: number,
  onChunk: (loadedForThisFile: number) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while downloading ${url}`);
  }

  if (!response.body) {
    const buf = await response.arrayBuffer();
    onChunk(buf.byteLength);
    return buf;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.byteLength;
      onChunk(Math.min(received, expectedSize));
    }
  }

  const combined = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined.buffer;
}

export async function prepareEngineBuild(
  buildId: EngineBuildId,
  onProgress?: (progress: EngineDownloadProgress) => void,
  signal?: AbortSignal,
): Promise<OfflineReadinessReport> {
  if (typeof caches === 'undefined') {
    throw new Error('Cache Storage API is not supported in this browser.');
  }

  const manifest = await loadEngineManifest();
  const buildSpec = manifest.builds[buildId];
  if (!buildSpec) {
    throw new Error(`Engine build "${buildId}" is not available in engine manifest.`);
  }

  const quota = await getStorageQuotaStatus();
  if (quota.availableBytes !== null && quota.availableBytes < buildSpec.totalBytes * 1.1) {
    throw new Error(
      `Insufficient browser storage: need ~${Math.ceil(buildSpec.totalBytes / 1048576)} MiB, ` +
        `available ~${Math.floor(quota.availableBytes / 1048576)} MiB.`,
    );
  }

  await requestBestEffortPersistence();

  const cache = await caches.open(ENGINE_CACHE_NAME);
  let completedBytesPriorFiles = 0;

  for (let i = 0; i < buildSpec.files.length; i += 1) {
    const file = buildSpec.files[i];
    if (!file) continue;

    const fileUrl = assetUrl(file.path);
    const buffer = await fetchFileWithProgress(
      fileUrl,
      file.size,
      (fileLoaded) => {
        const totalLoaded = completedBytesPriorFiles + fileLoaded;
        onProgress?.({
          buildId,
          fileName: file.name,
          fileIndex: i + 1,
          totalFiles: buildSpec.files.length,
          loadedBytes: totalLoaded,
          totalBytes: buildSpec.totalBytes,
          percent: Math.min(99, Math.round((totalLoaded / buildSpec.totalBytes) * 100)),
          phase: 'downloading',
        });
      },
      signal,
    );

    onProgress?.({
      buildId,
      fileName: file.name,
      fileIndex: i + 1,
      totalFiles: buildSpec.files.length,
      loadedBytes: completedBytesPriorFiles + buffer.byteLength,
      totalBytes: buildSpec.totalBytes,
      percent: Math.min(99, Math.round(((completedBytesPriorFiles + buffer.byteLength) / buildSpec.totalBytes) * 100)),
      phase: 'verifying',
    });

    if (buffer.byteLength !== file.size) {
      throw new Error(
        `Size mismatch for ${file.name}: expected ${file.size} bytes, got ${buffer.byteLength} bytes.`,
      );
    }

    const digestHex = await computeSha256Hex(buffer);
    if (digestHex !== file.sha256) {
      throw new Error(
        `SHA-256 verification failed for ${file.name}. Expected ${file.sha256}, got ${digestHex}.`,
      );
    }

    onProgress?.({
      buildId,
      fileName: file.name,
      fileIndex: i + 1,
      totalFiles: buildSpec.files.length,
      loadedBytes: completedBytesPriorFiles + buffer.byteLength,
      totalBytes: buildSpec.totalBytes,
      percent: Math.min(99, Math.round(((completedBytesPriorFiles + buffer.byteLength) / buildSpec.totalBytes) * 100)),
      phase: 'storing',
    });

    const cachedResponse = new Response(buffer, {
      status: 200,
      statusText: 'OK',
      headers: {
        'Content-Type': file.contentType,
        'Content-Length': String(file.size),
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
        'Cross-Origin-Opener-Policy': 'same-origin',
      },
    });
    await cache.put(fileUrl, cachedResponse);
    completedBytesPriorFiles += file.size;
  }

  onProgress?.({
    buildId,
    fileName: buildSpec.files[buildSpec.files.length - 1]?.name ?? '',
    fileIndex: buildSpec.files.length,
    totalFiles: buildSpec.files.length,
    loadedBytes: buildSpec.totalBytes,
    totalBytes: buildSpec.totalBytes,
    percent: 100,
    phase: 'storing',
  });

  return verifyOfflineReadiness(buildId, { verifySha256: true });
}

async function checkAppShellPrecached(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const expectedIndex = assetUrl('index.html');
    const expectedRoot = assetUrl('');
    const names = await caches.keys();
    const precacheNames = names.filter((n) => n.startsWith('workbox-precache'));
    for (const cacheName of precacheNames) {
      const cache = await caches.open(cacheName);
      const keys = await cache.keys();
      const hasHtml = keys.some((req) => {
        const u = new URL(req.url);
        return (
          u.pathname === expectedIndex ||
          u.pathname === expectedRoot ||
          u.pathname === '/index.html' ||
          u.pathname === '/'
        );
      });
      if (hasHtml) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Verifies actual Cache Storage contents (never trusts stale flags) on every boot
 * and on manual verification requests.
 */
export async function verifyOfflineReadiness(
  buildId: EngineBuildId,
  options: { verifySha256?: boolean } = {},
): Promise<OfflineReadinessReport> {
  const quota = await getStorageQuotaStatus();
  const appShellCached = await checkAppShellPrecached();

  if (typeof caches === 'undefined') {
    return {
      ready: false,
      appShellCached: false,
      engineCached: false,
      activeBuild: buildId,
      engineVersion: null,
      missingFiles: ['CacheStorageUnavailable'],
      corruptedFiles: [],
      verifiedBytes: 0,
      expectedBytes: 0,
      sha256Verified: false,
      persisted: quota.persisted,
      quota,
    };
  }

  try {
    const manifest = await loadEngineManifest();
    const buildSpec = manifest.builds[buildId];
    if (!buildSpec) {
      return {
        ready: false,
        appShellCached,
        engineCached: false,
        activeBuild: buildId,
        engineVersion: manifest.engineVersion,
        missingFiles: [buildId],
        corruptedFiles: [],
        verifiedBytes: 0,
        expectedBytes: 0,
        sha256Verified: false,
        persisted: quota.persisted,
        quota,
        error: `Build "${buildId}" missing from manifest.`,
      };
    }

    const cache = await caches.open(ENGINE_CACHE_NAME);
    const missingFiles: string[] = [];
    const corruptedFiles: string[] = [];
    let verifiedBytes = 0;

    for (const file of buildSpec.files) {
      const match = await cache.match(assetUrl(file.path));
      if (!match) {
        missingFiles.push(file.name);
        continue;
      }

      const buf = await match.arrayBuffer();
      if (buf.byteLength !== file.size) {
        corruptedFiles.push(file.name);
        continue;
      }

      if (options.verifySha256) {
        const hex = await computeSha256Hex(buf);
        if (hex !== file.sha256) {
          corruptedFiles.push(file.name);
          continue;
        }
      }

      verifiedBytes += buf.byteLength;
    }

    const engineCached = missingFiles.length === 0 && corruptedFiles.length === 0;
    return {
      ready: appShellCached && engineCached,
      appShellCached,
      engineCached,
      activeBuild: buildId,
      engineVersion: manifest.engineVersion,
      missingFiles,
      corruptedFiles,
      verifiedBytes,
      expectedBytes: buildSpec.totalBytes,
      sha256Verified: Boolean(options.verifySha256 && engineCached),
      persisted: quota.persisted,
      quota,
    };
  } catch (err) {
    return {
      ready: false,
      appShellCached,
      engineCached: false,
      activeBuild: buildId,
      engineVersion: null,
      missingFiles: [],
      corruptedFiles: [],
      verifiedBytes: 0,
      expectedBytes: 0,
      sha256Verified: false,
      persisted: quota.persisted,
      quota,
      error: err instanceof Error ? err.message : 'Offline verification error',
    };
  }
}

export async function clearEngineCache(): Promise<void> {
  if (typeof caches === 'undefined') return;
  await caches.delete(ENGINE_CACHE_NAME);
}
