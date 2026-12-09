import { useEffect, useState } from 'react';
import { Layout, type AppTab } from './Layout';
import { AnalysisPage } from '../features/analysis/AnalysisPage';
import { PlayPage } from '../features/play/PlayPage';
import { ReviewPage } from '../features/review/ReviewPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { TrainingPage } from '../features/training/TrainingPage';
import { useEngineStore } from '../stores/engineStore';
import { useGameStore } from '../stores/gameStore';
import { useSettingsStore } from '../stores/settingsStore';

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('play');

  const hydrate = useSettingsStore((s) => s.hydrate);
  const hydrated = useSettingsStore((s) => s.hydrated);
  const settings = useSettingsStore((s) => s.settings);

  const initializeEngine = useEngineStore((s) => s.initializeEngine);
  const refreshOfflineStatus = useEngineStore((s) => s.refreshOfflineStatus);
  const setNavigatorOnline = useEngineStore((s) => s.setNavigatorOnline);
  const startMatch = useGameStore((s) => s.startMatch);

  useEffect(() => {
    void hydrate().then(() => {
      const s = useSettingsStore.getState().settings;
      void refreshOfflineStatus(s.engineBuildPreference, false);
      void initializeEngine({
        preference: s.engineBuildPreference,
        threads: s.threads,
        hashMb: s.hashMb,
      });
    });
  }, [hydrate, initializeEngine, refreshOfflineStatus]);

  useEffect(() => {
    const onOnline = () => setNavigatorOnline(true);
    const onOffline = () => setNavigatorOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [setNavigatorOnline]);

  useEffect(() => {
    if (!hydrated) return;
    void refreshOfflineStatus(settings.engineBuildPreference, false);
  }, [hydrated, settings.engineBuildPreference, refreshOfflineStatus]);

  // Automatically cache & verify Stockfish engine once Service Worker is active so offline play works out of the box
  useEffect(() => {
    if (!hydrated) return;
    if (typeof navigator === 'undefined' || !navigator.onLine || !('serviceWorker' in navigator)) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          await navigator.serviceWorker.ready;
          if (cancelled || !navigator.onLine) return;
          const store = useEngineStore.getState();
          if (store.isPreparingOffline || store.offlineReport?.engineCached) return;
          await store.refreshOfflineStatus(settings.engineBuildPreference, false);
          if (cancelled) return;
          const latest = useEngineStore.getState();
          if (!latest.offlineReport?.engineCached && !latest.isPreparingOffline && navigator.onLine) {
            await latest.prepareOfflineAssets(settings.engineBuildPreference);
          }
        } catch {
          // Non-fatal: user can trigger manually from Settings
        }
      })();
    }, 2500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [hydrated, settings.engineBuildPreference]);

  const handleStartFromPosition = (fen: string, side: 'w' | 'b') => {
    setActiveTab('play');
    void startMatch({
      mode: 'normal',
      difficultyLevel: 4,
      colorChoice: side,
      baseMinutes: 10,
      incrementSec: 0,
      isUnlimited: true,
      timeControlLabel: '∞',
      evalBarVisible: settings.evalBarEnabled,
      takebackAllowed: settings.takebackEnabled,
      moveConfirmation: settings.moveConfirmation,
      customInitialFen: fen,
    });
  };

  return (
    <Layout activeTab={activeTab} onChangeTab={setActiveTab}>
      {activeTab === 'play' && <PlayPage />}
      {activeTab === 'review' && <ReviewPage />}
      {activeTab === 'training' && <TrainingPage onStartFromPosition={handleStartFromPosition} />}
      {activeTab === 'analysis' && <AnalysisPage onPlayFromPosition={handleStartFromPosition} />}
      {activeTab === 'settings' && <SettingsPage />}
    </Layout>
  );
}
