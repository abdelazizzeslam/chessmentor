import type { PieceSymbol } from 'chess.js';

interface CapturedPiecesProps {
  captured: PieceSymbol[];
  capturedColor: 'w' | 'b';
  advantage: number; // positive if this side is ahead
}

const PIECE_UNICODE: Record<'w' | 'b', Record<Exclude<PieceSymbol, 'k'>, string>> = {
  w: { q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};

export function CapturedPieces({ captured, capturedColor, advantage }: CapturedPiecesProps) {
  return (
    <div className="flex min-h-[24px] items-center gap-1.5 text-sm text-slate-300">
      <div className="flex flex-wrap items-center leading-none">
        {captured.map((p, idx) =>
          p === 'k' ? null : (
            <span key={`${p}-${idx}`} className="text-base opacity-90">
              {PIECE_UNICODE[capturedColor][p]}
            </span>
          ),
        )}
      </div>
      {advantage > 0 && (
        <span dir="ltr" className="font-mono-ltr rounded bg-slate-800 px-1.5 py-0.5 text-xs text-emerald-400">
          +{advantage}
        </span>
      )}
    </div>
  );
}
