import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Flame, Lightbulb, Trophy, XCircle } from 'lucide-react';
import { Chess, type Square } from 'chess.js';
import { getLegalDests, playUciMove } from '../../chess/gameService';
import { db, type PuzzleRecord } from '../../db/schema';
import { useSettingsStore } from '../../stores/settingsStore';
import {
  ensureStarterPuzzlesLoaded,
  getPuzzleStats,
  installPuzzlePackFromUrl,
  recordPuzzleAttempt,
} from '../../training/puzzleEngine';
import { ChessgroundBoard } from '../board/ChessgroundBoard';
import { NotationSpan } from '../common/NotationSpan';
import { assetUrl } from '../../utils/assetUrl';

const ALL_THEMES = [
  { id: 'all', ar: 'جميع المواضيع', en: 'All Themes' },
  { id: 'fork', ar: 'الشوكة (Fork)', en: 'Fork' },
  { id: 'pin', ar: 'التثبيت (Pin)', en: 'Pin' },
  { id: 'skewer', ar: 'السيخ (Skewer)', en: 'Skewer' },
  { id: 'discoveredAttack', ar: 'الهجوم المكشوف', en: 'Discovered Attack' },
  { id: 'doubleAttack', ar: 'الهجوم المزدوج', en: 'Double Attack' },
  { id: 'deflection', ar: 'التشتيت (Deflection)', en: 'Deflection' },
  { id: 'attraction', ar: 'الجذب (Attraction)', en: 'Attraction' },
  { id: 'clearance', ar: 'إخلاء المربع', en: 'Clearance' },
  { id: 'backRankMate', ar: 'إماتة الصف الخلفي', en: 'Back-Rank Mate' },
  { id: 'mateIn2', ar: 'إماتة في 2', en: 'Mate in 2' },
  { id: 'mateIn3', ar: 'إماتة في 3', en: 'Mate in 3' },
  { id: 'defensiveMove', ar: 'تكتيك دفاعي', en: 'Defensive Tactics' },
] as const;

