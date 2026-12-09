import { useEffect, useState } from 'react';
import { BookMarked, CheckCircle2, Globe, Play, Save, XCircle } from 'lucide-react';
import { Chess, type Square } from 'chess.js';
import { getLegalDests, INITIAL_FEN, playUciMove } from '../../chess/gameService';
import {
  ensureOpeningDatasetsLoaded,
  fenToEpd,
  type OpeningGuide,
} from '../../chess/openingRecognizer';
import { db } from '../../db/schema';
import {
  fetchLichessExplorer,
  type OpeningExplorerResult,
} from '../../services/lichess/lichessClient';
import { isEffectivelyOnline } from '../../services/connectivity';
import { loadSecret } from '../../services/ai/keyVault';
import { useEngineStore } from '../../stores/engineStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { computeNextReview } from '../../training/spacedRepetition';
import { ChessgroundBoard } from '../board/ChessgroundBoard';
import { NotationSpan } from '../common/NotationSpan';

interface OpeningTrainerPanelProps {
  onSparOpening: (fen: string, side: 'w' | 'b') => void;
}

export function OpeningTrainerPanel({ onSparOpening }: OpeningTrainerPanelProps) {
  const settings = useSettingsStore((s) => s.settings);
  const isOnlineNav = useEngineStore((s) => s.isOnlineNavigator);
  const isAr = settings.language === 'ar';

  const [guides, setGuides] = useState<OpeningGuide[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [mode, setMode] = useState<'study' | 'drill'>('study');
  const [plyIdx, setPlyIdx] = useState(0);
  const [drillFeedback, setDrillFeedback] = useState<'idle' | 'correct' | 'wrong' | 'done'>('idle');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [mastersStats, setMastersStats] = useState<OpeningExplorerResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    void ensureOpeningDatasetsLoaded().then((data) => {
      if (cancelled) return;
      setGuides(data.guides);
      if (data.guides[0]) setSelectedId(data.guides[0].id);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const guide = guides.find((g) => g.id === selectedId) ?? guides[0] ?? null;

  // Build FEN at current plyIdx along guide.mainLineUci
  const lineState = (() => {
    const chess = new Chess();
    if (!guide) return { fen: INITIAL_FEN, chess, sanLine: [] as string[] };
    const sanLine: string[] = [];
    for (let i = 0; i < guide.mainLineUci.length; i += 1) {
      const m = playUciMove(new Chess(chess.fen()), guide.mainLineUci[i]!);
      if (m) sanLine.push(m.san);
      if (i < plyIdx) {
        playUciMove(chess, guide.mainLineUci[i]!);
      }
    }
    return { fen: chess.fen(), chess, sanLine };
  })();

  const handleDrillMove = async (from: Square, to: Square) => {
    if (!guide || mode !== 'drill') return;
    const expected = guide.mainLineUci[plyIdx];
    if (!expected) return;

    const chess = new Chess(lineState.fen);
    const moved = (() => {
      try {
        return chess.move({ from, to });
      } catch {
        return null;
      }
    })();
    if (!moved) return;

    if (moved.lan === expected) {
      let nextPly = plyIdx + 1;
      // Auto-advance opponent book move if next ply belongs to opponent side
      const nextSide = nextPly % 2 === 0 ? 'w' : 'b';
      if (nextPly < guide.mainLineUci.length && nextSide !== guide.recommendedSide) {
        nextPly += 1;
      }
      setPlyIdx(nextPly);
      if (nextPly >= guide.mainLineUci.length) {
        setDrillFeedback('done');
        const rep = await db.repertoire.where('openingId').equals(guide.id).first();
        const nextSched = computeNextReview(
          rep ?? { easeFactor: 2.5, intervalDays: 0, repetitions: 0, nextReviewAt: Date.now() },
          5,
          1,
        );
        await db.repertoire.put({
          id: rep?.id,
          side: guide.recommendedSide,
          openingId: guide.id,
          epd: fenToEpd(chess.fen()),
          lineUci: guide.mainLineUci,
          ...nextSched,
        });
        await db.trainingSessions.add({
          type: 'openings',
          startedAt: Date.now(),
          completedAt: Date.now(),
          score: 1,
          total: 1,
        });
      } else {
        setDrillFeedback('correct');
      }
    } else {
      setDrillFeedback('wrong');
    }
  };

  const handleSaveToRepertoire = async () => {
    if (!guide) return;
    const existing = await db.repertoire.where('openingId').equals(guide.id).first();
    if (!existing) {
      await db.repertoire.add({
        side: guide.recommendedSide,
        openingId: guide.id,
        epd: fenToEpd(lineState.fen),
        lineUci: guide.mainLineUci,
        easeFactor: 2.5,
        intervalDays: 1,
        repetitions: 1,
        nextReviewAt: Date.now() + 86_400_000,
      });
    }
    setSavedMsg(isAr ? 'تم الحفظ في ذخيرتك الافتتاحية.' : 'Saved to your personal repertoire.');
    window.setTimeout(() => setSavedMsg(null), 2500);
  };

  const handleLoadMastersStats = async () => {
    if (!isEffectivelyOnline(settings.networkMode, isOnlineNav) || !settings.lichessExplorerEnabled) {
      return;
    }
    const token = await loadSecret('lichessToken', settings.aiRememberKeyInDb);
    const res = await fetchLichessExplorer('masters', lineState.fen, { token });
    if (res.ok) setMastersStats(res.data);
  };

  if (!guide) return null;

  return (
    <div data-testid="opening-trainer-panel" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <select
          data-testid="opening-guide-select"
          value={guide.id}
          onChange={(e) => {
            setSelectedId(e.target.value);
            setPlyIdx(0);
            setDrillFeedback('idle');
            setMastersStats(null);
          }}
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-100"
        >
          {guides.map((g) => (
            <option key={g.id} value={g.id}>
              {isAr ? g.nameAr : g.nameEn}
            </option>
          ))}
        </select>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('study');
              setPlyIdx(guide.mainLineUci.length);
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              mode === 'study'
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-700 bg-slate-800 text-slate-300'
            }`}
          >
            {isAr ? 'دراسة الخطة' : 'Study Line'}
          </button>
          <button
            type="button"
            data-testid="opening-drill-btn"
            onClick={() => {
              setMode('drill');
              setPlyIdx(guide.recommendedSide === 'b' ? 1 : 0);
              setDrillFeedback('idle');
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              mode === 'drill'
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-700 bg-slate-800 text-slate-300'
            }`}
          >
            {isAr ? 'اختبار الحفظ' : 'Memorize Drill'}
          </button>
          <button
            type="button"
            onClick={() => void handleSaveToRepertoire()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <Save className="h-3.5 w-3.5" />
            {isAr ? 'حفظ بالذخيرة' : 'Save Repertoire'}
          </button>
          <button
            type="button"
            data-testid="opening-spar-btn"
            onClick={() => onSparOpening(lineState.fen, guide.recommendedSide)}
            className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
          >
            <Play className="h-3.5 w-3.5" />
            {isAr ? 'تدرّب ضد ستوكفيش' : 'Spar vs Stockfish'}
          </button>
        </div>
      </div>

      {savedMsg && <div className="text-xs text-emerald-300">{savedMsg}</div>}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,420px)_1fr] gap-5 items-start">
        <div className="space-y-2">
          <ChessgroundBoard
            fen={lineState.fen}
            orientation={guide.recommendedSide === 'w' ? 'white' : 'black'}
            turnColor={lineState.chess.turn()}
            playerColor={guide.recommendedSide}
            legalDests={mode === 'drill' ? getLegalDests(lineState.chess) : new Map()}
            interactive={mode === 'drill' && drillFeedback !== 'done'}
            onMove={(f, t) => void handleDrillMove(f, t)}
          />
          {mode === 'study' && (
            <div dir="ltr" className="flex items-center justify-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setPlyIdx((p) => Math.max(0, p - 1))}
                className="rounded border border-slate-700 bg-slate-800 px-3 py-1"
              >
                &lt;
              </button>
              <span className="font-mono-ltr text-slate-300">
                {plyIdx}/{guide.mainLineUci.length}
              </span>
              <button
                type="button"
                onClick={() => setPlyIdx((p) => Math.min(guide.mainLineUci.length, p + 1))}
                className="rounded border border-slate-700 bg-slate-800 px-3 py-1"
              >
                &gt;
              </button>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3 text-xs">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-100">
            <BookMarked className="h-4 w-4 text-amber-400" />
            {isAr ? guide.nameAr : guide.nameEn}
          </div>

          {mode === 'drill' && (
            <div className="space-y-2">
              {drillFeedback === 'done' && (
                <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 p-2.5 text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{isAr ? 'أتممت الخط الرئيسي بنجاح!' : 'Main line memorized cleanly!'}</span>
                </div>
              )}
              {drillFeedback === 'wrong' && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 p-2.5 text-rose-200 flex items-center gap-2">
                  <XCircle className="h-4 w-4" />
                  <span>{isAr ? 'ليست نقلة الخط النظري — حاول مجدداً.' : 'Not the repertoire move — try again.'}</span>
                </div>
              )}
            </div>
          )}

          <div>
            <span className="font-semibold text-emerald-400">{isAr ? 'الهدف الرئيسي: ' : 'Objective: '}</span>
            <span className="text-slate-200">{isAr ? guide.objectiveAr : guide.objectiveEn}</span>
          </div>
          <div>
            <span className="font-semibold text-emerald-400">{isAr ? 'الخطط الأساسية: ' : 'Main Plans: '}</span>
            <span className="text-slate-300">
              {(isAr ? guide.plansAr : guide.plansEn).join(' • ')}
            </span>
          </div>
          <div>
            <span className="font-semibold text-emerald-400">{isAr ? 'مربعات مهمة: ' : 'Key Squares: '}</span>
            <NotationSpan className="text-amber-300">{guide.importantSquares.join(', ')}</NotationSpan>
          </div>
          <div>
            <span className="font-semibold text-emerald-400">{isAr ? 'هيكل البيادق: ' : 'Pawn Structure: '}</span>
            <span className="text-slate-300">
              {isAr ? guide.pawnStructureAr : guide.pawnStructureEn}
            </span>
          </div>
          <div>
            <span className="font-semibold text-amber-400">{isAr ? 'الأفخاخ الشائعة: ' : 'Traps: '}</span>
            <span className="text-slate-300">{(isAr ? guide.trapsAr : guide.trapsEn).join(' • ')}</span>
          </div>

          {settings.lichessExplorerEnabled && isEffectivelyOnline(settings.networkMode, isOnlineNav) && (
            <div className="pt-2 border-t border-slate-800 space-y-2">
              <button
                type="button"
                onClick={() => void handleLoadMastersStats()}
                className="inline-flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-sky-300 hover:bg-sky-500/20"
              >
                <Globe className="h-3.5 w-3.5" />
                {isAr ? 'جلب إحصاءات الأساتذة (Lichess Masters)' : 'Load Lichess Masters Stats'}
              </button>
              {mastersStats && (
                <div className="space-y-1 text-[11px] text-slate-300">
                  {mastersStats.moves.slice(0, 4).map((m) => (
                    <div key={m.uci} className="flex justify-between font-mono-ltr">
                      <span>{m.san}</span>
                      <span>
                        W:{m.white} / D:{m.draws} / B:{m.black}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
