import { CheckCircle2, CloudOff, Cpu, Loader2, ShieldAlert, Wifi } from 'lucide-react';
import { getMessages } from '../../i18n';
import { useEngineStore } from '../../stores/engineStore';
import { useSettingsStore } from '../../stores/settingsStore';

export function OfflineStatusBadge() {
  const lang = useSettingsStore((s) => s.settings.language);
  const networkMode = useSettingsStore((s) => s.settings.networkMode);
  const managerStatus = useEngineStore((s) => s.managerStatus);
  const offlineReport = useEngineStore((s) => s.offlineReport);
  const isPreparingOffline = useEngineStore((s) => s.isPreparingOffline);
  const downloadProgress = useEngineStore((s) => s.downloadProgress);
  const isOnlineNavigator = useEngineStore((s) => s.isOnlineNavigator);
  const msg = getMessages(lang);

  const effectivelyOnline = networkMode !== 'offline' && isOnlineNavigator;

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span
        data-testid="connectivity-badge"
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
          effectivelyOnline
            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
            : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
        }`}
      >
        {effectivelyOnline ? <Wifi className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
        <span>
          {networkMode === 'offline'
            ? msg.status.manualOffline
            : effectivelyOnline
              ? msg.status.online
              : msg.status.offline}
        </span>
      </span>

      <span
        data-testid="engine-status-badge"
        title={managerStatus.errorMessage}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
          managerStatus.state === 'error'
            ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
            : managerStatus.state === 'searching'
              ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
              : 'border-slate-700 bg-slate-800/80 text-slate-200'
        }`}
      >
        {managerStatus.state === 'initializing' || managerStatus.state === 'searching' ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Cpu className="h-3.5 w-3.5 text-emerald-400" />
        )}
        <span>
          {managerStatus.state === 'initializing'
            ? msg.status.engineInitializing
            : managerStatus.state === 'searching'
              ? msg.status.engineThinking
              : managerStatus.state === 'error'
                ? msg.status.engineError
                : managerStatus.activeBuild === 'full-mt'
                  ? msg.status.mtBuild
                  : managerStatus.activeBuild === 'lite-st'
                    ? msg.status.liteBuild
                    : msg.status.stBuild}
        </span>
      </span>

      <span
        data-testid="offline-readiness-badge"
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
          offlineReport?.ready
            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
            : isPreparingOffline
              ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
        }`}
      >
        {offlineReport?.ready ? (
          <CheckCircle2 className="h-3.5 w-3.5" />
        ) : isPreparingOffline ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <ShieldAlert className="h-3.5 w-3.5" />
        )}
        <span>
          {offlineReport?.ready
            ? msg.status.offlineReady
            : isPreparingOffline
              ? `${lang === 'ar' ? 'جارٍ التجهيز أوفلاين' : 'Preparing Offline'} ${downloadProgress?.percent ?? 0}%`
              : msg.status.offlineIncomplete}
        </span>
      </span>
    </div>
  );
}
