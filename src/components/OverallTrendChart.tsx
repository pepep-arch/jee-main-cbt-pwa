import React, { useId, useState } from 'react';
import type { CombinedTrendPoint } from '../utils/offlineAnalysis';

interface OverallTrendChartProps {
  points: CombinedTrendPoint[];
  sourceFilter: 'all' | 'cbt' | 'offline';
  onSourceFilterChange: (next: 'all' | 'cbt' | 'offline') => void;
  targetScore?: number;
}

function buildSmoothPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export const OverallTrendChart: React.FC<OverallTrendChartProps> = ({
  points,
  sourceFilter,
  onSourceFilterChange,
  targetScore,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const gradIdPrefix = useId().replace(/:/g, '');
  const scoreGradId = `${gradIdPrefix}-score`;
  const accGradId = `${gradIdPrefix}-acc`;

  const width = 560;
  const height = 210;
  const padL = 42;
  const padR = 24;
  const padT = 20;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const minRawPct = points.length > 0 ? Math.min(0, ...points.map((p) => p.scorePercent)) : 0;
  const yMin = minRawPct < 0 ? Math.max(-100, Math.floor(minRawPct / 25) * 25) : 0;
  const yRange = 100 - yMin;

  const xFor = (i: number) =>
    points.length <= 1 ? padL + innerW / 2 : padL + (i / (points.length - 1)) * innerW;
  const yFor = (pct: number) =>
    padT + innerH - ((Math.max(yMin, Math.min(100, pct)) - yMin) / yRange) * innerH;

  const scoreCoords = points.map((p, i) => ({ x: xFor(i), y: yFor(p.scorePercent) }));
  const accCoords = points.map((p, i) => ({ x: xFor(i), y: yFor(p.accuracy) }));

  const scorePath = buildSmoothPath(scoreCoords);
  const accPath = buildSmoothPath(accCoords);

  const baselineY = yFor(0);
  const scoreArea =
    scoreCoords.length > 1
      ? `${scorePath} L ${scoreCoords[scoreCoords.length - 1].x.toFixed(1)} ${baselineY} L ${scoreCoords[0].x.toFixed(1)} ${baselineY} Z`
      : '';
  const accArea =
    accCoords.length > 1
      ? `${accPath} L ${accCoords[accCoords.length - 1].x.toFixed(1)} ${baselineY} L ${accCoords[0].x.toFixed(1)} ${baselineY} Z`
      : '';

  const goalScore =
    typeof targetScore === 'number' && Number.isFinite(targetScore) && targetScore > 0
      ? Math.min(360, Math.round(targetScore))
      : null;
  const referenceMaxMarks =
    points.length > 0 && points[points.length - 1].maxMarks > 0
      ? points[points.length - 1].maxMarks
      : 300;
  const goalExceedsPaper = goalScore !== null && goalScore > referenceMaxMarks;
  const goalPct =
    goalScore !== null && !goalExceedsPaper
      ? Math.max(0, Math.min(100, (goalScore / referenceMaxMarks) * 100))
      : null;
  const goalY = goalPct !== null ? yFor(goalPct) : null;
  const goalLabelText =
    goalScore !== null ? `Goal ${goalScore}/${referenceMaxMarks}` : '';

  const hovered = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;

  return (
    <div className="space-y-3">
      {hovered && (
        <div className="rounded-xl bg-[#F4F7FC] px-3 py-2 text-xs text-[#0F172A] tabular-nums">
          <span className="font-semibold">{hovered.title}</span>{' '}
          <span className="text-[#64748B]">({hovered.source === 'cbt' ? 'CBT' : 'Offline'})</span>{' '}
          · Score <span className="font-bold text-[#2563EB]">{hovered.score}/{hovered.maxMarks}</span>{' '}
          · Accuracy <span className="font-bold text-[#10B981]">{hovered.accuracy.toFixed(1)}%</span>
          {goalScore !== null && goalScore <= hovered.maxMarks && (
            <>
              {' '}· Goal{' '}
              <span
                className={`font-bold ${
                  hovered.score >= goalScore ? 'text-[#059669]' : 'text-[#D97706]'
                }`}
              >
                {hovered.score >= goalScore
                  ? `+${hovered.score - goalScore}`
                  : `${hovered.score - goalScore}`}
              </span>
            </>
          )}
        </div>
      )}

      {points.length === 0 ? (
        <div className="flex h-44 items-center justify-center rounded-2xl bg-[#F8FAFC] px-4 text-center text-xs text-[#64748B]">
          No tests match this filter yet. Take a CBT mock or import an Offline Analysis file.
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="w-full max-w-full overflow-x-auto -mx-1 px-1">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="trend-chart-svg h-52 w-full min-w-[300px]"
              role="img"
              aria-label={`Score and accuracy trend across ${points.length} tests${goalScore ? ` with target score goal ${goalScore}` : ''}`}
            >
              <defs>
                <linearGradient id={scoreGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563EB" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#2563EB" stopOpacity="0.01" />
                </linearGradient>
                <linearGradient id={accGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10B981" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="#10B981" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {(() => {
                const ticks: number[] = [];
                for (let t = yMin; t <= 100; t += 25) ticks.push(t);
                return ticks.map((tick) => {
                  const showTickLabel = tick % 50 === 0 || tick === yMin;
                  return (
                    <g key={tick}>
                      <line
                        x1={padL}
                        x2={width - padR}
                        y1={yFor(tick)}
                        y2={yFor(tick)}
                        className="trend-grid-line"
                        strokeWidth="1"
                        strokeDasharray={tick === 0 ? undefined : '4 4'}
                      />
                      {showTickLabel && (
                        <text
                          x={padL - 8}
                          y={yFor(tick) + 4}
                          textAnchor="end"
                          fontSize="11"
                          className="trend-axis-label font-sans"
                        >
                          {tick}%
                        </text>
                      )}
                    </g>
                  );
                });
              })()}

              {goalY !== null && goalScore !== null && (
                <g pointerEvents="none">
                  <line
                    x1={padL}
                    x2={width - padR}
                    y1={goalY}
                    y2={goalY}
                    stroke="#D97706"
                    strokeWidth="1.5"
                    strokeDasharray="6 4"
                    strokeOpacity="0.85"
                  />
                  <text
                    x={width - padR}
                    y={goalY < padT + 14 ? goalY + 13 : goalY - 5}
                    textAnchor="end"
                    fontSize="10.5"
                    fontWeight="700"
                    fill="#D97706"
                    strokeWidth="3.5"
                    paintOrder="stroke"
                    className="trend-label-halo font-sans"
                  >
                    {goalLabelText}
                  </text>
                </g>
              )}

              {points.length === 1 && (
                <line
                  x1={xFor(0)}
                  x2={xFor(0)}
                  y1={padT}
                  y2={padT + innerH}
                  className="trend-grid-line"
                  strokeWidth="1.5"
                  strokeDasharray="3 4"
                />
              )}

              {scoreArea && <path d={scoreArea} fill={`url(#${scoreGradId})`} />}
              {accArea && <path d={accArea} fill={`url(#${accGradId})`} />}

              {points.length > 1 && (
                <>
                  <path d={scorePath} fill="none" stroke="#2563EB" strokeWidth="2.5" strokeLinecap="round" className="trend-score-line" />
                  <path d={accPath} fill="none" stroke="#10B981" strokeWidth="2.5" strokeLinecap="round" />
                </>
              )}

              {points.map((p, i) => {
                const x = xFor(i);
                const scoreY = yFor(p.scorePercent);
                const accY = yFor(p.accuracy);
                const labelStep = points.length > 16 ? Math.ceil(points.length / 8) : points.length > 8 ? 2 : 1;
                const lastX = xFor(points.length - 1);
                const tooCloseToLast = i !== points.length - 1 && lastX - x < 44;
                const showLabel =
                  i === 0 || i === points.length - 1 || (i % labelStep === 0 && !tooCloseToLast);
                const isSingle = points.length === 1;
                return (
                  <g
                    key={p.id}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoverIdx(i)}
                    onMouseLeave={() => setHoverIdx(null)}
                    onFocus={() => setHoverIdx(i)}
                    onClick={() => setHoverIdx(hoverIdx === i ? null : i)}
                    tabIndex={0}
                  >
                    <circle cx={x} cy={scoreY} r="7" className="trend-dot-halo" />
                    <circle cx={x} cy={scoreY} r="4.5" fill="#2563EB" className="trend-score-dot" />
                    <circle cx={x} cy={accY} r="6.5" className="trend-dot-halo" />
                    <circle cx={x} cy={accY} r="4.25" fill="#10B981" />
                    {isSingle && (() => {
                      const scoreText = `Score: ${p.score}/${p.maxMarks} (${Math.round(p.scorePercent)}%)`;
                      const accText = `Acc: ${p.accuracy.toFixed(1)}%`;
                      const close = Math.abs(scoreY - accY) < 22;
                      let scoreLabelY = scoreY - 12;
                      let accLabelY = accY + 20;
                      if (close) {
                        const baseAnchor = Math.min(scoreY, accY);
                        if (baseAnchor > baselineY - 46) {
                          scoreLabelY = baseAnchor - 30;
                          accLabelY = baseAnchor - 12;
                        } else if (baseAnchor < padT + 28) {
                          const lowAnchor = Math.max(scoreY, accY);
                          scoreLabelY = lowAnchor + 20;
                          accLabelY = lowAnchor + 38;
                        } else {
                          scoreLabelY = baseAnchor - 14;
                          accLabelY = Math.max(scoreY, accY) + 20;
                        }
                      } else {
                        if (scoreY < accY) {
                          scoreLabelY = Math.max(padT + 12, scoreY - 12);
                          accLabelY = Math.min(baselineY - 8, accY + 20);
                        } else {
                          accLabelY = Math.max(padT + 12, accY - 12);
                          scoreLabelY = Math.min(baselineY - 8, scoreY + 20);
                        }
                      }
                      return (
                        <g pointerEvents="none">
                          <text
                            x={x + 14}
                            y={scoreLabelY}
                            textAnchor="start"
                            fontSize="11.5"
                            fontWeight="700"
                            fill="#2563EB"
                            strokeWidth="4"
                            paintOrder="stroke"
                            className="trend-label-halo trend-score-label font-sans"
                          >
                            {scoreText}
                          </text>
                          <text
                            x={x + 14}
                            y={accLabelY}
                            textAnchor="start"
                            fontSize="11.5"
                            fontWeight="700"
                            fill="#059669"
                            strokeWidth="4"
                            paintOrder="stroke"
                            className="trend-label-halo font-sans"
                          >
                            {accText}
                          </text>
                        </g>
                      );
                    })()}
                    {showLabel && (
                      <text
                        x={x}
                        y={height - 10}
                        textAnchor="middle"
                        fontSize="12"
                        fontWeight="500"
                        className="trend-x-label font-sans"
                      >
                        Test {i + 1}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
          {points.length === 1 && (
            <p className="text-center text-xs text-[#64748B]">
              Complete or import another test to draw a trend curve.
            </p>
          )}
        </div>
      )}

      {/* Source filter buttons + Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-1.5" role="group" aria-label="Filter trend by test source">
          <button
            type="button"
            onClick={() => onSourceFilterChange(sourceFilter === 'cbt' ? 'all' : 'cbt')}
            aria-pressed={sourceFilter === 'cbt'}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              sourceFilter === 'cbt'
                ? 'bg-[#2563EB] text-white'
                : 'bg-[#EFF6FF] text-[#2563EB] hover:bg-[#DBEAFE]'
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${sourceFilter === 'cbt' ? 'bg-white' : 'bg-[#2563EB]'}`} />
            CBT
          </button>
          <button
            type="button"
            onClick={() => onSourceFilterChange(sourceFilter === 'offline' ? 'all' : 'offline')}
            aria-pressed={sourceFilter === 'offline'}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              sourceFilter === 'offline'
                ? 'bg-[#10B981] text-white'
                : 'bg-[#ECFDF5] text-[#059669] hover:bg-[#D1FAE5]'
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${sourceFilter === 'offline' ? 'bg-white' : 'bg-[#10B981]'}`} />
            Offline
          </button>
          {sourceFilter !== 'all' && (
            <button
              type="button"
              onClick={() => onSourceFilterChange('all')}
              className="text-xs font-medium text-[#64748B] underline underline-offset-2 hover:text-[#0F172A]"
            >
              Show all
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-[#64748B]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#2563EB]" />
            Score
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#10B981]" />
            Accuracy
          </span>
          {goalScore !== null && (
            <span className="inline-flex items-center gap-1.5 text-[#D97706]">
              <span className="h-0 w-3.5 border-t-2 border-dashed border-[#D97706]" />
              Goal ({goalScore}{goalExceedsPaper ? ` > ${referenceMaxMarks} max` : ''})
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
