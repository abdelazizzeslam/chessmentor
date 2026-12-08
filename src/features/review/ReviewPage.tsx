import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart2,
  Copy,
  FileUp,
  History,
  Play,
  RotateCcw,
  Star,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { reconstructGameAtPly } from '../../chess/gameService';
import { importPgnAsGame } from '../../db/backupService';
import { deleteGame, getGameWithMoves, listGames } from '../../db/repositories/gamesRepo';
import {
  deleteNote,
  listFavorites,
  listNotesForGame,
  saveNote,
  toggleFavorite,
} from '../../db/repositories/notesRepo';
import type { GameRecord, MoveRecord, NoteRecord } from '../../db/schema';
import { getMessages } from '../../i18n';
import {
  analyzeCompletedGame,
  summarizeReviewFromMoves,
  type CriticalMomentItem,
  type PostGameReviewSummary,
} from '../../review/postGameAnalyzer';
import { useSettingsStore } from '../../stores/settingsStore';
import { ChessgroundBoard } from '../../components/board/ChessgroundBoard';
import { MoveList } from '../../components/board/MoveList';
import { NotationSpan } from '../../components/common/NotationSpan';
import { EvalGraphSVG } from '../../components/review/EvalGraphSVG';
import { ProgressDashboard } from '../../components/review/ProgressDashboard';
import { RetryMistakesPanel } from '../../components/review/RetryMistakesPanel';

