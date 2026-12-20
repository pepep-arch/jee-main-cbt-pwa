import React, { useState } from 'react';
import type { CombinedTrendPoint } from '../utils/offlineAnalysis';

interface OverallTrendChartProps {
  points: CombinedTrendPoint[];
  sourceFilter: 'all' | 'cbt' | 'offline';
  onSourceFilterChange: (next: 'all' | 'cbt' | 'offline') => void;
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
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 560;
  const height = 210;
  const padL = 42;
  const padR = 24;
  const padT = 20;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const xFor = (i: number) =>
    points.length <= 1 ? padL + innerW / 2 : padL + (i / (points.length - 1)) * innerW;
  const yFor = (pct: number) =>
    padT + innerH - (Math.max(0, Math.min(100, pct)) / 100) * innerH;

  const scoreCoords = points.map((p, i) => ({ x: xFor(i), y: yFor(p.scorePercent) }));
  const accCoords = points.map((p, i) => ({ x: xFor(i), y: yFor(p.accuracy) }));

  const scorePath = buildSmoothPath(scoreCoords);
  const accPath = buildSmoothPath(accCoords);

  const baselineY = padT + innerH;
  const scoreArea =
    scoreCoords.length > 1
      ? `${scorePath} L ${scoreCoords[scoreCoords.length - 1].x.toFixed(1)} ${baselineY} L ${scoreCoords[0].x.toFixed(1)} ${baselineY} Z`
      : '';
  const accArea =
    accCoords.length > 1
      ? `${accPath} L ${accCoords[accCoords.length - 1].x.toFixed(1)} ${baselineY} L ${accCoords[0].x.toFixed(1)} ${baselineY} Z`
      : '';

  const hovered = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;

  return (
    <div className="space-y-3">
      {hovered && (
        <div className="rounded-xl bg-[#F4F7FC] px-3 py-2 text-xs text-[#0F172A] tabular-nums">
          <span className="font-semibold">{hovered.title}</span>{' '}
          <span className="text-[#64748B]">({hovered.source === 'cbt' ? 'CBT' : 'Offline'})</span>{' '}
          · Score <span className="font-bold text-[#2563EB]">{hovered.score}/{hovered.maxMarks}</span>{' '}
          · Accuracy <span className="font-bold text-[#10B981]">{hovered.accuracy.toFixed(1)}%</span>
        </div>
      )}

      {points.length === 0 ? (
        <div className="flex h-44 items-center justify-center rounded-2xl bg-[#F8FAFC] px-4 text-center text-xs text-[#64748B]">
          No tests match this filter yet. Take a CBT mock or import an Offline Analysis JSON.
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="w-full max-w-full overflow-x-auto -mx-1 px-1">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="h-52 w-full min-w-[300px]"
              role="img"
              aria-label={`Score and accuracy trend across ${points.length} tests`}
            >
              <defs>
                <linearGradient id="scoreAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563EB" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#2563EB" stopOpacity="0.01" />
                </linearGradient>
                <linearGradient id="accAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10B981" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="#10B981" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {[0, 25, 50, 75, 100].map((tick) => (
                <g key={tick}>
                  <line
                    x1={padL}
                    x2={width - padR}
                    y1={yFor(tick)}
                    y2={yFor(tick)}
                    stroke="#E6ECF5"
                    strokeWidth="1"
                    strokeDasharray={tick === 0 ? undefined : '4 4'}
                  />
                  {tick % 50 === 0 && (
                    <text
                      x={padL - 8}
                      y={yFor(tick) + 4}
                      textAnchor="end"
                      fontSize="11"
                      fill="#94A3B8"
                      className="font-sans"
                    >
                      {tick}%
                    </text>
                  )}
                </g>
              ))}

              {points.length === 1 && (
                <line
                  x1={xFor(0)}
                  x2={xFor(0)}
                  y1={padT}
                  y2={baselineY}
                  stroke="#DCE5F2"
                  strokeWidth="1.5"
                  strokeDasharray="3 4"
                />
              )}

              {scoreArea && <path d={scoreArea} fill="url(#scoreAreaGrad)" />}
              {accArea && <path d={accArea} fill="url(#accAreaGrad)" />}

              {points.length > 1 && (
                <>
                  <path d={scorePath} fill="none" stroke="#2563EB" strokeWidth="2.5" strokeLinecap="round" />
                  <path d={accPath} fill="none" stroke="#10B981" strokeWidth="2.5" strokeLinecap="round" />
                </>
              )}

              {points.map((p, i) => {
                const x = xFor(i);
                const scoreY = yFor(p.scorePercent);
                const accY = yFor(p.accuracy);
                const showLabel = points.length <= 8 || i === 0 || i === points.length - 1 || i % 2 === 0;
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
                    <circle cx={x} cy={scoreY} r="7" fill="#FFFFFF" />
                    <circle cx={x} cy={scoreY} r="4.5" fill="#2563EB" />
                    <circle cx={x} cy={accY} r="6.5" fill="#FFFFFF" />
                    <circle cx={x} cy={accY} r="4.25" fill="#10B981" />
                    {isSingle && (() => {
                      // Avoid label collisions even when Score and Accuracy are both 0% (or near 100%)
                      const scoreText = `Score: ${p.score}/${p.maxMarks} (${Math.round(p.scorePercent)}%)`;
                      const accText = `Acc: ${p.accuracy.toFixed(1)}%`;
                      const close = Math.abs(scoreY - accY) < 22;
                      let scoreLabelY = scoreY - 12;
                      let accLabelY = accY + 20;
                      if (close) {
                        // Stack cleanly in open space: above dot if near baseline, below dot if near top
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
                            stroke="#FFFFFF"
                            strokeWidth="4"
                            paintOrder="stroke"
                            className="font-sans"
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
                            stroke="#FFFFFF"
                            strokeWidth="4"
                            paintOrder="stroke"
                            className="font-sans"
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
                        fill="#64748B"
                        className="font-sans"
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

        <div className="flex items-center gap-3 text-xs font-medium text-[#64748B]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#2563EB]" />
            Score
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#10B981]" />
            Accuracy
          </span>
        </div>
      </div>
    </div>
  );
};
