import { useEffect, useRef, useState } from 'react';
import { Crosshair, Play, Trophy } from 'lucide-react';
import { db } from '../../db/schema';
import { useSettingsStore } from '../../stores/settingsStore';
import { NotationSpan } from '../common/NotationSpan';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

function randomSquare(): string {
  const f = FILES[Math.floor(Math.random() * 8)]!;
  const r = RANKS[Math.floor(Math.random() * 8)]!;
  return `${f}${r}`;
}

export function CoordinateTrainerPanel() {
  const lang = useSettingsStore((s) => s.settings.language);
  const isAr = lang === 'ar';

  const [durationSec, setDurationSec] = useState<30 | 60>(30);
  const [running, setRunning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(30);
  const [targetSquare, setTargetSquare] = useState<string>(() => randomSquare());
  const [score, setScore] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [lastResult, setLastResult] = useState<'hit' | 'miss' | null>(null);
  const [bestScore, setBestScore] = useState(0);
  const [hideLabels, setHideLabels] = useState(true);
  const scoreRef = useRef(0);
  const attemptsRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void db.trainingSessions
      .where('type')
      .equals('coordinates')
      .toArray()
      .then((rows) => {
        if (cancelled) return;
        const max = rows.reduce((m, r) => Math.max(m, r.score), 0);
        setBestScore(max);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          setRunning(false);
          const finalScore = scoreRef.current;
          const finalAttempts = attemptsRef.current;
          void db.trainingSessions
            .add({
              type: 'coordinates',
              startedAt: Date.now() - durationSec * 1000,
              completedAt: Date.now(),
              score: finalScore,
              total: finalAttempts,
            })
            .then(() => {
              setBestScore((b) => Math.max(b, finalScore));
            });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running, durationSec]);

  const startSession = () => {
    scoreRef.current = 0;
    attemptsRef.current = 0;
    setScore(0);
    setAttempts(0);
    setLastResult(null);
    setTimeLeft(durationSec);
    setTargetSquare(randomSquare());
    setRunning(true);
  };

  const handleSquareClick = (sq: string) => {
    if (!running) return;
    attemptsRef.current += 1;
    setAttempts(attemptsRef.current);
    if (sq === targetSquare) {
      scoreRef.current += 1;
      setScore(scoreRef.current);
      setLastResult('hit');
      setTargetSquare(randomSquare());
    } else {
      setLastResult('miss');
    }
  };

  return (
    <div data-testid="coordinate-trainer-panel" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 py-1 font-semibold text-emerald-300">
            <Trophy className="h-3.5 w-3.5" />
            {isAr ? 'أفضل نتيجة:' : 'Best:'} {bestScore}
          </span>
          <span className="text-slate-300 font-mono-ltr">
            {score}/{attempts} • {timeLeft}s
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setDurationSec(30)}
            disabled={running}
            className={`rounded-lg px-2.5 py-1.5 ${
              durationSec === 30 ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            30s
          </button>
          <button
            type="button"
            onClick={() => setDurationSec(60)}
            disabled={running}
            className={`rounded-lg px-2.5 py-1.5 ${
              durationSec === 60 ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            60s
          </button>
          <label className="flex items-center gap-1.5 text-slate-300">
            <input
              type="checkbox"
              checked={hideLabels}
              onChange={(e) => setHideLabels(e.target.checked)}
              className="h-3.5 w-3.5 accent-emerald-500"
            />
            {isAr ? 'إخفاء الإحداثيات' : 'Hide labels'}
          </label>
          <button
            type="button"
            data-testid="coord-start-btn"
            onClick={startSession}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-500"
          >
            <Play className="h-3.5 w-3.5" />
            {isAr ? 'بدء التمرين' : 'Start Drill'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,420px)_1fr] gap-5 items-center">
        <div
          dir="ltr"
          className="grid grid-cols-8 aspect-square w-full max-w-[420px] overflow-hidden rounded-xl border border-slate-700"
        >
          {RANKS.map((rank, rIdx) =>
            FILES.map((file, fIdx) => {
              const sq = `${file}${rank}`;
              const isLight = (rIdx + fIdx) % 2 === 0;
              return (
                <button
                  key={sq}
                  type="button"
                  data-testid={`coord-sq-${sq}`}
                  onClick={() => handleSquareClick(sq)}
                  className={`relative flex items-center justify-center text-[10px] font-mono-ltr transition-opacity ${
                    isLight ? 'bg-[#f0d9b5] text-slate-800' : 'bg-[#b58863] text-slate-100'
                  } hover:opacity-90`}
                >
                  {!hideLabels && (
                    <span className="opacity-70">{sq}</span>
                  )}
                </button>
              );
            }),
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 text-center space-y-3">
          <div className="text-xs text-slate-400 flex items-center justify-center gap-1.5">
            <Crosshair className="h-4 w-4 text-emerald-400" />
            {isAr ? 'انقر على المربع المطلوب:' : 'Tap the target square:'}
          </div>
          <div data-testid="coord-target" className="text-5xl font-bold text-emerald-400">
            <NotationSpan>{targetSquare}</NotationSpan>
          </div>
          {lastResult && (
            <div
              className={`text-xs font-semibold ${
                lastResult === 'hit' ? 'text-emerald-300' : 'text-rose-400'
              }`}
            >
              {lastResult === 'hit'
                ? isAr
                  ? 'صحيح!'
                  : 'Hit!'
                : isAr
                  ? 'خطأ!'
                  : 'Miss!'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
