import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';

export interface PositionalFactsSummary {
  materialDeltaForMover: number;
  developedMinorPiecesDelta: number;
  centerControlCount: number;
  hasCastled: boolean;
  hasBishopPair: boolean;
  openFilesControlled: string[];
  passedPawns: Square[];
  isolatedPawns: Square[];
  doubledPawnFiles: string[];
  kingSafetyWarning: boolean;
  isEndgame: boolean;
  endgameNotesEn: string[];
  endgameNotesAr: string[];
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const CENTER_SQUARES: Square[] = ['d4', 'd5', 'e4', 'e5'];
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

function countMaterial(chess: Chess, color: Color): number {
  let total = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.color === color) {
        total += PIECE_VALUES[cell.type];
      }
    }
  }
  return total;
}

function countDevelopedMinors(chess: Chess, color: Color): number {
  const homeRank = color === 'w' ? '1' : '8';
  let developed = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== color) continue;
      if ((cell.type === 'n' || cell.type === 'b') && cell.square[1] !== homeRank) {
        developed += 1;
      }
    }
  }
  return developed;
}

export function extractPositionalFacts(
  fenBefore: string,
  fenAfter: string,
  moverColor: Color,
): PositionalFactsSummary {
  const before = new Chess(fenBefore);
  const after = new Chess(fenAfter);
  const opp: Color = moverColor === 'w' ? 'b' : 'w';

  const matBefore = countMaterial(before, moverColor) - countMaterial(before, opp);
  const matAfter = countMaterial(after, moverColor) - countMaterial(after, opp);
  const materialDeltaForMover = matAfter - matBefore;

  const devBefore = countDevelopedMinors(before, moverColor);
  const devAfter = countDevelopedMinors(after, moverColor);
  const developedMinorPiecesDelta = devAfter - devBefore;

  let centerControlCount = 0;
  for (const sq of CENTER_SQUARES) {
    if (after.attackers(sq, moverColor).length > 0) {
      centerControlCount += 1;
    }
  }

  const kingSq = after.findPiece({ type: 'k', color: moverColor })[0];
  const homeRank = moverColor === 'w' ? '1' : '8';
  const hasCastled =
    Boolean(kingSq) &&
    kingSq![1] === homeRank &&
    (kingSq![0] === 'g' || kingSq![0] === 'c');

  const bishops = after.findPiece({ type: 'b', color: moverColor });
  const hasBishopPair = bishops.length >= 2;

  // Pawn structure & file analysis
  const moverPawnsByFile = new Map<number, number[]>();
  const oppPawnsByFile = new Map<number, number[]>();
  const rooks = after.findPiece({ type: 'r', color: moverColor });

  let nonKingMaterial = 0;
  for (let r = 0; r < 8; r += 1) {
    for (let f = 0; f < 8; f += 1) {
      const sq = `${FILES[f]}${r + 1}` as Square;
      const cell = after.get(sq);
      if (!cell) continue;
      if (cell.type !== 'k' && cell.type !== 'p') {
        nonKingMaterial += PIECE_VALUES[cell.type];
      }
      if (cell.type === 'p') {
        const map = cell.color === moverColor ? moverPawnsByFile : oppPawnsByFile;
        const arr = map.get(f) ?? [];
        arr.push(r);
        map.set(f, arr);
      }
    }
  }

  const doubledPawnFiles: string[] = [];
  const isolatedPawns: Square[] = [];
  const passedPawns: Square[] = [];

  for (let f = 0; f < 8; f += 1) {
    const ranks = moverPawnsByFile.get(f) ?? [];
    if (ranks.length >= 2) {
      doubledPawnFiles.push(FILES[f]!);
    }
    if (ranks.length > 0) {
      const hasLeft = (moverPawnsByFile.get(f - 1)?.length ?? 0) > 0;
      const hasRight = (moverPawnsByFile.get(f + 1)?.length ?? 0) > 0;
      for (const rankIdx of ranks) {
        const sq = `${FILES[f]}${rankIdx + 1}` as Square;
        if (!hasLeft && !hasRight) {
          isolatedPawns.push(sq);
        }
        // Check passed pawn (no enemy pawn ahead on f-1, f, f+1)
        let blockedByEnemyPawn = false;
        for (const adj of [f - 1, f, f + 1]) {
          const enemyRanks = oppPawnsByFile.get(adj) ?? [];
          for (const er of enemyRanks) {
            if (moverColor === 'w' ? er > rankIdx : er < rankIdx) {
              blockedByEnemyPawn = true;
              break;
            }
          }
          if (blockedByEnemyPawn) break;
        }
        if (!blockedByEnemyPawn) {
          passedPawns.push(sq);
        }
      }
    }
  }

  const openFilesControlled: string[] = [];
  for (const rookSq of rooks) {
    const fIdx = FILES.indexOf(rookSq[0] as (typeof FILES)[number]);
    if (fIdx !== -1 && (moverPawnsByFile.get(fIdx)?.length ?? 0) === 0) {
      openFilesControlled.push(FILES[fIdx]!);
    }
  }

  // Simple king exposure check: king on open/missing shield file with queens still on board
  const enemyQueens = after.findPiece({ type: 'q', color: opp }).length;
  let kingSafetyWarning = false;
  if (kingSq && enemyQueens > 0) {
    const kf = FILES.indexOf(kingSq[0] as (typeof FILES)[number]);
    if (kf !== -1 && (moverPawnsByFile.get(kf)?.length ?? 0) === 0) {
      kingSafetyWarning = true;
    }
  }

  const isEndgame = nonKingMaterial <= 26;
  const endgameNotesEn: string[] = [];
  const endgameNotesAr: string[] = [];
  if (isEndgame) {
    if (passedPawns.length > 0) {
      endgameNotesEn.push(`Active passed pawn(s) on ${passedPawns.join(', ')} create promotion pressure.`);
      endgameNotesAr.push(`وجود بيدق سالك في ${passedPawns.join('، ')} يصنع ضغط ترقية في النهاية.`);
    }
    if (kingSq && ['c', 'd', 'e', 'f'].includes(kingSq[0]!) && ['3', '4', '5', '6'].includes(kingSq[1]!)) {
      endgameNotesEn.push('Centralized king assists endgame activity.');
      endgameNotesAr.push('تمركز الملك في الوسط يعزز نشاطه في نهاية الدور.');
    }
  }

  return {
    materialDeltaForMover,
    developedMinorPiecesDelta,
    centerControlCount,
    hasCastled,
    hasBishopPair,
    openFilesControlled,
    passedPawns,
    isolatedPawns,
    doubledPawnFiles,
    kingSafetyWarning,
    isEndgame,
    endgameNotesEn,
    endgameNotesAr,
  };
}
