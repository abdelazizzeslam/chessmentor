import { useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  GraduationCap,
  Lightbulb,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import type { MoveClassification } from '../../chess/moveClassifier';
import type { TeacherToggles } from '../../db/schema';
import { useSettingsStore } from '../../stores/settingsStore';
import { useTeacherStore } from '../../stores/teacherStore';
import { NotationSpan } from '../common/NotationSpan';

interface TeacherPanelProps {
  onTakebackTryAgain: () => void;
  onRequestAiExplanation?: () => void;
  canTakeback: boolean;
}

const CLASSIFICATION_LABELS: Record<
  MoveClassification,
  { ar: string; en: string; cls: string }
> = {
  brilliant: { ar: 'عبقرية !!', en: 'Brilliant !!', cls: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' },
  best: { ar: 'الأفضل', en: 'Best', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
  excellent: { ar: 'ممتازة', en: 'Excellent', cls: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/30' },
  good: { ar: 'جيدة', en: 'Good', cls: 'bg-sky-500/15 text-sky-200 border-sky-500/30' },
  book: { ar: 'كتاب افتتاحي', en: 'Book', cls: 'bg-amber-500/15 text-amber-200 border-amber-500/30' },
  inaccuracy: { ar: 'غير دقيقة ?!', en: 'Inaccuracy ?!', cls: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/40' },
  mistake: { ar: 'خطأ ?', en: 'Mistake ?', cls: 'bg-orange-500/20 text-orange-300 border-orange-500/40' },
  blunder: { ar: 'خطأ فادح ??', en: 'Blunder ??', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
};

export function TeacherPanel({
  onTakebackTryAgain,
  onRequestAiExplanation,
  canTakeback,
}: TeacherPanelProps) {
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const teacher = useTeacherStore();
  const isAr = settings.language === 'ar';
  const toggles = settings.teacherToggles;

  const [showToggles, setShowToggles] = useState(false);
  const [showOpeningGuide, setShowOpeningGuide] = useState(false);

  const toggleFeature = (key: keyof TeacherToggles) => {
    void updateSettings({
      teacherToggles: {
        ...toggles,
        [key]: !toggles[key],
      },
    });
  };

  const toggleLabels: Array<{ key: keyof TeacherToggles; ar: string; en: string }> = [
    { key: 'candidateMoves', ar: 'النقلات المرشحة (MultiPV)', en: 'Candidate Moves' },
    { key: 'evaluation', ar: 'عرض التقييم', en: 'Evaluation Display' },
    { key: 'prosAndCons', ar: 'المزايا والعيوب', en: 'Pros & Cons' },
    { key: 'expectedResponse', ar: 'رد الخصم المتوقع', en: 'Expected Response' },
    { key: 'liveClassification', ar: 'تصنيف النقلات الحي', en: 'Live Classification' },
    { key: 'hints', ar: 'التلميحات المتدرجة', en: 'Progressive Hints' },
    { key: 'blunderGuard', ar: 'حارس الأخطاء الفادحة', en: 'Blunder Guard' },
    { key: 'evalBar', ar: 'شريط التقييم', en: 'Evaluation Bar' },
    { key: 'aiCommentary', ar: 'تعليق الذكاء الاصطناعي الاختياري', en: 'Optional AI Commentary' },
  ];

  return (
    <div data-testid="teacher-panel" className="space-y-3">
      {/* Header + Independent Toggles Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-4 py-3">
        <div className="flex items-center gap-2">
          <GraduationCap className="h-5 w-5 text-emerald-400" />
          <span className="font-bold text-sm text-emerald-200">
            {isAr ? 'مدرب الشطرنج الحي — Teacher Mode' : 'Live Grandmaster Coach'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {toggles.hints && (
            <button
              type="button"
              data-testid="teacher-hint-btn"
              disabled={teacher.candidates.length === 0}
              onClick={() => teacher.requestNextHint()}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 border border-amber-500/40 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/30 disabled:opacity-40"
            >
              <Lightbulb className="h-3.5 w-3.5" />
              {isAr
                ? `تلميح (${teacher.hintLevel}/3)`
                : `Hint (${teacher.hintLevel}/3)`}
            </button>
          )}
          <button
            type="button"
            data-testid="teacher-toggles-btn"
            onClick={() => setShowToggles((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {isAr ? 'التحكم بالمساعدات' : 'Assists'}
          </button>
        </div>
      </div>

      {/* Independent Coaching Toggles */}
      {showToggles && (
        <div
          data-testid="teacher-toggles-panel"
          className="rounded-xl border border-slate-700 bg-slate-900 p-3 space-y-2"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {toggleLabels.map((item) => (
              <label
                key={item.key}
                className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer"
              >
                <input
                  type="checkbox"
                  data-testid={`toggle-${item.key}`}
                  checked={toggles[item.key]}
                  onChange={() => toggleFeature(item.key)}
                  className="h-3.5 w-3.5 accent-emerald-500"
                />
                {isAr ? item.ar : item.en}
              </label>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800 text-xs text-slate-400">
            <label>
              {isAr ? 'عدد المرشحات (3–5)' : 'Candidates (3–5)'}
              <input
                type="number"
                min={3}
                max={5}
                value={settings.teacherCandidateCount}
                onChange={(e) =>
                  void updateSettings({
                    teacherCandidateCount: Math.max(3, Math.min(5, Number(e.target.value) || 3)),
                  })
                }
                className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              />
            </label>
            <label>
              {isAr ? 'طول خط المعاينة (3–6)' : 'Preview Plies (3–6)'}
              <input
                type="number"
                min={3}
                max={6}
                value={settings.teacherPreviewPlies}
                onChange={(e) =>
                  void updateSettings({
                    teacherPreviewPlies: Math.max(3, Math.min(6, Number(e.target.value) || 4)),
                  })
                }
                className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              />
            </label>
          </div>
        </div>
      )}

      {/* Live Opening Recognition Banner */}
      {teacher.opening && (
        <div
          data-testid="opening-banner"
          className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <BookOpen className="h-4 w-4 text-amber-400 shrink-0" />
              <NotationSpan className="rounded bg-amber-500/20 px-1.5 py-0.5 font-bold text-amber-300">
                {teacher.opening.eco}
              </NotationSpan>
              <span className="font-semibold text-slate-100">
                {isAr ? teacher.opening.nameAr : teacher.opening.nameEn}
              </span>
            </div>
            {teacher.opening.guide && (
              <button
                type="button"
                data-testid="opening-guide-btn"
                onClick={() => setShowOpeningGuide((v) => !v)}
                className="text-xs font-semibold text-emerald-400 hover:underline"
              >
                {isAr ? 'خطة الافتتاح' : 'Opening Plan'}
              </button>
            )}
          </div>
          {!teacher.opening.inBook && (
            <div className="text-[11px] text-slate-400">
              {isAr
                ? `خرج الدور عن الخطوط النظرية المسجلة بعد النقلة النصفية ${teacher.opening.lastBookPly}.`
                : `Left known opening theory after ply ${teacher.opening.lastBookPly}.`}
            </div>
          )}

          {showOpeningGuide && teacher.opening.guide && (
            <div
              data-testid="opening-guide-details"
              className="mt-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs space-y-2 text-slate-300"
            >
              <div>
                <span className="font-semibold text-emerald-400">
                  {isAr ? 'الهدف العام: ' : 'Objective: '}
                </span>
                {isAr ? teacher.opening.guide.objectiveAr : teacher.opening.guide.objectiveEn}
              </div>
              <div>
                <span className="font-semibold text-emerald-400">
                  {isAr ? 'مربعات مهمة: ' : 'Key Squares: '}
                </span>
                <NotationSpan>{teacher.opening.guide.importantSquares.join(', ')}</NotationSpan>
              </div>
              <div>
                <span className="font-semibold text-emerald-400">
                  {isAr ? 'هيكل البيادق: ' : 'Pawn Structure: '}
                </span>
                {isAr ? teacher.opening.guide.pawnStructureAr : teacher.opening.guide.pawnStructureEn}
              </div>
              <div>
                <span className="font-semibold text-amber-400">
                  {isAr ? 'أفخاخ معروفة: ' : 'Known Traps: '}
                </span>
                {(isAr ? teacher.opening.guide.trapsAr : teacher.opening.guide.trapsEn).join(' • ')}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Progressive Hint */}
      {toggles.hints && teacher.activeHint && (
        <div
          data-testid="teacher-hint-box"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-1"
        >
          <div className="font-bold text-amber-300">{teacher.activeHint.title}</div>
          <div className="text-slate-200">{teacher.activeHint.body}</div>
        </div>
      )}

      {/* Live Move Classification */}
      {toggles.liveClassification && teacher.lastFeedback && (
        <div
          data-testid="live-classification-card"
          className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <NotationSpan className="font-bold text-slate-100">
                {teacher.lastFeedback.playedSan}
              </NotationSpan>
              <span
                className={`rounded-full border px-2 py-0.5 font-semibold ${
                  CLASSIFICATION_LABELS[teacher.lastFeedback.classification.classification].cls
                }`}
              >
                {
                  CLASSIFICATION_LABELS[teacher.lastFeedback.classification.classification][
                    isAr ? 'ar' : 'en'
                  ]
                }
              </span>
            </div>
            {(teacher.lastFeedback.classification.classification === 'mistake' ||
              teacher.lastFeedback.classification.classification === 'blunder' ||
              teacher.lastFeedback.classification.classification === 'inaccuracy') &&
              canTakeback && (
                <button
                  type="button"
                  data-testid="teacher-try-again-btn"
                  onClick={onTakebackTryAgain}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/20 border border-emerald-500/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-600/30"
                >
                  <Undo2 className="h-3 w-3" />
                  {isAr ? 'تراجع وحاول مجدداً' : 'Take Back & Try Again'}
                </button>
              )}
          </div>

          {teacher.lastFeedback.mistakeDetails && (
            <div className="text-xs text-slate-300 space-y-1 border-t border-slate-800 pt-2">
              <div>{teacher.lastFeedback.mistakeDetails.whatHappened}</div>
              <div className="text-rose-300">
                {teacher.lastFeedback.mistakeDetails.opponentThreat}
              </div>
              <div>{teacher.lastFeedback.mistakeDetails.whyInaccurate}</div>
              <div className="text-emerald-300">
                <span className="font-semibold">
                  {isAr ? 'النقلة الأفضل: ' : 'Better move: '}
                </span>
                <NotationSpan className="font-bold">
                  {teacher.lastFeedback.mistakeDetails.betterMoveSan}
                </NotationSpan>
                {' — '}
                {teacher.lastFeedback.mistakeDetails.whyBetterWorks}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Opponent Move Summary */}
      {teacher.opponentSummary && (
        <div
          data-testid="opponent-explanation-box"
          className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-1"
        >
          <div className="font-semibold text-sky-300">{teacher.opponentSummary.headline}</div>
          {teacher.opponentSummary.details && (
            <div className="text-slate-400">{teacher.opponentSummary.details}</div>
          )}
        </div>
      )}

      {/* Interactive Preview Line Bar */}
      {teacher.previewLine && (
        <div
          data-testid="preview-line-bar"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 p-3 text-xs"
        >
          <div className="space-y-0.5">
            <div className="font-semibold text-sky-300">
              {isAr ? 'معاينة التفريع (لا يغيّر المباراة)' : 'Line Preview (Does not alter game)'}
            </div>
            <NotationSpan className="text-slate-200">
              {teacher.previewLine.pvSan.join(' ')}
            </NotationSpan>
          </div>
          <div dir="ltr" className="flex items-center gap-1">
            <button
              type="button"
              data-testid="preview-prev-btn"
              onClick={() => teacher.stepPreviewLine(-1)}
              className="rounded bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="font-mono-ltr px-1.5 text-slate-300">
              {teacher.previewLine.stepIndex}/{teacher.previewLine.pvUci.length}
            </span>
            <button
              type="button"
              data-testid="preview-next-btn"
              onClick={() => teacher.stepPreviewLine(1)}
              className="rounded bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              data-testid="preview-close-btn"
              onClick={() => teacher.stopPreviewLine()}
              className="rounded bg-rose-500/20 p-1.5 text-rose-300 hover:bg-rose-500/30"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Optional AI Commentary Box */}
      {toggles.aiCommentary && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-purple-300 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              {isAr ? 'شرح مدرب الذكاء الاصطناعي الاختياري' : 'Optional AI Coach Commentary'}
            </span>
            {onRequestAiExplanation && (
              <button
                type="button"
                onClick={onRequestAiExplanation}
                className="rounded bg-purple-600/20 border border-purple-500/40 px-2.5 py-1 text-[11px] font-semibold text-purple-200 hover:bg-purple-600/30"
              >
                {isAr ? 'شرح الموقف' : 'Explain'}
              </button>
            )}
          </div>
          {teacher.aiCommentaryText && (
            <p className="text-slate-200 leading-relaxed">{teacher.aiCommentaryText}</p>
          )}
        </div>
      )}

      {/* MultiPV Candidate Moves */}
      {toggles.candidateMoves && (
        <div
          data-testid="candidate-moves-list"
          className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
            <span>{isAr ? 'أفضل النقلات المرشحة' : 'Candidate Moves'}</span>
            {teacher.analyzing && (
              <span className="text-emerald-400">
                {isAr ? 'جاري التحليل...' : 'Analyzing...'}
              </span>
            )}
          </div>

          {teacher.candidates.length === 0 ? (
            <div className="py-4 text-center text-xs text-slate-500">
              {isAr ? 'تظهر النقلات المرشحة في دورك' : 'Candidates appear on your turn'}
            </div>
          ) : (
            <div className="space-y-2">
              {teacher.candidates.map((cand) => (
                <div
                  key={`${cand.rank}-${cand.facts.moveUci}`}
                  data-testid={`candidate-item-${cand.rank}`}
                  className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-1.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-ltr text-[11px] text-slate-500">#{cand.rank}</span>
                      <NotationSpan className="font-bold text-sm text-emerald-300">
                        {cand.facts.moveSan}
                      </NotationSpan>
                      {toggles.evaluation && (
                        <NotationSpan className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-200">
                          {cand.whiteScoreLabel} ({cand.expectedScoreMover.toFixed(0)}%)
                        </NotationSpan>
                      )}
                      <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {cand.explanation.riskLabel}
                      </span>
                    </div>

                    {toggles.expectedResponse && (
                      <button
                        type="button"
                        data-testid={`preview-cand-${cand.rank}`}
                        onClick={() => teacher.startPreviewLine(cand)}
                        className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] text-sky-300 hover:bg-sky-500/20"
                      >
                        <Eye className="h-3 w-3" />
                        {isAr ? 'معاينة' : 'Preview'}
                      </button>
                    )}
                  </div>

                  <div className="text-slate-200">{cand.explanation.strategicIdeas[0]}</div>

                  {toggles.prosAndCons && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                      <div className="text-emerald-300/90">
                        + {cand.explanation.pros[0]}
                      </div>
                      <div className="text-amber-300/90">
                        − {cand.explanation.cons[0]}
                      </div>
                    </div>
                  )}

                  {toggles.expectedResponse && cand.facts.pvSan.length > 1 && (
                    <div className="text-[11px] text-slate-400">
                      {isAr ? 'الرد المتوقع: ' : 'Expected line: '}
                      <NotationSpan>{cand.facts.pvSan.join(' ')}</NotationSpan>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
