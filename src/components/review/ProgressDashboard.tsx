import { useEffect, useState } from 'react';
import { Award, BarChart3, Flame, Target, TrendingUp } from 'lucide-react';
import { db, type DifficultyLevel, type GameRecord, type MistakeRecord } from '../../db/schema';
import { LEVEL_CONFIGS } from '../../engine/difficultyPolicy';
import { useSettingsStore } from '../../stores/settingsStore';
import { NotationSpan } from '../common/NotationSpan';

interface DashboardMetrics {
  totalGames: number;
  wins: number;
  losses: number;
  draws: number;
  winPct: number;
  currentStreak: number;
  longestStreak: number;
  whiteGames: number;
  whiteWins: number;
  blackGames: number;
  blackWins: number;
  avgAccuracy: number | null;
  estimatedTrend: Array<{ label: string; approxScore: number }>;
  perLevel: Array<{
    level: DifficultyLevel;
    games: number;
    wins: number;
    draws: number;
    losses: number;
    avgAccuracy: number | null;
  }>;
  topCategories: Array<{ category: string; count: number }>;
  recommendationAr: string;
  recommendationEn: string;
  achievementsCount: number;
}

const CATEGORY_LABELS: Record<string, { ar: string; en: string; drillAr: string; drillEn: string }> = {
  'hanging-piece': {
    ar: 'قطع معلقة بدون حماية',
    en: 'Hanging pieces',
    drillAr: 'تدرّب على فحص حماية القطع في بنك الأخطاء والألغاز التكتيكية.',
    drillEn: 'Practice piece safety checks in My Mistake Bank and tactical puzzles.',
  },
  'missed-fork': {
    ar: 'شوكات تكتيكية فائتة',
    en: 'Missed forks',
    drillAr: 'تدرّب على ألغاز الشوكة (Forks) لأن الأخطاء المتكررة تُظهر فواتها.',
    drillEn: 'Practice Fork puzzles because recent games show missed forks.',
  },
  'missed-pin': {
    ar: 'تثبيتات فائتة',
    en: 'Missed pins',
    drillAr: 'ركّز على ألغاز التثبيت (Pins) واستغلال الأوتار والأعمدة.',
    drillEn: 'Practice Pin puzzles to spot line tactics faster.',
  },
  'king-safety': {
    ar: 'أمان الملك',
    en: 'King safety issues',
    drillAr: 'احرص على التبييت المبكر وحماية غطاء البيادق أمام الملك.',
    drillEn: 'Prioritize early castling and preserving your king pawn shield.',
  },
  'opening-mistake': {
    ar: 'أخطاء الافتتاح والتطوير',
    en: 'Opening & development errors',
    drillAr: 'راجع مدرب الافتتاحيات لأن أخطاء التطوير المبكرة متكررة في مبارياتك.',
    drillEn: 'Review Opening Trainer because early development errors appear frequently.',
  },
  'endgame-decision': {
    ar: 'قرارات نهاية الدور',
    en: 'Endgame decisions',
    drillAr: 'تدرّب على نهايات الرخ والبيادق في مختبر النهايات.',
    drillEn: 'Practice rook and pawn endings in the Endgame Trainer.',
  },
  'tactical-oversight': {
    ar: 'سهو تكتيكي عام',
    en: 'General tactical oversights',
    drillAr: 'خصص 10 دقائق يومياً لألغاز التكتيك وبنك الأخطاء.',
    drillEn: 'Spend 10 minutes daily on Tactical Puzzles and My Mistake Bank.',
  },
};

