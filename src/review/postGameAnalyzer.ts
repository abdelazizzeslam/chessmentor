import { Chess, type Color } from 'chess.js';
import {
  computeGameAccuracy,
  scoreToExpectedScore,
  toMoverScore,
  toWhiteScore,
  type AccuracyMoveSample,
  type EngineScore,
} from '../chess/evalUtils';
import { buildPositionFactsForCandidate } from '../chess/detectors/featureExtractor';
import { classifyMove, type MoveClassification } from '../chess/moveClassifier';
import {
  ensureOpeningDatasetsLoaded,
  isPositionInOpeningBook,
  recognizeOpeningFromMoves,
} from '../chess/openingRecognizer';
import { explainInaccurateMove } from '../coaching/offlineExplainer';
import {
  db,
  type ChessMentorDB,
  type GameRecord,
  type LanguageCode,
  type MistakeRecord,
  type MoveRecord,
} from '../db/schema';
import { engineManager } from '../engine/engineManager';

export interface ClassificationTally {
  brilliant: number;
  best: number;
  excellent: number;
  good: number;
  book: number;
  inaccuracy: number;
  mistake: number;
  blunder: number;
}

export interface CriticalMomentItem {
  ply: number;
  moverColor: Color;
  fenBefore: string;
  playedSan: string;
  playedUci: string;
  bestSan: string;
  bestUci: string;
  pvSan: string[];
  classification: MoveClassification;
  expectedScoreLoss: number;
  explanationAr: string;
  explanationEn: string;
}

export interface PostGameReviewSummary {
  gameId: number;
  whiteAccuracy: number | null;
  blackAccuracy: number | null;
  whiteTally: ClassificationTally;
  blackTally: ClassificationTally;
  criticalMoments: CriticalMomentItem[];
  openingEco?: string;
  openingName?: string;
}

function emptyTally(): ClassificationTally {
  return {
    brilliant: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
  };
}

export function categorizeMistakeFromFacts(params: {
  ply: number;
  fenBefore: string;
  playedUci: string;
  playedSan: string;
  bestSan: string;
  tacticsKinds: string[];
  kingSafetyWarning: boolean;
  isEndgame: boolean;
}): string {
  if (params.ply <= 14) return 'opening-mistake';
  if (params.isEndgame) return 'endgame-decision';
  if (params.tacticsKinds.includes('fork')) return 'missed-fork';
  if (params.tacticsKinds.includes('pin')) return 'missed-pin';
  if (params.tacticsKinds.includes('hanging-piece')) return 'hanging-piece';
  if (params.kingSafetyWarning) return 'king-safety';
  return 'tactical-oversight';
}

export function summarizeReviewFromMoves(
  game: GameRecord,
  moves: MoveRecord[],
  lang: LanguageCode,
): PostGameReviewSummary {
  const whiteTally = emptyTally();
  const blackTally = emptyTally();
  const whiteSamples: AccuracyMoveSample[] = [];
  const blackSamples: AccuracyMoveSample[] = [];
  const criticalMoments: CriticalMomentItem[] = [];

  for (const m of moves) {
    const moverColor: Color = m.ply % 2 === 1 ? 'w' : 'b';
    const cls = (m.classification ?? 'good') as MoveClassification;
    const tally = moverColor === 'w' ? whiteTally : blackTally;
    if (cls in tally) tally[cls] += 1;

    if (m.evalBefore && m.evalAfter) {
      const eb = scoreToExpectedScore(toMoverScore(m.evalBefore, moverColor));
      const ea = scoreToExpectedScore(toMoverScore(m.evalAfter, moverColor));
      const sample: AccuracyMoveSample = {
        expectedScoreBefore: eb,
        expectedScoreAfter: ea,
        isBook: cls === 'book',
      };
      if (moverColor === 'w') whiteSamples.push(sample);
      else blackSamples.push(sample);
    }
  }

  return {
    gameId: game.id ?? 0,
    whiteAccuracy: game.whiteAccuracy ?? computeGameAccuracy(whiteSamples),
    blackAccuracy: game.blackAccuracy ?? computeGameAccuracy(blackSamples),
    whiteTally,
    blackTally,
    criticalMoments,
    openingEco: game.openingEco,
    openingName: game.openingName ?? (lang === 'ar' ? 'غير محدد' : 'Unclassified'),
  };
}