export function ReviewPage() {
  const lang = useSettingsStore((s) => s.settings.language);
  const isAr = lang === 'ar';
  const msg = getMessages(lang);
  const r = msg.review;

  const [subTab, setSubTab] = useState<'matches' | 'dashboard'>('matches');
  const [games, setGames] = useState<GameRecord[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedMoves, setSelectedMoves] = useState<MoveRecord[]>([]);
  const [replayPly, setReplayPly] = useState<number>(0);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const [reviewSummary, setReviewSummary] = useState<PostGameReviewSummary | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeProgress, setAnalyzeProgress] = useState<{ done: number; total: number } | null>(null);
  const cancelAnalysisRef = useRef(false);

  const [showRetry, setShowRetry] = useState(false);
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [noteDraft, setNoteDraft] = useState('');
  const [isFavorite, setIsFavorite] = useState(false);
  const [showPgnImport, setShowPgnImport] = useState(false);
  const [pgnImportText, setPgnImportText] = useState('');
  const [pgnImportError, setPgnImportError] = useState<string | null>(null);

  const refreshGames = async (preferSelectId?: number) => {
    const items = await listGames(100);
    setGames(items);
    const targetId = preferSelectId ?? selectedId ?? items[0]?.id ?? null;
    if (targetId !== null) {
      setSelectedId(targetId);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void listGames(100).then((items) => {
      if (cancelled) return;
      setGames(items);
      if (items[0]?.id !== undefined) {
        setSelectedId((prev) => prev ?? items[0]!.id!);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (selectedId === null) return;
    let cancelled = false;
    void Promise.all([
      getGameWithMoves(selectedId),
      listNotesForGame(selectedId),
      listFavorites('game'),
    ]).then(([loaded, loadedNotes, favs]) => {
      if (cancelled || !loaded) return;
      setSelectedMoves(loaded.moves);
      setReplayPly(loaded.game.movesSan.length);
      setReviewSummary(summarizeReviewFromMoves(loaded.game, loaded.moves, lang));
      setNotes(loadedNotes);
      setIsFavorite(favs.some((f) => f.targetId === String(selectedId)));
      setShowRetry(false);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedId, lang]);

  const selectedGame = useMemo(
    () => games.find((g) => g.id === selectedId) ?? null,
    [games, selectedId],
  );

  const replayState = useMemo(() => {
    if (!selectedGame) return null;
    const { chess, lastMove } = reconstructGameAtPly(
      selectedGame.movesSan,
      replayPly,
      selectedGame.initialFen,
    );
    return {
      fen: chess.fen(),
      turn: chess.turn(),
      lastMove,
    };
  }, [selectedGame, replayPly]);

  const derivedCriticalMoments: CriticalMomentItem[] = useMemo(() => {
    if (reviewSummary && reviewSummary.criticalMoments.length > 0) {
      return reviewSummary.criticalMoments;
    }
    if (!selectedGame) return [];
    const list: CriticalMomentItem[] = [];
    for (const m of selectedMoves) {
      const mover = m.ply % 2 === 1 ? 'w' : 'b';
      if (
        mover === selectedGame.playerColor &&
        (m.classification === 'inaccuracy' ||
          m.classification === 'mistake' ||
          m.classification === 'blunder')
      ) {
        list.push({
          ply: m.ply,
          moverColor: mover,
          fenBefore: m.fenBefore,
          playedSan: m.san,
          playedUci: m.uci,
          bestSan: m.san,
          bestUci: m.uci,
          pvSan: [m.san],
          classification: m.classification,
          expectedScoreLoss: 15,
          explanationAr: `النقلة ${m.san} صُنّفت كـ${m.classification}. أعد تشغيل التحليل لإظهار أفضل تفريع.`,
          explanationEn: `${m.san} classified as ${m.classification}. Run review to inspect best PV.`,
        });
      }
    }
    return list;
  }, [reviewSummary, selectedMoves, selectedGame]);

  const handleRunPostGameAnalysis = async () => {
    if (!selectedGame || analyzing) return;
    cancelAnalysisRef.current = false;
    setAnalyzing(true);
    setAnalyzeProgress({ done: 0, total: selectedMoves.length });

    try {
      const summary = await analyzeCompletedGame({
        game: selectedGame,
        moves: selectedMoves,
        lang,
        depth: 10,
        onProgress: (done, total) => setAnalyzeProgress({ done, total }),
        shouldCancel: () => cancelAnalysisRef.current,
      });
      if (summary) {
        setReviewSummary(summary);
        const reloaded = await getGameWithMoves(selectedGame.id!);
        if (reloaded) setSelectedMoves(reloaded.moves);
        await refreshGames(selectedGame.id);
      }
    } finally {
      setAnalyzing(false);
      setAnalyzeProgress(null);
    }
  };

  const handleDelete = async (id: number) => {
    await deleteGame(id);
    if (selectedId === id) {
      setSelectedId(null);
      setSelectedMoves([]);
      setReplayPly(0);
    }
    await refreshGames();
  };

  const handleCopyPgn = async (g: GameRecord) => {
    try {
      await navigator.clipboard.writeText(g.pgn);
      if (g.id !== undefined) {
        setCopiedId(g.id);
        window.setTimeout(() => setCopiedId(null), 2000);
      }
    } catch {
      // Ignore
    }
  };

  const handleSaveNote = async () => {
    if (!selectedGame || !replayState || !noteDraft.trim()) return;
    await saveNote({
      gameId: selectedGame.id,
      fen: replayState.fen,
      content: noteDraft.trim(),
    });
    setNoteDraft('');
    if (selectedGame.id !== undefined) {
      setNotes(await listNotesForGame(selectedGame.id));
    }
  };

  const handleImportPgn = async () => {
    setPgnImportError(null);
    const res = await importPgnAsGame(pgnImportText, 'w');
    if (!res.ok) {
      setPgnImportError(res.error);
      return;
    }
    setPgnImportText('');
    setShowPgnImport(false);
    await refreshGames(res.gameId);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
          <History className="h-6 w-6 text-emerald-400" />
          {r.title}
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="review-tab-matches"
            onClick={() => setSubTab('matches')}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              subTab === 'matches'
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {isAr ? 'مراجعة المباريات' : 'Match Review'}
          </button>
          <button
            type="button"
            data-testid="review-tab-dashboard"
            onClick={() => setSubTab('dashboard')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              subTab === 'dashboard'
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <BarChart2 className="h-3.5 w-3.5" />
            {isAr ? 'لوحة التقدم والإحصاءات' : 'Progress Dashboard'}
          </button>
          <button
            type="button"
            data-testid="open-pgn-import-btn"
            onClick={() => setShowPgnImport((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <FileUp className="h-3.5 w-3.5" />
            {isAr ? 'استيراد PGN' : 'Import PGN'}
          </button>
        </div>
      </div>

      {showPgnImport && (
        <div
          data-testid="pgn-import-box"
          className="rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-3"
        >
          <textarea
            rows={4}
            value={pgnImportText}
            onChange={(e) => setPgnImportText(e.target.value)}
            placeholder="1. e4 e5 2. Nf3 Nc6 ..."
            dir="ltr"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono-ltr text-xs text-slate-100"
          />
          {pgnImportError && <div className="text-xs text-rose-400">{pgnImportError}</div>}
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="confirm-pgn-import-btn"
              onClick={() => void handleImportPgn()}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              {isAr ? 'حفظ في السجل' : 'Import Match'}
            </button>
            <button
              type="button"
              onClick={() => setShowPgnImport(false)}
              className="rounded-lg bg-slate-800 px-3 py-2 text-xs text-slate-300"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
          </div>
        </div>
      )}

      {subTab === 'dashboard' ? (
        <ProgressDashboard />
      ) : games.length === 0 ? (
        <div
          data-testid="review-empty"
          className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400"
        >
          {r.empty}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[330px_1fr] gap-5">
          {/* Saved games list */}
          <div data-testid="saved-games-list" className="space-y-2.5 max-h-[680px] overflow-y-auto">
            {games.map((g) => (
              <div
                key={g.uuid}
                data-testid={`saved-game-${g.uuid}`}
                onClick={() => {
                  if (g.id !== undefined) setSelectedId(g.id);
                }}
                className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
                  selectedId === g.id
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-100">
                    L{g.difficultyLevel} •{' '}
                    <NotationSpan className="text-emerald-400">{g.result}</NotationSpan>
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {new Date(g.playedAt).toLocaleDateString(isAr ? 'ar-EG' : 'en-US')}
                  </span>
                </div>
                {g.openingName && (
                  <div className="mt-0.5 text-[11px] text-amber-300 truncate">{g.openingName}</div>
                )}
                <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
                  <span>
                    {g.playerColor === 'w' ? msg.play.white : msg.play.black} •{' '}
                    {Math.ceil(g.totalPlies / 2)} {r.movesCount}
                  </span>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      title={msg.play.copyPgn}
                      onClick={() => void handleCopyPgn(g)}
                      className="rounded p-1.5 hover:bg-slate-800 text-slate-300"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    {g.id !== undefined && (
                      <button
                        type="button"
                        title={r.deleteGame}
                        onClick={() => void handleDelete(g.id!)}
                        className="rounded p-1.5 hover:bg-rose-500/20 text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {copiedId === g.id && (
                  <div className="mt-1 text-[11px] text-emerald-400">{msg.play.pgnCopied}</div>
                )}
              </div>
            ))}
          </div>

          {/* Selected Game Review */}
          <div className="space-y-4">
            {selectedGame && replayState ? (
              <>
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4">
                  {/* Match Overview Header */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="font-bold text-slate-100">
                          L{selectedGame.difficultyLevel} •{' '}
                          <NotationSpan className="text-emerald-400">
                            {selectedGame.result}
                          </NotationSpan>
                        </h2>
                        {selectedGame.id !== undefined && (
                          <button
                            type="button"
                            data-testid="favorite-game-btn"
                            onClick={() =>
                              void toggleFavorite({
                                targetType: 'game',
                                targetId: String(selectedGame.id),
                                fen: selectedGame.finalFen,
                              }).then(setIsFavorite)
                            }
                            className={`rounded p-1 ${
                              isFavorite ? 'text-amber-400' : 'text-slate-500 hover:text-slate-300'
                            }`}
                          >
                            <Star className="h-4 w-4" fill={isFavorite ? 'currentColor' : 'none'} />
                          </button>
                        )}
                      </div>
                      <div className="text-xs text-slate-400">
                        {reviewSummary?.openingEco ? `${reviewSummary.openingEco} — ` : ''}
                        {reviewSummary?.openingName ?? selectedGame.timeControlLabel}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {!analyzing ? (
                        <button
                          type="button"
                          data-testid="run-postgame-review-btn"
                          disabled={selectedMoves.length === 0}
                          onClick={() => void handleRunPostGameAnalysis()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
                        >
                          <Play className="h-3.5 w-3.5" />
                          {isAr ? 'تحليل المباراة بستوكفيش' : 'Analyze Match with Stockfish'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            cancelAnalysisRef.current = true;
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                          {isAr
                            ? `إيقاف (${analyzeProgress?.done ?? 0}/${analyzeProgress?.total ?? 0})`
                            : `Cancel (${analyzeProgress?.done ?? 0}/${analyzeProgress?.total ?? 0})`}
                        </button>
                      )}

                      {derivedCriticalMoments.length > 0 && (
                        <button
                          type="button"
                          data-testid="retry-mistakes-btn"
                          onClick={() => setShowRetry((v) => !v)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {isAr ? 'أعد محاولة أخطائك' : 'Retry Your Mistakes'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Accuracy Cards & Classification Summary */}
                  {reviewSummary && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <div className="text-slate-400">{isAr ? 'دقة الأبيض' : 'White Accuracy'}</div>
                        <div className="mt-0.5 text-lg font-bold text-slate-100">
                          {reviewSummary.whiteAccuracy !== null
                            ? `${reviewSummary.whiteAccuracy.toFixed(1)}%`
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <div className="text-slate-400">{isAr ? 'دقة الأسود' : 'Black Accuracy'}</div>
                        <div className="mt-0.5 text-lg font-bold text-slate-100">
                          {reviewSummary.blackAccuracy !== null
                            ? `${reviewSummary.blackAccuracy.toFixed(1)}%`
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <div className="text-slate-400">{isAr ? 'الأفضل / عبقرية' : 'Best / Brilliant'}</div>
                        <div className="mt-0.5 font-mono-ltr font-bold text-emerald-300">
                          {reviewSummary.whiteTally.best + reviewSummary.blackTally.best} /{' '}
                          {reviewSummary.whiteTally.brilliant + reviewSummary.blackTally.brilliant}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <div className="text-slate-400">{isAr ? 'أخطاء / فادحة' : 'Mistakes / Blunders'}</div>
                        <div className="mt-0.5 font-mono-ltr font-bold text-rose-300">
                          {reviewSummary.whiteTally.mistake + reviewSummary.blackTally.mistake} /{' '}
                          {reviewSummary.whiteTally.blunder + reviewSummary.blackTally.blunder}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Interactive Evaluation Graph */}
                  {selectedMoves.some((m) => m.evalAfter) && (
                    <EvalGraphSVG
                      moves={selectedMoves}
                      activePly={replayPly}
                      onSelectPly={setReplayPly}
                    />
                  )}

                  {/* Retry Mistakes Interactive Mode */}
                  {showRetry && (
                    <RetryMistakesPanel
                      moments={derivedCriticalMoments}
                      lang={lang}
                      onClose={() => setShowRetry(false)}
                    />
                  )}

                  {/* Board + Move List */}
                  <div className="grid grid-cols-1 md:grid-cols-[minmax(0,440px)_1fr] gap-4 items-start">
                    <ChessgroundBoard
                      fen={replayState.fen}
                      orientation={selectedGame.playerColor === 'w' ? 'white' : 'black'}
                      turnColor={replayState.turn}
                      playerColor={selectedGame.playerColor}
                      legalDests={new Map()}
                      lastMove={replayState.lastMove}
                      interactive={false}
                      onMove={() => {}}
                    />
                    <div className="space-y-3">
                      <MoveList
                        movesSan={selectedGame.movesSan}
                        viewingPly={replayPly}
                        onSelectPly={setReplayPly}
                      />

                      {/* Critical Moments List */}
                      {derivedCriticalMoments.length > 0 && (
                        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2 max-h-48 overflow-y-auto">
                          <div className="text-xs font-bold text-amber-300">
                            {isAr ? 'اللحظات الحاسمة' : 'Critical Moments'}
                          </div>
                          {derivedCriticalMoments.map((cm) => (
                            <button
                              key={cm.ply}
                              type="button"
                              onClick={() => setReplayPly(cm.ply)}
                              className="w-full rounded-lg border border-slate-800 bg-slate-900 p-2 text-start text-[11px] hover:border-amber-500/40"
                            >
                              <div className="flex justify-between font-semibold text-slate-200">
                                <span>
                                  #{Math.ceil(cm.ply / 2)} <NotationSpan>{cm.playedSan}</NotationSpan> →{' '}
                                  <NotationSpan className="text-emerald-300">
                                    {cm.bestSan}
                                  </NotationSpan>
                                </span>
                                <span className="text-rose-300">
                                  −{cm.expectedScoreLoss.toFixed(1)}%
                                </span>
                              </div>
                              <div className="mt-1 text-slate-400">
                                {isAr ? cm.explanationAr : cm.explanationEn}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Personal Notes */}
                  <div className="border-t border-slate-800 pt-3 space-y-2">
                    <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                      <StickyNote className="h-3.5 w-3.5 text-emerald-400" />
                      {isAr ? 'ملاحظاتك الشخصية على هذه المباراة' : 'Personal Match Notes'}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder={
                          isAr ? 'أضف ملاحظة للوضعية الحالية...' : 'Add a study note for this position...'
                        }
                        className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
                      />
                      <button
                        type="button"
                        data-testid="save-note-btn"
                        onClick={() => void handleSaveNote()}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                      >
                        {isAr ? 'حفظ' : 'Save'}
                      </button>
                    </div>
                    {notes.length > 0 && (
                      <div className="space-y-1.5">
                        {notes.map((n) => (
                          <div
                            key={n.id}
                            className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-1.5 text-xs text-slate-300"
                          >
                            <span>{n.content}</span>
                            {n.id !== undefined && (
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteNote(n.id!).then(async () => {
                                    if (selectedGame.id !== undefined) {
                                      setNotes(await listNotesForGame(selectedGame.id));
                                    }
                                  })
                                }
                                className="text-rose-400 hover:text-rose-300"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <p className="py-12 text-center text-sm text-slate-400">{r.selectGame}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
