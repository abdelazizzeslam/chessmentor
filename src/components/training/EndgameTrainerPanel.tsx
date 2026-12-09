import { useEffect, useState } from 'react';
import { CheckCircle2, Flag, Play, RotateCcw } from 'lucide-react';
import { Chess, type Square } from 'chess.js';
import { getLegalDests, playUciMove } from '../../chess/gameService';
import type { EndgameProgressRecord } from '../../db/schema';
import { useSettingsStore } from '../../stores/settingsStore';
import {
  listEndgameProgress,
  loadEndgameLessons,
  markEndgameCompleted,
  type EndgameLesson,
} from '../../training/endgameService';
import { ChessgroundBoard } from '../board/ChessgroundBoard';

interface EndgameTrainerPanelProps {
  onPracticeVsEngine: (fen: string, side: 'w' | 'b') => void;
}

export function EndgameTrainerPanel({ onPracticeVsEngine }: EndgameTrainerPanelProps) {
  const lang = useSettingsStore((s) => s.settings.language);
  const isAr = lang === 'ar';

  const [lessons, setLessons] = useState<EndgameLesson[]>([]);
  const [progress, setProgress] = useState<Map<string, EndgameProgressRecord>>(new Map());
  const [selectedId, setSelectedId] = useState('');
  const [demoStep, setDemoStep] = useState(0);
  const [boardFen, setBoardFen] = useState('');
  const [completedBanner, setCompletedBanner] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadEndgameLessons(), listEndgameProgress()]).then(([list, prog]) => {
      if (cancelled) return;
      setLessons(list);
      setProgress(prog);
      if (list[0]) {
        setSelectedId(list[0].id);
        setBoardFen(list[0].fen);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const lesson = lessons.find((l) => l.id === selectedId) ?? lessons[0] ?? null;
  if (!lesson) return null;

  const activeFen = boardFen || lesson.fen;
  const chess = new Chess(activeFen);
  const lessonSide = new Chess(lesson.fen).turn();

  const selectLesson = (l: EndgameLesson) => {
    setSelectedId(l.id);
    setDemoStep(0);
    setBoardFen(l.fen);
    setCompletedBanner(false);
  };

  const handleStepDemo = async () => {
    if (demoStep >= lesson.demoMovesUci.length) return;
    const c = new Chess(activeFen);
    const nextMove = lesson.demoMovesUci[demoStep];
    if (nextMove) {
      playUciMove(c, nextMove);
      setBoardFen(c.fen());
      const next = demoStep + 1;
      setDemoStep(next);
      if (next >= lesson.demoMovesUci.length) {
        await markEndgameCompleted(lesson);
        setProgress(await listEndgameProgress());
        setCompletedBanner(true);
      }
    }
  };

  const handlePlayMove = async (from: Square, to: Square) => {
    const expected = lesson.demoMovesUci[demoStep];
    const c = new Chess(activeFen);
    const promo = expected && expected.length === 5 ? (expected[4] as 'q' | 'r' | 'b' | 'n') : undefined;
    const moved = (() => {
      try {
        return c.move(promo ? { from, to, promotion: promo } : { from, to });
      } catch {
        return null;
      }
    })();
    if (!moved) return;

    if (moved.lan === expected || c.isCheckmate()) {
      const nextStep = demoStep + 1;
      if (nextStep < lesson.demoMovesUci.length && !c.isGameOver()) {
        playUciMove(c, lesson.demoMovesUci[nextStep]!);
        setDemoStep(nextStep + 1);
      } else {
        setDemoStep(nextStep);
      }
      setBoardFen(c.fen());
      if (nextStep >= lesson.demoMovesUci.length || c.isCheckmate()) {
        await markEndgameCompleted(lesson);
        setProgress(await listEndgameProgress());
        setCompletedBanner(true);
      }
    }
  };

  return (
    <div data-testid="endgame-trainer-panel" className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-5 items-start">
      <div className="space-y-2 max-h-[540px] overflow-y-auto">
        {lessons.map((l) => {
          const done = progress.get(l.id)?.completed;
          return (
            <button
              key={l.id}
              type="button"
              data-testid={`endgame-lesson-${l.id}`}
              onClick={() => selectLesson(l)}
              className={`w-full rounded-xl border p-3 text-start text-xs transition-all ${
                lesson.id === l.id
                  ? 'border-emerald-500 bg-emerald-500/10'
                  : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-semibold text-slate-100">
                <span>{isAr ? l.titleAr : l.titleEn}</span>
                {done && <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {l.goalType === 'win'
                  ? isAr
                    ? 'الهدف: الفوز'
                    : 'Goal: Win'
                  : isAr
                    ? 'الهدف: التعادل'
                    : 'Goal: Draw'}
              </div>
            </button>
          );
        })}
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-100">
            {isAr ? lesson.titleAr : lesson.titleEn}
          </h3>
          <button
            type="button"
            data-testid="endgame-spar-btn"
            onClick={() => onPracticeVsEngine(lesson.fen, lessonSide)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
          >
            <Flag className="h-3.5 w-3.5" />
            {isAr ? 'العبها ضد ستوكفيش' : 'Play vs Stockfish'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,400px)_1fr] gap-4 items-start">
          <ChessgroundBoard
            fen={activeFen}
            orientation={lessonSide === 'w' ? 'white' : 'black'}
            turnColor={chess.turn()}
            playerColor={lessonSide}
            legalDests={getLegalDests(chess)}
            interactive={!chess.isGameOver()}
            onMove={(f, t) => void handlePlayMove(f, t)}
          />

          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 space-y-1.5">
              <div className="font-semibold text-emerald-400">
                {isAr ? 'الهدف:' : 'Objective:'}
              </div>
              <div className="text-slate-200">{isAr ? lesson.objectiveAr : lesson.objectiveEn}</div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-slate-300 leading-relaxed">
              {isAr ? lesson.explanationAr : lesson.explanationEn}
            </div>

            {completedBanner && (
              <div
                data-testid="endgame-completed-banner"
                className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 p-3 text-emerald-200 flex items-center gap-2"
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span>{isAr ? 'تم إتمام الدرس بنجاح!' : 'Endgame lesson completed!'}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="endgame-demo-btn"
                disabled={demoStep >= lesson.demoMovesUci.length}
                onClick={() => void handleStepDemo()}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5" />
                {isAr
                  ? `عرض الخطوة التالية (${demoStep}/${lesson.demoMovesUci.length})`
                  : `Step Demo (${demoStep}/${lesson.demoMovesUci.length})`}
              </button>
              <button
                type="button"
                onClick={() => selectLesson(lesson)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-slate-200 hover:bg-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {isAr ? 'إعادة' : 'Reset'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