function computeMetrics(
  games: GameRecord[],
  mistakes: MistakeRecord[],
  achievementsCount: number,
): DashboardMetrics {
  const ordered = [...games].sort((a, b) => a.playedAt - b.playedAt);
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let currentStreak = 0;
  let longestStreak = 0;
  let whiteGames = 0;
  let whiteWins = 0;
  let blackGames = 0;
  let blackWins = 0;
  let accSum = 0;
  let accCount = 0;

  const estimatedTrend: Array<{ label: string; approxScore: number }> = [];

  for (const g of ordered) {
    const playerWon =
      (g.result === '1-0' && g.playerColor === 'w') ||
      (g.result === '0-1' && g.playerColor === 'b');
    const isDraw = g.result === '1/2-1/2';

    if (g.playerColor === 'w') {
      whiteGames += 1;
      if (playerWon) whiteWins += 1;
    } else {
      blackGames += 1;
      if (playerWon) blackWins += 1;
    }

    if (playerWon) {
      wins += 1;
      currentStreak += 1;
      longestStreak = Math.max(longestStreak, currentStreak);
    } else if (isDraw) {
      draws += 1;
      currentStreak = 0;
    } else {
      losses += 1;
      currentStreak = 0;
    }

    const playerAcc = g.playerColor === 'w' ? g.whiteAccuracy : g.blackAccuracy;
    if (typeof playerAcc === 'number') {
      accSum += playerAcc;
      accCount += 1;
    }

    const baseTarget = 600 + g.difficultyLevel * 220;
    const perfScore = playerWon ? baseTarget + 100 : isDraw ? baseTarget : Math.max(400, baseTarget - 150);
    estimatedTrend.push({
      label: `L${g.difficultyLevel}`,
      approxScore: perfScore,
    });
  }

  const perLevel = Object.values(LEVEL_CONFIGS).map((cfg) => {
    const subset = ordered.filter((g) => g.difficultyLevel === cfg.level);
    let w = 0;
    let d = 0;
    let l = 0;
    let aSum = 0;
    let aCnt = 0;
    for (const g of subset) {
      const won =
        (g.result === '1-0' && g.playerColor === 'w') ||
        (g.result === '0-1' && g.playerColor === 'b');
      if (won) w += 1;
      else if (g.result === '1/2-1/2') d += 1;
      else l += 1;
      const pAcc = g.playerColor === 'w' ? g.whiteAccuracy : g.blackAccuracy;
      if (typeof pAcc === 'number') {
        aSum += pAcc;
        aCnt += 1;
      }
    }
    return {
      level: cfg.level,
      games: subset.length,
      wins: w,
      draws: d,
      losses: l,
      avgAccuracy: aCnt > 0 ? aSum / aCnt : null,
    };
  });

  const catCounts = new Map<string, number>();
  for (const m of mistakes) {
    catCounts.set(m.category, (catCounts.get(m.category) ?? 0) + 1);
  }
  const topCategories = [...catCounts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);

  const top = topCategories[0];
  const recMeta = top ? CATEGORY_LABELS[top.category] : null;

  const recommendationAr =
    games.length === 0
      ? 'أكمل أول مباراة وقم بتحليلها لبناء توصيات تدريبية شخصية مبنية على بياناتك.'
      : recMeta
        ? `التوصية اليومية (بناءً على ${top!.count} خطأ مسجل): ${recMeta.drillAr}`
        : 'قم بتحليل مبارياتك المحفوظة لاستخراج نقاط الضعف وبناء خطة تدريب يومية.';

  const recommendationEn =
    games.length === 0
      ? 'Finish and review your first match to generate personalized data-driven recommendations.'
      : recMeta
        ? `Daily recommendation (${top!.count} recorded mistakes): ${recMeta.drillEn}`
        : 'Analyze saved matches to identify recurring weaknesses for daily practice.';

  return {
    totalGames: ordered.length,
    wins,
    losses,
    draws,
    winPct: ordered.length > 0 ? (wins / ordered.length) * 100 : 0,
    currentStreak,
    longestStreak,
    whiteGames,
    whiteWins,
    blackGames,
    blackWins,
    avgAccuracy: accCount > 0 ? accSum / accCount : null,
    estimatedTrend: estimatedTrend.slice(-10),
    perLevel,
    topCategories,
    recommendationAr,
    recommendationEn,
    achievementsCount,
  };
}