export async function analyzeCompletedGame(params: {
  game: GameRecord;
  moves: MoveRecord[];
  lang: LanguageCode;
  depth?: number;
  onProgress?: (done: number, total: number) => void;
  shouldCancel?: () => boolean;
  database?: ChessMentorDB;
}): Promise<PostGameReviewSummary | null> {
  const { game, moves, lang } = params;
  const database = params.database ?? db;
  const depth = params.depth ?? 11;

  if (game.id === undefined || moves.length === 0) return null;
  await ensureOpeningDatasetsLoaded();

  const opening = recognizeOpeningFromMoves(game.movesSan, game.initialFen);
  const whiteSamples: AccuracyMoveSample[] = [];
  const blackSamples: AccuracyMoveSample[] = [];
  const whiteTally = emptyTally();
  const blackTally = emptyTally();
  const criticalMoments: CriticalMomentItem[] = [];
  const updatedMoves: MoveRecord[] = [];
  const newMistakes: MistakeRecord[] = [];

  const total = moves.length;

  for (let i = 0; i < moves.length; i += 1) {
    if (params.shouldCancel?.()) {
      engineManager.cancelAll();
      return null;
    }

    const move = moves[i]!;
    const moverColor: Color = move.ply % 2 === 1 ? 'w' : 'b';
    const oppColor: Color = moverColor === 'w' ? 'b' : 'w';

    // Evaluate position before the move (MultiPV=2)
    const preRes = await engineManager.searchPosition({
      fen: move.fenBefore,
      multiPv: 2,
      depth,
      priority: 'review',
    });
    if (preRes.cancelled || params.shouldCancel?.()) return null;

    const bestLine = preRes.lines[0];
    const secondLine = preRes.lines[1];
    const bestUci = bestLine?.pv[0] ?? move.uci;
    const bestMoverScore: EngineScore = bestLine?.score ?? {
      type: 'cp',
      cp: 0,
      perspective: 'mover',
    };
    const secondMoverScore = secondLine?.score;

    // Evaluate position after the move at comparable depth (depth - 1) unless checkmate/draw
    let playedMoverScore: EngineScore = bestMoverScore;
    const postChess = new Chess(move.fenAfter);
    if (postChess.isCheckmate()) {
      playedMoverScore = { type: 'mate', moves: 0, perspective: 'mover' };
    } else if (postChess.isDraw()) {
      playedMoverScore = { type: 'cp', cp: 0, perspective: 'mover' };
    } else if (move.uci === bestUci) {
      playedMoverScore = bestMoverScore;
    } else {
      const postRes = await engineManager.searchPosition({
        fen: move.fenAfter,
        multiPv: 1,
        depth: Math.max(8, depth - 1),
        priority: 'review',
      });
      if (postRes.cancelled || params.shouldCancel?.()) return null;
      const oppScore = postRes.lines[0]?.score;
      if (oppScore) {
        playedMoverScore =
          oppScore.type === 'cp'
            ? { type: 'cp', cp: -oppScore.cp, perspective: 'mover' }
            : { type: 'mate', moves: -oppScore.moves, perspective: 'mover' };
      }
    }

    const isBook = Boolean(isPositionInOpeningBook(move.fenAfter));
    const legalCount = new Chess(move.fenBefore).moves().length;
    const cls = classifyMove({
      fenBefore: move.fenBefore,
      playedUci: move.uci,
      bestUci,
      bestMoverScore,
      playedMoverScore,
      secondBestMoverScore: secondMoverScore,
      isBookPosition: isBook,
      analysisDepth: bestLine?.depth ?? depth,
      pvLength: bestLine?.pv.length ?? 0,
      legalMoveCount: legalCount,
    });

    const whiteEvalBefore = toWhiteScore(bestMoverScore, moverColor);
    const whiteEvalAfter = toWhiteScore(playedMoverScore, moverColor);

    updatedMoves.push({
      ...move,
      evalBefore: whiteEvalBefore,
      evalAfter: whiteEvalAfter,
      classification: cls.classification,
    });

    const tally = moverColor === 'w' ? whiteTally : blackTally;
    tally[cls.classification] += 1;

    const sample: AccuracyMoveSample = {
      expectedScoreBefore: cls.expectedScoreBest,
      expectedScoreAfter: cls.expectedScorePlayed,
      isBook: cls.classification === 'book',
    };
    if (moverColor === 'w') whiteSamples.push(sample);
    else blackSamples.push(sample);

    if (
      moverColor === game.playerColor &&
      (cls.classification === 'inaccuracy' ||
        cls.classification === 'mistake' ||
        cls.classification === 'blunder')
    ) {
      const pvUci = bestLine?.pv.slice(0, 6) ?? [bestUci];
      const bestFacts = buildPositionFactsForCandidate({
        fenBefore: move.fenBefore,
        pvUci,
        scoreFromMover: bestMoverScore,
        bestExpectedScoreMover: cls.expectedScoreBest,
      });
      const playedFacts = buildPositionFactsForCandidate({
        fenBefore: move.fenBefore,
        pvUci: [move.uci],
        scoreFromMover: playedMoverScore,
        bestExpectedScoreMover: cls.expectedScoreBest,
      });

      const expAr = playedFacts
        ? explainInaccurateMove({
            playedFacts,
            bestFacts,
            classification: cls.classification,
            opponentReplySan: bestFacts?.pvSan[1],
            lang: 'ar',
          })
        : null;
      const expEn = playedFacts
        ? explainInaccurateMove({
            playedFacts,
            bestFacts,
            classification: cls.classification,
            opponentReplySan: bestFacts?.pvSan[1],
            lang: 'en',
          })
        : null;

      const bestSan = bestFacts?.moveSan ?? bestUci;
      const explArText = expAr
        ? `${expAr.whatHappened} ${expAr.whyInaccurate} الأفضل: ${bestSan}.`
        : `نقلة ${move.san} فقدت ${cls.expectedScoreLoss.toFixed(1)}%؛ الأفضل ${bestSan}.`;
      const explEnText = expEn
        ? `${expEn.whatHappened} ${expEn.whyInaccurate} Better: ${bestSan}.`
        : `${move.san} lost ${cls.expectedScoreLoss.toFixed(1)}%; better was ${bestSan}.`;

      criticalMoments.push({
        ply: move.ply,
        moverColor,
        fenBefore: move.fenBefore,
        playedSan: move.san,
        playedUci: move.uci,
        bestSan,
        bestUci,
        pvSan: bestFacts?.pvSan ?? [bestSan],
        classification: cls.classification,
        expectedScoreLoss: cls.expectedScoreLoss,
        explanationAr: explArText,
        explanationEn: explEnText,
      });

      if (cls.classification === 'mistake' || cls.classification === 'blunder') {
        const category = categorizeMistakeFromFacts({
          ply: move.ply,
          fenBefore: move.fenBefore,
          playedUci: move.uci,
          playedSan: move.san,
          bestSan,
          tacticsKinds: bestFacts?.tactics.map((t) => t.kind) ?? [],
          kingSafetyWarning: playedFacts?.positional.kingSafetyWarning ?? false,
          isEndgame: playedFacts?.positional.isEndgame ?? false,
        });

        newMistakes.push({
          gameId: game.id,
          fen: move.fenBefore,
          ply: move.ply,
          playedMove: move.san,
          bestMove: bestUci,
          expectedScoreLoss: cls.expectedScoreLoss,
          category,
          severity: cls.classification,
          explanationAr: explArText,
          explanationEn: explEnText,
          pvUci,
          createdAt: Date.now(),
          easeFactor: 2.5,
          intervalDays: 0,
          repetitions: 0,
          nextReviewAt: Date.now(),
          isFavorite: false,
          solvedCount: 0,
        });
      }
    }

    // Also keep oppColor referenced cleanly if needed
    void oppColor;
    params.onProgress?.(i + 1, total);
  }

  const whiteAccuracy = computeGameAccuracy(whiteSamples);
  const blackAccuracy = computeGameAccuracy(blackSamples);
  const openingName = opening
    ? lang === 'ar'
      ? opening.nameAr
      : opening.nameEn
    : game.openingName;

  const gameId = game.id;
  await database.transaction(
    'rw',
    database.games,
    database.moves,
    database.mistakes,
    async () => {
      await database.games.update(gameId, {
        whiteAccuracy,
        blackAccuracy,
        openingEco: opening?.eco ?? game.openingEco,
        openingName,
      });
      await database.moves.bulkPut(updatedMoves);

      // Deduplicate mistakes for this gameId + ply
      const existing = await database.mistakes.where('gameId').equals(gameId).toArray();
      const existingPlies = new Set(existing.map((e) => e.ply));
      const toInsert = newMistakes.filter((m) => !existingPlies.has(m.ply));
      if (toInsert.length > 0) {
        await database.mistakes.bulkAdd(toInsert);
      }
    },
  );

  return {
    gameId: game.id,
    whiteAccuracy,
    blackAccuracy,
    whiteTally,
    blackTally,
    criticalMoments,
    openingEco: opening?.eco ?? game.openingEco,
    openingName,
  };
}
