import { createChessInstance, INITIAL_FEN } from './gameService';
import { assetUrl } from '../utils/assetUrl';

export interface OpeningEcoEntry {
  eco: string;
  name: string;
  family: string;
  pgn: string;
  uci: string[];
  plyCount: number;
}

export interface OpeningGuide {
  id: string;
  ecoPrefix: string[];
  matchNames: string[];
  nameAr: string;
  nameEn: string;
  recommendedSide: 'w' | 'b';
  mainLineUci: string[];
  objectiveAr: string;
  objectiveEn: string;
  plansAr: string[];
  plansEn: string[];
  importantSquares: string[];
  pawnStructureAr: string;
  pawnStructureEn: string;
  ideasAr: string[];
  ideasEn: string[];
  trapsAr: string[];
  trapsEn: string[];
  recommendedContinuation: string[];
}

export interface RecognizedOpening {
  eco: string;
  nameEn: string;
  nameAr: string;
  family: string;
  inBook: boolean;
  lastBookPly: number;
  guide: OpeningGuide | null;
}

interface EcoDatasetJson {
  entries: Record<string, OpeningEcoEntry>;
}

interface GuidesDatasetJson {
  families: OpeningGuide[];
}

let cachedEcoEntries: Record<string, OpeningEcoEntry> | null = null;
let cachedGuides: OpeningGuide[] | null = null;
let loadPromise: Promise<void> | null = null;

const FAMILY_AR_MAP: Record<string, string> = {
  'Sicilian Defense': 'الدفاع الصقلي',
  'Ruy Lopez': 'الافتتاح الإسباني',
  'Italian Game': 'الافتتاح الإيطالي',
  "Queen's Gambit": 'جامبيت الوزير',
  "King's Indian Defense": 'الدفاع الهندي للملك',
  'French Defense': 'الدفاع الفرنسي',
  'Caro-Kann Defense': 'دفاع كارو-كان',
  'London System': 'نظام لندن',
  'English Opening': 'الافتتاح الإنجليزي',
  'Réti Opening': 'افتتاح ريتي',
  'Zukertort Opening': 'افتتاح زوكرتورت / ريتي',
  'Slav Defense': 'الدفاع السلافي',
  'Semi-Slav Defense': 'الدفاع شبه السلافي',
  'Scandinavian Defense': 'الدفاع الإسكندنافي',
  'Nimzo-Indian Defense': 'الدفاع النيمزو-هندي',
  'Scotch Game': 'الافتتاح الأسكتلندي',
  "Petrov's Defense": 'دفاع بتروف',
  'Pirc Defense': 'دفاع بيرتس',
  'Philidor Defense': 'دفاع فيليدور',
  'Vienna Game': 'افتتاح فيينا',
  "King's Gambit": 'جامبيت الملك',
  'Catalan Opening': 'الافتتاح الكاتالاني',
  'Grünfeld Defense': 'دفاع غرونفيلد',
  'Benoni Defense': 'دفاع بينوني',
  'Dutch Defense': 'الدفاع الهولندي',
  "Alekhine's Defense": 'دفاع أليخين',
  'Four Knights Game': 'افتتاح الفرسان الأربعة',
  "Bishop's Opening": 'افتتاح الفيل',
  'Bird Opening': 'افتتاح بيرد',
};

export function fenToEpd(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

export async function ensureOpeningDatasetsLoaded(): Promise<{
  entries: Record<string, OpeningEcoEntry>;
  guides: OpeningGuide[];
}> {
  if (cachedEcoEntries && cachedGuides) {
    return { entries: cachedEcoEntries, guides: cachedGuides };
  }
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const [ecoRes, guideRes] = await Promise.all([
          fetch(assetUrl('datasets/openings-eco.json')),
          fetch(assetUrl('datasets/opening-guides.json')),
        ]);
        if (ecoRes.ok) {
          const ecoJson = (await ecoRes.json()) as EcoDatasetJson;
          cachedEcoEntries = ecoJson.entries ?? {};
        } else {
          cachedEcoEntries = {};
        }
        if (guideRes.ok) {
          const guideJson = (await guideRes.json()) as GuidesDatasetJson;
          cachedGuides = guideJson.families ?? [];
        } else {
          cachedGuides = [];
        }
      } catch {
        cachedEcoEntries = cachedEcoEntries ?? {};
        cachedGuides = cachedGuides ?? [];
      }
    })();
  }
  await loadPromise;
  return { entries: cachedEcoEntries ?? {}, guides: cachedGuides ?? [] };
}

export function setOpeningDatasetsForTest(
  entries: Record<string, OpeningEcoEntry>,
  guides: OpeningGuide[],
): void {
  cachedEcoEntries = entries;
  cachedGuides = guides;
  loadPromise = Promise.resolve();
}

export function getLoadedGuides(): OpeningGuide[] {
  return cachedGuides ?? [];
}

function findGuideForOpening(
  eco: string,
  name: string,
  guides: OpeningGuide[],
): OpeningGuide | null {
  const lower = name.toLowerCase();
  for (const g of guides) {
    if (g.matchNames.some((m) => lower.includes(m.toLowerCase()))) {
      return g;
    }
  }
  for (const g of guides) {
    if (g.ecoPrefix.some((p) => eco.startsWith(p))) {
      return g;
    }
  }
  return null;
}

export function translateOpeningNameAr(entry: OpeningEcoEntry, guide: OpeningGuide | null): string {
  const familyAr = FAMILY_AR_MAP[entry.family];
  if (familyAr) {
    return `${familyAr} — ${entry.name}`;
  }
  if (guide) {
    return `${guide.nameAr} — ${entry.name}`;
  }
  return entry.name;
}

export function recognizeOpeningFromMoves(
  movesSan: string[],
  initialFen = INITIAL_FEN,
  entries: Record<string, OpeningEcoEntry> | null = cachedEcoEntries,
  guides: OpeningGuide[] | null = cachedGuides,
): RecognizedOpening | null {
  if (!entries || movesSan.length === 0 || initialFen !== INITIAL_FEN) {
    return null;
  }

  const chess = createChessInstance();
  let lastMatched: OpeningEcoEntry | null = null;
  let lastBookPly = 0;

  for (let i = 0; i < movesSan.length; i += 1) {
    const san = movesSan[i];
    if (!san) break;
    try {
      chess.move(san);
    } catch {
      break;
    }
    const epd = fenToEpd(chess.fen());
    const found = entries[epd];
    if (found) {
      lastMatched = found;
      lastBookPly = i + 1;
    }
  }

  if (!lastMatched) {
    return null;
  }

  const guide = findGuideForOpening(lastMatched.eco, lastMatched.name, guides ?? []);
  return {
    eco: lastMatched.eco,
    nameEn: lastMatched.name,
    nameAr: translateOpeningNameAr(lastMatched, guide),
    family: lastMatched.family,
    inBook: lastBookPly === movesSan.length,
    lastBookPly,
    guide,
  };
}

export function isPositionInOpeningBook(
  fen: string,
  entries: Record<string, OpeningEcoEntry> | null = cachedEcoEntries,
): OpeningEcoEntry | null {
  if (!entries) return null;
  return entries[fenToEpd(fen)] ?? null;
}
