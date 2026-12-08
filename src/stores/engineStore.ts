import { create } from 'zustand';
import {
  detectBrowserCapabilities,
  resolveEngineBuild,
  type BrowserCapabilities,
  type EngineBuildId,
} from '../engine/capabilityDetector';
import {
  clearEngineCache,
  prepareEngineBuild,
  verifyOfflineReadiness,
  type EngineDownloadProgress,
  type OfflineReadinessReport,
} from '../engine/engineCache';
import { engineManager, type EngineManagerStatus } from '../engine/engineManager';
import type { EngineBuildPreference } from '../db/schema';

interface EngineState {
  managerStatus: EngineManagerStatus;
  offlineReport: OfflineReadinessReport | null;
  downloadProgress: EngineDownloadProgress | null;
  isPreparingOffline: boolean;
  prepareError: string | null;
  isOnlineNavigator: boolean;
  initializeEngine: (opts?: {
    preference?: EngineBuildPreference;
    threads?: number;
    hashMb?: number;
  }) => Promise<void>;
  refreshOfflineStatus: (preference?: EngineBuildPreference, verifySha256?: boolean) => Promise<void>;
  prepareOfflineAssets: (preference: EngineBuildPreference) => Promise<void>;
  clearOfflineEngineCache: (preference: EngineBuildPreference) => Promise<void>;
  setNavigatorOnline: (online: boolean) => void;
  getBrowserCaps: () => BrowserCapabilities;
}

let unsubManager: (() => void) | null = null;
let downloadAbortController: AbortController | null = null;

export const useEngineStore = create<EngineState>((set, get) => ({
  managerStatus: engineManager.getStatus(),
  offlineReport: null,
  downloadProgress: null,
  isPreparingOffline: false,
  prepareError: null,
  isOnlineNavigator: typeof navigator !== 'undefined' ? navigator.onLine : true,

  getBrowserCaps: () => detectBrowserCapabilities(),

  setNavigatorOnline: (online) => set({ isOnlineNavigator: online }),

  initializeEngine: async (opts) => {
    if (!unsubManager) {
      unsubManager = engineManager.subscribe((status) => {
        set({ managerStatus: status });
      });
    }
    try {
      await engineManager.initialize(opts);
    } catch {
      // Status reflects error via subscriber
    }
  },

  refreshOfflineStatus: async (preference = 'auto', verifySha256 = false) => {
    const caps = detectBrowserCapabilities();
    const resolved = resolveEngineBuild(caps, preference);
    const report = await verifyOfflineReadiness(resolved.buildId, { verifySha256 });
    set({ offlineReport: report });
  },

  prepareOfflineAssets: async (preference) => {
    if (get().isPreparingOffline) return;
    const caps = detectBrowserCapabilities();
    const resolved: { buildId: EngineBuildId } = resolveEngineBuild(caps, preference);

    downloadAbortController?.abort();
    downloadAbortController = new AbortController();

    set({
      isPreparingOffline: true,
      prepareError: null,
      downloadProgress: null,
    });

    try {
      const report = await prepareEngineBuild(
        resolved.buildId,
        (progress) => set({ downloadProgress: progress }),
        downloadAbortController.signal,
      );
      set({
        offlineReport: report,
        isPreparingOffline: false,
        downloadProgress: null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Offline preparation failed';
      set({
        isPreparingOffline: false,
        prepareError: msg,
      });
      await get().refreshOfflineStatus(preference, false);
    }
  },

  clearOfflineEngineCache: async (preference) => {
    await clearEngineCache();
    await get().refreshOfflineStatus(preference, false);
  },
}));
