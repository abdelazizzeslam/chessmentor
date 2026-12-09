import { useEffect, useState } from 'react';
import {
  Cloud,
  Cpu,
  DatabaseBackup,
  Download,
  Globe,
  KeyRound,
  Scale,
  Settings,
  ShieldAlert,
  Upload,
  Volume2,
} from 'lucide-react';
import { exportDatabaseBackup, importDatabaseBackup } from '../../db/backupService';
import {
  clearAllStoredSecrets,
  loadSecret,
  saveSecret,
} from '../../services/ai/keyVault';
import type {
  DeviceSearchProfile,
  EngineBuildPreference,
  NetworkMode,
} from '../../db/schema';
import { getMessages } from '../../i18n';
import { useEngineStore } from '../../stores/engineStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { EngineCacheManager } from '../../components/common/EngineCacheManager';
import { NotationSpan } from '../../components/common/NotationSpan';

export function SettingsPage() {
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const initializeEngine = useEngineStore((s) => s.initializeEngine);
  const refreshOfflineStatus = useEngineStore((s) => s.refreshOfflineStatus);
  const managerStatus = useEngineStore((s) => s.managerStatus);

  const msg = getMessages(settings.language);
  const s = msg.settings;
  const isAr = settings.language === 'ar';

  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [aiKeyInput, setAiKeyInput] = useState('');
  const [lichessTokenInput, setLichessTokenInput] = useState('');
  const [secretsMsg, setSecretsMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      loadSecret('aiKey', settings.aiRememberKeyInDb),
      loadSecret('lichessToken', settings.aiRememberKeyInDb),
    ]).then(([k, t]) => {
      if (cancelled) return;
      setAiKeyInput(k);
      setLichessTokenInput(t);
    });
    return () => {
      cancelled = true;
    };
  }, [settings.aiRememberKeyInDb]);

  const handleExportBackup = async () => {
    setBackupError(null);
    const envelope = await exportDatabaseBackup();
    const blob = new Blob([JSON.stringify(envelope, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chessmentor-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupMessage(
      isAr
        ? `تم تصدير النسخة الاحتياطية (${envelope.tables.games.length} مباراة).`
        : `Backup exported (${envelope.tables.games.length} matches).`,
    );
  };

  const handleImportBackup = async (file: File | undefined) => {
    if (!file) return;
    setBackupError(null);
    setBackupMessage(null);
    const text = await file.text();
    const res = await importDatabaseBackup(text);
    if (!res.ok) {
      setBackupError(res.error);
      return;
    }
    setBackupMessage(
      isAr
        ? `تمت الاستعادة: ${res.importedGames} مباراة جديدة، وتخطي ${res.skippedDuplicates} مكررة.`
        : `Restored ${res.importedGames} new matches (${res.skippedDuplicates} duplicates skipped).`,
    );
  };

  const handleEngineOptionChange = async (
    patch: Partial<{
      engineBuildPreference: EngineBuildPreference;
      threads: number;
      hashMb: number;
    }>,
  ) => {
    await updateSettings(patch);
    const next = useSettingsStore.getState().settings;
    await initializeEngine({
      preference: next.engineBuildPreference,
      threads: next.threads,
      hashMb: next.hashMb,
    });
    await refreshOfflineStatus(next.engineBuildPreference, false);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      <h1 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
        <Settings className="h-6 w-6 text-emerald-400" />
        {s.title}
      </h1>

      {/* General & Language */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4">
        <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
          <Globe className="h-4 w-4 text-emerald-400" />
          {s.general}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block text-xs text-slate-400">
            {s.language}
            <select
              data-testid="language-select"
              value={settings.language}
              onChange={(e) =>
                void updateSettings({ language: e.target.value as 'ar' | 'en' })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              <option value="ar">العربية (RTL)</option>
              <option value="en">English (LTR)</option>
            </select>
          </label>

          <label className="block text-xs text-slate-400">
            {s.theme}
            <select
              data-testid="theme-select"
              value={settings.theme}
              onChange={(e) =>
                void updateSettings({ theme: e.target.value as 'dark' | 'light' })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              <option value="dark">{s.dark}</option>
              <option value="light">{s.light}</option>
            </select>
          </label>

          <label className="block text-xs text-slate-400">
            {s.connectivity}
            <select
              data-testid="network-mode-select"
              value={settings.networkMode}
              onChange={(e) =>
                void updateSettings({ networkMode: e.target.value as NetworkMode })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              <option value="auto">{s.netAuto}</option>
              <option value="online">{s.netOnline}</option>
              <option value="offline">{s.netOffline}</option>
            </select>
          </label>
        </div>
      </section>

      {/* Engine Settings */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4">
        <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
          <Cpu className="h-4 w-4 text-emerald-400" />
          {s.engineSection}
        </h2>

        <div className="text-xs text-slate-400">
          {managerStatus.browserCaps.crossOriginIsolated &&
          managerStatus.browserCaps.sharedArrayBufferSupported
            ? msg.status.coiActive
            : msg.status.coiFallback}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block text-xs text-slate-400">
            {s.engineBuild}
            <select
              data-testid="engine-build-select"
              value={settings.engineBuildPreference}
              onChange={(e) =>
                void handleEngineOptionChange({
                  engineBuildPreference: e.target.value as EngineBuildPreference,
                })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              <option value="auto">{s.buildAuto}</option>
              <option value="full-mt">{s.buildFullMt}</option>
              <option value="full-st">{s.buildFullSt}</option>
              <option value="lite-st">{s.buildLiteSt}</option>
            </select>
          </label>

          <label className="block text-xs text-slate-400">
            {s.searchProfile}
            <select
              value={settings.deviceSearchProfile}
              onChange={(e) =>
                void updateSettings({
                  deviceSearchProfile: e.target.value as DeviceSearchProfile,
                })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              <option value="battery">{s.profileBattery}</option>
              <option value="balanced">{s.profileBalanced}</option>
              <option value="deep">{s.profileDeep}</option>
            </select>
          </label>

          <label className="block text-xs text-slate-400">
            {s.threads}
            <input
              type="number"
              min={0}
              max={16}
              value={settings.threads}
              onChange={(e) =>
                void handleEngineOptionChange({
                  threads: Math.max(0, Math.min(16, Number(e.target.value) || 0)),
                })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </label>

          <label className="block text-xs text-slate-400">
            {s.hashMb}
            <input
              type="number"
              min={0}
              max={512}
              step={16}
              value={settings.hashMb}
              onChange={(e) =>
                void handleEngineOptionChange({
                  hashMb: Math.max(0, Math.min(512, Number(e.target.value) || 0)),
                })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </label>
        </div>

        <label className="block text-xs text-slate-400">
          {s.l10Time}: <NotationSpan>{settings.l10SearchTimeMs} ms</NotationSpan>
          <input
            type="range"
            min={1000}
            max={10000}
            step={500}
            value={settings.l10SearchTimeMs}
            onChange={(e) =>
              void updateSettings({ l10SearchTimeMs: Number(e.target.value) })
            }
            className="mt-2 w-full accent-emerald-500"
          />
        </label>

        {settings.engineBuildPreference === 'lite-st' && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            {s.liteWarning}
          </div>
        )}
      </section>

      {/* Gameplay Preferences */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
          <Volume2 className="h-4 w-4 text-emerald-400" />
          {s.gameplaySection}
        </h2>
        <div className="flex flex-wrap gap-5">
          <label className="flex items-center gap-2 text-sm text-slate-200">
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => void updateSettings({ soundEnabled: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            {s.sound}
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-200">
            <input
              type="checkbox"
              checked={settings.hapticsEnabled}
              onChange={(e) => void updateSettings({ hapticsEnabled: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            {s.haptics}
          </label>
        </div>
        <label className="block max-w-xs text-xs text-slate-400">
          {s.animationSpeed}: <NotationSpan>{settings.animationMs} ms</NotationSpan>
          <input
            type="range"
            min={0}
            max={400}
            step={50}
            value={settings.animationMs}
            onChange={(e) =>
              void updateSettings({ animationMs: Number(e.target.value) })
            }
            className="mt-1.5 w-full accent-emerald-500"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <label className="block text-xs text-slate-400">
            {isAr ? 'مظهر الرقعة' : 'Board Theme'}
            <select
              data-testid="board-theme-select"
              value={settings.boardTheme}
              onChange={(e) =>
                void updateSettings({
                  boardTheme: e.target.value as 'brown' | 'slate' | 'emerald' | 'walnut',
                })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              <option value="brown">{isAr ? 'كلاسيكي بني' : 'Classic Brown'}</option>
              <option value="slate">{isAr ? 'أردوازي داكن' : 'Cool Slate'}</option>
              <option value="emerald">{isAr ? 'زمردي (أخضر البطولات)' : 'Tournament Emerald'}</option>
              <option value="walnut">{isAr ? 'خشب الجوز الدافئ' : 'Warm Walnut'}</option>
            </select>
          </label>

          <label className="flex items-center gap-2 text-sm text-slate-200 self-end pb-2 cursor-pointer">
            <input
              type="checkbox"
              data-testid="wakelock-toggle"
              checked={settings.wakeLockEnabled}
              onChange={(e) => void updateSettings({ wakeLockEnabled: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            {isAr ? 'منع إطفاء الشاشة أثناء المباراة (Wake Lock)' : 'Keep Screen Awake During Match (Wake Lock)'}
          </label>
        </div>
      </section>

      {/* Offline Preparation & Verification */}
      <EngineCacheManager />

      {/* Optional Online Services & AI Coach (Never Mandatory) */}
      <section
        data-testid="online-ai-settings-section"
        className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4"
      >
        <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
          <Cloud className="h-4 w-4 text-sky-400" />
          {isAr
            ? 'الخدمات السحابية الاختيارية والذكاء الاصطناعي (اختياري تماماً)'
            : 'Optional Online Services & AI Coach (100% Optional)'}
        </h2>

        <p className="text-xs text-slate-400">
          {isAr
            ? 'لا يُرسل أي شيء عبر الإنترنت إلا عند تفعيل هذه الميزات: يُرسل FEN فقط لخدمات Lichess، وتُرسل حقائق الشطرنج المهيكلة فقط لمزود الذكاء الاصطناعي.'
            : 'Nothing is transmitted unless enabled: Lichess queries send only the position FEN; AI coaching sends only structured FEN + candidate engine facts.'}
        </p>

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.lichessEnabled}
              onChange={(e) => void updateSettings({ lichessEnabled: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            {isAr
              ? 'تفعيل Lichess Cloud Eval و Tablebase (عام بدون مفتاح)'
              : 'Enable Lichess Cloud Eval & 7-piece Tablebase (public, no token)'}
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.lichessExplorerEnabled}
              onChange={(e) => void updateSettings({ lichessExplorerEnabled: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            {isAr
              ? 'تفعيل Lichess Opening Explorer (يتطلب رمز Lichess شخصي لقاعدة Lichess)'
              : 'Enable Lichess Opening Explorer (personal token required for /lichess DB)'}
          </label>
        </div>

        {settings.lichessExplorerEnabled && (
          <label className="block text-xs text-slate-400">
            {isAr ? 'رمز Lichess الشخصي (اختياري — لمستكشف الافتتاحيات فقط)' : 'Optional Lichess Personal Token (Explorer only)'}
            <input
              type="password"
              dir="ltr"
              value={lichessTokenInput}
              onChange={(e) => {
                setLichessTokenInput(e.target.value);
                void saveSecret('lichessToken', e.target.value, settings.aiRememberKeyInDb);
              }}
              placeholder="lip_..."
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono-ltr text-xs text-slate-100"
            />
          </label>
        )}

        <div className="border-t border-slate-800 pt-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block text-xs text-slate-400">
            {isAr ? 'مزود شرح الذكاء الاصطناعي الاختياري' : 'Optional AI Explainer Provider'}
            <select
              data-testid="ai-provider-select"
              value={settings.aiProvider}
              onChange={(e) =>
                void updateSettings({ aiProvider: e.target.value as 'none' | 'gemini' | 'claude' })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              <option value="none">{isAr ? 'معطّل (المفسّر المحلي فقط)' : 'Disabled (Offline Explainer Only)'}</option>
              <option value="gemini">Google Gemini</option>
              <option value="claude">Anthropic Claude</option>
            </select>
          </label>

          {settings.aiProvider !== 'none' && (
            <label className="block text-xs text-slate-400">
              {isAr ? 'طريقة الاتصال' : 'Connection Architecture'}
              <select
                data-testid="ai-mode-select"
                value={settings.aiConnectionMode}
                onChange={(e) =>
                  void updateSettings({ aiConnectionMode: e.target.value as 'proxy' | 'direct' })
                }
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
              >
                <option value="proxy">
                  {isAr ? 'خادم وسيط شخصي (Proxy — موصى به أمنياً)' : 'Personal Proxy URL (Recommended)'}
                </option>
                <option value="direct">
                  {isAr ? 'اتصال مباشر من المتصفح (استخدام شخصي فقط)' : 'Direct Browser Call (Personal Use Only)'}
                </option>
              </select>
            </label>
          )}
        </div>

        {settings.aiProvider !== 'none' && settings.aiConnectionMode === 'proxy' && (
          <label className="block text-xs text-slate-400">
            {isAr
              ? 'رابط الخادم الوسيط الشخصي (تبقى مفاتيح API آمنة على الخادم — راجع docs/proxy-example/worker.js)'
              : 'Personal Proxy Endpoint URL (keeps API secrets server-side — see docs/proxy-example/worker.js)'}
            <input
              type="url"
              dir="ltr"
              value={settings.aiProxyUrl}
              onChange={(e) => void updateSettings({ aiProxyUrl: e.target.value })}
              placeholder="https://your-chessmentor-proxy.workers.dev"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono-ltr text-xs text-slate-100"
            />
          </label>
        )}

        {settings.aiProvider !== 'none' && settings.aiConnectionMode === 'direct' && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-3 text-xs">
            <div className="flex items-start gap-2 text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
              <span>
                {isAr
                  ? 'تحذير أمني: تخزين المتصفح (IndexedDB) ليس خزنة أسرار آمنة؛ أي شخص لديه وصول لأدوات المطور أو الجهاز يمكنه قراءة المفتاح. يُوصى بالخادم الوسيط أعلاه.'
                  : 'Security Warning: Browser storage (IndexedDB) is NOT a secure secret vault; DevTools, extensions, or local device access can inspect keys. A server-side proxy is recommended.'}
              </span>
            </div>

            <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.aiDirectBrowserAck}
                onChange={(e) => void updateSettings({ aiDirectBrowserAck: e.target.checked })}
                className="h-4 w-4 accent-amber-500"
              />
              {isAr
                ? 'أقرّ بمخاطر تعرض المفتاح وأستخدم هذا الوضع الشخصي على مسؤوليتي'
                : 'I acknowledge key-exposure risks for personal direct-browser use'}
            </label>

            {settings.aiDirectBrowserAck && (
              <>
                <label className="block text-slate-300">
                  {isAr ? 'مفتاح API الشخصي' : 'Personal API Key'}
                  <input
                    type="password"
                    dir="ltr"
                    value={aiKeyInput}
                    onChange={(e) => {
                      setAiKeyInput(e.target.value);
                      void saveSecret('aiKey', e.target.value, settings.aiRememberKeyInDb);
                    }}
                    placeholder={settings.aiProvider === 'gemini' ? 'AIza...' : 'sk-ant-...'}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono-ltr text-xs text-slate-100"
                  />
                </label>

                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.aiRememberKeyInDb}
                    onChange={(e) => {
                      const remember = e.target.checked;
                      void updateSettings({ aiRememberKeyInDb: remember }).then(() =>
                        saveSecret('aiKey', aiKeyInput, remember),
                      );
                    }}
                    className="h-4 w-4 accent-amber-500"
                  />
                  {isAr
                    ? 'حفظ المفتاح في IndexedDB (الافتراضي: ذاكرة الجلسة فقط دون حفظ)'
                    : 'Persist key in IndexedDB (default: session memory only)'}
                </label>
              </>
            )}
          </div>
        )}

        {(aiKeyInput || lichessTokenInput) && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() =>
                void clearAllStoredSecrets().then(() => {
                  setAiKeyInput('');
                  setLichessTokenInput('');
                  setSecretsMsg(isAr ? 'تم مسح جميع المفاتيح من الذاكرة والتخزين.' : 'Cleared all keys.');
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {isAr ? 'مسح المفاتيح المخزنة' : 'Clear Stored Keys'}
            </button>
            {secretsMsg && <span className="text-xs text-emerald-300">{secretsMsg}</span>}
          </div>
        )}
      </section>

      {/* Local Backup & Restore */}
      <section
        data-testid="backup-restore-section"
        className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
      >
        <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
          <DatabaseBackup className="h-4 w-4 text-emerald-400" />
          {isAr ? 'النسخ الاحتياطي والاستعادة (JSON)' : 'Personal Data Backup & Restore (JSON)'}
        </h2>
        <p className="text-xs text-slate-400">
          {isAr
            ? 'صدّر جميع مبارياتك وملاحظاتك وإعداداتك في ملف JSON محلي، واستعدها مع كشف التكرارات والتحقق من سلامة الملف.'
            : 'Export all games, notes, mistakes, and settings into a versioned JSON backup with duplicate detection on restore.'}
        </p>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="export-backup-btn"
            onClick={() => void handleExportBackup()}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            <Download className="h-4 w-4" />
            {isAr ? 'تصدير نسخة احتياطية' : 'Export JSON Backup'}
          </button>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700">
            <Upload className="h-4 w-4" />
            {isAr ? 'استيراد نسخة احتياطية' : 'Restore JSON Backup'}
            <input
              type="file"
              accept=".json,application/json"
              data-testid="import-backup-input"
              className="hidden"
              onChange={(e) => void handleImportBackup(e.target.files?.[0])}
            />
          </label>
        </div>

        {backupMessage && (
          <div data-testid="backup-status-msg" className="text-xs text-emerald-300">
            {backupMessage}
          </div>
        )}
        {backupError && (
          <div data-testid="backup-error-msg" className="text-xs text-rose-300">
            {backupError}
          </div>
        )}
      </section>

      {/* Licenses */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
        <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
          <Scale className="h-4 w-4 text-emerald-400" />
          {s.licensesSection}
        </h2>
        <p className="text-xs text-slate-300 leading-relaxed">{s.licenseSummary}</p>
        <div className="text-[11px] text-slate-400 font-mono-ltr" dir="ltr">
          stockfish@19.0.1 (GPL-3.0) • @lichess-org/chessground@10.5.0 (GPL-3.0-or-later) •
          chess.js@1.4.0 (BSD-2-Clause) • dexie@4.4.7 (Apache-2.0)
        </div>
      </section>
    </div>
  );
}
