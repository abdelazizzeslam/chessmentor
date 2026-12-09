import { useEffect, useMemo, useState } from 'react';
import {
  Cloud,
  Copy,
  Download,
  Edit3,
  GitBranch,
  Microscope,
  Play,
  RotateCcw,
  Star,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import {
  formatWhiteScore,
  toWhiteScore,
  type EngineScore,
} from '../../chess/evalUtils';
import {
  exportGamePgn,
  getLegalDests,
  importGamePgn,
  INITIAL_FEN,
  isValidFen,
} from '../../chess/gameService';
import {
  deleteNote,
  listFavorites,
  listNotesForFen,
  saveNote,
  toggleFavorite,
} from '../../db/repositories/notesRepo';
import type { FavoriteRecord, NoteRecord } from '../../db/schema';
import type { UciInfoData } from '../../engine/uciProtocol';
import { engineManager } from '../../engine/engineManager';
import { isEffectivelyOnline } from '../../services/connectivity';
import { loadSecret } from '../../services/ai/keyVault';
import {
  countPiecesInFen,
  fetchLichessCloudEval,
  fetchLichessExplorer,
  fetchLichessTablebase,
  type CloudEvalResult,
  type OpeningExplorerResult,
  type TablebaseResult,
} from '../../services/lichess/lichessClient';
import { useEngineStore } from '../../stores/engineStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { ChessgroundBoard } from '../../components/board/ChessgroundBoard';
import { EvalBar } from '../../components/board/EvalBar';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type * as cg from '@lichess-org/chessground/types';

interface AnalysisNode {
  id: string;
  parentId: string | null;
  san: string;
  uci: string;
  fen: string;
  childrenIds: string[];
}

interface AnalysisPageProps {
  onPlayFromPosition?: (fen: string, side: 'w' | 'b') => void;
}

function makeRootTree(fen: string): Record<string, AnalysisNode> {
  return {
    root: {
      id: 'root',
      parentId: null,
      san: 'Start',
      uci: '',
      fen,
      childrenIds: [],
    },
  };
}

export function AnalysisPage({ onPlayFromPosition }: AnalysisPageProps) {
  const settings = useSettingsStore((s) => s.settings);
  const isOnlineNav = useEngineStore((s) => s.isOnlineNavigator);
  const isAr = settings.language === 'ar';

  const [nodes, setNodes] = useState<Record<string, AnalysisNode>>(() => makeRootTree(INITIAL_FEN));
  const [activeNodeId, setActiveNodeId] = useState<string>('root');
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [fenInput, setFenInput] = useState(INITIAL_FEN);
  const [fenError, setFenError] = useState<string | null>(null);
  const [pgnInput, setPgnInput] = useState('');

  // Board Editor controls
  const [editorOpen, setEditorOpen] = useState(false);
  const [editSquare, setEditSquare] = useState<Square>('e4');
  const [editPiece, setEditPiece] = useState<'wp' | 'wn' | 'wb' | 'wr' | 'wq' | 'wk' | 'bp' | 'bn' | 'bb' | 'br' | 'bq' | 'bk' | 'empty'>('wq');

  // Stockfish MultiPV Analysis
  const [analyzing, setAnalyzing] = useState(false);
  const [multiPvLines, setMultiPvLines] = useState<UciInfoData[]>([]);

  // Notes & Favorites
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [noteDraft, setNoteDraft] = useState('');
  const [favorites, setFavorites] = useState<FavoriteRecord[]>([]);

  // Optional Online Lichess Panel
  const [cloudEval, setCloudEval] = useState<CloudEvalResult | null>(null);
  const [explorer, setExplorer] = useState<OpeningExplorerResult | null>(null);
  const [tablebase, setTablebase] = useState<TablebaseResult | null>(null);
  const [onlineStatusMsg, setOnlineStatusMsg] = useState<string | null>(null);

  const activeNode = nodes[activeNodeId] ?? nodes.root!;
  const currentFen = activeNode.fen;

  useEffect(() => {
    let cancelled = false;
    void Promise.all([listNotesForFen(currentFen), listFavorites('position')]).then(
      ([loadedNotes, loadedFavs]) => {
        if (cancelled) return;
        setFenInput(currentFen);
        setNotes(loadedNotes);
        setFavorites(loadedFavs);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [currentFen]);

  // Run Stockfish MultiPV automatically when analyzing is enabled
  useEffect(() => {
    if (!analyzing) return;
    let cancelled = false;

    const run = async () => {
      await Promise.resolve();
      if (cancelled) return;
      setMultiPvLines([]);
      const liveMap = new Map<number, UciInfoData>();
      const res = await engineManager.searchPosition({
        fen: currentFen,
        multiPv: 3,
        depth: 14,
        movetimeMs: 1800,
        priority: 'candidate',
        onInfo: (info) => {
          if (cancelled) return;
          liveMap.set(info.multipv, info);
          setMultiPvLines(
            [...liveMap.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]),
          );
        },
      });
      if (!cancelled && !res.cancelled && res.lines.length > 0) {
        setMultiPvLines(res.lines);
      }
    };
    void run();

    return () => {
      cancelled = true;
    };
  }, [analyzing, currentFen]);

  const chess = useMemo(() => new Chess(currentFen), [currentFen]);
  const isCurrentFavorited = favorites.some((f) => f.fen === currentFen);

  const handleBoardMove = (from: Square, to: Square) => {
    const c = new Chess(currentFen);
    const moved = (() => {
      try {
        return c.move({ from, to, promotion: 'q' });
      } catch {
        return null;
      }
    })();
    if (!moved) return;

    // Reuse existing child branch if already present
    const existingChildId = activeNode.childrenIds.find((cid) => nodes[cid]?.uci === moved.lan);
    if (existingChildId) {
      setActiveNodeId(existingChildId);
      return;
    }

    const newId = `n-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const nextNode: AnalysisNode = {
      id: newId,
      parentId: activeNode.id,
      san: moved.san,
      uci: moved.lan,
      fen: c.fen(),
      childrenIds: [],
    };
    setNodes((prev) => ({
      ...prev,
      [activeNode.id]: {
        ...activeNode,
        childrenIds: [...activeNode.childrenIds, newId],
      },
      [newId]: nextNode,
    }));
    setActiveNodeId(newId);
  };

  const handleLoadFen = (fenStr: string) => {
    const check = isValidFen(fenStr.trim());
    if (!check.ok) {
      setFenError(check.error ?? 'Invalid FEN');
      return;
    }
    setFenError(null);
    setNodes(makeRootTree(fenStr.trim()));
    setActiveNodeId('root');
  };

  const handleImportPgn = () => {
    const parsed = importGamePgn(pgnInput);
    if (!parsed.ok) {
      setFenError(parsed.error);
      return;
    }
    setFenError(null);
    const startFen = parsed.headers.FEN ?? INITIAL_FEN;
    const nextNodes = makeRootTree(startFen);
    let parentId = 'root';
    for (const m of parsed.moves) {
      const id = `pgn-${m.lan}-${Object.keys(nextNodes).length}`;
      nextNodes[id] = {
        id,
        parentId,
        san: m.san,
        uci: m.lan,
        fen: m.after,
        childrenIds: [],
      };
      nextNodes[parentId]!.childrenIds.push(id);
      parentId = id;
    }
    setNodes(nextNodes);
    setActiveNodeId(parentId);
  };

  const handleExportMainlinePgn = async () => {
    const line: string[] = [];
    let cur = nodes.root;
    while (cur && cur.childrenIds.length > 0) {
      const next = nodes[cur.childrenIds[0]!];
      if (!next) break;
      line.push(next.san);
      cur = next;
    }
    const pgn = exportGamePgn(line, nodes.root!.fen, {
      whiteName: 'Analysis',
      blackName: 'Analysis',
      result: '*',
    });
    try {
      await navigator.clipboard.writeText(pgn);
      setOnlineStatusMsg(isAr ? 'تم نسخ PGN التفريع الرئيسي.' : 'Mainline PGN copied.');
    } catch {
      // ignore
    }
  };

  const handleApplyBoardEdit = () => {
    const c = new Chess(currentFen);
    if (editPiece === 'empty') {
      c.remove(editSquare);
    } else {
      c.put({ color: editPiece[0] as Color, type: editPiece[1] as PieceSymbol }, editSquare);
    }
    handleLoadFen(c.fen());
  };

  const handleToggleTurn = () => {
    const parts = currentFen.split(' ');
    parts[1] = parts[1] === 'w' ? 'b' : 'w';
    handleLoadFen(parts.join(' '));
  };

  const handleFetchLichess = async () => {
    setOnlineStatusMsg(null);
    if (!isEffectivelyOnline(settings.networkMode, isOnlineNav) || !settings.lichessEnabled) {
      setOnlineStatusMsg(
        isAr
          ? 'وضع أوفلاين مفعّل — استخدم تحليل ستوكفيش المحلي.'
          : 'Offline mode active — use local Stockfish analysis.',
      );
      return;
    }

    const token = await loadSecret('lichessToken', settings.aiRememberKeyInDb);
    const [ce, exp, tb] = await Promise.all([
      fetchLichessCloudEval(currentFen, 3),
      settings.lichessExplorerEnabled
        ? fetchLichessExplorer('masters', currentFen, { token })
        : Promise.resolve({ ok: false as const, reason: 'disabled' }),
      countPiecesInFen(currentFen) <= 7
        ? fetchLichessTablebase(currentFen)
        : Promise.resolve({ ok: false as const, reason: 'too-many-pieces' }),
    ]);

    if (ce.ok) setCloudEval(ce.data);
    if (exp.ok) setExplorer(exp.data);
    if (tb.ok) setTablebase(tb.data);
    if (!ce.ok && !exp.ok && !tb.ok) {
      setOnlineStatusMsg(
        isAr
          ? 'لم تتوفر بيانات سحابية لهذا الموقف؛ يظل ستوكفيش المحلي متاحاً دائماً.'
          : 'No online cache found for this position; local Stockfish remains ready.',
      );
    }
  };

  const topScoreWhite: EngineScore | null = multiPvLines[0]?.score
    ? toWhiteScore(multiPvLines[0].score, chess.turn())
    : null;

  const shapes: DrawShape[] = multiPvLines.slice(0, 3).flatMap((l, idx) => {
    const move = l.pv[0];
    if (!move || move.length < 4) return [];
    const brushes = ['green', 'blue', 'yellow'];
    return [
      {
        orig: move.slice(0, 2) as cg.Key,
        dest: move.slice(2, 4) as cg.Key,
        brush: brushes[idx] ?? 'blue',
      },
    ];
  });

  // Collect path from root to activeNode
  const activePath: AnalysisNode[] = [];
  let cursor: AnalysisNode | undefined = activeNode;
  while (cursor) {
    activePath.unshift(cursor);
    cursor = cursor.parentId ? nodes[cursor.parentId] : undefined;
  }

  return (
    <div data-testid="analysis-page" className="mx-auto max-w-6xl space-y-5 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
          <Microscope className="h-6 w-6 text-emerald-400" />
          {isAr ? 'رقعة التحليل الحر المتفرّع' : 'Free Analysis & Variation Board'}
        </h1>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="analysis-toggle-engine-btn"
            onClick={() => setAnalyzing((v) => !v)}
            className={`rounded-lg px-3.5 py-2 text-xs font-bold ${
              analyzing
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
            }`}
          >
            {analyzing
              ? isAr
                ? 'إيقاف ستوكفيش'
                : 'Stop Stockfish'
              : isAr
                ? 'تشغيل تحليل ستوكفيش'
                : 'Run Stockfish MultiPV'}
          </button>

          <button
            type="button"
            data-testid="analysis-play-from-here-btn"
            onClick={() => onPlayFromPosition?.(currentFen, chess.turn())}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-500"
          >
            <Play className="h-3.5 w-3.5" />
            {isAr ? 'العب من هنا' : 'Play from Position'}
          </button>

          <button
            type="button"
            onClick={() => setEditorOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            <Edit3 className="h-3.5 w-3.5" />
            {isAr ? 'محرر الرقعة' : 'Board Editor'}
          </button>

          <button
            type="button"
            onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-200"
          >
            {isAr ? 'قلب' : 'Flip'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,580px)_1fr] gap-5 items-start">
        {/* Left: EvalBar + Chessboard + FEN bar */}
        <div className="space-y-3">
          <div className="flex items-stretch gap-2">
            <EvalBar whiteScore={topScoreWhite} flipped={orientation === 'black'} />
            <ChessgroundBoard
              fen={currentFen}
              orientation={orientation}
              turnColor={chess.turn()}
              playerColor="both"
              legalDests={getLegalDests(chess)}
              interactive={!chess.isGameOver()}
              shapes={shapes}
              onMove={handleBoardMove}
            />
          </div>

          {/* FEN Loader */}
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              dir="ltr"
              data-testid="analysis-fen-input"
              value={fenInput}
              onChange={(e) => setFenInput(e.target.value)}
              className="flex-1 min-w-[200px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono-ltr text-xs text-slate-100"
            />
            <button
              type="button"
              data-testid="analysis-load-fen-btn"
              onClick={() => handleLoadFen(fenInput)}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              FEN
            </button>
            <button
              type="button"
              onClick={() => handleLoadFen(INITIAL_FEN)}
              className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200"
              title="Reset"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-testid="analysis-favorite-btn"
              onClick={() =>
                void toggleFavorite({
                  targetType: 'position',
                  targetId: currentFen,
                  fen: currentFen,
                }).then(async () => setFavorites(await listFavorites('position')))
              }
              className={`rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 ${
                isCurrentFavorited ? 'text-amber-400' : 'text-slate-400'
              }`}
            >
              <Star className="h-3.5 w-3.5" fill={isCurrentFavorited ? 'currentColor' : 'none'} />
            </button>
          </div>
          {fenError && <div className="text-xs text-rose-400">{fenError}</div>}

          {/* Board Editor Drawer */}
          {editorOpen && (
            <div className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs space-y-2.5">
              <div className="font-bold text-slate-200">
                {isAr ? 'تعديل مربع على الرقعة' : 'Place / Remove Piece'}
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  dir="ltr"
                  maxLength={2}
                  value={editSquare}
                  onChange={(e) => setEditSquare(e.target.value.toLowerCase() as Square)}
                  className="w-16 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono-ltr text-slate-100"
                />
                <select
                  value={editPiece}
                  onChange={(e) => setEditPiece(e.target.value as typeof editPiece)}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                >
                  <option value="empty">{isAr ? 'إزالة القطعة' : 'Empty'}</option>
                  <option value="wq">White Queen</option>
                  <option value="wr">White Rook</option>
                  <option value="wb">White Bishop</option>
                  <option value="wn">White Knight</option>
                  <option value="wp">White Pawn</option>
                  <option value="bq">Black Queen</option>
                  <option value="br">Black Rook</option>
                  <option value="bb">Black Bishop</option>
                  <option value="bn">Black Knight</option>
                  <option value="bp">Black Pawn</option>
                </select>
                <button
                  type="button"
                  onClick={handleApplyBoardEdit}
                  className="rounded bg-emerald-600 px-3 py-1 font-semibold text-white"
                >
                  {isAr ? 'تطبيق' : 'Apply'}
                </button>
                <button
                  type="button"
                  onClick={handleToggleTurn}
                  className="rounded border border-slate-700 bg-slate-800 px-3 py-1 text-slate-200"
                >
                  {isAr ? 'تبديل الدور' : 'Switch Turn'} ({chess.turn().toUpperCase()})
                </button>
                <button
                  type="button"
                  onClick={() => handleLoadFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1')}
                  className="rounded border border-slate-700 bg-slate-800 px-3 py-1 text-slate-200"
                >
                  {isAr ? 'ملكان فقط' : 'Kings Only'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: MultiPV, Branching Tree, PGN, Online Lichess, Notes */}
        <div className="space-y-4">
          {/* Stockfish MultiPV Panel */}
          <div
            data-testid="analysis-multipv-panel"
            className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5"
          >
            <div className="flex items-center justify-between text-xs font-bold text-slate-200">
              <span>{isAr ? 'خطوط ستوكفيش (MultiPV)' : 'Stockfish MultiPV Lines'}</span>
              {analyzing && <span className="text-emerald-400">depth {multiPvLines[0]?.depth ?? '...'}</span>}
            </div>
            {multiPvLines.length === 0 ? (
              <div className="text-xs text-slate-500">
                {isAr
                  ? 'فعّل «تشغيل تحليل ستوكفيش» لعرض أفضل 3 تفريعات.'
                  : 'Click "Run Stockfish MultiPV" to evaluate top 3 lines.'}
              </div>
            ) : (
              <div className="space-y-1.5 text-xs">
                {multiPvLines.map((line) => {
                  const wScore = line.score ? toWhiteScore(line.score, chess.turn()) : null;
                  return (
                    <div
                      key={line.multipv}
                      dir="ltr"
                      className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 font-mono-ltr"
                    >
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-bold text-emerald-300 shrink-0">
                        {wScore ? formatWhiteScore(wScore) : '—'}
                      </span>
                      <span className="text-slate-200 break-all">
                        {line.pv.slice(0, 8).join(' ')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Branching Variation Tree */}
          <div
            data-testid="analysis-branch-panel"
            className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-200 flex items-center gap-1.5">
                <GitBranch className="h-4 w-4 text-emerald-400" />
                {isAr ? 'شجرة التفريعات' : 'Variation Tree'}
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleExportMainlinePgn()}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px]"
                >
                  <Copy className="h-3 w-3" /> PGN
                </button>
              </div>
            </div>

            <div dir="ltr" className="flex flex-wrap gap-1.5">
              {activePath.map((node, idx) => (
                <button
                  key={node.id}
                  type="button"
                  data-testid={`branch-node-${idx}`}
                  onClick={() => setActiveNodeId(node.id)}
                  className={`rounded px-2 py-1 font-mono-ltr ${
                    node.id === activeNodeId
                      ? 'bg-emerald-600 text-white font-bold'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {idx === 0 ? 'Root' : `${idx}. ${node.san}`}
                </button>
              ))}
            </div>

            {activeNode.childrenIds.length > 0 && (
              <div className="pt-1 text-slate-400">
                {isAr ? 'تفريعات من هذه النقطة:' : 'Branches from here:'}{' '}
                <span dir="ltr" className="inline-flex flex-wrap gap-1">
                  {activeNode.childrenIds.map((cid) => {
                    const child = nodes[cid];
                    if (!child) return null;
                    return (
                      <button
                        key={cid}
                        type="button"
                        onClick={() => setActiveNodeId(cid)}
                        className="rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 font-mono-ltr text-sky-300"
                      >
                        {child.san}
                      </button>
                    );
                  })}
                </span>
              </div>
            )}

            {/* PGN Import box */}
            <div className="pt-2 border-t border-slate-800 flex gap-2">
              <input
                type="text"
                dir="ltr"
                value={pgnInput}
                onChange={(e) => setPgnInput(e.target.value)}
                placeholder="1. e4 e5 2. Nf3 ..."
                className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono-ltr text-slate-100"
              />
              <button
                type="button"
                onClick={handleImportPgn}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
              >
                <Download className="h-3 w-3" /> PGN
              </button>
            </div>
          </div>

          {/* Optional Lichess Online Enhancements */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-200 flex items-center gap-1.5">
                <Cloud className="h-4 w-4 text-sky-400" />
                {isAr ? 'بيانات Lichess الاختيارية (أونلاين)' : 'Optional Lichess Online Lookup'}
              </span>
              <button
                type="button"
                data-testid="analysis-lichess-lookup-btn"
                onClick={() => void handleFetchLichess()}
                className="rounded border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 font-semibold text-sky-200 hover:bg-sky-500/25"
              >
                {isAr ? 'استعلام' : 'Query'}
              </button>
            </div>
            {onlineStatusMsg && <div className="text-amber-300">{onlineStatusMsg}</div>}
            {cloudEval && (
              <div className="font-mono-ltr text-slate-300">
                Cloud Eval (d{cloudEval.depth}): {cloudEval.pvs[0]?.moves}
              </div>
            )}
            {explorer && (
              <div className="font-mono-ltr text-slate-300">
                Masters: W:{explorer.white} / D:{explorer.draws} / B:{explorer.black}
              </div>
            )}
            {tablebase && (
              <div className="font-mono-ltr text-emerald-300">
                Tablebase: {tablebase.category} (DTZ: {tablebase.dtz ?? '—'})
              </div>
            )}
          </div>

          {/* Position Notes & Saved Favorites */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2 text-xs">
            <div className="font-bold text-slate-200 flex items-center gap-1.5">
              <StickyNote className="h-4 w-4 text-emerald-400" />
              {isAr ? 'ملاحظات الوضعية والمفضلة' : 'Position Notes & Favorites'}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                data-testid="analysis-note-input"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder={isAr ? 'اكتب ملاحظة لهذه الوضعية...' : 'Note for this FEN...'}
                className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              />
              <button
                type="button"
                data-testid="analysis-save-note-btn"
                onClick={() => {
                  if (!noteDraft.trim()) return;
                  void saveNote({ fen: currentFen, content: noteDraft.trim() }).then(async () => {
                    setNoteDraft('');
                    setNotes(await listNotesForFen(currentFen));
                  });
                }}
                className="rounded bg-emerald-600 px-3 py-1.5 font-semibold text-white"
              >
                {isAr ? 'حفظ' : 'Save'}
              </button>
            </div>
            {notes.map((n) => (
              <div
                key={n.id}
                className="flex items-center justify-between rounded border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-slate-300"
              >
                <span>{n.content}</span>
                {n.id !== undefined && (
                  <button
                    type="button"
                    onClick={() =>
                      void deleteNote(n.id!).then(async () => setNotes(await listNotesForFen(currentFen)))
                    }
                    className="text-rose-400"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
            {favorites.length > 0 && (
              <div className="pt-2 border-t border-slate-800 space-y-1">
                <div className="text-slate-400">{isAr ? 'الوضعيات المفضلة:' : 'Saved Favorites:'}</div>
                <div className="flex flex-wrap gap-1.5">
                  {favorites.slice(0, 6).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => handleLoadFen(f.fen)}
                      className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono-ltr text-[10px] text-amber-200 truncate max-w-[180px]"
                    >
                      {f.fen.split(' ')[0]}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
