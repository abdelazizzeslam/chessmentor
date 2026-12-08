import { AlertTriangle, Check, Undo2 } from 'lucide-react';
import type { BlunderGuardWarning } from '../../coaching/blunderGuard';
import type { LanguageCode } from '../../db/schema';
import { NotationSpan } from '../common/NotationSpan';

interface BlunderGuardModalProps {
  warning: BlunderGuardWarning;
  lang: LanguageCode;
  onRevise: () => void;
  onPlayAnyway: () => void;
}

export function BlunderGuardModal({
  warning,
  lang,
  onRevise,
  onPlayAnyway,
}: BlunderGuardModalProps) {
  const isAr = lang === 'ar';

  return (
    <div
      data-testid="blunder-guard-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-slate-900 p-5 shadow-2xl space-y-4">
        <div className="flex items-center gap-2.5 text-rose-400">
          <AlertTriangle className="h-6 w-6 shrink-0" />
          <h3 className="text-lg font-bold">
            {isAr ? 'حارس الأخطاء الفادحة (Blunder Guard)' : 'Blunder Guard Warning'}
          </h3>
        </div>

        <p className="text-sm text-slate-200">
          {isAr
            ? `النقلة `
            : `Playing `}
          <NotationSpan className="font-bold text-rose-300">{warning.playedSan}</NotationSpan>
          {isAr
            ? ` قد تفقدك نحو ${warning.expectedScoreLoss.toFixed(1)}% من النتيجة المتوقعة.`
            : ` may lose ~${warning.expectedScoreLoss.toFixed(1)}% expected score.`}
        </p>

        {warning.explanation && (
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs space-y-1.5 text-slate-300">
            <div>{warning.explanation.opponentThreat}</div>
            <div>
              <span className="font-semibold text-emerald-400">
                {isAr ? 'الأفضل: ' : 'Better: '}
              </span>
              <NotationSpan className="font-bold text-emerald-300">
                {warning.explanation.betterMoveSan}
              </NotationSpan>
              {' — '}
              {warning.explanation.whyBetterWorks}
            </div>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            data-testid="blunder-revise-btn"
            onClick={onRevise}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
          >
            <Undo2 className="h-4 w-4" />
            {isAr ? 'تعديل النقلة' : 'Revise Move'}
          </button>
          <button
            type="button"
            data-testid="blunder-play-anyway-btn"
            onClick={onPlayAnyway}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-700"
          >
            <Check className="h-4 w-4" />
            {isAr ? 'العبها على أي حال' : 'Play Anyway'}
          </button>
        </div>
      </div>
    </div>
  );
}
