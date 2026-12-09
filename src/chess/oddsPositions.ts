import { INITIAL_FEN } from './gameService';

export type OddsOption = 'none' | 'knight' | 'rook' | 'queen';

export interface OddsSpec {
  id: OddsOption;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
}

export const ODDS_SPECS: OddsSpec[] = [
  {
    id: 'none',
    labelAr: 'بدون أفضلية (مباراة كاملة)',
    labelEn: 'No Odds (Standard)',
    descAr: 'جميع القطع موجودة على الرقعة.',
    descEn: 'Full starting material on both sides.',
  },
  {
    id: 'knight',
    labelAr: 'أفضلية حصان (بدون حصان للمحرك)',
    labelEn: 'Knight Odds (Engine minus Knight)',
    descAr: 'يبدأ المحرك بدون حصان b8/b1 (+3 أفضلية تقريبية).',
    descEn: 'Engine starts without its queenside knight (+3 material handicap).',
  },
  {
    id: 'rook',
    labelAr: 'أفضلية رخ (بدون رخ للمحرك)',
    labelEn: 'Rook Odds (Engine minus Rook)',
    descAr: 'يبدأ المحرك بدون رخ a8/a1 مع إزالة حق التبييت الطويل للخصم.',
    descEn: 'Engine starts without its a-file rook (with matching castling rights adjusted).',
  },
  {
    id: 'queen',
    labelAr: 'أفضلية وزير (بدون وزير للمحرك)',
    labelEn: 'Queen Odds (Engine minus Queen)',
    descAr: 'يبدأ المحرك بدون وزيره d8/d1 (+9 أفضلية).',
    descEn: 'Engine starts without its queen (+9 material handicap).',
  },
];

export function buildOddsFen(odds: OddsOption, playerColor: 'w' | 'b'): string {
  if (odds === 'none') return INITIAL_FEN;

  const engineIsBlack = playerColor === 'w';
  if (engineIsBlack) {
    if (odds === 'knight') {
      return 'r1bqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    }
    if (odds === 'rook') {
      return '1nbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQk - 0 1';
    }
    return 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  }

  // Player is Black -> Engine is White
  if (odds === 'knight') {
    return 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/R1BQKBNR w KQkq - 0 1';
  }
  if (odds === 'rook') {
    return 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/1NBQKBNR w Kkq - 0 1';
  }
  return 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR w KQkq - 0 1';
}
