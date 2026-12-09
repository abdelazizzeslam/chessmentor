import { useState } from 'react';
import { BookOpen, Crosshair, Dumbbell, Flag, Puzzle, ShieldAlert } from 'lucide-react';
import { useSettingsStore } from '../../stores/settingsStore';
import { CoordinateTrainerPanel } from '../../components/training/CoordinateTrainerPanel';
import { EndgameTrainerPanel } from '../../components/training/EndgameTrainerPanel';
import { MistakeBankPanel } from '../../components/training/MistakeBankPanel';
import { OpeningTrainerPanel } from '../../components/training/OpeningTrainerPanel';
import { PuzzleTrainerPanel } from '../../components/training/PuzzleTrainerPanel';

export type TrainingSubTab = 'mistakes' | 'puzzles' | 'openings' | 'endgames' | 'coordinates';

interface TrainingPageProps {
  onStartFromPosition?: (fen: string, side: 'w' | 'b') => void;
}

export function TrainingPage({ onStartFromPosition }: TrainingPageProps) {
  const lang = useSettingsStore((s) => s.settings.language);
  const isAr = lang === 'ar';
  const [subTab, setSubTab] = useState<TrainingSubTab>('mistakes');

  const tabs: Array<{ id: TrainingSubTab; ar: string; en: string; icon: typeof Dumbbell }> = [
    { id: 'mistakes', ar: 'تدريب على أخطائي', en: 'My Mistake Bank', icon: ShieldAlert },
    { id: 'puzzles', ar: 'الألغاز التكتيكية', en: 'Tactical Puzzles', icon: Puzzle },
    { id: 'openings', ar: 'مدرب الافتتاحيات', en: 'Opening Trainer', icon: BookOpen },
    { id: 'endgames', ar: 'مدرب النهايات', en: 'Endgame Trainer', icon: Flag },
    { id: 'coordinates', ar: 'مدرب الإحداثيات', en: 'Coordinate Trainer', icon: Crosshair },
  ];

  const handleSpar = (fen: string, side: 'w' | 'b') => {
    onStartFromPosition?.(fen, side);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
          <Dumbbell className="h-6 w-6 text-emerald-400" />
          {isAr ? 'مركز التدريب الشخصي' : 'Personal Training Hub'}
        </h1>

        <div className="flex flex-wrap gap-2">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                data-testid={`training-tab-${t.id}`}
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {isAr ? t.ar : t.en}
              </button>
            );
          })}
        </div>
      </div>

      {subTab === 'mistakes' && <MistakeBankPanel />}
      {subTab === 'puzzles' && <PuzzleTrainerPanel />}
      {subTab === 'openings' && <OpeningTrainerPanel onSparOpening={handleSpar} />}
      {subTab === 'endgames' && <EndgameTrainerPanel onPracticeVsEngine={handleSpar} />}
      {subTab === 'coordinates' && <CoordinateTrainerPanel />}
    </div>
  );
}