export function PuzzleTrainerPanel() {
  const lang = useSettingsStore((s) => s.settings.language);
  const isAr = lang === 'ar';

  const [puzzles, setPuzzles] = useState<PuzzleRecord[]>([]);
  const [themeFilter, setThemeFilter] = useState('all');
  const [index, setIndex] = useState(0);
  const [moveStep, setMoveStep] = useState(0);
  const [boardFen, setBoardFen] = useState('');
  const [hintsUsed, setHintsUsed] = useState(0);
  const [status, setStatus] = useState<'playing' | 'wrong' | 'solved'>('playing');
  const [stats, setStats] = useState({
    totalAttempts: 0,
    totalSolved: 0,
    currentStreak: 0,
    estimatedRating: 1100,
  });
  const [packMsg, setPackMsg] = useState<string | null>(null);

  const reloadAll = async () => {
    await ensureStarterPuzzlesLoaded();
    const [allPuzzles, st] = await Promise.all([db.puzzles.toArray(), getPuzzleStats()]);
    setPuzzles(allPuzzles);
    setStats(st);
  };

  useEffect(() => {
    let cancelled = false;
    void ensureStarterPuzzlesLoaded().then(async () => {
      const [allPuzzles, st] = await Promise.all([db.puzzles.toArray(), getPuzzleStats()]);
      if (cancelled) return;
      setPuzzles(allPuzzles);
      setStats(st);
      if (allPuzzles[0]) {
        setBoardFen(allPuzzles[0].fen);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    if (themeFilter === 'all') return puzzles;
    return puzzles.filter((p) => p.themes.includes(themeFilter));
  }, [puzzles, themeFilter]);

  const current = filtered[index % Math.max(1, filtered.length)] ?? null;
  const activeFen = boardFen || current?.fen || '';

  const selectPuzzle = (nextIdx: number, list = filtered) => {
    const target = list[nextIdx % Math.max(1, list.length)];
    setIndex(nextIdx % Math.max(1, list.length));
    setMoveStep(0);
    setHintsUsed(0);
    setStatus('playing');
    setBoardFen(target?.fen ?? '');
  };

  const handleUserMove = async (from: Square, to: Square) => {
    if (!current || status === 'solved') return;
    const expectedUci = current.movesUci[moveStep];
    if (!expectedUci) return;

    const chess = new Chess(activeFen);
    const promo = expectedUci.length === 5 ? (expectedUci[4] as 'q' | 'r' | 'b' | 'n') : undefined;
    const moved = (() => {
      try {
        return chess.move(promo ? { from, to, promotion: promo } : { from, to });
      } catch {
        return null;
      }
    })();
    if (!moved) return;

    // Allow equivalent checkmate move if final move delivers immediate mate
    const isCorrect = moved.lan === expectedUci || (moveStep === current.movesUci.length - 1 && chess.isCheckmate());

    if (!isCorrect) {
      setStatus('wrong');
      await recordPuzzleAttempt(current.id, false, hintsUsed);
      setStats(await getPuzzleStats());
      return;
    }

    const nextStep = moveStep + 1;
    // If puzzle solution is complete: mark solved!
    if (nextStep >= current.movesUci.length) {
      setBoardFen(chess.fen());
      setMoveStep(nextStep);
      setStatus('solved');
      await recordPuzzleAttempt(current.id, true, hintsUsed);
      setStats(await getPuzzleStats());
      return;
    }

    // Auto-play opponent's reply in multi-move puzzle
    const oppReply = current.movesUci[nextStep];
    if (oppReply) {
      playUciMove(chess, oppReply);
    }
    setBoardFen(chess.fen());
    setMoveStep(nextStep + 1);
    setStatus('playing');
  };

  const handleInstallExtraPack = async () => {
    const res = await installPuzzlePackFromUrl(assetUrl('datasets/puzzles-pack-advanced.json'));
    await reloadAll();
    setPackMsg(
      isAr
        ? `تم تثبيت حزمة "${res.packId}" (${res.installed} ألغاز) للعمل أوفلاين.`
        : `Installed pack "${res.packId}" (${res.installed} puzzles) offline.`,
    );
  };

  if (!current) return null;

  const chess = new Chess(activeFen);
  const playerColor = new Chess(current.fen).turn();
  const expectedNext = current.movesUci[moveStep] ?? '';

  return (
    <div data-testid="puzzle-trainer-panel" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 font-semibold text-emerald-300">
            <Trophy className="h-3.5 w-3.5" />
            {isAr ? 'التقييم التقديري:' : 'Est. Rating:'} <NotationSpan>{stats.estimatedRating}</NotationSpan>
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-3 py-1 font-semibold text-amber-300">
            <Flame className="h-3.5 w-3.5" />
            {isAr ? 'السلسلة:' : 'Streak:'} {stats.currentStreak}
          </span>
          <span className="text-slate-400">
            ({stats.totalSolved}/{stats.totalAttempts})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            data-testid="puzzle-theme-select"
            value={themeFilter}
            onChange={(e) => {
              const nextTheme = e.target.value;
              setThemeFilter(nextTheme);
              const nextList =
                nextTheme === 'all' ? puzzles : puzzles.filter((p) => p.themes.includes(nextTheme));
              selectPuzzle(0, nextList);
            }}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
          >
            {ALL_THEMES.map((t) => (
              <option key={t.id} value={t.id}>
                {isAr ? t.ar : t.en}
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid="install-extra-puzzle-pack-btn"
            onClick={() => void handleInstallExtraPack()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            {isAr ? 'حزمة ألغاز إضافية' : 'Extra Pack'}
          </button>
        </div>
      </div>

      {packMsg && (
        <div data-testid="puzzle-pack-msg" className="text-xs text-emerald-300">
          {packMsg}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,440px)_1fr] gap-5 items-start">
        <ChessgroundBoard
          fen={activeFen}
          orientation={playerColor === 'w' ? 'white' : 'black'}
          turnColor={chess.turn()}
          playerColor={playerColor}
          legalDests={status === 'solved' ? new Map() : getLegalDests(chess)}
          interactive={status !== 'solved'}
          shapes={
            hintsUsed >= 2 && expectedNext
              ? [{ orig: expectedNext.slice(0, 2) as never, dest: expectedNext.slice(2, 4) as never, brush: 'green' }]
              : hintsUsed === 1 && expectedNext
                ? [{ orig: expectedNext.slice(0, 2) as never, brush: 'yellow' }]
                : []
          }
          onMove={(f, t) => void handleUserMove(f, t)}
        />

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-sm text-slate-100">
              {isAr ? `لغز #${index + 1}` : `Puzzle #${index + 1}`} (<NotationSpan>{current.rating}</NotationSpan>)
            </span>
            <span className="rounded bg-slate-800 px-2 py-0.5 font-mono-ltr text-slate-300">
              {current.themes.join(', ')}
            </span>
          </div>

          <div className="text-slate-300">
            {playerColor === 'w'
              ? isAr
                ? 'دور الأبيض للعب وأخذ الأفضلية الحاسمة.'
                : 'White to move and win.'
              : isAr
                ? 'دور الأسود للعب وأخذ الأفضلية الحاسمة.'
                : 'Black to move and win.'}
          </div>

          {status === 'solved' && (
            <div
              data-testid="puzzle-solved-banner"
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 p-3 text-emerald-200 flex items-center gap-2"
            >
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span>{isAr ? 'أحسنت! أتممت سلسلة الحل كاملة.' : 'Solved! Complete line verified.'}</span>
            </div>
          )}

          {status === 'wrong' && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 p-3 text-rose-200 flex items-center gap-2">
              <XCircle className="h-4 w-4 text-rose-400" />
              <span>{isAr ? 'ليست النقلة الأدق، جرّب نقلة أخرى.' : 'Not the winning move — try again.'}</span>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              data-testid="puzzle-hint-btn"
              disabled={status === 'solved'}
              onClick={() => setHintsUsed((h) => Math.min(2, h + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
            >
              <Lightbulb className="h-3.5 w-3.5" />
              {isAr ? `تلميح (${hintsUsed}/2)` : `Hint (${hintsUsed}/2)`}
            </button>

            <button
              type="button"
              data-testid="puzzle-next-btn"
              onClick={() => selectPuzzle(index + 1)}
              className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500"
            >
              {isAr ? 'اللغز التالي' : 'Next Puzzle'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
