import React, { useMemo, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import { ArrowRight, BarChart3, TrendingUp } from 'lucide-react';
import type { ExamAttempt } from '../types/exam';
import {
  computeCrossAttemptAnalytics,
  filterRowsBySubject,
  masteryBandLabel,
  type CrossAttemptSubjectTrendPoint,
  type MasteryBand,
} from '../utils/analytics';
import { formatDurationShort } from '../utils/scoring';

interface OverallAnalyticsPanelProps {
  attempts: ExamAttempt[];
  title?: string;
  subtitle?: string;
  showTrendSection?: boolean;
  onPracticeWeak?: (subject: string, chapter?: string) => void;
}

function bandColorClass(band: MasteryBand): string {
  switch (band) {
    case 'weak':
      return 'text-[#DC2626]';
    case 'developing':
      return 'text-[#D97706]';
    case 'strong':
      return 'text-[#16A34A]';
    case 'unattempted':
      return 'text-slate-500';
  }
}

function bandBarColor(band: MasteryBand): string {
  switch (band) {
    case 'weak':
      return 'bg-[#DC2626]';
    case 'developing':
      return 'bg-[#D97706]';
    case 'strong':
      return 'bg-[#16A34A]';
    case 'unattempted':
      return 'bg-slate-300';
  }
}

const SubjectMiniTrendChart: React.FC<{
  subject: string;
  points: CrossAttemptSubjectTrendPoint[];
}> = ({ subject, points }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (points.length === 0) return null;

  const width = 560;
  const height = 160;
  const padX = 36;
  const padY = 20;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const xFor = (i: number) =>
    points.length === 1 ? padX + innerW / 2 : padX + (i / (points.length - 1)) * innerW;
  const yFor = (pct: number) =>
    padY + innerH - (Math.max(0, Math.min(100, pct)) / 100) * innerH;

  const scorePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.scorePercent).toFixed(1)}`)
    .join(' ');
  const accPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.accuracy).toFixed(1)}`)
    .join(' ');

  const hovered = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
          <TrendingUp className="h-3.5 w-3.5 text-[#1E3A8A]" aria-hidden="true" />
          {subject} Score % &amp; Accuracy Trend
        </span>
        <div className="flex items-center gap-3 text-[11px] text-slate-500 font-mono tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-[#1E3A8A]" />
            Score %
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-[#16A34A]" />
            Accuracy %
          </span>
        </div>
      </div>

      <div className="w-full max-w-full overflow-x-auto -mx-1 px-1">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-40 w-full min-w-[320px]"
          role="img"
          aria-label={`${subject} score and accuracy across ${points.length} attempts`}
        >
          {[0, 50, 100].map((tick) => (
            <g key={tick}>
              <line
                x1={padX}
                x2={width - padX}
                y1={yFor(tick)}
                y2={yFor(tick)}
                stroke="#E2E8F0"
                strokeWidth="1"
              />
              <text
                x={padX - 6}
                y={yFor(tick) + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="#64748B"
                className="font-mono"
              >
                {tick}%
              </text>
            </g>
          ))}
          {points.length > 1 && (
            <>
              <path d={scorePath} fill="none" stroke="#1E3A8A" strokeWidth="2" />
              <path
                d={accPath}
                fill="none"
                stroke="#16A34A"
                strokeWidth="2"
                strokeDasharray="4 3"
              />
            </>
          )}
          {points.map((p, i) => (
            <g
              key={p.attemptId}
              className="cursor-pointer"
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              onFocus={() => setHoverIdx(i)}
              tabIndex={0}
            >
              <circle cx={xFor(i)} cy={yFor(p.scorePercent)} r="4" fill="#1E3A8A" />
              <circle cx={xFor(i)} cy={yFor(p.accuracy)} r="3.5" fill="#16A34A" />
            </g>
          ))}
        </svg>
      </div>

      {hovered ? (
        <p className="font-mono text-[11px] text-slate-600 tabular-nums">
          {hovered.paperTitle} · Score {hovered.score}/{hovered.maxMarks} ({hovered.scorePercent}%)
          · Accuracy {hovered.accuracy.toFixed(1)}% · Time{' '}
          {formatDurationShort(hovered.activeTimeSeconds)}
        </p>
      ) : (
        <p className="text-[11px] text-slate-400">
          Hover a point to compare score and accuracy on that paper.
        </p>
      )}
    </div>
  );
};