export function ProgressDashboard() {
  const lang = useSettingsStore((s) => s.settings.language);
  const isAr = lang === 'ar';
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      db.games.toArray(),
      db.mistakes.toArray(),
      db.achievements.count(),
    ]).then(([games, mistakes, achCount]) => {
      if (!cancelled) {
        setMetrics(computeMetrics(games, mistakes, achCount));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!metrics) return null;

  return (
    <div data-testid="progress-dashboard" className="space-y-5">
      {/* Daily Data-Driven Recommendation */}
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex items-start gap-3">
        <Target className="h-5 w-5 shrink-0 text-emerald-400 mt-0.5" />
        <div className="space-y-1">
          <div className="text-sm font-bold text-emerald-300">
            {isAr ? 'التوصية التدريبية اليومية' : 'Daily Training Recommendation'}
          </div>
          <p className="text-xs text-slate-200 leading-relaxed">
            {isAr ? metrics.recommendationAr : metrics.recommendationEn}
          </p>
        </div>
      </div>

      {/* Overall Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
          <div className="text-xs text-slate-400">{isAr ? 'إجمالي المباريات' : 'Games Played'}</div>
          <div className="mt-1 text-2xl font-bold text-slate-100">{metrics.totalGames}</div>
          <div className="text-[11px] text-slate-400">
            {metrics.wins}W / {metrics.draws}D / {metrics.losses}L ({metrics.winPct.toFixed(0)}%)
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
          <div className="text-xs text-slate-400 flex items-center gap-1">
            <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
            {isAr ? 'متوسط الدقة' : 'Avg Accuracy'}
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-300">
            {metrics.avgAccuracy !== null ? `${metrics.avgAccuracy.toFixed(1)}%` : '—'}
          </div>
          <div className="text-[11px] text-slate-500">
            {isAr ? 'معيار ChessMentor' : 'ChessMentor metric'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
          <div className="text-xs text-slate-400 flex items-center gap-1">
            <Flame className="h-3.5 w-3.5 text-amber-400" />
            {isAr ? 'سلسلة الانتصارات' : 'Win Streak'}
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-300">{metrics.currentStreak}</div>
          <div className="text-[11px] text-slate-400">
            {isAr ? `الأطول: ${metrics.longestStreak}` : `Longest: ${metrics.longestStreak}`}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
          <div className="text-xs text-slate-400 flex items-center gap-1">
            <Award className="h-3.5 w-3.5 text-sky-400" />
            {isAr ? 'الأداء بالألوان' : 'Color Split'}
          </div>
          <div className="mt-1 text-sm font-semibold text-slate-100">
            {isAr ? 'أبيض' : 'W'}: {metrics.whiteWins}/{metrics.whiteGames} •{' '}
            {isAr ? 'أسود' : 'B'}: {metrics.blackWins}/{metrics.blackGames}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {isAr ? `الإنجازات: ${metrics.achievementsCount}` : `Achievements: ${metrics.achievementsCount}`}
          </div>
        </div>
      </div>

      {/* Honest Performance Trend */}
      {metrics.estimatedTrend.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-200 flex items-center gap-1.5">
              <BarChart3 className="h-4 w-4 text-emerald-400" />
              {isAr
                ? 'مؤشر الأداء التقريبي (آخر 10 مباريات — ليس تقييم FIDE رسمي)'
                : 'Approximate Performance Trend (Last 10 matches — not official FIDE)'}
            </span>
          </div>
          <div dir="ltr" className="flex items-end gap-2 h-24 pt-2">
            {metrics.estimatedTrend.map((pt, idx) => {
              const hPct = Math.max(15, Math.min(100, ((pt.approxScore - 400) / 2600) * 100));
              return (
                <div key={idx} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                  <div
                    className="w-full max-w-[32px] rounded-t bg-emerald-500/70"
                    style={{ height: `${hPct}%` }}
                    title={`${pt.label}: ~${pt.approxScore}`}
                  />
                  <span className="font-mono-ltr text-[10px] text-slate-400">{pt.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Per-Level Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5">
          <h3 className="text-sm font-bold text-slate-100">
            {isAr ? 'النتائج حسب المستوى (L1–L10)' : 'Results by Level (L1–L10)'}
          </h3>
          <div className="space-y-1.5 text-xs">
            {metrics.perLevel.map((row) => (
              <div
                key={row.level}
                className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-slate-950/50 px-3 py-1.5"
              >
                <span className="font-semibold text-slate-200">
                  <NotationSpan>L{row.level}</NotationSpan> —{' '}
                  {isAr ? LEVEL_CONFIGS[row.level].nameAr : LEVEL_CONFIGS[row.level].nameEn}
                </span>
                <div className="flex items-center gap-3 font-mono-ltr text-slate-300">
                  <span>
                    {row.wins}W/{row.draws}D/{row.losses}L
                  </span>
                  <span className="text-emerald-400">
                    {row.avgAccuracy !== null ? `${row.avgAccuracy.toFixed(0)}%` : '—'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Recorded Weaknesses */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5">
          <h3 className="text-sm font-bold text-slate-100">
            {isAr ? 'نقاط الضعف المرصودة' : 'Recorded Weakness Categories'}
          </h3>
          {metrics.topCategories.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              {isAr
                ? 'لم تُسجّل أخطاء بعد. حلل مبارياتك لرصد الأنماط المتكررة.'
                : 'No mistakes logged yet. Run post-game review to track recurring weaknesses.'}
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {metrics.topCategories.map((c) => {
                const label = CATEGORY_LABELS[c.category];
                return (
                  <div
                    key={c.category}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2"
                  >
                    <span className="text-slate-200">
                      {label ? (isAr ? label.ar : label.en) : c.category}
                    </span>
                    <span className="rounded bg-rose-500/20 px-2 py-0.5 font-mono-ltr font-bold text-rose-300">
                      {c.count}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
