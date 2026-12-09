import { create } from 'zustand';
import {
  createChessInstance,
  exportGamePgn,
  getCapturedPieces,
  getGameStatus,
  getLegalDests,
  INITIAL_FEN,
  isPromotionMove,
  playUciMove,
  reconstructGameAtPly,
  tryPlayMove,
  type CapturedSummary,
  type Color,
  type GameEndReason,
} from '../chess/gameService';
import {
  scoreToExpectedScore,
  toWhiteScore,
  type EngineScore,
} from '../chess/evalUtils';
import { ACHIEVEMENT_IDS, unlockAchievement } from '../db/repositories/achievementsRepo';
import { saveCompletedGame } from '../db/repositories/gamesRepo';
import {
  loadActiveMatchSnapshot,
  saveActiveMatchSnapshot,
  type ActiveMatchSnapshot,
} from '../db/repositories/settingsRepo';
import type { DifficultyLevel, GameRecord, MoveRecord } from '../db/schema';
import { LEVEL_CONFIGS } from '../engine/difficultyPolicy';
import { engineManager } from '../engine/engineManager';
import { playChessSound, triggerHaptic } from '../utils/soundEffects';
import { useSettingsStore } from './settingsStore';
import { useTeacherStore } from './teacherStore';
import type * as cg from '@lichess-org/chessground/types';
import type { Square } from 'chess.js';

export type PlayMode = 'normal' | 'teacher' | 'carlsen' | 'max' | 'odds' | 'blindfold';

export interface StartMatchConfig {
  mode: PlayMode;
  difficultyLevel: DifficultyLevel;
  colorChoice: 'w' | 'b' | 'random';
  baseMinutes: number;
  incrementSec: number;
  isUnlimited: boolean;
  timeControlLabel: string;
  evalBarVisible: boolean;
  takebackAllowed: boolean;
  moveConfirmation: boolean;
  customInitialFen?: string;
}

export interface PendingMoveChoice {
  from: Square;
  to: Square;
  promotion?: 'q' | 'r' | 'b' | 'n';
  needsPromotionPicker: boolean;
}

interface ActiveMatchState {
  matchActive: boolean;
  uuid: string;
  mode: PlayMode;
  difficultyLevel: DifficultyLevel;
  playerColor: Color;
  orientation: 'white' | 'black';
  initialFen: string;
  currentFen: string;
  movesSan: string[];
  movesUci: string[];
  moveRecords: Array<Omit<MoveRecord, 'id' | 'gameId'>>;
  viewingPly: number;
  lastMove: [cg.Key, cg.Key] | undefined;
  legalDests: Map<cg.Key, cg.Key[]>;
  turn: Color;
  inCheck: boolean;
  checkedKingSquare: cg.Key | null;
  captured: CapturedSummary;
  evalBarVisible: boolean;
  takebackAllowed: boolean;
  moveConfirmation: boolean;
  latestWhiteScore: EngineScore | null;
  engineThinking: boolean;
  isUnlimited: boolean;
  baseMs: number;
  incrementMs: number;
  whiteMs: number;
  blackMs: number;
  timeControlLabel: string;
  startedAt: number;
  isGameOver: boolean;
  result: '1-0' | '0-1' | '1/2-1/2' | null;
  endReason: GameEndReason;
  carlsenUnlockedBanner: boolean;
  drawNotice: string | null;
  pendingMove: PendingMoveChoice | null;
  recoverableSnapshot: ActiveMatchSnapshot | null;

