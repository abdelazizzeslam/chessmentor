import {
  formatWhiteScore,
  scoreToExpectedScore,
  type EngineScore,
} from '../../chess/evalUtils';

interface EvalBarProps {
  whiteScore: EngineScore | null;
  flipped?: boolean;
}

export function EvalBar({ whiteScore, flipped = false }: EvalBarProps) {
  const whitePercent = whiteScore
    ? scoreToExpectedScore(
        whiteScore.perspective === 'white'
          ? whiteScore
          : { ...whiteScore, perspective: 'white' },
      )
    : 50;

  const label = whiteScore ? formatWhiteScore(whiteScore) : '0.00';

  return (
    <div
      data-testid="eval-bar"
      className="flex h-full min-h-[280px] w-7 flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 select-none"
      title={label}
    >
      <div
        className={`relative flex w-full flex-col justify-between transition-all duration-300 ${
          flipped ? 'flex-col-reverse' : ''
        }`}
        style={{ height: '100%' }}
      >
        <div
          className="w-full bg-slate-800 transition-all duration-300"
          style={{ height: `${100 - whitePercent}%` }}
        />
        <div
          className="w-full bg-slate-100 transition-all duration-300"
          style={{ height: `${whitePercent}%` }}
        />
      </div>
      <div
        dir="ltr"
        className="font-mono-ltr bg-slate-950 py-1 text-center text-[10px] font-semibold text-slate-200"
      >
        {label}
      </div>
    </div>
  );
}
