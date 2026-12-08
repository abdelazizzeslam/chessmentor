import { useEffect, useMemo, useState } from 'react';
import { Copy, History, Trash2 } from 'lucide-react';
import { reconstructGameAtPly } from '../../chess/gameService';
import { deleteGame, listGames } from '../../db/repositories/gamesRepo';
import type { GameRecord } from '../../db/schema';
import { getMessages } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';
import { ChessgroundBoard } from '../../components/board/ChessgroundBoard';
import { MoveList } from '../../components/board/MoveList';
import { NotationSpan } from '../../components/common/NotationSpan';

export function ReviewPage() {
  const lang = useSettingsStore((s) => s.settings.language);
  const msg = getMessages(lang);
  const r = msg.review;

  const [games, setGames] = useState<GameRecord[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [replayPly, setReplayPly] = useState<number>(0);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const refreshList = async () => {
    const items = await listGames(100);
    setGames(items);
  };

  useEffect(() => {
    let cancelled = false;
    void listGames(100).then((items) => {
      if (cancelled) return;
      setGames(items);
      if (items.length > 0) {
        const first = items[0];
        if (first?.id !== undefined) {
          setSelectedId((prev) => prev ?? first.id!);
          setReplayPly((prev) => (prev === 0 ? first.movesSan.length : prev));
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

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

  const handleDelete = async (id: number) => {
    await deleteGame(id);
    if (selectedId === id) {
      setSelectedId(null);
      setReplayPly(0);
    }
    await refreshList();
  };

  const handleCopyPgn = async (g: GameRecord) => {
    try {
      await navigator.clipboard.writeText(g.pgn);
      if (g.id !== undefined) {
        setCopiedId(g.id);
        window.setTimeout(() => setCopiedId(null), 2000);
      }
    } catch {
      // Ignore clipboard error
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
          <History className="h-6 w-6 text-emerald-400" />
          {r.title}
        </h1>
        <span className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300">
          {r.m3Notice}
        </span>
      </div>

      {games.length === 0 ? (
        <div
          data-testid="review-empty"
          className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400"
        >
          {r.empty}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-5">
          <div data-testid="saved-games-list" className="space-y-2.5 max-h-[600px] overflow-y-auto">
            {games.map((g) => (
              <div
                key={g.uuid}
                data-testid={`saved-game-${g.uuid}`}
                onClick={() => {
                  if (g.id !== undefined) {
                    setSelectedId(g.id);
                    setReplayPly(g.movesSan.length);
                  }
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
                    {new Date(g.playedAt).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
                  <span>
                    {g.playerColor === 'w' ? msg.play.white : msg.play.black} •{' '}
                    {Math.ceil(g.totalPlies / 2)} {r.movesCount} • {g.timeControlLabel}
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

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4">
            {selectedGame && replayState ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-semibold text-slate-100">{r.replayTitle}</h2>
                  <NotationSpan className="text-xs text-slate-400">
                    {selectedGame.engineBuildUsed}
                  </NotationSpan>
                </div>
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
                  <MoveList
                    movesSan={selectedGame.movesSan}
                    viewingPly={replayPly}
                    onSelectPly={setReplayPly}
                  />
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
