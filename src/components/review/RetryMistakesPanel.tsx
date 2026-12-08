import { useState } from 'react';
import { CheckCircle2, Lightbulb, RotateCcw, XCircle } from 'lucide-react';
import { Chess, type Square } from 'chess.js';
import { getLegalDests, playUciMove } from '../../chess/gameService';
import { db, type LanguageCode } from '../../db/schema';
import type { CriticalMomentItem } from '../../review/postGameAnalyzer';
import { ChessgroundBoard } from '../board/ChessgroundBoard';
import { NotationSpan } from '../common/NotationSpan';

interface RetryMistakesPanelProps {
  moments: CriticalMomentItem[];
  lang: LanguageCode;
  onClose: () => void;
}

export function RetryMistakesPanel({ moments, lang, onClose }: RetryMistakesPanelProps) {
  const isAr = lang === 'ar';
  const [index, setIndex] = useState(0);
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2>(0);
  const [status, setStatus] = useState<'idle' | 'solved' | 'wrong'>('idle');
  const [solvedCount, setSolvedCount] = useState(0);
  const [boardFen, setBoardFen] = useState<string>(() => moments[0]?.fenBefore ?? '');

  const current = moments[index];
  if (!current) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 text-center text-sm text-slate-300">
        {isAr ? 'لا توجد أخطاء مسجلة لإعادة المحاولة.' : 'No mistakes recorded to retry.'}
      </div>
    );
  }

  const chess = new Chess(boardFen || current.fenBefore);
  const legalDests = status === 'solved' ? new Map() : getLegalDests(chess);

  const handleUserMove = async (from: Square, to: Square) => {
    const attemptChess = new Chess(current.fenBefore);
    const moved = (() => {
      try {
        const promo = current.bestUci.length === 5 ? (current.bestUci[4] as 'q' | 'r' | 'b' | 'n') : undefined;
        return attemptChess.move(promo ? { from, to, promotion: promo } : { from, to });
      } catch {
        return null;
      }
    })();

    if (!moved) return;

    if (moved.lan === current.bestUci || moved.san === current.bestSan) {
      setBoardFen(attemptChess.fen());
      setStatus('solved');
      const nextSolved = solvedCount + 1;
      setSolvedCount(nextSolved);
      await db.trainingSessions.add({
        type: 'mistakes',
        startedAt: Date.now(),
        completedAt: Date.now(),
        score: 1,
        total: 1,
      });
    } else {
      setStatus('wrong');
    }
  };

  const handleNext = () => {
    const nextIdx = (index + 1) % moments.length;
    const nextMoment = moments[nextIdx];
    setIndex(nextIdx);
    setHintLevel(0);
    setStatus('idle');
    setBoardFen(nextMoment?.fenBefore ?? '');
  };

  const handleShowSolution = () => {
    const solChess = new Chess(current.fenBefore);
    playUciMove(solChess, current.bestUci);
    setBoardFen(solChess.fen());
    setStatus('solved');
  };

  return (
    <div
      data-testid="retry-mistakes-panel"
      className="rounded-xl border border-emerald-500/30 bg-slate-900/90 p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-slate-100">
            {isAr ? 'أعد محاولة أخطائك' : 'Retry Your Mistakes'} ({index + 1}/{moments.length})
          </h3>
          <div className="text-xs text-slate-400">
            {isAr ? 'النقلة السابقة كانت' : 'You played'}{' '}
            <NotationSpan className="text-rose-300 font-bold">{current.playedSan}</NotationSpan> •{' '}
            {isAr ? `تم حل ${solvedCount}` : `Solved: ${solvedCount}`}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
        >
          {isAr ? 'إغلاق' : 'Close'}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,380px)_1fr] gap-4 items-start">
        <ChessgroundBoard
          fen={boardFen || current.fenBefore}
          orientation={current.moverColor === 'w' ? 'white' : 'black'}
          turnColor={chess.turn()}
          playerColor={current.moverColor}
          legalDests={legalDests}
          interactive={status !== 'solved'}
          shapes={
            hintLevel >= 2
              ? [
                  {
                    orig: current.bestUci.slice(0, 2) as never,
                    dest: current.bestUci.slice(2, 4) as never,
                    brush: 'green',
                  },
                ]
              : hintLevel === 1
                ? [{ orig: current.bestUci.slice(0, 2) as never, brush: 'yellow' }]
                : []
          }
          onMove={(f, t) => void handleUserMove(f, t)}
        />

        <div className="space-y-3 text-xs">
          {status === 'solved' && (
            <div
              data-testid="retry-solved-banner"
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 p-3 text-emerald-200 flex items-start gap-2"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
              <div>
                <div className="font-bold">
                  {isAr ? 'إجابة صحيحة!' : 'Correct!'}{' '}
                  <NotationSpan>{current.bestSan}</NotationSpan>
                </div>
                <div className="mt-1 text-slate-200">
                  {isAr ? current.explanationAr : current.explanationEn}
                </div>
              </div>
            </div>
          )}

          {status === 'wrong' && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 p-3 text-rose-200 flex items-center gap-2">
              <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>
                {isAr ? 'ليست النقلة الأفضل، حاول مرة أخرى أو اطلب تلميحاً.' : 'Not the best move — try again or use a hint.'}
              </span>
            </div>
          )}

          {hintLevel >= 1 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-amber-200">
              {hintLevel === 1
                ? isAr
                  ? `تلميح: حرّك القطعة من ${current.bestUci.slice(0, 2)}.`
                  : `Hint: Look at the piece on ${current.bestUci.slice(0, 2)}.`
                : isAr
                  ? `الحل: ${current.bestSan}`
                  : `Solution: ${current.bestSan}`}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setHintLevel((h) => Math.min(2, h + 1) as 0 | 1 | 2)}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-200 hover:bg-amber-500/20"
            >
              <Lightbulb className="h-3.5 w-3.5" />
              {isAr ? 'تلميح' : 'Hint'}
            </button>
            <button
              type="button"
              onClick={handleShowSolution}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-slate-200 hover:bg-slate-700"
            >
              {isAr ? 'إظهار الحل' : 'Show Solution'}
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-500"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {isAr ? 'التالي' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
