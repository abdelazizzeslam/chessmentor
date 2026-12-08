/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildPositionFactsForCandidate } from '../../src/chess/detectors/featureExtractor';
import { detectTacticalMotifs } from '../../src/chess/detectors/tacticsDetector';
import { classifyMove } from '../../src/chess/moveClassifier';
import {
  fenToEpd,
  recognizeOpeningFromMoves,
  setOpeningDatasetsForTest,
  type OpeningEcoEntry,
  type OpeningGuide,
} from '../../src/chess/openingRecognizer';
import { explainCandidateMove, explainInaccurateMove } from '../../src/coaching/offlineExplainer';
import { generateProgressiveHint } from '../../src/coaching/hintGenerator';

describe('M2 Detectors, Classifier, Opening Recognizer & Offline Explainer', () => {
  it('detects knight fork, hanging piece, and pin on canonical FEN positions', () => {
    // Knight on c7 forks black king on e8 and rook on a8
    const forkMotifs = detectTacticalMotifs(
      'r3k3/2N5/8/8/8/8/8/4K3 b q - 0 1',
      'w',
      'b5',
      'c7',
    );
    expect(forkMotifs.some((m) => m.kind === 'fork')).toBe(true);

    // White bishop on b5 pins knight on c6 to king on e8 (after ...d6 clears d7)
    const pinMotifs = detectTacticalMotifs(
      'r1bqkbnr/ppp2ppp/2np4/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 4',
      'w',
      'f1',
      'b5',
    );
    expect(pinMotifs.some((m) => m.kind === 'pin')).toBe(true);

    // Undefended black knight on e5 attacked by white knight on f3? Wait: Nf3 attacks e5 (1,2)
    const hangingMotifs = detectTacticalMotifs(
      '4k3/8/8/4n3/8/5N2/8/4K3 b - - 0 1',
      'w',
      'g1',
      'f3',
    );
    expect(hangingMotifs.some((m) => m.kind === 'hanging-piece' && m.square === 'e5')).toBe(true);
  });

  it('applies strict 5-gate Brilliant criteria and separates ordinary strong moves', () => {
    // True Greek Gift sacrifice Bxh7+ after e5 clears the b1-h7 diagonal
    const greekGiftFen = 'r1bq1rk1/pppn1ppp/4pn2/3pP3/1b1P4/2NB1N2/PPP2PPP/R1BQ1RK1 w - - 0 8';
    const brilliant = classifyMove({
      fenBefore: greekGiftFen,
      playedUci: 'd3h7',
      bestUci: 'd3h7',
      bestMoverScore: { type: 'cp', cp: 220, perspective: 'mover' },
      playedMoverScore: { type: 'cp', cp: 220, perspective: 'mover' },
      secondBestMoverScore: { type: 'cp', cp: 20, perspective: 'mover' },
      isBookPosition: false,
      analysisDepth: 16,
      pvLength: 5,
      legalMoveCount: 35,
    });
    expect(brilliant.isMaterialSacrifice).toBe(true);
    expect(brilliant.classification).toBe('brilliant');

    // Ordinary best developing move (not a sacrifice) must NOT be Brilliant
    const ordinary = classifyMove({
      fenBefore: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      playedUci: 'c7c5',
      bestUci: 'c7c5',
      bestMoverScore: { type: 'cp', cp: 10, perspective: 'mover' },
      playedMoverScore: { type: 'cp', cp: 10, perspective: 'mover' },
      secondBestMoverScore: { type: 'cp', cp: -200, perspective: 'mover' },
      isBookPosition: false,
      analysisDepth: 16,
      legalMoveCount: 20,
    });
    expect(ordinary.classification).toBe('best');
  });

  it('recognizes openings and transpositions from compiled CC0 dataset', () => {
    const ecoRaw = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public', 'datasets', 'openings-eco.json'), 'utf8'),
    ) as { entries: Record<string, OpeningEcoEntry> };
    const guideRaw = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public', 'datasets', 'opening-guides.json'), 'utf8'),
    ) as { families: OpeningGuide[] };

    setOpeningDatasetsForTest(ecoRaw.entries, guideRaw.families);

    // Transposition into Queen's Gambit Declined via 1.d4 e6 2.c4 d5
    const rec = recognizeOpeningFromMoves(['d4', 'e6', 'c4', 'd5']);
    expect(rec).not.toBeNull();
    expect(rec!.eco.startsWith('D')).toBe(true);
    expect(rec!.inBook).toBe(true);
    expect(rec!.guide).not.toBeNull();
    expect(fenToEpd('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')).toBe(
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -',
    );
  });

  it('generates grounded Arabic and English candidate, mistake, and hint explanations', () => {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    const facts = buildPositionFactsForCandidate({
      fenBefore: fen,
      pvUci: ['f1b5', 'a7a6', 'b5a4', 'g8f6'],
      scoreFromMover: { type: 'cp', cp: 35, perspective: 'mover' },
      bestExpectedScoreMover: 53.2,
    });
    expect(facts).not.toBeNull();

    const expAr = explainCandidateMove(facts!, 'ar');
    const expEn = explainCandidateMove(facts!, 'en');
    expect(expAr.strategicIdeas.length).toBeGreaterThan(0);
    expect(expEn.strategicIdeas.length).toBeGreaterThan(0);

    const h1 = generateProgressiveHint(facts!, 1, 'ar');
    const h2 = generateProgressiveHint(facts!, 2, 'ar');
    const h3 = generateProgressiveHint(facts!, 3, 'ar');
    expect(h1.arrowFrom).toBeUndefined();
    expect(h2.highlightSquare).toBe('f1');
    expect(h3.arrowFrom).toBe('f1');
    expect(h3.arrowTo).toBe('b5');

    const mistake = explainInaccurateMove({
      playedFacts: { ...facts!, moveSan: 'Be2', expectedScoreLossFromBest: 15 },
      bestFacts: facts!,
      classification: 'mistake',
      opponentReplySan: 'Bc5',
      lang: 'ar',
    });
    expect(mistake.betterMoveSan).toBe('Bb5');
  });
});
