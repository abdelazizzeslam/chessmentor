import { Chess, type Color, type Move, type PieceSymbol, type Square, validateFen } from 'chess.js';
import type * as cg from '@lichess-org/chessground/types';

export type { Color, Move, PieceSymbol, Square };

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export type GameEndReason =
  | 'playing'
  | 'checkmate'
  | 'stalemate'
  | 'threefold'
  | 'insufficient'
  | 'fiftyMove'
  | 'draw'
  | 'resignation'
  | 'timeout'
  | 'agreement';

export interface GameStatusInfo {
  isOver: boolean;
  reason: GameEndReason;
  winner: Color | null;
  inCheck: boolean;
  checkedKingSquare: cg.Key | null;
}

export interface CapturedSummary {
  capturedByWhite: PieceSymbol[];
  capturedByBlack: PieceSymbol[];
  materialAdvantageWhite: number;
}

export interface PgnExportMeta {
  whiteName: string;
  blackName: string;
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  date?: string;
  timeControl?: string;
  termination?: string;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const STARTING_COUNTS: Record<Exclude<PieceSymbol, 'k'>, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

export function createChessInstance(fen?: string): Chess {
  if (!fen) return new Chess();
  const check = validateFen(fen);
  if (!check.ok) {
    throw new Error(check.error ?? 'Invalid FEN string');
  }
  return new Chess(fen);
}

export function isValidFen(fen: string): { ok: boolean; error?: string } {
  return validateFen(fen);
}

export function getLegalDests(chess: Chess): Map<cg.Key, cg.Key[]> {
  const dests = new Map<cg.Key, cg.Key[]>();
  const verboseMoves = chess.moves({ verbose: true });
  for (const move of verboseMoves) {
    const from = move.from as cg.Key;
    const to = move.to as cg.Key;
    const existing = dests.get(from);
    if (existing) {
      if (!existing.includes(to)) {
        existing.push(to);
      }
    } else {
      dests.set(from, [to]);
    }
  }
  return dests;
}

export function isPromotionMove(chess: Chess, from: Square, to: Square): boolean {
  const moves = chess.moves({ verbose: true, square: from });
  return moves.some((m) => m.to === to && Boolean(m.promotion));
}

export function tryPlayMove(
  chess: Chess,
  move: { from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n' } | string,
): Move | null {
  try {
    return chess.move(move);
  } catch {
    return null;
  }
}

export function playUciMove(chess: Chess, uci: string): Move | null {
  const trimmed = uci.trim();
  if (trimmed.length < 4 || trimmed.length > 5) return null;
  const from = trimmed.slice(0, 2);
  const to = trimmed.slice(2, 4);
  const promoChar = trimmed[4];
  const promotion =
    promoChar === 'q' || promoChar === 'r' || promoChar === 'b' || promoChar === 'n'
      ? promoChar
      : undefined;
  return tryPlayMove(chess, promotion ? { from, to, promotion } : { from, to });
}

export function findKingSquare(chess: Chess, color: Color): cg.Key | null {
  const squares = chess.findPiece({ type: 'k', color });
  return squares[0] ? squares[0] : null;
}

export function getGameStatus(chess: Chess): GameStatusInfo {
  const inCheck = chess.inCheck();
  const checkedKingSquare = inCheck ? findKingSquare(chess, chess.turn()) : null;

  if (chess.isCheckmate()) {
    const winner: Color = chess.turn() === 'w' ? 'b' : 'w';
    return {
      isOver: true,
      reason: 'checkmate',
      winner,
      inCheck: true,
      checkedKingSquare,
    };
  }

  if (chess.isStalemate()) {
    return { isOver: true, reason: 'stalemate', winner: null, inCheck: false, checkedKingSquare: null };
  }

  if (chess.isThreefoldRepetition()) {
    return { isOver: true, reason: 'threefold', winner: null, inCheck, checkedKingSquare };
  }

  if (chess.isInsufficientMaterial()) {
    return {
      isOver: true,
      reason: 'insufficient',
      winner: null,
      inCheck: false,
      checkedKingSquare: null,
    };
  }

  if (chess.isDrawByFiftyMoves()) {
    return { isOver: true, reason: 'fiftyMove', winner: null, inCheck, checkedKingSquare };
  }

  if (chess.isDraw()) {
    return { isOver: true, reason: 'draw', winner: null, inCheck, checkedKingSquare };
  }

  return {
    isOver: false,
    reason: 'playing',
    winner: null,
    inCheck,
    checkedKingSquare,
  };
}

export function getCapturedPieces(chess: Chess): CapturedSummary {
  const remainingWhite: Record<PieceSymbol, number> = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
  const remainingBlack: Record<PieceSymbol, number> = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      if (cell.color === 'w') {
        remainingWhite[cell.type] += 1;
      } else {
        remainingBlack[cell.type] += 1;
      }
    }
  }

