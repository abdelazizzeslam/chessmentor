import { Clock } from 'lucide-react';

interface ChessClockProps {
  remainingMs: number;
  active: boolean;
  isUnlimited: boolean;
  label: string;
  isTop?: boolean;
}

function formatClockMs(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSeconds = Math.ceil(clamped / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (clamped < 10_000 && clamped > 0) {
    const tenths = Math.floor((clamped % 1000) / 100);
    return `${String(mins).padStart(2, '0')}:${String(secs - (tenths > 0 ? 1 : 0)).padStart(2, '0')}.${tenths}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ChessClock({ remainingMs, active, isUnlimited, label }: ChessClockProps) {
  const lowTime = !isUnlimited && remainingMs > 0 && remainingMs < 20_000;

  return (
    <div
      className={`flex items-center justify-between rounded-lg border px-3 py-2 transition-colors ${
        active
          ? lowTime
            ? 'border-rose-500/60 bg-rose-950/50 text-rose-200'
            : 'border-emerald-500/50 bg-emerald-950/30 text-slate-100'
          : 'border-slate-800 bg-slate-900/70 text-slate-400'
      }`}
    >
      <span className="text-sm font-semibold truncate">{label}</span>
      <span
        dir="ltr"
        className={`font-mono-ltr inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-base font-bold ${
          active ? 'bg-slate-950/70' : 'bg-slate-950/40'
        }`}
      >
        <Clock className="h-3.5 w-3.5 opacity-75" />
        {isUnlimited ? '∞' : formatClockMs(remainingMs)}
      </span>
    </div>
  );
}
