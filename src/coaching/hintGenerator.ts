import type { PositionFacts } from '../chess/detectors/featureExtractor';
import type { LanguageCode } from '../db/schema';
import { explainCandidateMove } from './offlineExplainer';

export interface ProgressiveHint {
  level: 1 | 2 | 3;
  title: string;
  body: string;
  highlightSquare?: string;
  arrowFrom?: string;
  arrowTo?: string;
}

const PIECE_LETTER_AR: Record<string, string> = {
  N: 'الحصان',
  B: 'الفيل',
  R: 'الرخ',
  Q: 'الوزير',
  K: 'الملك',
  O: 'الملك (تبييت)',
};

const PIECE_LETTER_EN: Record<string, string> = {
  N: 'Knight',
  B: 'Bishop',
  R: 'Rook',
  Q: 'Queen',
  K: 'King',
  O: 'King (castling)',
};

export function generateProgressiveHint(
  bestFacts: PositionFacts,
  level: 1 | 2 | 3,
  lang: LanguageCode,
): ProgressiveHint {
  const fromSq = bestFacts.moveUci.slice(0, 2);
  const toSq = bestFacts.moveUci.slice(2, 4);
  const firstChar = bestFacts.moveSan[0] ?? '';

  if (level === 1) {
    const explained = explainCandidateMove(bestFacts, lang);
    const themeText = explained.strategicIdeas[0] ?? (lang === 'ar' ? 'ابحث عن تحسين التموضع.' : 'Look for stronger coordination.');
    return {
      level: 1,
      title: lang === 'ar' ? 'تلميح 1: الفكرة' : 'Hint 1: Theme',
      body: themeText,
    };
  }

  if (level === 2) {
    const pieceAr = PIECE_LETTER_AR[firstChar] ?? 'البيدق';
    const pieceEn = PIECE_LETTER_EN[firstChar] ?? 'Pawn';
    return {
      level: 2,
      title: lang === 'ar' ? 'تلميح 2: القطعة والمربع' : 'Hint 2: Piece & Area',
      body:
        lang === 'ar'
          ? `ركّز على ${pieceAr} المتمركز في المربع ${fromSq}.`
          : `Focus on the ${pieceEn} currently on ${fromSq}.`,
      highlightSquare: fromSq,
    };
  }

  return {
    level: 3,
    title: lang === 'ar' ? 'تلميح 3: أفضل نقلة' : 'Hint 3: Best Move',
    body:
      lang === 'ar'
        ? `أفضل نقلة يقترحها المحرك هي ${bestFacts.moveSan}.`
        : `The engine's top move is ${bestFacts.moveSan}.`,
    highlightSquare: fromSq,
    arrowFrom: fromSq,
    arrowTo: toSq,
  };
}
