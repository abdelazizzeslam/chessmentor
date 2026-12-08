import { describe, expect, it } from 'vitest';
import {
  createChessInstance,
  exportGamePgn,
  getCapturedPieces,
  getGameStatus,
  getLegalDests,
  importGamePgn,
  INITIAL_FEN,
  isPromotionMove,
  isValidFen,
  playUciMove,
  reconstructGameAtPly,
  tryPlayMove,
} from '../../src/chess/gameService';

describe('gameService (chess.js integration)', () => {
  it('validates legal dests from initial position', () => {
    const chess = createChessInstance();
    const dests = getLegalDests(chess);
    expect(dests.get('e2')).toEqual(expect.arrayContaining(['e3', 'e4']));
    expect(dests.get('g1')).toEqual(expect.arrayContaining(['f3', 'h3']));
    expect(dests.has('e1')).toBe(false);
  });

  it('detects Fool’s Mate checkmate correctly', () => {
    const chess = createChessInstance();
    expect(tryPlayMove(chess, 'f3')).not.toBeNull();
    expect(tryPlayMove(chess, 'e5')).not.toBeNull();
    expect(tryPlayMove(chess, 'g4')).not.toBeNull();
    expect(tryPlayMove(chess, 'Qh4#')).not.toBeNull();

    const status = getGameStatus(chess);
    expect(status.isOver).toBe(true);
    expect(status.reason).toBe('checkmate');
    expect(status.winner).toBe('b');
    expect(status.inCheck).toBe(true);
    expect(status.checkedKingSquare).toBe('e1');
  });

  it('detects stalemate correctly', () => {
    const chess = createChessInstance('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    const status = getGameStatus(chess);
    expect(status.isOver).toBe(true);
    expect(status.reason).toBe('stalemate');
    expect(status.winner).toBeNull();
  });

  it('handles kingside castling and rejects castling through check', () => {
    const legalCastle = createChessInstance('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(tryPlayMove(legalCastle, 'O-O')).not.toBeNull();
    expect(legalCastle.get('g1')?.type).toBe('k');
    expect(legalCastle.get('f1')?.type).toBe('r');

    // Rook on f2 attacks f1, blocking kingside castling
    const throughCheck = createChessInstance('4k3/8/8/8/8/8/5r2/R3K2R w KQ - 0 1');
    expect(tryPlayMove(throughCheck, 'O-O')).toBeNull();
  });

  it('handles en passant capture', () => {
    const chess = createChessInstance('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3');
    const move = tryPlayMove(chess, { from: 'e5', to: 'd6' });
    expect(move).not.toBeNull();
    expect(move?.isEnPassant()).toBe(true);
    expect(chess.get('d5')).toBeUndefined();
  });

  it('detects and executes all 4 pawn promotions via UCI', () => {
    for (const promo of ['q', 'r', 'b', 'n'] as const) {
      const chess = createChessInstance('7k/P7/8/8/8/8/8/7K w - - 0 1');
      expect(isPromotionMove(chess, 'a7', 'a8')).toBe(true);
      const move = playUciMove(chess, `a7a8${promo}`);
      expect(move).not.toBeNull();
      expect(chess.get('a8')?.type).toBe(promo);
    }
  });

  it('calculates captured pieces and material advantage', () => {
    const chess = createChessInstance('rnb1kbnr/pppppppp/8/8/8/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1');
    const summary = getCapturedPieces(chess);
    expect(summary.capturedByWhite).toEqual(['q']);
    expect(summary.capturedByBlack).toEqual(['p']);
    expect(summary.materialAdvantageWhite).toBe(8);
  });

  it('validates FEN and supports PGN round-trip export/import and ply reconstruction', () => {
    expect(isValidFen(INITIAL_FEN).ok).toBe(true);
    expect(isValidFen('invalid fen').ok).toBe(false);

    const moves = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'];
    const pgn = exportGamePgn(moves, INITIAL_FEN, {
      whiteName: 'Player',
      blackName: 'Stockfish 19',
      result: '*',
    });
    const imported = importGamePgn(pgn);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.moves.map((m) => m.san)).toEqual(moves);
    }

    const atPly3 = reconstructGameAtPly(moves, 3);
    expect(atPly3.chess.history()).toEqual(['e4', 'e5', 'Nf3']);
    expect(atPly3.lastMove).toEqual(['g1', 'f3']);
  });
});
