import { Microscope } from 'lucide-react';
import { getMessages } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';

export function AnalysisPage() {
  const lang = useSettingsStore((s) => s.settings.language);
  const msg = getMessages(lang);

  return (
    <div className="mx-auto max-w-3xl space-y-4 py-4">
      <h1 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
        <Microscope className="h-6 w-6 text-emerald-400" />
        {msg.analysis.title}
      </h1>
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 text-sm text-slate-300 leading-relaxed">
        {msg.analysis.m3Notice}
      </div>
    </div>
  );
}
