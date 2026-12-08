import { Chess } from 'chess.js';
import { detectTacticalMotifs } from '../chess/detectors/tacticsDetector';
import { extractPositionalFacts } from '../chess/detectors/positionalDetector';
import type { LanguageCode } from '../db/schema';

export interface OpponentMoveExplanation {
  moveSan: string;
  headline: string;
  details: string;
}

export function explainOpponentMove(params: {
  fenBefore: string;
  fenAfter: string;
  moveSan: string;
  moveFrom: string;
  moveTo: string;
  isFastTimeControl: boolean;
  lang: LanguageCode;
}): OpponentMoveExplanation {
  const chessBefore = new Chess(params.fenBefore);
  const opponentColor = chessBefore.turn();

  const tactics = detectTacticalMotifs(
    params.fenAfter,
    opponentColor,
    params.moveFrom as never,
    params.moveTo as never,
    params.fenBefore,
  );
  const positional = extractPositionalFacts(params.fenBefore, params.fenAfter, opponentColor);

  const primaryTactic = tactics.find((t) => t.side === opponentColor);

  if (params.lang === 'ar') {
    const headline = primaryTactic
      ? `لعب الخصم ${params.moveSan}: ${primaryTactic.descriptionAr}`
      : positional.developedMinorPiecesDelta > 0
        ? `لعب الخصم ${params.moveSan} لتطوير قطعة نشطة.`
        : positional.centerControlCount >= 3
          ? `لعب الخصم ${params.moveSan} للسيطرة على الوسط.`
          : `لعب الخصم ${params.moveSan} لتحسين تموضع قطعه.`;

    if (params.isFastTimeControl) {
      return { moveSan: params.moveSan, headline, details: '' };
    }

    const hints: string[] = [];
    if (primaryTactic) hints.push('تحقق من التهديد المباشر قبل الرد.');
    if (positional.kingSafetyWarning) hints.push('راقب سلامة ملكك.');
    if (positional.openFilesControlled.length > 0) {
      hints.push(`الخصم يسيطر على العمود المفتوح (${positional.openFilesControlled.join('، ')}).`);
    }

    return {
      moveSan: params.moveSan,
      headline,
      details: hints.join(' ') || 'حافظ على تطوير قطعك وحماية نقاط الضعف.',
    };
  }

  const headline = primaryTactic
    ? `Opponent played ${params.moveSan}: ${primaryTactic.descriptionEn}`
    : positional.developedMinorPiecesDelta > 0
      ? `Opponent played ${params.moveSan} to develop a piece.`
      : positional.centerControlCount >= 3
        ? `Opponent played ${params.moveSan} to fight for the center.`
        : `Opponent played ${params.moveSan} to improve piece placement.`;

  if (params.isFastTimeControl) {
    return { moveSan: params.moveSan, headline, details: '' };
  }

  const hints: string[] = [];
  if (primaryTactic) hints.push('Address the immediate tactical threat first.');
  if (positional.openFilesControlled.length > 0) {
    hints.push(`Watch open file(s) ${positional.openFilesControlled.join(', ')}.`);
  }

  return {
    moveSan: params.moveSan,
    headline,
    details: hints.join(' ') || 'Keep developing smoothly and guard weak squares.',
  };
}
