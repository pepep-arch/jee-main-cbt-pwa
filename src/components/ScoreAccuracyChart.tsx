import React, { useState } from 'react';
import type { ExamAttempt } from '../types/exam';

interface ScoreAccuracyChartProps {
  attempts: ExamAttempt[];
}

export const ScoreAccuracyChart: React.FC<ScoreAccuracyChartProps> = ({ attempts }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const chronological = [...attempts].sort((a, b) => a.submittedAt - b.submittedAt);

  if (chronological.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50/70 py-10 px-4 text-center">
        <p className="text-sm font-medium text-slate-700">No completed attempts yet</p>
        <p className="mt-1 text-xs text-slate-500">
          Complete a test from your Paper Library to track your Score (%) and Accuracy (%) progression.
        </p>
      </div>
    );
  }

  const width = 560;
  const height = 220;
  const padLeft = 44;
  const padRight = 46;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xFor = (idx: number) => {
    if (chronological.length === 1) return padLeft + plotW / 2;
    return padLeft + (idx / (chronological.length - 1)) * plotW;
  };

  const getScorePct = (score: number, maxMarks: number) => {
    if (!maxMarks || maxMarks <= 0) return 0;
    return Math.max(0, Math.min(100, (score / maxMarks) * 100));
  };

  const yPct = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct));
    return padTop + plotH * (1 - clamped / 100);
  };

  const scorePoints = chronological
    .map((a, i) => `${xFor(i).toFixed(1)},${yPct(getScorePct(a.totalScore, a.maxMarks)).toFixed(1)}`)
    .join(' ');
  const accPoints = chronological
    .map((a, i) => `${xFor(i).toFixed(1)},${yPct(a.accuracy).toFixed(1)}`)
    .join(' ');

  const activeIndex = hoveredIdx !== null ? hoveredIdx : chronological.length - 1;
  const activeAttempt = chronological[activeIndex];
  const activeScorePct = activeAttempt
    ? activeAttempt.maxMarks > 0
      ? ((activeAttempt.totalScore / activeAttempt.maxMarks) * 100).toFixed(1)
      : '0.0'
    : '0.0';

  return (
    <div className="w-full">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#1E3A8A]" />
            Score (% of Max Marks)
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
            <span className="h-2.5 w-2.5 rounded-full bg-[#16A34A]" />
            Accuracy (%)
          </span>
        </div>
        {activeAttempt && (
          <div className="font-mono text-xs text-slate-700 tabular-nums" aria-live="polite">
            <span className="font-semibold text-slate-900">Attempt #{activeIndex + 1}</span> · Score{' '}
            <span className="font-semibold text-[#1E3A8A]">
              {activeAttempt.totalScore}/{activeAttempt.maxMarks} ({activeScorePct}%)
            </span>{' '}
            · Accuracy{' '}
            <span className="font-semibold text-[#16A34A]">
              {activeAttempt.accuracy.toFixed(1)}%
            </span>{' '}
            · {new Date(activeAttempt.submittedAt).toLocaleDateString()}
          </div>
        )}
      </div>

      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full"
          role="img"
          aria-label="Normalized Score percentage and Accuracy trend chart across exam attempts"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
            const y = padTop + plotH * (1 - tick);
            const pctLabel = `${Math.round(tick * 100)}%`;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeWidth="1"
                  strokeDasharray={tick === 0 ? undefined : '3 3'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-600 font-mono text-[11px]"
                >
                  {pctLabel}
                </text>
                <text
                  x={width - padRight + 8}
                  y={y + 4}
                  textAnchor="start"
                  className="fill-emerald-700 font-mono text-[11px]"
                >
                  {pctLabel}
                </text>
              </g>
            );
          })}

          {chronological.length > 1 && (
            <>
              <polyline
                fill="none"
                stroke="#1E3A8A"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={scorePoints}
              />
              <polyline
                fill="none"
                stroke="#16A34A"
                strokeWidth="2.2"
                strokeDasharray="6 4"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={accPoints}
              />
            </>
          )}

          {chronological.map((a, idx) => {
            const cx = xFor(idx);
            const sy = yPct(getScorePct(a.totalScore, a.maxMarks));
            const ay = yPct(a.accuracy);
            const isSelected = activeIndex === idx;

            return (
              <g
                key={a.attemptId}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onFocus={() => setHoveredIdx(idx)}
                tabIndex={0}
                role="button"
                aria-label={`Attempt ${idx + 1}: Score ${a.totalScore} of ${a.maxMarks}, Accuracy ${a.accuracy}%`}
                className="cursor-pointer focus:outline-none"
              >
                {isSelected && (
                  <line
                    x1={cx}
                    y1={padTop}
                    x2={cx}
                    y2={height - padBottom}
                    stroke="#CBD5E1"
                    strokeWidth="1.2"
                  />
                )}
                <rect x={cx - 18} y={padTop} width={36} height={plotH} fill="transparent" />
                <circle
                  cx={cx}
                  cy={sy}
                  r={isSelected ? 5.5 : 4}
                  fill="#1E3A8A"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
                <circle
                  cx={cx}
                  cy={ay}
                  r={isSelected ? 5 : 3.5}
                  fill="#16A34A"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
                <text
                  x={cx}
                  y={height - 12}
                  textAnchor="middle"
                  className="fill-slate-600 font-mono text-[10px]"
                >
                  #{idx + 1}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