  const order: Array<Exclude<PieceSymbol, 'k'>> = ['q', 'r', 'b', 'n', 'p'];
  const capturedByWhite: PieceSymbol[] = [];
  const capturedByBlack: PieceSymbol[] = [];

  for (const piece of order) {
    const blackMissing = Math.max(0, STARTING_COUNTS[piece] - remainingBlack[piece]);
    for (let i = 0; i < blackMissing; i += 1) {
      capturedByWhite.push(piece);
    }
    const whiteMissing = Math.max(0, STARTING_COUNTS[piece] - remainingWhite[piece]);
    for (let i = 0; i < whiteMissing; i += 1) {
      capturedByBlack.push(piece);
    }
  }

  let whiteMaterial = 0;
  let blackMaterial = 0;
  for (const piece of order) {
    whiteMaterial += remainingWhite[piece] * PIECE_VALUES[piece];
    blackMaterial += remainingBlack[piece] * PIECE_VALUES[piece];
  }

  return {
    capturedByWhite,
    capturedByBlack,
    materialAdvantageWhite: whiteMaterial - blackMaterial,
  };
}

export function exportGamePgn(movesSan: string[], initialFen: string, meta: PgnExportMeta): string {
  const game = createChessInstance(initialFen !== INITIAL_FEN ? initialFen : undefined);
  for (const san of movesSan) {
    const moved = tryPlayMove(game, san);
    if (!moved) break;
  }

  game.setHeader('Event', 'ChessMentor Match');
  game.setHeader('Site', 'ChessMentor Offline');
  game.setHeader('Date', meta.date ?? new Date().toISOString().slice(0, 10).replace(/-/g, '.'));
  game.setHeader('White', meta.whiteName);
  game.setHeader('Black', meta.blackName);
  game.setHeader('Result', meta.result);
  if (meta.timeControl) {
    game.setHeader('TimeControl', meta.timeControl);
  }
  if (meta.termination) {
    game.setHeader('Termination', meta.termination);
  }
  if (initialFen !== INITIAL_FEN) {
    game.setHeader('SetUp', '1');
    game.setHeader('FEN', initialFen);
  }

  return game.pgn({ maxWidth: 80, newline: '\n' });
}

export function importGamePgn(pgn: string): {
  ok: true;
  chess: Chess;
  headers: Record<string, string>;
  moves: Move[];
} | {
  ok: false;
  error: string;
} {
  try {
    const game = new Chess();
    game.loadPgn(pgn, { strict: false });
    const moves = game.history({ verbose: true });
    return {
      ok: true,
      chess: game,
      headers: game.getHeaders(),
      moves,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid PGN',
    };
  }
}

export function reconstructGameAtPly(
  movesSan: string[],
  ply: number,
  initialFen = INITIAL_FEN,
): { chess: Chess; lastMove: [cg.Key, cg.Key] | undefined } {
  const game = createChessInstance(initialFen !== INITIAL_FEN ? initialFen : undefined);
  const clampedPly = Math.max(0, Math.min(ply, movesSan.length));
  let lastMove: [cg.Key, cg.Key] | undefined;

  for (let i = 0; i < clampedPly; i += 1) {
    const san = movesSan[i];
    if (!san) break;
    const moved = tryPlayMove(game, san);
    if (!moved) break;
    if (i === clampedPly - 1) {
      lastMove = [moved.from, moved.to];
    }
  }

  return { chess: game, lastMove };
}
