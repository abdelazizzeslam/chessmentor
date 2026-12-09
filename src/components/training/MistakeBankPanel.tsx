import { useEffect, useState } from 'react';
import { CheckCircle2, Heart, RotateCcw, Trash2, XCircle } from 'lucide-react';
import { Chess, type Square } from 'chess.js';
import { getLegalDests, playUciMove } from '../../chess/gameService';
import { useSettingsStore } from '../../stores/settingsStore';
import {
  deleteMistake,
  listPrioritizedMistakes,
  recordMistakeAttempt,
  toggleMistakeFavorite,
  type PrioritizedMistake,
} from '../../training/mistakeBankService';
import { ChessgroundBoard } from '../board/ChessgroundBoard';
import { NotationSpan } from '../common/NotationSpan';

export function MistakeBankPanel() {
  const lang = useSettingsStore((s) => s.settings.language);
  const isAr = lang === 'ar';

  const [items, setItems] = useState<PrioritizedMistake[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [boardFen, setBoardFen] = useState<string>('');
  const [status, setStatus] = useState<'idle' | 'solved' | 'wrong'>('idle');

  const refresh = async (cat = categoryFilter, favOnly = favoritesOnly) => {
    const list = await listPrioritizedMistakes({ category: cat, favoritesOnly: favOnly });
    setItems(list);
    const active = list.find((i) => i.mistake.id === selectedId) ?? list[0];
    if (active?.mistake.id !== undefined) {
      setSelectedId(active.mistake.id);
      setBoardFen(active.mistake.fen);
      setStatus('idle');
    } else {
      setSelectedId(null);
      setBoardFen('');
    }
  };

  useEffect(() => {
    let cancelled = false;
    void listPrioritizedMistakes({ category: categoryFilter, favoritesOnly }).then((list) => {
      if (cancelled) return;
      setItems(list);
      const first = list[0];
      if (first?.mistake.id !== undefined) {
        setSelectedId(first.mistake.id);
        setBoardFen(first.mistake.fen);
        setStatus('idle');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [categoryFilter, favoritesOnly]);

  const activeItem = items.find((i) => i.mistake.id === selectedId) ?? null;

  const handleMove = async (from: Square, to: Square) => {
    if (!activeItem?.mistake.id) return;
    const m = activeItem.mistake;
    const chess = new Chess(m.fen);
    const promo = m.bestMove.length === 5 ? (m.bestMove[4] as 'q' | 'r' | 'b' | 'n') : undefined;
    const moved = (() => {
      try {
        return chess.move(promo ? { from, to, promotion: promo } : { from, to });
      } catch {
        return null;
      }
    })();
    if (!moved) return;

    if (moved.lan === m.bestMove) {
      setBoardFen(chess.fen());
      setStatus('solved');
      await recordMistakeAttempt(m.id!, true);
      const refreshed = await listPrioritizedMistakes({ category: categoryFilter, favoritesOnly });
      setItems(refreshed);
    } else {
      setStatus('wrong');
      await recordMistakeAttempt(m.id!, false);
    }
  };

  if (items.length === 0) {
    return (
      <div
        data-testid="mistake-bank-empty"
        className="rounded-xl border border-slate-800 bg-slate-900/70 p-8 text-center text-sm text-slate-400"
      >
        {isAr
          ? 'بنك أخطائك فارغ حالياً. العب مباراة ثم حلّلها من تبويب «المراجعة» لإضافة أخطائك تلقائياً للتكرار المتباعد.'
          : 'Your Mistake Bank is currently empty. Analyze a finished match in Review to convert mistakes into spaced-repetition puzzles.'}
      </div>
    );
  }

  const currentChess = activeItem ? new Chess(boardFen || activeItem.mistake.fen) : null;
  const moverColor = currentChess ? currentChess.turn() : 'w';

  return (
    <div data-testid="mistake-bank-panel" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
          >
            <option value="all">{isAr ? 'كل نقاط الضعف' : 'All Categories'}</option>
            <option value="hanging-piece">{isAr ? 'قطع معلقة' : 'Hanging pieces'}</option>
            <option value="missed-fork">{isAr ? 'شوكات فائتة' : 'Missed forks'}</option>
            <option value="missed-pin">{isAr ? 'تثبيتات فائتة' : 'Missed pins'}</option>
            <option value="king-safety">{isAr ? 'أمان الملك' : 'King safety'}</option>
            <option value="opening-mistake">{isAr ? 'أخطاء افتتاحية' : 'Opening mistakes'}</option>
            <option value="endgame-decision">{isAr ? 'قرارات نهايات' : 'Endgame decisions'}</option>
            <option value="tactical-oversight">{isAr ? 'سهو تكتيكي' : 'Tactical oversights'}</option>
          </select>

          <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={favoritesOnly}
              onChange={(e) => setFavoritesOnly(e.target.checked)}
              className="h-3.5 w-3.5 accent-emerald-500"
            />
            {isAr ? 'المفضلة فقط' : 'Favorites only'}
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-5 items-start">
        <div className="space-y-2 max-h-[520px] overflow-y-auto">
          {items.map(({ mistake, categoryCount, isDue }) => (
            <div
              key={mistake.id}
              data-testid={`mistake-item-${mistake.id}`}
              onClick={() => {
                if (mistake.id !== undefined) {
                  setSelectedId(mistake.id);
                  setBoardFen(mistake.fen);
                  setStatus('idle');
                }
              }}
              className={`cursor-pointer rounded-xl border p-3 text-xs transition-all ${
                selectedId === mistake.id
                  ? 'border-emerald-500 bg-emerald-500/10'
                  : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-100">
                  <NotationSpan>{mistake.playedMove}</NotationSpan> ({mistake.category})
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    isDue ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {isDue ? (isAr ? 'مستحق' : 'Due') : `x${categoryCount}`}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                <span>−{mistake.expectedScoreLoss.toFixed(1)}%</span>
                <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                  {mistake.id !== undefined && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void toggleMistakeFavorite(mistake.id!).then(() => refresh())
                        }
                        className={`p-1 ${mistake.isFavorite ? 'text-rose-400' : 'text-slate-500'}`}
                      >
                        <Heart className="h-3.5 w-3.5" fill={mistake.isFavorite ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteMistake(mistake.id!).then(() => refresh())}
                        className="p-1 text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {activeItem && currentChess && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                {isAr ? 'أوجد النقلة الأفضل بدلاً من' : 'Find the better move instead of'}{' '}
                <NotationSpan className="font-bold text-rose-300">
                  {activeItem.mistake.playedMove}
                </NotationSpan>
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBoardFen(activeItem.mistake.fen);
                    setStatus('idle');
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200"
                >
                  <RotateCcw className="h-3 w-3" />
                  {isAr ? 'إعادة' : 'Repeat'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const c = new Chess(activeItem.mistake.fen);
                    playUciMove(c, activeItem.mistake.bestMove);
                    setBoardFen(c.fen());
                    setStatus('solved');
                  }}
                  className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200"
                >
                  {isAr ? 'الحل' : 'Solution'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,400px)_1fr] gap-4 items-start">
              <ChessgroundBoard
                fen={boardFen || activeItem.mistake.fen}
                orientation={new Chess(activeItem.mistake.fen).turn() === 'w' ? 'white' : 'black'}
                turnColor={moverColor}
                playerColor={moverColor}
                legalDests={status === 'solved' ? new Map() : getLegalDests(currentChess)}
                interactive={status !== 'solved'}
                onMove={(f, t) => void handleMove(f, t)}
              />

              <div className="space-y-3 text-xs">
                {status === 'solved' && (
                  <div
                    data-testid="mistake-solved-banner"
                    className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 p-3 text-emerald-200 flex items-start gap-2"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
                    <div>
                      <div className="font-bold">{isAr ? 'ممتاز! تم تحديث جدول التكرار المتباعد.' : 'Great! Spaced repetition schedule updated.'}</div>
                      <div className="mt-1">
                        {isAr ? activeItem.mistake.explanationAr : activeItem.mistake.explanationEn}
                      </div>
                    </div>
                  </div>
                )}
                {status === 'wrong' && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 p-3 text-rose-200 flex items-center gap-2">
                    <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                    <span>{isAr ? 'حاول مرة أخرى.' : 'Not quite — try again.'}</span>
                  </div>
                )}
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-slate-400">
                  {isAr
                    ? `التكرارات المتقنة: ${activeItem.mistake.solvedCount} • الفاصل الحالي: ${activeItem.mistake.intervalDays} يوم`
                    : `Solved count: ${activeItem.mistake.solvedCount} • Interval: ${activeItem.mistake.intervalDays} day(s)`}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
