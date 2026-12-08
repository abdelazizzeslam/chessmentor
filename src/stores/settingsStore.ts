import { create } from 'zustand';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
} from '../db/repositories/settingsRepo';
import type { UserSettings } from '../db/schema';

interface SettingsState {
  settings: UserSettings;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
}

function applyDocumentThemeAndDirection(settings: UserSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.lang = settings.language;
  root.dir = settings.language === 'ar' ? 'rtl' : 'ltr';
  root.dataset.theme = settings.theme;
  if (settings.theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: structuredClone(DEFAULT_SETTINGS),
  hydrated: false,

  hydrate: async () => {
    try {
      const loaded = await loadSettings();
      applyDocumentThemeAndDirection(loaded);
      set({ settings: loaded, hydrated: true });
    } catch {
      applyDocumentThemeAndDirection(DEFAULT_SETTINGS);
      set({ hydrated: true });
    }
  },

  updateSettings: async (patch) => {
    const next: UserSettings = { ...get().settings, ...patch };
    applyDocumentThemeAndDirection(next);
    set({ settings: next });
    try {
      const saved = await saveSettings(next);
      set({ settings: saved });
    } catch {
      // Keep UI responsive even if storage write temporarily fails
    }
  },
}));
