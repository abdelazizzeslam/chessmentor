import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  Copy,
  Download,
  EyeOff,
  Flag,
  Flame,
  GraduationCap,
  Handshake,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  SwitchCamera,
  Swords,
  Undo2,
  X,
} from 'lucide-react';
import { reconstructGameAtPly } from '../../chess/gameService';
import { buildOddsFen, ODDS_SPECS, type OddsOption } from '../../chess/oddsPositions';
import { getPerLevelStats, type LevelStatsSummary } from '../../db/repositories/gamesRepo';
import type { DifficultyLevel } from '../../db/schema';
import { LEVEL_CONFIGS } from '../../engine/difficultyPolicy';
import { getMessages } from '../../i18n';
import { useGameStore, type PlayMode } from '../../stores/gameStore';
import { useEngineStore } from '../../stores/engineStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useTeacherStore } from '../../stores/teacherStore';
import {
  buildStructuredPromptPayload,
  requestGroundedAiExplanation,
} from '../../services/ai/aiProvider';
import { loadSecret } from '../../services/ai/keyVault';
import { isEffectivelyOnline } from '../../services/connectivity';
import { CapturedPieces } from '../../components/board/CapturedPieces';
import { ChessClock } from '../../components/board/ChessClock';
import { ChessgroundBoard } from '../../components/board/ChessgroundBoard';
import { EvalBar } from '../../components/board/EvalBar';
import { MoveList } from '../../components/board/MoveList';
import { BlunderGuardModal } from '../../components/teacher/BlunderGuardModal';
import { TeacherPanel } from '../../components/teacher/TeacherPanel';
import { NotationSpan } from '../../components/common/NotationSpan';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type * as cg from '@lichess-org/chessground/types';

const TIME_PRESETS = [
  { label: '3+2', minutes: 3, inc: 2, unlimited: false },
  { label: '5+3', minutes: 5, inc: 3, unlimited: false },
  { label: '10+0', minutes: 10, inc: 0, unlimited: false },
  { label: '15+10', minutes: 15, inc: 10, unlimited: false },
  { label: 'unlimited', minutes: 0, inc: 0, unlimited: true },
] as const;

