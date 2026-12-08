import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';

export type TacticalMotifKind =
  | 'hanging-piece'
  | 'fork'
  | 'pin'
  | 'skewer'
  | 'discovered-attack'
  | 'double-attack'
  | 'check'
  | 'mate-threat'
  | 'back-rank-threat';

export interface TacticalMotif {
  kind: TacticalMotifKind;
  side: Color;
  square?: Square;
  targets: Square[];
  piece?: PieceSymbol;
  descriptionEn: string;
  descriptionAr: string;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

const PIECE_NAMES_AR: Record<PieceSymbol, string> = {
  p: 'البيدق',
  n: 'الحصان',
  b: 'الفيل',
  r: 'الرخ',
  q: 'الوزير',
  k: 'الملك',
};

const PIECE_NAMES_EN: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

const FILES = 'abcdefgh';
const RANKS = '12345678';

function coordsToSquare(file: number, rank: number): Square | null {
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return `${FILES[file]}${RANKS[rank]}` as Square;
}

function squareToCoords(sq: Square): { file: number; rank: number } {
  return {
    file: FILES.indexOf(sq[0]!),
    rank: RANKS.indexOf(sq[1]!),
  };
}

function getAttackedSquaresByPiece(
  chess: Chess,
  sq: Square,
  color: Color,
  type: PieceSymbol,
): Square[] {
  const { file, rank } = squareToCoords(sq);
  const res: Square[] = [];

  const pushIfValid = (f: number, r: number) => {
    const s = coordsToSquare(f, r);
    if (s) res.push(s);
  };

  if (type === 'p') {
    const dir = color === 'w' ? 1 : -1;
    pushIfValid(file - 1, rank + dir);
    pushIfValid(file + 1, rank + dir);
    return res;
  }

  if (type === 'n') {
    const jumps = [
      [1, 2], [2, 1], [2, -1], [1, -2],
      [-1, -2], [-2, -1], [-2, 1], [-1, 2],
    ];
    for (const [df, dr] of jumps) {
      pushIfValid(file + (df ?? 0), rank + (dr ?? 0));
    }
    return res;
  }

  if (type === 'k') {
    for (let df = -1; df <= 1; df += 1) {
      for (let dr = -1; dr <= 1; dr += 1) {
        if (df !== 0 || dr !== 0) pushIfValid(file + df, rank + dr);
      }
    }
    return res;
  }

  const dirs: Array<[number, number]> = [];
  if (type === 'b' || type === 'q') {
    dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
  }
  if (type === 'r' || type === 'q') {
    dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);
  }

  for (const [df, dr] of dirs) {
    let f = file + df;
    let r = rank + dr;
    while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const target = coordsToSquare(f, r)!;
      res.push(target);
      if (chess.get(target)) break;
      f += df;
      r += dr;
    }
  }
  return res;
}