export const OverallAnalyticsPanel: React.FC<OverallAnalyticsPanelProps> = ({
  attempts,
  title = 'Overall & Subject-wise Analysis',
  subtitle = 'Switch between Overall and individual subjects to inspect chapter-wise and topic-wise performance.',
  showTrendSection = true,
  onPracticeWeak,
}) => {
  const analytics = useMemo(() => computeCrossAttemptAnalytics(attempts), [attempts]);
  const [selectedScope, setSelectedScope] = useState<'All' | string>('All');
  const [dimension, setDimension] = useState<'chapters' | 'topics'>('chapters');
  const [sortBy, setSortBy] = useState<'weakest' | 'strongest' | 'wrong' | 'time'>('weakest');

  const safeScope =
    selectedScope === 'All' || analytics.subjects.includes(selectedScope) ? selectedScope : 'All';

  const hasMultipleSubjects = analytics.subjects.length >= 2;
  const hasAnySubjects = analytics.subjects.length > 0;

  const activeSubjectSummary = useMemo(
    () =>
      safeScope === 'All'
        ? null
        : analytics.subjectRows.find((s) => s.subject === safeScope) ?? null,
    [analytics.subjectRows, safeScope]
  );

  const visibleChapters = useMemo(() => {
    const filtered = filterRowsBySubject(analytics.chapterRows, safeScope);
    return [...filtered].sort((a, b) => {
      if (sortBy === 'strongest') return b.accuracy - a.accuracy || b.scorePercent - a.scorePercent;
      if (sortBy === 'wrong') return b.wrong - a.wrong || a.accuracy - b.accuracy;
      if (sortBy === 'time') return b.activeTimeSeconds - a.activeTimeSeconds;
      return a.accuracy - b.accuracy || b.wrong - a.wrong;
    });
  }, [analytics.chapterRows, safeScope, sortBy]);

  const visibleTopics = useMemo(() => {
    const filtered = filterRowsBySubject(analytics.topicRows, safeScope);
    return [...filtered].sort((a, b) => {
      if (sortBy === 'strongest') return b.accuracy - a.accuracy || b.scorePercent - a.scorePercent;
      if (sortBy === 'wrong') return b.wrong - a.wrong || a.accuracy - b.accuracy;
      if (sortBy === 'time') return b.activeTimeSeconds - a.activeTimeSeconds;
      return a.accuracy - b.accuracy || b.wrong - a.wrong;
    });
  }, [analytics.topicRows, safeScope, sortBy]);

  const hasChapters = analytics.chapterRows.length > 0;
  const hasTopics = analytics.topicRows.length > 0;
  const resolvedDimension =
    dimension === 'topics' && hasTopics
      ? 'topics'
      : hasChapters
        ? 'chapters'
        : hasTopics
          ? 'topics'
          : null;

  if (attempts.length === 0) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <BarChart3 className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
        <h2 className="mt-3 text-base font-bold text-slate-900">No analytics yet</h2>
        <p className="mt-1 text-sm text-slate-500">
          Complete your first attempt to unlock overall, subject-wise, chapter-wise, and topic-wise
          insights.
        </p>
      </section>
    );
  }

  const EASE_OUT = [0.16, 1, 0.3, 1] as const;

  return (
    <MotionConfig reducedMotion="user">
    <div className="space-y-5 ui-fade-in">
      <section className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow duration-200 hover:shadow-md sm:p-6 space-y-5">
        {/* Header + Scope Switcher */}
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
          </div>

          {hasMultipleSubjects && (
            <div
              className="flex items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1"
              role="tablist"
              aria-label="Analysis scope"
            >
              <button
                type="button"
                role="tab"
                aria-selected={safeScope === 'All'}
                onClick={() => setSelectedScope('All')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  safeScope === 'All'
                    ? 'bg-white text-[#1E3A8A] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Overall
              </button>
              {analytics.subjects.map((subj) => (
                <button
                  key={subj}
                  type="button"
                  role="tab"
                  aria-selected={safeScope === subj}
                  onClick={() => setSelectedScope(subj)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    safeScope === subj
                      ? 'bg-white text-[#1E3A8A] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {subj}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Summary KPI Strip */}
        {safeScope === 'All' ? (
          <motion.div
            key="scope-all"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: EASE_OUT }}
            className="grid grid-cols-2 gap-4 sm:grid-cols-4"
          >
            <div>
              <p className="text-xs text-slate-500">Avg Score %</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#1E3A8A] tabular-nums">
                {analytics.avgScorePercent.toFixed(1)}%
              </p>
              <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                Best {analytics.bestScorePercent.toFixed(1)}%
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Avg Accuracy</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#16A34A] tabular-nums">
                {analytics.avgAccuracy.toFixed(1)}%
              </p>
              <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                {analytics.totalQuestionsPracticed} Qs practiced
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Avg Time (Right / Wrong)</p>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-1 font-mono text-base font-bold text-slate-900 tabular-nums sm:text-lg">
                <span className="whitespace-nowrap text-[#16A34A]">
                  {analytics.avgCorrectTimeSec !== null
                    ? formatDurationShort(analytics.avgCorrectTimeSec)
                    : '—'}
                </span>
                <span className="text-slate-400 font-normal">/</span>
                <span className="whitespace-nowrap text-[#DC2626]">
                  {analytics.avgWrongTimeSec !== null
                    ? formatDurationShort(analytics.avgWrongTimeSec)
                    : '—'}
                </span>
              </p>
              <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                R→W {analytics.totalRightToWrong} · W→R {analytics.totalWrongToRight}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Weakest Chapter</p>
              {analytics.weakestChapter ? (
                <>
                  <p className="mt-1 truncate text-sm font-bold text-[#DC2626]">
                    {analytics.weakestChapter.chapter}
                  </p>
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {analytics.weakestChapter.subject} · {analytics.weakestChapter.accuracy.toFixed(1)}%
                  </p>
                </>
              ) : analytics.chapterRows.some((c) => c.correct + c.wrong + c.partial > 0) ? (
                <>
                  <p className="mt-1 truncate text-sm font-bold text-[#16A34A]">
                    No weak chapters
                  </p>
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                    100% on attempted Qs
                  </p>
                </>
              ) : (
                <p className="mt-1 truncate text-sm font-bold text-slate-400">—</p>
              )}
            </div>
          </motion.div>
        ) : (
          activeSubjectSummary && (
            <motion.div
              key={`scope-${activeSubjectSummary.subject}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: EASE_OUT }}
              className="grid grid-cols-2 gap-4 sm:grid-cols-4"
            >
              <div>
                <p className="text-xs text-slate-500">{activeSubjectSummary.subject} Score</p>
                <p className="mt-1 font-mono text-2xl font-bold text-[#1E3A8A] tabular-nums">
                  {activeSubjectSummary.scorePercent.toFixed(1)}%
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {activeSubjectSummary.score} / {activeSubjectSummary.maxMarks}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Accuracy</p>
                <p
                  className={`mt-1 font-mono text-2xl font-bold tabular-nums ${bandColorClass(
                    activeSubjectSummary.band
                  )}`}
                >
                  {activeSubjectSummary.accuracy.toFixed(1)}%
                </p>
                <p className="text-[11px] text-slate-500">
                  {masteryBandLabel(activeSubjectSummary.band)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Question Split</p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                  <span className="text-[#16A34A]">{activeSubjectSummary.correct}C</span> ·{' '}
                  <span className="text-[#DC2626]">{activeSubjectSummary.wrong}W</span> ·{' '}
                  <span className="text-slate-500">{activeSubjectSummary.unattempted}U</span>
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {activeSubjectSummary.totalQuestions} questions total
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Avg Time / Q</p>
                <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {formatDurationShort(activeSubjectSummary.avgTimePerQuestionSec)}
                </p>
                {onPracticeWeak && (
                  <button
                    type="button"
                    onClick={() => onPracticeWeak(activeSubjectSummary.subject)}
                    className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E3A8A] hover:underline"
                  >
                    Practice mistakes
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>
            </motion.div>
          )
        )}

        {/* Overall Subject Comparison Bars */}
        {safeScope === 'All' && hasAnySubjects && (
          <div className="space-y-2.5 border-t border-slate-100 pt-4">
            <h3 className="text-xs font-bold text-slate-700">Subject Comparison</h3>
            <div className="space-y-1">
              {analytics.subjectRows.map((subj, idx) => (
                <motion.div
                  key={subj.subject}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    duration: 0.3,
                    delay: Math.min(idx * 0.05, 0.3),
                    ease: EASE_OUT,
                  }}
                  className="group flex flex-col gap-2 rounded-xl px-2.5 py-2.5 transition-all duration-150 hover:bg-blue-50/55 hover:shadow-2xs sm:flex-row sm:items-center sm:gap-4"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedScope(subj.subject)}
                    className="w-36 shrink-0 text-left text-sm font-semibold text-slate-900 transition-colors group-hover:text-[#1E3A8A] truncate"
                  >
                    {subj.subject}
                  </button>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100 transition-transform duration-150 group-hover:scale-y-125">
                    <motion.div
                      className={`h-full rounded-full ${bandBarColor(subj.band)}`}
                      style={{
                        width: `${Math.max(2, Math.min(100, subj.accuracy))}%`,
                        transformOrigin: 'left center',
                      }}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{
                        duration: 0.55,
                        delay: 0.08 + Math.min(idx * 0.06, 0.35),
                        ease: EASE_OUT,
                      }}
                    />
                  </div>
                  <div className="flex shrink-0 items-center gap-3 font-mono text-xs tabular-nums text-slate-600">
                    <span className={`font-bold transition-transform duration-150 group-hover:scale-105 ${bandColorClass(subj.band)}`}>
                      {subj.accuracy.toFixed(1)}% acc
                    </span>
                    <span>
                      {subj.score}/{subj.maxMarks}
                    </span>
                    <span className="hidden sm:inline text-slate-500">
                      {formatDurationShort(subj.avgTimePerQuestionSec)}/Q
                    </span>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        )}

        {/* Subject-wise Trend Chart */}
        {showTrendSection && activeSubjectSummary && activeSubjectSummary.trend.length > 0 && (
          <div className="border-t border-slate-100 pt-4">
            <SubjectMiniTrendChart
              subject={activeSubjectSummary.subject}
              points={activeSubjectSummary.trend}
            />
          </div>
        )}
      </section>

      {/* Chapter-wise & Topic-wise Analysis Table */}
      {resolvedDimension && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
              {hasChapters && (
                <button
                  type="button"
                  onClick={() => setDimension('chapters')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    resolvedDimension === 'chapters'
                      ? 'bg-white text-[#1E3A8A] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Chapter-wise ({visibleChapters.length})
                </button>
              )}
              {hasTopics && (
                <button
                  type="button"
                  onClick={() => setDimension('topics')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    resolvedDimension === 'topics'
                      ? 'bg-white text-[#1E3A8A] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Topic-wise ({visibleTopics.length})
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="analytics-sort" className="font-medium text-slate-500">
                Sort:
              </label>
              <select
                id="analytics-sort"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as 'weakest' | 'strongest' | 'wrong' | 'time')
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
              >
                <option value="weakest">Weakest Accuracy First</option>
                <option value="strongest">Strongest Accuracy First</option>
                <option value="wrong">Most Wrong First</option>
                <option value="time">Most Time Spent First</option>
              </select>
            </div>
          </div>

          <div className="mt-4 w-full max-w-full overflow-x-auto -mx-1 px-1">
            {resolvedDimension === 'chapters' ? (
              <table className="w-full min-w-[600px] border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <th className="px-3 py-2.5">Chapter</th>
                    {safeScope === 'All' && hasMultipleSubjects && (
                      <th className="px-3 py-2.5">Subject</th>
                    )}
                    <th className="px-3 py-2.5 text-right">Score</th>
                    <th className="px-3 py-2.5 text-right text-[#16A34A]">C</th>
                    <th className="px-3 py-2.5 text-right text-[#DC2626]">W</th>
                    <th className="px-3 py-2.5 text-right text-slate-500">U</th>
                    <th className="px-3 py-2.5 text-right">Accuracy</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Avg Time</th>
                    {onPracticeWeak && <th className="px-3 py-2.5 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums text-slate-800">
                  {visibleChapters.map((c) => (
                    <tr key={`${c.subject}::${c.chapter}`} className="hover:bg-slate-50/60">
                      <td className="px-3 py-2.5 font-sans font-semibold text-slate-900">
                        {c.chapter}
                      </td>
                      {safeScope === 'All' && hasMultipleSubjects && (
                        <td className="px-3 py-2.5 font-sans text-slate-600">{c.subject}</td>
                      )}
                      <td className="px-3 py-2.5 text-right font-semibold text-[#1E3A8A]">
                        {c.score}/{c.maxMarks}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#16A34A]">{c.correct}</td>
                      <td className="px-3 py-2.5 text-right text-[#DC2626]">{c.wrong}</td>
                      <td className="px-3 py-2.5 text-right text-slate-500">{c.unattempted}</td>
                      <td className={`px-3 py-2.5 text-right font-bold ${bandColorClass(c.band)}`}>
                        {c.accuracy.toFixed(1)}%
                      </td>
                      <td className={`px-3 py-2.5 font-sans text-xs font-semibold ${bandColorClass(c.band)}`}>
                        {masteryBandLabel(c.band)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-600">
                        {formatDurationShort(c.avgTimePerQuestionSec)}
                      </td>
                      {onPracticeWeak && (
                        <td className="px-3 py-2.5 text-right font-sans">
                          {c.wrong + c.unattempted > 0 ? (
                            <button
                              type="button"
                              onClick={() => onPracticeWeak(c.subject, c.chapter)}
                              className="text-xs font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap"
                            >
                              Revise
                            </button>
                          ) : (
                            <span className="text-xs text-slate-300">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full min-w-[600px] border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <th className="px-3 py-2.5">Topic</th>
                    <th className="px-3 py-2.5">Chapter</th>
                    {safeScope === 'All' && hasMultipleSubjects && (
                      <th className="px-3 py-2.5">Subject</th>
                    )}
                    <th className="px-3 py-2.5 text-right text-[#16A34A]">C</th>
                    <th className="px-3 py-2.5 text-right text-[#DC2626]">W</th>
                    <th className="px-3 py-2.5 text-right text-slate-500">U</th>
                    <th className="px-3 py-2.5 text-right">Accuracy</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Avg Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums text-slate-800">
                  {visibleTopics.map((t) => (
                    <tr
                      key={`${t.subject}::${t.chapter}::${t.topic}`}
                      className="hover:bg-slate-50/60"
                    >
                      <td className="px-3 py-2.5 font-sans font-semibold text-slate-900">
                        {t.topic}
                      </td>
                      <td className="px-3 py-2.5 font-sans text-slate-600">
                        {t.chapter || '—'}
                      </td>
                      {safeScope === 'All' && hasMultipleSubjects && (
                        <td className="px-3 py-2.5 font-sans text-slate-600">{t.subject}</td>
                      )}
                      <td className="px-3 py-2.5 text-right text-[#16A34A]">{t.correct}</td>
                      <td className="px-3 py-2.5 text-right text-[#DC2626]">{t.wrong}</td>
                      <td className="px-3 py-2.5 text-right text-slate-500">{t.unattempted}</td>
                      <td className={`px-3 py-2.5 text-right font-bold ${bandColorClass(t.band)}`}>
                        {t.accuracy.toFixed(1)}%
                      </td>
                      <td className={`px-3 py-2.5 font-sans text-xs font-semibold ${bandColorClass(t.band)}`}>
                        {masteryBandLabel(t.band)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-600">
                        {formatDurationShort(t.avgTimePerQuestionSec)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}
    </div>
    </MotionConfig>
  );
};