export function PlayPage() {
  const settings = useSettingsStore((s) => s.settings);
  const msg = getMessages(settings.language);
  const p = msg.play;

  const game = useGameStore();
  const teacher = useTeacherStore();
  const isOnlineNav = useEngineStore((s) => s.isOnlineNavigator);

  const [selectedMode, setSelectedMode] = useState<PlayMode>('normal');
  const [selectedLevel, setSelectedLevel] = useState<DifficultyLevel>(1);
  const [colorChoice, setColorChoice] = useState<'w' | 'b' | 'random'>('w');
  const [presetLabel, setPresetLabel] = useState<string>('5+3');
  const [customMinutes, setCustomMinutes] = useState<number>(10);
  const [customInc, setCustomInc] = useState<number>(5);
  const [showEvalBar, setShowEvalBar] = useState<boolean>(settings.evalBarEnabled);
  const [allowTakeback, setAllowTakeback] = useState<boolean>(settings.takebackEnabled);
  const [confirmMove, setConfirmMove] = useState<boolean>(settings.moveConfirmation);
  const [selectedOdds, setSelectedOdds] = useState<OddsOption>('knight');
  const [blindfoldMode, setBlindfoldMode] = useState<boolean>(settings.blindfoldEnabled);
  const [levelStats, setLevelStats] = useState<Map<DifficultyLevel, LevelStatsSummary>>(new Map());
  const [pgnCopied, setPgnCopied] = useState(false);

  useEffect(() => {
    void game.checkRecoverableMatch();
    void getPerLevelStats().then(setLevelStats);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.isGameOver, game.matchActive]);

  // Precision clock ticker
  useEffect(() => {
    if (!game.matchActive || game.isGameOver || game.isUnlimited) return;
    let lastTick = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const elapsed = now - lastTick;
      lastTick = now;
      game.tickClock(elapsed);
    }, 100);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.matchActive, game.isGameOver, game.isUnlimited, game.turn]);

  // M6 Screen Wake Lock during active match when enabled
  useEffect(() => {
    if (!game.matchActive || game.isGameOver || !settings.wakeLockEnabled) return;
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;

    let sentinel: WakeLockSentinel | null = null;
    let disposed = false;

    const acquire = async () => {
      try {
        const wl = await navigator.wakeLock.request('screen');
        if (disposed) {
          await wl.release();
        } else {
          sentinel = wl;
        }
      } catch {
        // Unsupported or battery saver restricted; degrade silently
      }
    };

    const handleVis = () => {
      if (document.visibilityState === 'visible' && !disposed) {
        void acquire();
      }
    };

    void acquire();
    document.addEventListener('visibilitychange', handleVis);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVis);
      if (sentinel) {
        void sentinel.release().catch(() => undefined);
      }
    };
  }, [game.matchActive, game.isGameOver, settings.wakeLockEnabled]);

  const viewedPosition = useMemo(() => {
    if (!game.matchActive || game.viewingPly === game.movesSan.length) {
      return {
        fen: game.currentFen,
        lastMove: game.lastMove,
        isLive: true,
      };
    }
    const { chess, lastMove } = reconstructGameAtPly(
      game.movesSan,
      game.viewingPly,
      game.initialFen,
    );
    return {
      fen: chess.fen(),
      lastMove,
      isLive: false,
    };
  }, [game.matchActive, game.viewingPly, game.movesSan, game.currentFen, game.lastMove, game.initialFen]);

  const handleSelectMode = (mode: PlayMode) => {
    setSelectedMode(mode);
    if (mode === 'carlsen') setSelectedLevel(9);
    if (mode === 'max') setSelectedLevel(10);
    if (mode === 'teacher') setShowEvalBar(settings.teacherToggles.evalBar);
  };

  const handleStart = async () => {
    const preset = TIME_PRESETS.find((t) => t.label === presetLabel);
    const isUnlimited = preset ? preset.unlimited : false;
    const baseMinutes = preset ? preset.minutes : customMinutes;
    const incrementSec = preset ? preset.inc : customInc;
    const tcLabel = isUnlimited
      ? msg.play.unlimited
      : preset
        ? preset.label
        : `${customMinutes}+${customInc}`;

    const resolvedColorChoice: 'w' | 'b' =
      selectedMode === 'odds'
        ? colorChoice === 'random'
          ? Math.random() < 0.5
            ? 'w'
            : 'b'
          : colorChoice
        : colorChoice === 'random'
          ? 'w'
          : colorChoice;

    const customInitialFen =
      selectedMode === 'odds' && selectedOdds !== 'none'
        ? buildOddsFen(selectedOdds, resolvedColorChoice)
        : undefined;

    await game.startMatch({
      mode: selectedMode,
      difficultyLevel: selectedLevel,
      colorChoice: selectedMode === 'odds' ? resolvedColorChoice : colorChoice,
      baseMinutes,
      incrementSec,
      isUnlimited,
      timeControlLabel: tcLabel,
      evalBarVisible: showEvalBar,
      takebackAllowed: allowTakeback,
      moveConfirmation: confirmMove,
      customInitialFen,
    });
  };

  const handleCopyPgn = async () => {
    const pgn = game.buildCurrentPgn();
    try {
      await navigator.clipboard.writeText(pgn);
      setPgnCopied(true);
      window.setTimeout(() => setPgnCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleDownloadPgn = () => {
    const pgn = game.buildCurrentPgn();
    const blob = new Blob([pgn], { type: 'application/x-chess-pgn;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chessmentor-L${game.difficultyLevel}-${game.uuid.slice(0, 8)}.pgn`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!game.matchActive) {
    const levels = Object.values(LEVEL_CONFIGS);
    return (
      <div className="mx-auto max-w-5xl space-y-6 pb-8">
        {game.recoverableSnapshot && (
          <div
            data-testid="resume-match-banner"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4"
          >
            <div>
              <div className="font-semibold text-emerald-300">{p.resumeMatch}</div>
              <div className="text-xs text-slate-300">
                L{game.recoverableSnapshot.difficultyLevel} • {game.recoverableSnapshot.movesSan.length}{' '}
                {msg.review.movesCount} • {game.recoverableSnapshot.timeControlLabel}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                data-testid="resume-match-btn"
                onClick={() => void game.resumeRecoverableMatch()}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
              >
                {p.resumeMatch}
              </button>
              <button
                type="button"
                onClick={() => void game.discardRecoverableMatch()}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-300 hover:bg-slate-700"
              >
                {p.discardSaved}
              </button>
            </div>
          </div>
        )}

        <div>
          <h1 className="text-2xl font-bold text-slate-100">{p.setupTitle}</h1>
          <p className="mt-1 text-xs text-slate-400">{p.approxDisclaimer}</p>
        </div>

        {/* Mode cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <button
            type="button"
            data-testid="mode-normal"
            onClick={() => handleSelectMode('normal')}
            className={`rounded-xl border p-4 text-start transition-all ${
              selectedMode === 'normal'
                ? 'border-emerald-500 bg-emerald-500/10 shadow-lg shadow-emerald-500/10'
                : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
            }`}
          >
            <Shield className="h-5 w-5 text-emerald-400" />
            <div className="mt-2 font-bold text-slate-100">{p.modeNormal}</div>
            <p className="mt-1 text-xs text-slate-400">{p.modeNormalDesc}</p>
          </button>

          <button
            type="button"
            data-testid="mode-carlsen"
            onClick={() => handleSelectMode('carlsen')}
            className={`rounded-xl border p-4 text-start transition-all ${
              selectedMode === 'carlsen'
                ? 'border-amber-500 bg-amber-500/10 shadow-lg shadow-amber-500/10'
                : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
            }`}
          >
            <Flame className="h-5 w-5 text-amber-400" />
            <div className="mt-2 font-bold text-amber-200">{p.modeCarlsen}</div>
            <p className="mt-1 text-xs text-slate-400">{p.modeCarlsenDesc}</p>
          </button>

          <button
            type="button"
            data-testid="mode-max"
            onClick={() => handleSelectMode('max')}
            className={`rounded-xl border p-4 text-start transition-all ${
              selectedMode === 'max'
                ? 'border-sky-500 bg-sky-500/10 shadow-lg shadow-sky-500/10'
                : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
            }`}
          >
            <Sparkles className="h-5 w-5 text-sky-400" />
            <div className="mt-2 font-bold text-slate-100">{p.modeMax}</div>
            <p className="mt-1 text-xs text-slate-400">{p.modeMaxDesc}</p>
          </button>

          <button
            type="button"
            data-testid="mode-teacher"
            onClick={() => handleSelectMode('teacher')}
            className={`rounded-xl border p-4 text-start transition-all ${
              selectedMode === 'teacher'
                ? 'border-purple-500 bg-purple-500/10 shadow-lg shadow-purple-500/10'
                : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
            }`}
          >
            <GraduationCap className="h-5 w-5 text-purple-400" />
            <div className="mt-2 font-bold text-slate-100">{p.modeTeacher}</div>
            <p className="mt-1 text-xs text-slate-400">{p.modeTeacherDesc}</p>
          </button>

          <button
            type="button"
            data-testid="mode-odds"
            onClick={() => handleSelectMode('odds')}
            className={`rounded-xl border p-4 text-start transition-all ${
              selectedMode === 'odds'
                ? 'border-rose-500 bg-rose-500/10 shadow-lg shadow-rose-500/10'
                : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
            }`}
          >
            <Swords className="h-5 w-5 text-rose-400" />
            <div className="mt-2 font-bold text-slate-100">
              {settings.language === 'ar' ? 'أفضلية القطع (Odds)' : 'Piece Odds Mode'}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {settings.language === 'ar'
                ? 'لعب بأفضلية حصان أو رخ أو وزير ضد المحرك للتدريب العملي.'
                : 'Face Stockfish with a knight, rook, or queen material handicap.'}
            </p>
          </button>
        </div>

        {selectedMode === 'odds' && (
          <section
            data-testid="odds-selector"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 space-y-2.5"
          >
            <h2 className="text-sm font-semibold text-rose-200">
              {settings.language === 'ar' ? 'اختر مقدار أفضلية القطع:' : 'Choose Material Handicap:'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {ODDS_SPECS.map((spec) => (
                <button
                  key={spec.id}
                  type="button"
                  data-testid={`odds-opt-${spec.id}`}
                  onClick={() => setSelectedOdds(spec.id)}
                  className={`rounded-lg border p-2.5 text-start transition-all ${
                    selectedOdds === spec.id
                      ? 'border-rose-400 bg-rose-500/20 text-white'
                      : 'border-slate-800 bg-slate-900/80 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-bold">
                    {settings.language === 'ar' ? spec.labelAr : spec.labelEn}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">
                    {settings.language === 'ar' ? spec.descAr : spec.descEn}
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {selectedMode === 'carlsen' && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            {p.modeCarlsenHonestNote}
          </div>
        )}

        {/* 10 Difficulty Levels */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-300">{p.difficultyTitle}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {levels.map((cfg) => {
              const st = levelStats.get(cfg.level);
              const active = selectedLevel === cfg.level;
              return (
                <button
                  key={cfg.level}
                  type="button"
                  data-testid={`level-btn-${cfg.level}`}
                  onClick={() => {
                    setSelectedLevel(cfg.level);
                    if (selectedMode !== 'teacher' && selectedMode !== 'odds') {
                      if (cfg.level === 9) setSelectedMode('carlsen');
                      else if (cfg.level === 10) setSelectedMode('max');
                      else setSelectedMode('normal');
                    }
                  }}
                  className={`rounded-xl border p-3 text-start transition-all ${
                    active
                      ? 'border-emerald-500 bg-emerald-500/15 ring-1 ring-emerald-500/50'
                      : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono-ltr text-xs font-bold text-emerald-400">
                      L{cfg.level}
                    </span>
                    <span className="font-mono-ltr text-[11px] text-slate-400">
                      {cfg.approxTargetLabel}
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-100 truncate">
                    {settings.language === 'ar' ? cfg.nameAr : cfg.nameEn}
                  </div>
                  {st && st.games > 0 && (
                    <div className="mt-1 text-[11px] text-slate-400">
                      {st.wins}
                      {p.winsShort} / {st.draws}
                      {p.drawsShort} / {st.losses}
                      {p.lossesShort}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Color & Time Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-300">{p.colorTitle}</h2>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'w', label: p.white },
                  { id: 'b', label: p.black },
                  { id: 'random', label: p.random },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  data-testid={`color-${c.id}`}
                  onClick={() => setColorChoice(c.id)}
                  className={`rounded-lg border py-2.5 text-sm font-semibold transition-colors ${
                    colorChoice === c.id
                      ? 'border-emerald-500 bg-emerald-600 text-white'
                      : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-300">{p.timeControlTitle}</h2>
            <div className="flex flex-wrap gap-2">
              {TIME_PRESETS.map((t) => (
                <button
                  key={t.label}
                  type="button"
                  data-testid={`tc-${t.label}`}
                  onClick={() => setPresetLabel(t.label)}
                  className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
                    presetLabel === t.label
                      ? 'border-emerald-500 bg-emerald-600 text-white'
                      : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {t.unlimited ? p.unlimited : <NotationSpan>{t.label}</NotationSpan>}
                </button>
              ))}
              <button
                type="button"
                data-testid="tc-custom"
                onClick={() => setPresetLabel('custom')}
                className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
                  presetLabel === 'custom'
                    ? 'border-emerald-500 bg-emerald-600 text-white'
                    : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {p.customTime}
              </button>
            </div>

            {presetLabel === 'custom' && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <label className="text-xs text-slate-400">
                  {p.minutes}
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={customMinutes}
                    onChange={(e) => setCustomMinutes(Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
                  />
                </label>
                <label className="text-xs text-slate-400">
                  {p.incrementSec}
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={customInc}
                    onChange={(e) => setCustomInc(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
                  />
                </label>
              </div>
            )}
          </section>
        </div>

        {/* Options */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5">
          <h2 className="text-sm font-semibold text-slate-300">{p.optionsTitle}</h2>
          <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={showEvalBar}
              onChange={(e) => setShowEvalBar(e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
            {p.showEvalBar}
          </label>
          <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={allowTakeback}
              onChange={(e) => setAllowTakeback(e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
            {p.allowTakeback}
          </label>
          <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={confirmMove}
              onChange={(e) => setConfirmMove(e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
            {p.confirmMove}
          </label>
          <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              data-testid="blindfold-toggle"
              checked={blindfoldMode}
              onChange={(e) => setBlindfoldMode(e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
            <EyeOff className="h-4 w-4 text-slate-400" />
            {settings.language === 'ar'
              ? 'الوضع الأعمى (إخفاء القطع مع بقاء الإحداثيات)'
              : 'Blindfold Mode (hide pieces, keep coordinates)'}
          </label>
        </section>

        <button
          type="button"
          data-testid="start-match-btn"
          onClick={() => void handleStart()}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3.5 text-base font-bold text-white shadow-lg shadow-emerald-600/20 hover:bg-emerald-500 active:scale-[0.99] transition-all"
        >
          <Play className="h-5 w-5" />
          {p.startMatch}
        </button>
      </div>
    );
  }

  // Active Match UI
  const cfg = LEVEL_CONFIGS[game.difficultyLevel];
  const topColor = game.orientation === 'white' ? 'b' : 'w';
  const bottomColor = game.orientation === 'white' ? 'w' : 'b';
  const isPlayerTop = game.playerColor === topColor;

  const topName = isPlayerTop
    ? p.you
    : `${p.stockfish} L${cfg.level} (${settings.language === 'ar' ? cfg.nameAr : cfg.nameEn})`;
  const bottomName = !isPlayerTop
    ? p.you
    : `${p.stockfish} L${cfg.level} (${settings.language === 'ar' ? cfg.nameAr : cfg.nameEn})`;

  const topMs = topColor === 'w' ? game.whiteMs : game.blackMs;
  const bottomMs = bottomColor === 'w' ? game.whiteMs : game.blackMs;
  const topActive = !game.isGameOver && game.turn === topColor;
  const bottomActive = !game.isGameOver && game.turn === bottomColor;

  const topCaptured =
    topColor === 'w' ? game.captured.capturedByWhite : game.captured.capturedByBlack;
  const bottomCaptured =
    bottomColor === 'w' ? game.captured.capturedByWhite : game.captured.capturedByBlack;
  const topAdv =
    topColor === 'w'
      ? game.captured.materialAdvantageWhite
      : -game.captured.materialAdvantageWhite;
  const bottomAdv =
    bottomColor === 'w'
      ? game.captured.materialAdvantageWhite
      : -game.captured.materialAdvantageWhite;

  const canPlayOnBoard =
    !game.isGameOver &&
    !game.engineThinking &&
    viewedPosition.isLive &&
    !teacher.previewLine &&
    game.turn === game.playerColor &&
    !game.pendingMove;

  const boardFen = teacher.previewLine ? teacher.previewLine.previewFen : viewedPosition.fen;
  const boardLastMove = teacher.previewLine
    ? (teacher.previewLine.previewLastMove as [cg.Key, cg.Key] | undefined)
    : viewedPosition.lastMove;

  const boardShapes: DrawShape[] = [];
  if (game.mode === 'teacher' && viewedPosition.isLive && !teacher.previewLine) {
    if (settings.teacherToggles.candidateMoves && teacher.candidates.length > 0) {
      const brushes = ['green', 'blue', 'yellow', 'paleBlue', 'paleGreen'];
      teacher.candidates.slice(0, 3).forEach((cand, idx) => {
        const uci = cand.facts.moveUci;
        boardShapes.push({
          orig: uci.slice(0, 2) as cg.Key,
          dest: uci.slice(2, 4) as cg.Key,
          brush: brushes[idx] ?? 'blue',
        });
      });
    }
    if (settings.teacherToggles.hints && teacher.activeHint) {
      if (teacher.activeHint.arrowFrom && teacher.activeHint.arrowTo) {
        boardShapes.push({
          orig: teacher.activeHint.arrowFrom as cg.Key,
          dest: teacher.activeHint.arrowTo as cg.Key,
          brush: 'green',
        });
      } else if (teacher.activeHint.highlightSquare) {
        boardShapes.push({
          orig: teacher.activeHint.highlightSquare as cg.Key,
          brush: 'yellow',
        });
      }
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 pb-8">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,590px)_1fr] gap-5 items-start">
        {/* Board column */}
        <div className="flex flex-col items-center gap-2.5 w-full">
          <div className="w-full max-w-[min(88vw,560px)] space-y-1.5">
            <ChessClock
              label={topName}
              remainingMs={topMs}
              active={topActive}
              isUnlimited={game.isUnlimited}
              isTop
            />
            <CapturedPieces
              captured={topCaptured}
              capturedColor={topColor === 'w' ? 'b' : 'w'}
              advantage={topAdv}
            />
          </div>

          <div className="flex w-full max-w-[min(92vw,600px)] items-stretch justify-center gap-2">
            {(game.evalBarVisible ||
              (game.mode === 'teacher' && settings.teacherToggles.evalBar)) && (
              <EvalBar
                whiteScore={
                  teacher.candidates[0]
                    ? teacher.candidates[0].facts.moverScore.perspective === 'white'
                      ? teacher.candidates[0].facts.moverScore
                      : game.turn === 'w'
                        ? { ...teacher.candidates[0].facts.moverScore, perspective: 'white' }
                        : teacher.candidates[0].facts.moverScore.type === 'cp'
                          ? {
                              type: 'cp',
                              cp: -teacher.candidates[0].facts.moverScore.cp,
                              perspective: 'white',
                            }
                          : {
                              type: 'mate',
                              moves: -teacher.candidates[0].facts.moverScore.moves,
                              perspective: 'white',
                            }
                    : game.latestWhiteScore
                }
                flipped={game.orientation === 'black'}
              />
            )}
            <ChessgroundBoard
              fen={boardFen}
              orientation={game.orientation}
              turnColor={game.turn}
              playerColor={game.playerColor}
              legalDests={canPlayOnBoard ? game.legalDests : new Map()}
              lastMove={boardLastMove}
              checkSquare={viewedPosition.isLive && !teacher.previewLine ? game.checkedKingSquare : null}
              interactive={canPlayOnBoard}
              animationMs={settings.animationMs}
              boardTheme={settings.boardTheme}
              blindfold={game.mode === 'blindfold' || blindfoldMode}
              shapes={boardShapes}
              onMove={(from, to) => void game.attemptUserMove(from, to)}
            />
          </div>

          <div className="w-full max-w-[min(88vw,560px)] space-y-1.5">
            <CapturedPieces
              captured={bottomCaptured}
              capturedColor={bottomColor === 'w' ? 'b' : 'w'}
              advantage={bottomAdv}
            />
            <ChessClock
              label={bottomName}
              remainingMs={bottomMs}
              active={bottomActive}
              isUnlimited={game.isUnlimited}
            />
          </div>

          {/* Pending Promotion Picker */}
          {game.pendingMove?.needsPromotionPicker && (
            <div
              data-testid="promotion-picker"
              className="flex items-center gap-2 rounded-xl border border-emerald-500/50 bg-slate-900 p-3 shadow-xl"
            >
              <span className="text-xs font-semibold text-slate-200">{p.choosePromotion}:</span>
              {(['q', 'r', 'b', 'n'] as const).map((piece) => (
                <button
                  key={piece}
                  type="button"
                  data-testid={`promote-${piece}`}
                  onClick={() => void game.selectPromotionPiece(piece)}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-mono-ltr text-sm font-bold uppercase text-emerald-300 hover:bg-emerald-600 hover:text-white"
                >
                  {piece}
                </button>
              ))}
              <button
                type="button"
                onClick={() => game.cancelPendingMove()}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Pending Move Confirmation */}
          {game.pendingMove && !game.pendingMove.needsPromotionPicker && (
            <div
              data-testid="move-confirm-bar"
              className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5"
            >
              <span className="font-mono-ltr text-sm font-semibold text-amber-200">
                {game.pendingMove.from} → {game.pendingMove.to}
              </span>
              <button
                type="button"
                data-testid="confirm-move-btn"
                onClick={() => void game.confirmPendingMove()}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
              >
                <Check className="h-3.5 w-3.5" /> {p.confirmMoveBtn}
              </button>
              <button
                type="button"
                onClick={() => game.cancelPendingMove()}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700"
              >
                <X className="h-3.5 w-3.5" /> {p.cancelMoveBtn}
              </button>
            </div>
          )}
        </div>

        {/* Right / Sidebar control panel */}
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-slate-100">
                  L{cfg.level} — {settings.language === 'ar' ? cfg.nameAr : cfg.nameEn}{' '}
                  <NotationSpan className="text-xs text-slate-400">
                    ({cfg.approxTargetLabel})
                  </NotationSpan>
                </div>
                <div className="text-xs text-slate-400">
                  {game.isGameOver
                    ? p.gameOver
                    : game.engineThinking
                      ? p.engineTurn
                      : p.yourTurn}
                </div>
              </div>
              <button
                type="button"
                data-testid="flip-board-btn"
                onClick={() => game.flipBoard()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <SwitchCamera className="h-3.5 w-3.5" />
                {p.flipBoard}
              </button>
            </div>

            {!viewedPosition.isLive && (
              <div className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                <span>{p.viewingHistory}</span>
                <button
                  type="button"
                  onClick={() => game.setViewingPly(game.movesSan.length)}
                  className="font-semibold underline"
                >
                  {p.jumpToLive}
                </button>
              </div>
            )}

            {game.drawNotice && (
              <div className="rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs text-slate-200">
                {game.drawNotice}
              </div>
            )}

            {game.isGameOver && (
              <div
                data-testid="game-over-banner"
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2"
              >
                <div className="text-lg font-bold text-slate-100">
                  {game.result === '1-0'
                    ? p.resultWhiteWins
                    : game.result === '0-1'
                      ? p.resultBlackWins
                      : p.resultDraw}
                </div>
                <div className="text-xs text-slate-300">
                  {p.reasons[game.endReason as keyof typeof p.reasons] ?? game.endReason}
                </div>
                {game.carlsenUnlockedBanner && (
                  <div className="mt-2 flex items-center gap-2 rounded-lg bg-amber-500/20 p-2.5 text-xs font-semibold text-amber-200">
                    <Award className="h-4 w-4 shrink-0 text-amber-400" />
                    {p.carlsenAchievementUnlocked}
                  </div>
                )}
              </div>
            )}

            <MoveList
              movesSan={game.movesSan}
              viewingPly={game.viewingPly}
              onSelectPly={(ply) => game.setViewingPly(ply)}
            />

            {/* Match action buttons */}
            <div className="flex flex-wrap gap-2">
              {!game.isGameOver ? (
                <>
                  {game.takebackAllowed && (
                    <button
                      type="button"
                      data-testid="takeback-btn"
                      disabled={game.movesSan.length === 0}
                      onClick={() => void game.takeback()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      {p.takeback}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="offer-draw-btn"
                    disabled={game.engineThinking}
                    onClick={() => void game.offerDraw()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                  >
                    <Handshake className="h-3.5 w-3.5" />
                    {p.offerDraw}
                  </button>
                  <button
                    type="button"
                    data-testid="resign-btn"
                    onClick={() => void game.resign()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    {p.resign}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  data-testid="new-game-btn"
                  onClick={() => game.exitToSetup()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {p.newGame}
                </button>
              )}

              <button
                type="button"
                data-testid="copy-pgn-btn"
                onClick={() => void handleCopyPgn()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                <Copy className="h-3.5 w-3.5" />
                {pgnCopied ? p.pgnCopied : p.copyPgn}
              </button>

              <button
                type="button"
                data-testid="download-pgn-btn"
                onClick={handleDownloadPgn}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                <Download className="h-3.5 w-3.5" />
                {p.downloadPgn}
              </button>
            </div>
          </div>

          {game.mode === 'teacher' && (
            <TeacherPanel
              canTakeback={game.takebackAllowed && !game.isGameOver && game.movesSan.length > 0}
              onTakebackTryAgain={() => void game.takeback()}
              onRequestAiExplanation={() => {
                void (async () => {
                  const candFacts = teacher.candidates.map((c) => c.facts);
                  const payload = buildStructuredPromptPayload({
                    fen: game.currentFen,
                    candidates: candFacts,
                    opening: teacher.opening,
                    lang: settings.language,
                  });
                  const online = isEffectivelyOnline(settings.networkMode, isOnlineNav);
                  const apiKey = await loadSecret('aiKey', settings.aiRememberKeyInDb);
                  const res = await requestGroundedAiExplanation(payload, candFacts, {
                    provider: online ? settings.aiProvider : 'none',
                    connectionMode: settings.aiConnectionMode,
                    proxyUrl: settings.aiProxyUrl,
                    directBrowserAck: settings.aiDirectBrowserAck,
                    apiKey,
                  });
                  const text = `${res.explanation.summary} ${res.explanation.strategicIdea}`;
                  const mappedSource =
                    res.source === 'gemini' || res.source === 'claude' || res.source === 'cache'
                      ? res.source
                      : 'offline';
                  teacher.setAiCommentary(text, mappedSource);
                })();
              }}
            />
          )}
        </div>
      </div>

      {teacher.blunderWarning?.triggered && (
        <BlunderGuardModal
          warning={teacher.blunderWarning}
          lang={settings.language}
          onRevise={() => teacher.clearBlunderWarning()}
          onPlayAnyway={() => void game.playAnywayAfterBlunderWarning()}
        />
      )}
    </div>
  );
}
