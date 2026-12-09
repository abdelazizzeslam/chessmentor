import { useEffect, useRef } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Config } from '@lichess-org/chessground/config';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type * as cg from '@lichess-org/chessground/types';
import type { Color, Square } from 'chess.js';
import type { BoardThemeId } from '../../db/schema';

interface ChessgroundBoardProps {
  fen: string;
  orientation: 'white' | 'black';
  turnColor: Color;
  playerColor: Color | 'both';
  legalDests: Map<cg.Key, cg.Key[]>;
  lastMove?: [cg.Key, cg.Key];
  checkSquare?: cg.Key | null;
  interactive: boolean;
  animationMs?: number;
  boardTheme?: BoardThemeId;
  blindfold?: boolean;
  shapes?: DrawShape[];
  onMove: (from: Square, to: Square) => void;
}

export function ChessgroundBoard({
  fen,
  orientation,
  turnColor,
  playerColor,
  legalDests,
  lastMove,
  checkSquare,
  interactive,
  animationMs = 200,
  boardTheme = 'brown',
  blindfold = false,
  shapes = [],
  onMove,
}: ChessgroundBoardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<Api | null>(null);
  const onMoveRef = useRef(onMove);

  useEffect(() => {
    onMoveRef.current = onMove;
  }, [onMove]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const api = Chessground(el, {
      fen,
      orientation,
      coordinates: true,
      draggable: { enabled: true, showGhost: true },
      selectable: { enabled: true },
      highlight: { lastMove: true, check: true },
      animation: { enabled: animationMs > 0, duration: animationMs },
      movable: {
        free: false,
        showDests: true,
        events: {
          after: (orig, dest) => {
            onMoveRef.current(orig as Square, dest as Square);
          },
        },
      },
    });

    apiRef.current = api;

    const resizeObserver = new ResizeObserver(() => {
      api.redrawAll();
    });
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
      api.destroy();
      apiRef.current = null;
    };
    // Mount once; subsequent updates happen via api.set()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;

    const cgTurn: cg.Color = turnColor === 'w' ? 'white' : 'black';
    const movableColor: cg.Color | 'both' | undefined = !interactive
      ? undefined
      : playerColor === 'both'
        ? 'both'
        : playerColor === 'w'
          ? 'white'
          : 'black';

    const config: Config = {
      fen,
      orientation,
      turnColor: cgTurn,
      lastMove,
      check: checkSquare ? cgTurn : false,
      animation: {
        enabled: animationMs > 0,
        duration: animationMs,
      },
      movable: {
        free: false,
        color: movableColor,
        dests: interactive ? legalDests : new Map(),
        showDests: true,
        events: {
          after: (orig, dest) => {
            onMoveRef.current(orig as Square, dest as Square);
          },
        },
      },
    };

    api.set(config);
    api.setAutoShapes(shapes);
  }, [
    fen,
    orientation,
    turnColor,
    playerColor,
    legalDests,
    lastMove,
    checkSquare,
    interactive,
    animationMs,
    shapes,
  ]);

  return (
    <div
      className={`cm-board-wrapper cm-board-${boardTheme} ${blindfold ? 'cm-blindfold' : ''} relative aspect-square w-full max-w-[min(88vw,560px)] overflow-hidden rounded-xl border border-slate-700/80 shadow-2xl`}
    >
      <div ref={containerRef} data-testid="chessboard" className="h-full w-full" />
    </div>
  );
}