export function detectTacticalMotifs(
  fenAfterMove: string,
  moverColor: Color,
  lastMoveFrom?: Square,
  lastMoveTo?: Square,
  fenBeforeMove?: string,
): TacticalMotif[] {
  const chess = new Chess(fenAfterMove);
  const opponent: Color = moverColor === 'w' ? 'b' : 'w';
  const motifs: TacticalMotif[] = [];

  if (chess.inCheck()) {
    const oppKing = chess.findPiece({ type: 'k', color: opponent })[0];
    motifs.push({
      kind: 'check',
      side: moverColor,
      square: lastMoveTo,
      targets: oppKing ? [oppKing] : [],
      descriptionEn: 'Delivers check to the opponent king.',
      descriptionAr: 'توجّه كشّاً مباشراً إلى ملك الخصم.',
    });
  }

  // 1. Detect hanging opponent pieces (attacked by mover, zero defenders by opponent)
  // and hanging mover pieces (attacked by opponent, zero defenders by mover)
  for (let r = 0; r < 8; r += 1) {
    for (let f = 0; f < 8; f += 1) {
      const sq = coordsToSquare(f, r)!;
      const piece = chess.get(sq);
      if (!piece || piece.type === 'k') continue;

      const enemySide: Color = piece.color === 'w' ? 'b' : 'w';
      const attackers = chess.attackers(sq, enemySide);
      const defenders = chess.attackers(sq, piece.color);

      if (attackers.length > 0 && defenders.length === 0) {
        const isMoverHanging = piece.color === moverColor;
        motifs.push({
          kind: 'hanging-piece',
          side: enemySide,
          square: sq,
          piece: piece.type,
          targets: [sq],
          descriptionEn: isMoverHanging
            ? `Leaves your ${PIECE_NAMES_EN[piece.type]} on ${sq} undefended and hanging.`
            : `Targets an undefended ${PIECE_NAMES_EN[piece.type]} on ${sq}.`,
          descriptionAr: isMoverHanging
            ? `تترك ${PIECE_NAMES_AR[piece.type]} في ${sq} معلّقاً دون حماية.`
            : `تهدد ${PIECE_NAMES_AR[piece.type]} غير محمي في المربع ${sq}.`,
        });
      }
    }
  }

  // 2. Detect forks / double attacks created by the moved piece (or any mover piece)
  const checkSquare = lastMoveTo;
  if (checkSquare) {
    const movedPiece = chess.get(checkSquare);
    if (movedPiece && movedPiece.color === moverColor) {
      const attacked = getAttackedSquaresByPiece(chess, checkSquare, moverColor, movedPiece.type);
      const valuableTargets: Square[] = [];

      for (const targetSq of attacked) {
        const target = chess.get(targetSq);
        if (!target || target.color !== opponent) continue;
        const targetVal = PIECE_VALUES[target.type];
        const moverVal = PIECE_VALUES[movedPiece.type];
        const undefended = chess.attackers(targetSq, opponent).length === 0;
        if (targetVal > moverVal || target.type === 'k' || undefended) {
          valuableTargets.push(targetSq);
        }
      }

      if (valuableTargets.length >= 2) {
        const kind: TacticalMotifKind =
          movedPiece.type === 'n' || movedPiece.type === 'p' ? 'fork' : 'double-attack';
        motifs.push({
          kind,
          side: moverColor,
          square: checkSquare,
          piece: movedPiece.type,
          targets: valuableTargets,
          descriptionEn: `${kind === 'fork' ? 'Fork' : 'Double attack'} with ${PIECE_NAMES_EN[movedPiece.type]} on ${checkSquare} targeting ${valuableTargets.join(' & ')}.`,
          descriptionAr: `${kind === 'fork' ? 'شوكة تكتيكية' : 'هجوم مزدوج'} بالـ${PIECE_NAMES_AR[movedPiece.type]} من ${checkSquare} على ${valuableTargets.join(' و ')}.`,
        });
      }
    }
  }

  // 3. Detect ray pins & skewers along ranks/files/diagonals from mover's sliding pieces
  const sliderDirs: Array<{ types: PieceSymbol[]; dirs: Array<[number, number]> }> = [
    { types: ['b', 'q'], dirs: [[1, 1], [1, -1], [-1, 1], [-1, -1]] },
    { types: ['r', 'q'], dirs: [[1, 0], [-1, 0], [0, 1], [0, -1]] },
  ];

  for (let r = 0; r < 8; r += 1) {
    for (let f = 0; f < 8; f += 1) {
      const sq = coordsToSquare(f, r)!;
      const piece = chess.get(sq);
      if (!piece || piece.color !== moverColor) continue;
      if (piece.type !== 'b' && piece.type !== 'r' && piece.type !== 'q') continue;

      for (const group of sliderDirs) {
        if (!group.types.includes(piece.type)) continue;
        for (const [df, dr] of group.dirs) {
          let cf = f + df;
          let cr = r + dr;
          let firstEnemy: { sq: Square; type: PieceSymbol } | null = null;
          while (cf >= 0 && cf <= 7 && cr >= 0 && cr <= 7) {
            const cur = coordsToSquare(cf, cr)!;
            const occupant = chess.get(cur);
            if (occupant) {
              if (occupant.color === moverColor) break;
              if (!firstEnemy) {
                firstEnemy = { sq: cur, type: occupant.type };
              } else {
                const firstVal = PIECE_VALUES[firstEnemy.type];
                const secondVal = PIECE_VALUES[occupant.type];
                if (secondVal > firstVal && PIECE_VALUES[piece.type] <= secondVal) {
                  motifs.push({
                    kind: 'pin',
                    side: moverColor,
                    square: sq,
                    targets: [firstEnemy.sq, cur],
                    descriptionEn: `Pins ${PIECE_NAMES_EN[firstEnemy.type]} on ${firstEnemy.sq} to ${PIECE_NAMES_EN[occupant.type]} on ${cur}.`,
                    descriptionAr: `تثبيت ${PIECE_NAMES_AR[firstEnemy.type]} في ${firstEnemy.sq} أمام ${PIECE_NAMES_AR[occupant.type]} في ${cur}.`,
                  });
                } else if (firstVal > secondVal && (firstEnemy.type === 'k' || firstVal >= 5)) {
                  motifs.push({
                    kind: 'skewer',
                    side: moverColor,
                    square: sq,
                    targets: [firstEnemy.sq, cur],
                    descriptionEn: `Skewer along the line against ${firstEnemy.sq} and ${cur}.`,
                    descriptionAr: `سيخ تكتيكي (Skewer) على طول الخط ضد ${firstEnemy.sq} و ${cur}.`,
                  });
                }
                break;
              }
            }
            cf += df;
            cr += dr;
          }
        }
      }
    }
  }

  // 4. Detect discovered attack when moving from `lastMoveFrom` unblocked an existing slider
  if (lastMoveFrom && fenBeforeMove) {
    const before = new Chess(fenBeforeMove);
    const { file: lf, rank: lr } = squareToCoords(lastMoveFrom);
    for (const group of sliderDirs) {
      for (const [df, dr] of group.dirs) {
        // Look backwards from lastMoveFrom for a friendly slider that didn't move
        let bf = lf - df;
        let br = lr - dr;
        let sliderSq: Square | null = null;
        while (bf >= 0 && bf <= 7 && br >= 0 && br <= 7) {
          const s = coordsToSquare(bf, br)!;
          const p = chess.get(s);
          if (p) {
            if (p.color === moverColor && group.types.includes(p.type) && s !== lastMoveTo) {
              const prevP = before.get(s);
              if (prevP && prevP.color === moverColor && prevP.type === p.type) {
                sliderSq = s;
              }
            }
            break;
          }
          bf -= df;
          br -= dr;
        }
        if (!sliderSq) continue;

        // Look forward from lastMoveFrom for newly exposed enemy target
        let ff = lf + df;
        let fr = lr + dr;
        while (ff >= 0 && ff <= 7 && fr >= 0 && fr <= 7) {
          const s = coordsToSquare(ff, fr)!;
          const p = chess.get(s);
          if (p) {
            if (p.color === opponent && (p.type === 'k' || PIECE_VALUES[p.type] >= 3)) {
              motifs.push({
                kind: 'discovered-attack',
                side: moverColor,
                square: sliderSq,
                targets: [s],
                descriptionEn: `Discovered attack by ${sliderSq} against ${PIECE_NAMES_EN[p.type]} on ${s}.`,
                descriptionAr: `هجوم مكشوف من القطعة في ${sliderSq} ضد ${PIECE_NAMES_AR[p.type]} في ${s}.`,
              });
            }
            break;
          }
          ff += df;
          fr += dr;
        }
      }
    }
  }

  // 5. Back-rank weakness / threat check
  const oppKingSq = chess.findPiece({ type: 'k', color: opponent })[0];
  if (oppKingSq) {
    const backRank = opponent === 'w' ? '1' : '8';
    if (oppKingSq[1] === backRank) {
      const { file: kf, rank: kr } = squareToCoords(oppKingSq);
      const escapeRank = opponent === 'w' ? kr + 1 : kr - 1;
      let blocked = true;
      for (let df = -1; df <= 1; df += 1) {
        const esc = coordsToSquare(kf + df, escapeRank);
        if (!esc) continue;
        const p = chess.get(esc);
        if (!p || p.color !== opponent) {
          blocked = false;
          break;
        }
      }
      if (blocked) {
        motifs.push({
          kind: 'back-rank-threat',
          side: moverColor,
          square: oppKingSq,
          targets: [oppKingSq],
          descriptionEn: 'Opponent king has a vulnerable back rank with no luft.',
          descriptionAr: 'ملك الخصم محصور على الصف الخلفي بدون مربع هروب (Luft).',
        });
      }
    }
  }

  return motifs;
}
