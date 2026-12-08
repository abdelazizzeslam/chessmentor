import { AlertTriangle, CheckCircle2, Download, HardDrive, RefreshCw, Trash2 } from 'lucide-react';
import { getMessages } from '../../i18n';
import { useEngineStore } from '../../stores/engineStore';
import { useSettingsStore } from '../../stores/settingsStore';

function formatMiB(bytes: number | null): string {
  if (bytes === null) return '—';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export function EngineCacheManager() {
  const settings = useSettingsStore((s) => s.settings);
  const offlineReport = useEngineStore((s) => s.offlineReport);
  const downloadProgress = useEngineStore((s) => s.downloadProgress);
  const isPreparingOffline = useEngineStore((s) => s.isPreparingOffline);
  const prepareError = useEngineStore((s) => s.prepareError);
  const prepareOfflineAssets = useEngineStore((s) => s.prepareOfflineAssets);
  const refreshOfflineStatus = useEngineStore((s) => s.refreshOfflineStatus);
  const clearOfflineEngineCache = useEngineStore((s) => s.clearOfflineEngineCache);

  const msg = getMessages(settings.language);
  const s = msg.settings;

  return (
    <div
      data-testid="offline-cache-manager"
      className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-emerald-400" />
            {s.offlineSection}
          </h3>
          <p className="mt-1 text-xs text-slate-400">{s.offlineDesc}</p>
        </div>
        <span
          data-testid="offline-status-pill"
          className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
            offlineReport?.ready
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'bg-amber-500/20 text-amber-300'
          }`}
        >
          {offlineReport?.ready ? msg.status.offlineReady : msg.status.offlineIncomplete}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-slate-400">{s.appShellStatus}</div>
          <div className="mt-1 font-semibold flex items-center gap-1.5">
            {offlineReport?.appShellCached ? (
              <span className="text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" /> {s.cached}
              </span>
            ) : (
              <span className="text-amber-400 flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5" /> {s.notCached}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-slate-400">{s.engineCacheStatus}</div>
          <div className="mt-1 font-semibold flex items-center gap-1.5">
            {offlineReport?.engineCached ? (
              <span className="text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {s.cached} ({formatMiB(offlineReport.verifiedBytes)})
              </span>
            ) : (
              <span className="text-amber-400 flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5" /> {s.notCached}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-slate-400">{s.persistenceStatus}</div>
          <div className="mt-1 font-semibold text-slate-200">
            {offlineReport?.persisted ? s.persistedYes : s.persistedNo}
          </div>
          {offlineReport?.quota.availableBytes !== null && offlineReport && (
            <div className="mt-0.5 text-[11px] text-slate-400">
              {s.storageQuotaLabel} {formatMiB(offlineReport.quota.availableBytes)}
            </div>
          )}
        </div>
      </div>

      {offlineReport && (offlineReport.missingFiles.length > 0 || offlineReport.corruptedFiles.length > 0) && (
        <div
          data-testid="offline-missing-files"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200"
        >
          <span className="font-semibold">{s.missingFilesLabel} </span>
          <span dir="ltr" className="font-mono-ltr">
            {[...offlineReport.missingFiles, ...offlineReport.corruptedFiles].join(', ')}
          </span>
        </div>
      )}

      {isPreparingOffline && downloadProgress && (
        <div data-testid="offline-progress" className="space-y-1.5">
          <div className="flex justify-between text-xs text-slate-300">
            <span dir="ltr" className="font-mono-ltr">
              {downloadProgress.fileName} ({downloadProgress.phase})
            </span>
            <span dir="ltr" className="font-mono-ltr">
              {formatMiB(downloadProgress.loadedBytes)} / {formatMiB(downloadProgress.totalBytes)} (
              {downloadProgress.percent}%)
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-emerald-500 transition-all duration-150"
              style={{ width: `${downloadProgress.percent}%` }}
            />
          </div>
        </div>
      )}

      {prepareError && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {prepareError}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="prepare-offline-btn"
          disabled={isPreparingOffline}
          onClick={() => void prepareOfflineAssets(settings.engineBuildPreference)}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          {s.prepareBtn}
        </button>

        <button
          type="button"
          data-testid="verify-offline-btn"
          disabled={isPreparingOffline}
          onClick={() => void refreshOfflineStatus(settings.engineBuildPreference, true)}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw className="h-4 w-4" />
          {s.verifyBtn}
        </button>

        <button
          type="button"
          data-testid="clear-offline-cache-btn"
          disabled={isPreparingOffline}
          onClick={() => void clearOfflineEngineCache(settings.engineBuildPreference)}
          className="inline-flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
        >
          <Trash2 className="h-4 w-4" />
          {s.clearCacheBtn}
        </button>
      </div>
    </div>
  );
}
