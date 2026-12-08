import { scoreToExpectedScore, toWhiteScore } from '../../chess/evalUtils';
import type { MoveRecord } from '../../db/schema';

interface EvalGraphSVGProps {
  moves: MoveRecord[];
  activePly: number;
  onSelectPly: (ply: number) => void;
}

export function EvalGraphSVG({ moves, activePly, onSelectPly }: EvalGraphSVGProps) {
  const width = 560;
  const height = 140;
  const padX = 12;
  const padY = 12;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = moves.map((m, idx) => {
    const whiteScore = m.evalAfter
      ? toWhiteScore(m.evalAfter, m.ply % 2 === 1 ? 'w' : 'b')
      : m.evalBefore
        ? toWhiteScore(m.evalBefore, m.ply % 2 === 1 ? 'w' : 'b')
        : { type: 'cp' as const, cp: 0, perspective: 'white' as const };

    const whiteExp = scoreToExpectedScore(whiteScore);
    const x =
      moves.length <= 1
        ? padX + innerW / 2
        : padX + (idx / Math.max(1, moves.length - 1)) * innerW;
    const y = padY + ((100 - whiteExp) / 100) * innerH;
    return { ply: m.ply, x, y, whiteExp, classification: m.classification };
  });

  if (points.length === 0) {
    return null;
  }

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1]!.x.toFixed(1)} ${(padY + innerH).toFixed(1)} L ${points[0]!.x.toFixed(1)} ${(padY + innerH).toFixed(1)} Z`;

  return (
    <div
      dir="ltr"
      data-testid="eval-graph-container"
      className="rounded-xl border border-slate-800 bg-slate-950/80 p-2"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-36 w-full select-none"
        role="img"
        aria-label="Evaluation graph"
      >
        {/* 50% equilibrium line */}
        <line
          x1={padX}
          y1={padY + innerH / 2}
          x2={padX + innerW}
          y2={padY + innerH / 2}
          stroke="#334155"
          strokeDasharray="4 4"
          strokeWidth="1"
        />

        {/* White advantage fill */}
        <path d={areaPath} fill="rgba(241, 245, 249, 0.14)" />
        <path d={linePath} fill="none" stroke="#10b981" strokeWidth="2" />

        {/* Clickable ply markers */}
        {points.map((pt) => {
          const isActive = pt.ply === activePly;
          const isBad = pt.classification === 'blunder' || pt.classification === 'mistake';
          const fill =
            pt.classification === 'blunder'
              ? '#f43f5e'
              : pt.classification === 'mistake'
                ? '#fb923c'
                : isActive
                  ? '#34d399'
                  : 'transparent';

          return (
            <g
              key={pt.ply}
              data-testid={`eval-point-${pt.ply}`}
              className="cursor-pointer"
              onClick={() => onSelectPly(pt.ply)}
            >
              <circle cx={pt.x} cy={pt.y} r={8} fill="transparent" />
              {(isActive || isBad) && (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isActive ? 5 : 3.5}
                  fill={fill}
                  stroke={isActive ? '#ffffff' : 'none'}
                  strokeWidth={isActive ? 1.5 : 0}
                />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
