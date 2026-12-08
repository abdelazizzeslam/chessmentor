import { Chess } from 'chess.js';
import {
  scoreToExpectedScore,
  toMoverScore,
  type EngineScore,
} from '../chess/evalUtils';
import type { PositionFacts } from '../chess/detectors/featureExtractor';
import { explainInaccurateMove, type MistakeExplanation } from './offlineExplainer';
import type { LanguageCode } from '../db/schema';

export interface BlunderGuardWarning {
  triggered: boolean;
  playedSan: string;
  playedUci: string;
  expectedScoreLoss: number;
  explanation: MistakeExplanation | null;
}

export async function evaluateBlunderGuard(params: {
  fenBefore: string;
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
  bestCandidateFacts: PositionFacts | null;
  lossThresholdPercent: number;
  lang: LanguageCode;
  searchPostMove: (fenAfter: string) => Promise<{ score: EngineScore | null; bestReplyUci?: string }>;
}): Promise<BlunderGuardWarning> {
  const chess = new Chess(params.fenBefore);
  const mover = chess.turn();
  const moved = chess.move({
    from: params.from,
    to: params.to,
    promotion: params.promotion,
  });

  if (!params.bestCandidateFacts) {
    return {
      triggered: false,
      playedSan: moved.san,
      playedUci: moved.lan,
      expectedScoreLoss: 0,
      explanation: null,
    };
  }

  if (moved.lan === params.bestCandidateFacts.moveUci) {
    return {
      triggered: false,
      playedSan: moved.san,
      playedUci: moved.lan,
      expectedScoreLoss: 0,
      explanation: null,
    };
  }

  const post = await params.searchPostMove(chess.fen());
  if (!post.score) {
    return {
      triggered: false,
      playedSan: moved.san,
      playedUci: moved.lan,
      expectedScoreLoss: 0,
      explanation: null,
    };
  }

  // post.score is from opponent's perspective -> convert to mover's perspective
  const oppColor = mover === 'w' ? 'b' : 'w';
  const whiteScore =
    post.score.perspective === 'white'
      ? post.score
      : oppColor === 'w'
        ? { ...post.score, perspective: 'white' as const }
        : post.score.type === 'cp'
          ? { type: 'cp' as const, cp: -post.score.cp, perspective: 'white' as const }
          : { type: 'mate' as const, moves: -post.score.moves, perspective: 'white' as const };
  const playedMoverScore = toMoverScore(whiteScore, mover);

  const bestExp = params.bestCandidateFacts.expectedScoreMover;
  const playedExp = scoreToExpectedScore(playedMoverScore);
  const loss = Math.max(0, bestExp - playedExp);

  if (loss < params.lossThresholdPercent) {
    return {
      triggered: false,
      playedSan: moved.san,
      playedUci: moved.lan,
      expectedScoreLoss: loss,
      explanation: null,
    };
  }

  const playedFacts: PositionFacts = {
    moveSan: moved.san,
    moveUci: moved.lan,
    moverColor: mover,
    fenBefore: params.fenBefore,
    fenAfter: chess.fen(),
    isCapture: moved.isCapture(),
    isCastle: moved.isKingsideCastle() || moved.isQueensideCastle(),
    isPromotion: moved.isPromotion(),
    isCheck: chess.inCheck(),
    moverScore: playedMoverScore,
    expectedScoreMover: playedExp,
    expectedScoreLossFromBest: loss,
    pvSan: [moved.san],
    pvUci: [moved.lan],
    tactics: [],
    positional: params.bestCandidateFacts.positional,
    risk: 'inaccurate',
  };

  let replySan: string | undefined;
  if (post.bestReplyUci) {
    try {
      const replyChess = new Chess(chess.fen());
      const r = replyChess.move({
        from: post.bestReplyUci.slice(0, 2),
        to: post.bestReplyUci.slice(2, 4),
        promotion: post.bestReplyUci[4],
      });
      replySan = r.san;
    } catch {
      replySan = post.bestReplyUci;
    }
  }

  const explanation = explainInaccurateMove({
    playedFacts,
    bestFacts: params.bestCandidateFacts,
    classification: loss > 24 ? 'blunder' : 'mistake',
    opponentReplySan: replySan,
    lang: params.lang,
  });

  return {
    triggered: true,
    playedSan: moved.san,
    playedUci: moved.lan,
    expectedScoreLoss: loss,
    explanation,
  };
}