  checkRecoverableMatch: () => Promise<void>;
  discardRecoverableMatch: () => Promise<void>;
  resumeRecoverableMatch: () => Promise<void>;
  startMatch: (config: StartMatchConfig) => Promise<void>;
  attemptUserMove: (from: Square, to: Square) => Promise<void>;
  selectPromotionPiece: (piece: 'q' | 'r' | 'b' | 'n') => Promise<void>;
  confirmPendingMove: () => Promise<void>;
  cancelPendingMove: () => void;
  playAnywayAfterBlunderWarning: () => Promise<void>;
  takeback: () => Promise<void>;
  resign: () => Promise<void>;
  offerDraw: () => Promise<void>;
  tickClock: (elapsedMs: number) => void;
  flipBoard: () => void;
  setViewingPly: (ply: number) => void;
  exitToSetup: () => void;
  buildCurrentPgn: () => string;
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cm-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

const emptyCaptured: CapturedSummary = {
  capturedByWhite: [],
  capturedByBlack: [],
  materialAdvantageWhite: 0,
};

export const useGameStore = create<ActiveMatchState>((set, get) => ({
  matchActive: false,
  uuid: '',
  mode: 'normal',
  difficultyLevel: 1,
  playerColor: 'w',
  orientation: 'white',
  initialFen: INITIAL_FEN,
  currentFen: INITIAL_FEN,
  movesSan: [],
  movesUci: [],
  moveRecords: [],
  viewingPly: 0,
  lastMove: undefined,
  legalDests: new Map(),
  turn: 'w',
  inCheck: false,
  checkedKingSquare: null,
  captured: emptyCaptured,
  evalBarVisible: false,
  takebackAllowed: true,
  moveConfirmation: false,
  latestWhiteScore: null,
  engineThinking: false,
  isUnlimited: false,
  baseMs: 300_000,
  incrementMs: 3_000,
  whiteMs: 300_000,
  blackMs: 300_000,
  timeControlLabel: '5+3',
  startedAt: 0,
  isGameOver: false,
  result: null,
  endReason: 'playing',
  carlsenUnlockedBanner: false,
  drawNotice: null,
  pendingMove: null,
  recoverableSnapshot: null,

  checkRecoverableMatch: async () => {
    const snap = await loadActiveMatchSnapshot();
    set({ recoverableSnapshot: snap });
  },

  discardRecoverableMatch: async () => {
    await saveActiveMatchSnapshot(null);
    set({ recoverableSnapshot: null });
  },

  resumeRecoverableMatch: async () => {
    const snap = get().recoverableSnapshot;
    if (!snap) return;
    const { settings } = useSettingsStore.getState();

    const { chess, lastMove } = reconstructGameAtPly(snap.movesSan, snap.movesSan.length, snap.initialFen);
    const status = getGameStatus(chess);
    const moveRecords: Array<Omit<MoveRecord, 'id' | 'gameId'>> = chess
      .history({ verbose: true })
      .map((m, idx) => ({
        ply: idx + 1,
        san: m.san,
        uci: m.lan,
        fenBefore: m.before,
        fenAfter: m.after,
      }));

    set({
      matchActive: true,
      uuid: snap.uuid,
      mode: snap.mode,
      difficultyLevel: snap.difficultyLevel as DifficultyLevel,
      playerColor: snap.playerColor,
      orientation: snap.playerColor === 'w' ? 'white' : 'black',
      initialFen: snap.initialFen,
      currentFen: chess.fen(),
      movesSan: snap.movesSan,
      movesUci: snap.movesUci,
      moveRecords,
      viewingPly: snap.movesSan.length,
      lastMove,
      legalDests: chess.turn() === snap.playerColor && !status.isOver ? getLegalDests(chess) : new Map(),
      turn: chess.turn(),
      inCheck: status.inCheck,
      checkedKingSquare: status.checkedKingSquare,
      captured: getCapturedPieces(chess),
      evalBarVisible: settings.evalBarEnabled,
      takebackAllowed: settings.takebackEnabled,
      moveConfirmation: settings.moveConfirmation,
      latestWhiteScore: null,
      engineThinking: false,
      isUnlimited: snap.isUnlimited,
      baseMs: snap.baseMs,
      incrementMs: snap.incrementMs,
      whiteMs: snap.whiteMs,
      blackMs: snap.blackMs,
      timeControlLabel: snap.timeControlLabel,
      startedAt: snap.startedAt,
      isGameOver: status.isOver,
      result: status.isOver
        ? status.winner === 'w'
          ? '1-0'
          : status.winner === 'b'
            ? '0-1'
            : '1/2-1/2'
        : null,
      endReason: status.reason,
      carlsenUnlockedBanner: false,
      drawNotice: null,
      pendingMove: null,
      recoverableSnapshot: null,
    });

    await engineManager.newGame();
    if (!status.isOver && chess.turn() !== snap.playerColor) {
      void triggerEngineTurn(get, set);
    }
  },

  startMatch: async (config) => {
    engineManager.cancelAll();
    const { settings } = useSettingsStore.getState();

    const playerColor: Color =
      config.colorChoice === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : config.colorChoice;

    const startFen = config.customInitialFen?.trim() || INITIAL_FEN;
    const chess = createChessInstance(startFen !== INITIAL_FEN ? startFen : undefined);
    const baseMs = config.isUnlimited ? 0 : Math.max(10_000, config.baseMinutes * 60_000);
    const incrementMs = config.isUnlimited ? 0 : Math.max(0, config.incrementSec * 1_000);
    const uuid = generateUuid();
    const now = Date.now();

    await saveActiveMatchSnapshot({
      uuid,
      mode: config.mode === 'teacher' ? 'teacher' : config.mode === 'carlsen' ? 'carlsen' : config.mode === 'max' ? 'max' : 'normal',
      difficultyLevel: config.difficultyLevel,
      playerColor,
      initialFen: startFen,
      movesSan: [],
      movesUci: [],
      whiteMs: baseMs,
      blackMs: baseMs,
      baseMs,
      incrementMs,
      isUnlimited: config.isUnlimited,
      timeControlLabel: config.timeControlLabel,
      startedAt: now,
      updatedAt: now,
    });

    set({
      matchActive: true,
      uuid,
      mode: config.mode,
      difficultyLevel: config.difficultyLevel,
      playerColor,
      orientation: playerColor === 'w' ? 'white' : 'black',
      initialFen: startFen,
      currentFen: chess.fen(),
      movesSan: [],
      movesUci: [],
      moveRecords: [],
      viewingPly: 0,
      lastMove: undefined,
      legalDests: chess.turn() === playerColor ? getLegalDests(chess) : new Map(),
      turn: chess.turn(),
      inCheck: false,
      checkedKingSquare: null,
      captured: emptyCaptured,
      evalBarVisible: config.evalBarVisible,
      takebackAllowed: config.takebackAllowed,
      moveConfirmation: config.moveConfirmation,
      latestWhiteScore: null,
      engineThinking: false,
      isUnlimited: config.isUnlimited,
      baseMs,
      incrementMs,
      whiteMs: baseMs,
      blackMs: baseMs,
      timeControlLabel: config.timeControlLabel,
      startedAt: now,
      isGameOver: false,
      result: null,
      endReason: 'playing',
      carlsenUnlockedBanner: false,
      drawNotice: null,
      pendingMove: null,
      recoverableSnapshot: null,
    });

    await engineManager.initialize({
      preference: settings.engineBuildPreference,
      threads: settings.threads,
      hashMb: settings.hashMb,
    });
    await engineManager.newGame();

    if (chess.turn() !== playerColor) {
      void triggerEngineTurn(get, set);
    } else if (config.mode === 'teacher') {
      useTeacherStore.getState().resetTeacherState();
      void useTeacherStore.getState().analyzeTurn(chess.fen(), [], startFen);
    } else {
      useTeacherStore.getState().resetTeacherState();
    }
  },

  attemptUserMove: async (from, to) => {
    const state = get();
    if (!state.matchActive || state.isGameOver || state.engineThinking) return;
    if (state.viewingPly !== state.movesSan.length) return;
    if (state.turn !== state.playerColor) return;

    const chess = createChessInstance(state.currentFen);
    if (isPromotionMove(chess, from, to)) {
      set({
        pendingMove: {
          from,
          to,
          needsPromotionPicker: true,
        },
      });
      return;
    }

    if (state.moveConfirmation) {
      set({
        pendingMove: {
          from,
          to,
          needsPromotionPicker: false,
        },
      });
      return;
    }

    await commitUserMove(get, set, from, to);
  },

  selectPromotionPiece: async (piece) => {
    const state = get();
    const pending = state.pendingMove;
    if (!pending) return;

    if (state.moveConfirmation) {
      set({
        pendingMove: {
          ...pending,
          promotion: piece,
          needsPromotionPicker: false,
        },
      });
      return;
    }

    set({ pendingMove: null });
    await commitUserMove(get, set, pending.from, pending.to, piece);
  },

  confirmPendingMove: async () => {
    const pending = get().pendingMove;
    if (!pending || pending.needsPromotionPicker) return;
    set({ pendingMove: null });
    await commitUserMove(get, set, pending.from, pending.to, pending.promotion);
  },

  cancelPendingMove: () => {
    set({ pendingMove: null });
  },

  playAnywayAfterBlunderWarning: async () => {
    const tState = useTeacherStore.getState();
    const action = tState.pendingBlunderAction;
    tState.clearBlunderWarning();
    if (!action) return;
    await commitUserMove(get, set, action.from as Square, action.to as Square, action.promotion, true);
  },

  takeback: async () => {
    const state = get();
    if (!state.matchActive || state.isGameOver || !state.takebackAllowed) return;
    if (state.movesSan.length === 0) return;

    engineManager.cancelAll();
    const removeCount =
      state.turn === state.playerColor && state.movesSan.length >= 2 ? 2 : 1;
    const nextMovesSan = state.movesSan.slice(0, state.movesSan.length - removeCount);
    const nextMovesUci = state.movesUci.slice(0, state.movesUci.length - removeCount);
    const nextMoveRecords = state.moveRecords.slice(0, state.moveRecords.length - removeCount);

    const { chess, lastMove } = reconstructGameAtPly(nextMovesSan, nextMovesSan.length, state.initialFen);
    const status = getGameStatus(chess);

    set({
      currentFen: chess.fen(),
      movesSan: nextMovesSan,
      movesUci: nextMovesUci,
      moveRecords: nextMoveRecords,
      viewingPly: nextMovesSan.length,
      lastMove,
      legalDests: chess.turn() === state.playerColor ? getLegalDests(chess) : new Map(),
      turn: chess.turn(),
      inCheck: status.inCheck,
      checkedKingSquare: status.checkedKingSquare,
      captured: getCapturedPieces(chess),
      engineThinking: false,
      pendingMove: null,
      drawNotice: null,
    });

    await persistActiveSnapshot(get());
    if (state.mode === 'teacher' && chess.turn() === state.playerColor && !status.isOver) {
      void useTeacherStore
        .getState()
        .analyzeTurn(chess.fen(), nextMovesSan, state.initialFen);
    }
    if (chess.turn() !== state.playerColor && !status.isOver) {
      void triggerEngineTurn(get, set);
    }
  },

  resign: async () => {
    const state = get();
    if (!state.matchActive || state.isGameOver) return;
    engineManager.cancelAll();
    const result: '1-0' | '0-1' = state.playerColor === 'w' ? '0-1' : '1-0';
    await finalizeMatch(get, set, result, 'resignation');
  },

  offerDraw: async () => {
    const state = get();
    if (!state.matchActive || state.isGameOver || state.engineThinking) return;
    const chess = createChessInstance(state.currentFen);

    if (chess.isDraw() || chess.isThreefoldRepetition() || chess.isDrawByFiftyMoves()) {
      await finalizeMatch(get, set, '1/2-1/2', 'agreement');
      return;
    }

    // Evaluate quickly from engine's perspective to decide draw acceptance fairly
    const res = await engineManager.searchPosition({
      fen: state.currentFen,
      multiPv: 1,
      movetimeMs: 250,
      priority: 'blunder',
    });
    const score = res.lines[0]?.score;
    const engineColor: Color = state.playerColor === 'w' ? 'b' : 'w';
    if (score && state.movesSan.length >= 20) {
      const whiteScore = toWhiteScore(score, chess.turn());
      const enginePerspectiveCp =
        whiteScore.type === 'cp'
          ? engineColor === 'w'
            ? whiteScore.cp
            : -whiteScore.cp
          : whiteScore.moves > 0
            ? engineColor === 'w'
              ? 1500
              : -1500
            : engineColor === 'w'
              ? -1500
              : 1500;
      const exp = scoreToExpectedScore({
        type: 'cp',
        cp: enginePerspectiveCp,
        perspective: 'mover',
      });
      if (exp <= 52) {
        await finalizeMatch(get, set, '1/2-1/2', 'agreement');
        return;
      }
    }

    const { settings } = useSettingsStore.getState();
    set({
      drawNotice:
        settings.language === 'ar'
          ? 'المحرك رفض التعادل لأن الموقف لا يزال متوتراً'
          : 'Engine declined draw (position is not equal)',
    });
  },

  tickClock: (elapsedMs) => {
    const state = get();
    if (!state.matchActive || state.isGameOver || state.isUnlimited || elapsedMs <= 0) return;

    if (state.turn === 'w') {
      const nextWhite = Math.max(0, state.whiteMs - elapsedMs);
      if (nextWhite === 0) {
        set({ whiteMs: 0 });
        void finalizeMatch(get, set, '0-1', 'timeout');
        return;
      }
      set({ whiteMs: nextWhite });
    } else {
      const nextBlack = Math.max(0, state.blackMs - elapsedMs);
      if (nextBlack === 0) {
        set({ blackMs: 0 });
        void finalizeMatch(get, set, '1-0', 'timeout');
        return;
      }
      set({ blackMs: nextBlack });
    }
  },

  flipBoard: () => {
    set((s) => ({ orientation: s.orientation === 'white' ? 'black' : 'white' }));
  },

  setViewingPly: (ply) => {
    const state = get();
    const clamped = Math.max(0, Math.min(ply, state.movesSan.length));
    set({ viewingPly: clamped, pendingMove: null });
  },

  exitToSetup: () => {
    engineManager.cancelAll();
    set({ matchActive: false, engineThinking: false, pendingMove: null, drawNotice: null });
  },

  buildCurrentPgn: () => {
    const state = get();
    const cfg = LEVEL_CONFIGS[state.difficultyLevel];
    const engineLabel = `Stockfish 19 L${cfg.level} (${cfg.nameEn})`;
    const whiteName = state.playerColor === 'w' ? 'Player' : engineLabel;
    const blackName = state.playerColor === 'b' ? 'Player' : engineLabel;
    return exportGamePgn(state.movesSan, state.initialFen, {
      whiteName,
      blackName,
      result: state.result ?? '*',
      timeControl: state.timeControlLabel,
      termination: state.endReason !== 'playing' ? state.endReason : undefined,
    });
  },
}));

async function persistActiveSnapshot(state: ActiveMatchState): Promise<void> {
  if (!state.matchActive || state.isGameOver) {
    await saveActiveMatchSnapshot(null);
    return;
  }
  await saveActiveMatchSnapshot({
    uuid: state.uuid,
    mode: state.mode,
    difficultyLevel: state.difficultyLevel,
    playerColor: state.playerColor,
    initialFen: state.initialFen,
    movesSan: state.movesSan,
    movesUci: state.movesUci,
    whiteMs: state.whiteMs,
    blackMs: state.blackMs,
    baseMs: state.baseMs,
    incrementMs: state.incrementMs,
    isUnlimited: state.isUnlimited,
    timeControlLabel: state.timeControlLabel,
    startedAt: state.startedAt,
    updatedAt: Date.now(),
  });
}

async function commitUserMove(
  get: () => ActiveMatchState,
  set: (partial: Partial<ActiveMatchState>) => void,
  from: Square,
  to: Square,
  promotion?: 'q' | 'r' | 'b' | 'n',
  bypassBlunderGuard = false,
): Promise<void> {
  const state = get();
  if (state.mode === 'teacher' && !bypassBlunderGuard) {
    const blocked = await useTeacherStore.getState().checkBlunderBeforeMove({
      fenBefore: state.currentFen,
      from,
      to,
      promotion,
    });
    if (blocked) return;
  }

  const chess = createChessInstance(state.currentFen);
  const fenBefore = chess.fen();
  const moved = tryPlayMove(chess, promotion ? { from, to, promotion } : { from, to });
  if (!moved) return;

  const { settings } = useSettingsStore.getState();
  const status = getGameStatus(chess);

  if (status.isOver) {
    playChessSound('gameOver', settings.soundEnabled);
  } else if (status.inCheck) {
    playChessSound('check', settings.soundEnabled);
  } else if (moved.isKingsideCastle() || moved.isQueensideCastle()) {
    playChessSound('castle', settings.soundEnabled);
  } else if (moved.isCapture()) {
    playChessSound('capture', settings.soundEnabled);
  } else {
    playChessSound('move', settings.soundEnabled);
  }
  triggerHaptic(settings.hapticsEnabled);

  const nextWhiteMs =
    !state.isUnlimited && state.playerColor === 'w'
      ? state.whiteMs + state.incrementMs
      : state.whiteMs;
  const nextBlackMs =
    !state.isUnlimited && state.playerColor === 'b'
      ? state.blackMs + state.incrementMs
      : state.blackMs;

  const moveRecord: Omit<MoveRecord, 'id' | 'gameId'> = {
    ply: state.movesSan.length + 1,
    san: moved.san,
    uci: moved.lan,
    fenBefore: moved.before,
    fenAfter: moved.after,
    clockRemainingMs: state.playerColor === 'w' ? nextWhiteMs : nextBlackMs,
  };

  const nextSan = [...state.movesSan, moved.san];
  const nextUci = [...state.movesUci, moved.lan];
  const nextRecords = [...state.moveRecords, moveRecord];

  set({
    currentFen: chess.fen(),
    movesSan: nextSan,
    movesUci: nextUci,
    moveRecords: nextRecords,
    viewingPly: nextSan.length,
    lastMove: [moved.from, moved.to],
    legalDests: new Map(),
    turn: chess.turn(),
    inCheck: status.inCheck,
    checkedKingSquare: status.checkedKingSquare,
    captured: getCapturedPieces(chess),
    whiteMs: nextWhiteMs,
    blackMs: nextBlackMs,
    drawNotice: null,
  });

  if (status.isOver) {
    const result: '1-0' | '0-1' | '1/2-1/2' =
      status.winner === 'w' ? '1-0' : status.winner === 'b' ? '0-1' : '1/2-1/2';
    await finalizeMatch(get, set, result, status.reason);
    return;
  }

  await persistActiveSnapshot(get());
  if (state.mode === 'teacher') {
    await useTeacherStore.getState().evaluateUserMoveAndClassify({
      fenBefore,
      fenAfter: chess.fen(),
      playedSan: moved.san,
      playedUci: moved.lan,
      movesSanAfter: nextSan,
      initialFen: state.initialFen,
    });
  }
  await triggerEngineTurn(get, set);
}

async function triggerEngineTurn(
  get: () => ActiveMatchState,
  set: (partial: Partial<ActiveMatchState>) => void,
): Promise<void> {
  const state = get();
  if (!state.matchActive || state.isGameOver) return;
  if (state.turn === state.playerColor) return;

  const targetMatchUuid = state.uuid;
  const targetFen = state.currentFen;
  const { settings } = useSettingsStore.getState();

  set({ engineThinking: true });

  try {
    const engineMove = await engineManager.computeOpponentMove({
      fen: targetFen,
      level: state.difficultyLevel,
      deviceProfile: settings.deviceSearchProfile,
      l10SearchTimeMs: settings.l10SearchTimeMs,
    });

    const fresh = get();
    if (
      engineMove.cancelled ||
      !fresh.matchActive ||
      fresh.uuid !== targetMatchUuid ||
      fresh.currentFen !== targetFen ||
      fresh.isGameOver
    ) {
      set({ engineThinking: false });
      return;
    }

    const chess = createChessInstance(fresh.currentFen);
    const sideBefore = chess.turn();
    const moved = playUciMove(chess, engineMove.moveUci);
    if (!moved) {
      set({ engineThinking: false });
      return;
    }

    const status = getGameStatus(chess);
    const whiteScore = engineMove.score ? toWhiteScore(engineMove.score, sideBefore) : null;

    if (status.isOver) {
      playChessSound('gameOver', settings.soundEnabled);
    } else if (status.inCheck) {
      playChessSound('check', settings.soundEnabled);
    } else if (moved.isKingsideCastle() || moved.isQueensideCastle()) {
      playChessSound('castle', settings.soundEnabled);
    } else if (moved.isCapture()) {
      playChessSound('capture', settings.soundEnabled);
    } else {
      playChessSound('move', settings.soundEnabled);
    }

    const nextWhiteMs =
      !fresh.isUnlimited && sideBefore === 'w'
        ? fresh.whiteMs + fresh.incrementMs
        : fresh.whiteMs;
    const nextBlackMs =
      !fresh.isUnlimited && sideBefore === 'b'
        ? fresh.blackMs + fresh.incrementMs
        : fresh.blackMs;

    const moveRecord: Omit<MoveRecord, 'id' | 'gameId'> = {
      ply: fresh.movesSan.length + 1,
      san: moved.san,
      uci: moved.lan,
      fenBefore: moved.before,
      fenAfter: moved.after,
      clockRemainingMs: sideBefore === 'w' ? nextWhiteMs : nextBlackMs,
      evalBefore: whiteScore ?? undefined,
    };

    const nextSan = [...fresh.movesSan, moved.san];
    const nextUci = [...fresh.movesUci, moved.lan];
    const nextRecords = [...fresh.moveRecords, moveRecord];
    const isAtLive = fresh.viewingPly === fresh.movesSan.length;

    set({
      currentFen: chess.fen(),
      movesSan: nextSan,
      movesUci: nextUci,
      moveRecords: nextRecords,
      viewingPly: isAtLive ? nextSan.length : fresh.viewingPly,
      lastMove: [moved.from, moved.to],
      legalDests: status.isOver ? new Map() : getLegalDests(chess),
      turn: chess.turn(),
      inCheck: status.inCheck,
      checkedKingSquare: status.checkedKingSquare,
      captured: getCapturedPieces(chess),
      latestWhiteScore: whiteScore ?? fresh.latestWhiteScore,
      engineThinking: false,
      whiteMs: nextWhiteMs,
      blackMs: nextBlackMs,
    });

    if (status.isOver) {
      const result: '1-0' | '0-1' | '1/2-1/2' =
        status.winner === 'w' ? '1-0' : status.winner === 'b' ? '0-1' : '1/2-1/2';
      await finalizeMatch(get, set, result, status.reason);
      return;
    }

    await persistActiveSnapshot(get());

    if (fresh.mode === 'teacher') {
      const tStore = useTeacherStore.getState();
      tStore.updateOpponentExplanation({
        fenBefore: targetFen,
        fenAfter: chess.fen(),
        moveSan: moved.san,
        moveFrom: moved.from,
        moveTo: moved.to,
        isFastTimeControl: !fresh.isUnlimited && fresh.baseMs <= 180_000,
      });
      void tStore.analyzeTurn(chess.fen(), nextSan, fresh.initialFen);
    }
  } catch {
    set({ engineThinking: false });
  }
}

async function finalizeMatch(
  get: () => ActiveMatchState,
  set: (partial: Partial<ActiveMatchState>) => void,
  result: '1-0' | '0-1' | '1/2-1/2',
  endReason: GameEndReason,
): Promise<void> {
  const state = get();
  const cfg = LEVEL_CONFIGS[state.difficultyLevel];
  const engineLabel = `Stockfish 19 L${cfg.level} (${cfg.nameEn})`;
  const pgn = exportGamePgn(state.movesSan, state.initialFen, {
    whiteName: state.playerColor === 'w' ? 'Player' : engineLabel,
    blackName: state.playerColor === 'b' ? 'Player' : engineLabel,
    result,
    timeControl: state.timeControlLabel,
    termination: endReason,
  });

  const record: GameRecord = {
    uuid: state.uuid,
    playedAt: Date.now(),
    mode: state.mode,
    difficultyLevel: state.difficultyLevel,
    playerColor: state.playerColor,
    result,
    endReason,
    initialFen: state.initialFen,
    finalFen: state.currentFen,
    pgn,
    movesSan: state.movesSan,
    totalPlies: state.movesSan.length,
    timeControlLabel: state.timeControlLabel,
    durationMs: Math.max(0, Date.now() - state.startedAt),
    engineBuildUsed: engineManager.getStatus().activeBuild,
  };

  await saveCompletedGame(record, state.moveRecords);
  await saveActiveMatchSnapshot(null);

  const playerWon =
    (result === '1-0' && state.playerColor === 'w') ||
    (result === '0-1' && state.playerColor === 'b');

  await unlockAchievement(ACHIEVEMENT_IDS.FIRST_GAME_COMPLETED);
  let carlsenUnlocked = false;
  if (playerWon && state.difficultyLevel === 9) {
    const res = await unlockAchievement(ACHIEVEMENT_IDS.CARLSEN_CHALLENGE_FIRST_WIN, {
      gameUuid: state.uuid,
    });
    carlsenUnlocked = res.unlockedNow;
  }

  set({
    isGameOver: true,
    result,
    endReason,
    legalDests: new Map(),
    engineThinking: false,
    pendingMove: null,
    carlsenUnlockedBanner: carlsenUnlocked,
  });
}
