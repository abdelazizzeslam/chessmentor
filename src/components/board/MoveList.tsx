import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from 'lucide-react';
import { NotationSpan } from '../common/NotationSpan';

interface MoveListProps {
  movesSan: string[];
  viewingPly: number;
  onSelectPly: (ply: number) => void;
}

export function MoveList({ movesSan, viewingPly, onSelectPly }: MoveListProps) {
  const rows: Array<{ moveNumber: number; white?: string; black?: string; wPly: number; bPly: number }> = [];

  for (let i = 0; i < movesSan.length; i += 2) {
    rows.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: movesSan[i],
      black: movesSan[i + 1],
      wPly: i + 1,
      bPly: i + 2,
    });
  }

  return (
    <div className="flex flex-col rounded-xl border border-slate-800 bg-slate-900/70">
      <div className="max-h-56 min-h-[140px] overflow-y-auto p-2 space-y-1">
        {rows.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">—</div>
        ) : (
          rows.map((r) => (
            <div
              key={r.moveNumber}
              dir="ltr"
              className="grid grid-cols-[2.2rem_1fr_1fr] items-center gap-1 text-sm"
            >
              <span className="font-mono-ltr text-xs text-slate-500 text-center">
                {r.moveNumber}.
              </span>
              <button
                type="button"
                onClick={() => onSelectPly(r.wPly)}
                className={`rounded px-2 py-1 text-left transition-colors ${
                  viewingPly === r.wPly
                    ? 'bg-emerald-600/30 text-emerald-300 font-semibold'
                    : 'hover:bg-slate-800 text-slate-200'
                }`}
              >
                <NotationSpan>{r.white}</NotationSpan>
              </button>
              {r.black ? (
                <button
                  type="button"
                  onClick={() => onSelectPly(r.bPly)}
                  className={`rounded px-2 py-1 text-left transition-colors ${
                    viewingPly === r.bPly
                      ? 'bg-emerald-600/30 text-emerald-300 font-semibold'
                      : 'hover:bg-slate-800 text-slate-200'
                  }`}
                >
                  <NotationSpan>{r.black}</NotationSpan>
                </button>
              ) : (
                <span />
              )}
            </div>
          ))
        )}
      </div>

      <div
        dir="ltr"
        className="flex items-center justify-center gap-1 border-t border-slate-800 p-1.5"
      >
        <button
          type="button"
          aria-label="First move"
          onClick={() => onSelectPly(0)}
          disabled={viewingPly === 0}
          className="rounded-lg p-2 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
        >
          <ChevronFirst className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Previous move"
          onClick={() => onSelectPly(viewingPly - 1)}
          disabled={viewingPly === 0}
          className="rounded-lg p-2 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Next move"
          onClick={() => onSelectPly(viewingPly + 1)}
          disabled={viewingPly >= movesSan.length}
          className="rounded-lg p-2 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Last move"
          onClick={() => onSelectPly(movesSan.length)}
          disabled={viewingPly >= movesSan.length}
          className="rounded-lg p-2 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
        >
          <ChevronLast className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
