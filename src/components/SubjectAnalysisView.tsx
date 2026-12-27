import React, { useEffect, useMemo, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Atom,
  BookOpen,
  ChevronLeft,
  Clock,
  Divide,
  FlaskConical,
  ListChecks,
  Tag,
  Target,
  TrendingDown,
} from 'lucide-react';
import type { ExamAttempt, OfflineTestAnalysis } from '../types/exam';
import type { AnalysisTimeWindow } from '../utils/analytics';
import { buildCombinedSubjectBreakdown } from '../utils/offlineAnalysis';
import { computeTimeSinkTraps, getSubjectTimeSinkThresholdSec } from '../utils/insights';
import { formatDurationShort } from '../utils/scoring';

interface SubjectAnalysisViewProps {
  attempts: ExamAttempt[];
  offlineAnalyses: OfflineTestAnalysis[];
  initialSubject?: string | null;
  timeWindow?: AnalysisTimeWindow;
  onTimeWindowChange?: (window: AnalysisTimeWindow) => void;
  onSwitchToOverall: () => void;
  onSwitchToChapters?: () => void;
  onOpenMistakeNotebook: (subject: string) => void;
  onReviewAttempt?: (attempt: ExamAttempt) => void;
}

function getSubjectIcon(subject: string) {
  const lower = subject.toLowerCase();
  if (lower.includes('phys')) return Atom;
  if (lower.includes('chem')) return FlaskConical;
  if (lower.includes('math')) return Divide;
  return BookOpen;
}

function barColor(band: 'strong' | 'moderate' | 'weak'): string {
  if (band === 'strong') return 'bg-[#10B981]';
  if (band === 'moderate') return 'bg-[#F59E0B]';
  return 'bg-[#EF4444]';
}

function textColor(band: 'strong' | 'moderate' | 'weak'): string {
  if (band === 'strong') return 'text-[#059669]';
  if (band === 'moderate') return 'text-[#D97706]';
  return 'text-[#DC2626]';
}

function renderTrendDelta(delta: number | null | undefined) {
  if (delta === null || delta === undefined || Math.abs(delta) < 1) return null;
  const up = delta > 0;
  const rounded = Math.abs(Math.round(delta));
  return (
    <span
      className={`inline-flex items-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums whitespace-nowrap ${
        up ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#FEF2F2] text-[#DC2626]'
      }`}
    >
      {up ? '↑' : '↓'} {rounded}%
    </span>
  );
}

export const SubjectAnalysisView: React.FC<SubjectAnalysisViewProps> = ({
  attempts,
  offlineAnalyses,
  initialSubject = null,
  timeWindow = 'all',
  onTimeWindowChange,
  onSwitchToOverall,
  onSwitchToChapters,
  onOpenMistakeNotebook,
  onReviewAttempt,
}) => {
  const subjectViews = useMemo(
    () => buildCombinedSubjectBreakdown(attempts, offlineAnalyses),
    [attempts, offlineAnalyses]
  );

  const [selectedSubject, setSelectedSubject] = useState<string>(
    initialSubject || (subjectViews[0]?.subject ?? 'Physics')
  );
  const [dimension, setDimension] = useState<'chapters' | 'topics'>('chapters');

  useEffect(() => {
    if (initialSubject) {
      setSelectedSubject(initialSubject);
    }
  }, [initialSubject]);

  const active =
    subjectViews.find((s) => s.subject.toLowerCase() === selectedSubject.toLowerCase()) ??
    subjectViews[0] ??
    null;

  const subjectTraps = useMemo(
    () =>
      active
        ? computeTimeSinkTraps(attempts, { subject: active.subject, subjectAware: true })
        : { thresholdSeconds: 150, trapCount: 0, totalSecondsLost: 0, totalMinutesLost: 0, estimatedRecoverableMarks: 0, items: [] },
    [attempts, active]
  );

  // Donut geometry (green = accuracy, red = wrong share of attempted, track = remaining)
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const accVal = active ? Math.max(0, Math.min(100, active.accuracy)) : 0;
  const greenLen = (accVal / 100) * circumference;
  const wrongPct =
    active && active.attempted > 0
      ? Math.max(0, Math.min(100 - accVal, (active.wrongCount / active.attempted) * 100))
      : 0;
  const wrongLen = (wrongPct / 100) * circumference;

  const hasChapters = Boolean(active && active.chapters.length > 0);
  const hasTopics = Boolean(active && active.topics.length > 0);
  const activeDim =
    dimension === 'topics' && hasTopics
      ? 'topics'
      : hasChapters
        ? 'chapters'
        : hasTopics
          ? 'topics'
          : 'chapters';
  const rows = active
    ? activeDim === 'chapters'
      ? active.chapters
      : active.topics
    : [];

  const EASE_OUT = [0.16, 1, 0.3, 1] as const;

  return (
    <MotionConfig reducedMotion="user">
    <div className="space-y-5 ui-fade-in">
      {/* Sub-header matching Screen 4 */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onSwitchToOverall}
          aria-label="Back to Overall Analysis"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#0F172A] border border-[#E6ECF5] shadow-xs transition-colors hover:bg-[#F8FAFC]"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <h1 className="font-display text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl">
          Subject &amp; Topic Analysis
        </h1>
      </div>

      {/* Overall | Chapters | Subject-wise Segmented Pill Toggle */}
      <div
        className={`grid rounded-full border border-[#E6ECF5] bg-white p-1 shadow-2xs ${
          onSwitchToChapters ? 'grid-cols-3' : 'grid-cols-2'
        }`}
        role="tablist"
        aria-label="Analysis view mode"
      >
        <button
          type="button"
          role="tab"
          aria-selected={false}
          onClick={onSwitchToOverall}
          className="min-h-[38px] rounded-full px-2 text-xs font-semibold text-[#475569] transition-colors hover:text-[#0F172A] sm:text-sm whitespace-nowrap"
        >
          Overall
        </button>
        {onSwitchToChapters && (
          <button
            type="button"
            role="tab"
            aria-selected={false}
            onClick={onSwitchToChapters}
            className="min-h-[38px] rounded-full px-2 text-xs font-semibold text-[#475569] transition-colors hover:text-[#0F172A] sm:text-sm whitespace-nowrap"
          >
            Chapters
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={true}
          className="min-h-[38px] rounded-full bg-[#2563EB] px-2 text-xs font-semibold text-white shadow-[0_6px_14px_-4px_rgba(37,99,235,0.45)] sm:text-sm whitespace-nowrap"
        >
          Subject-wise
        </button>
      </div>

      {/* Synchronized Time-Window Pill Selector */}
      {onTimeWindowChange && (
        <div
          role="tablist"
          aria-label="Analysis time window"
          className="inline-flex w-fit items-center gap-1 rounded-full border border-[#DCE5F2] bg-white p-1 shadow-2xs"
        >
          {(
            [
              { key: 'all', label: 'All Time' },
              { key: 'last_5', label: 'Last 5 Tests' },
              { key: 'last_30_days', label: 'Last 30 Days' },
            ] as const
          ).map((opt) => {
            const isSel = timeWindow === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                role="tab"
                aria-selected={isSel}
                onClick={() => onTimeWindowChange(opt.key)}
                className={`min-h-[32px] rounded-full px-3 text-[11px] font-semibold transition-colors whitespace-nowrap sm:text-xs ${
                  isSel
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

      {!active ? (
        <div className="app-card rounded-3xl p-8 text-center">
          <p className="text-sm font-semibold text-[#0F172A]">No subject breakdown yet</p>
          <p className="mt-1 text-xs text-[#64748B]">
            Take a CBT mock or import an Offline Analysis file to view subject accuracy, chapter mastery, and weak topics.
          </p>
        </div>
      ) : (
        <>
          {/* Subject Filter Pills with Icons */}
          <div
            className="flex items-center gap-2.5 overflow-x-auto pb-1"
            role="tablist"
            aria-label="Select subject"
          >
            {subjectViews.map((sv) => {
              const Icon = getSubjectIcon(sv.subject);
              const isSel = sv.subject === active.subject;
              return (
                <button
                  key={sv.subject}
                  type="button"
                  role="tab"
                  aria-selected={isSel}
                  onClick={() => setSelectedSubject(sv.subject)}
                  className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all duration-200 whitespace-nowrap hover:-translate-y-0.5 hover:shadow-xs sm:min-h-[42px] sm:gap-2 sm:px-4 sm:py-2 sm:text-sm ${
                    isSel
                      ? 'border-[#0F172A] bg-[#0F172A] text-white shadow-sm'
                      : 'border-[#DCE5F2] bg-white text-[#334155] hover:border-[#94A3B8] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                  {sv.subject}
                </button>
              );
            })}
          </div>

          {/* Accuracy Donut Card */}
          <motion.section
            key={`donut-${active.subject}-${timeWindow}`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: EASE_OUT }}
            className="app-card flex flex-col items-center gap-5 rounded-3xl p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#BFDBFE] hover:shadow-[0_12px_28px_-10px_rgba(37,99,235,0.16)] sm:flex-row sm:p-6"
          >
            <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
              <svg viewBox="0 0 110 110" className="h-full w-full -rotate-90" aria-hidden="true">
                <circle
                  cx="55"
                  cy="55"
                  r={radius}
                  fill="none"
                  stroke="#EEF2F8"
                  strokeWidth="12"
                />
                {wrongLen > 0.5 && accVal < 100 && (
                  <motion.circle
                    cx="55"
                    cy="55"
                    r={radius}
                    fill="none"
                    stroke="#F87171"
                    strokeWidth="12"
                    strokeDasharray={`${wrongLen} ${circumference}`}
                    strokeDashoffset={-greenLen}
                    strokeLinecap={wrongLen < 12 ? 'butt' : 'round'}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.45, delay: 0.18, ease: EASE_OUT }}
                  />
                )}
                <motion.circle
                  cx="55"
                  cy="55"
                  r={radius}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="12"
                  strokeLinecap="round"
                  initial={{ strokeDasharray: `0 ${circumference}` }}
                  animate={{ strokeDasharray: `${greenLen} ${circumference}` }}
                  transition={{ duration: 0.65, ease: EASE_OUT }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-display text-2xl font-bold leading-none text-[#0F172A] tabular-nums">
                  {Math.round(active.accuracy)}%
                </span>
                <span className="mt-0.5 text-[11px] font-medium text-[#64748B]">Accuracy</span>
              </div>
            </div>

            <div className="w-full space-y-2.5 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <p className="inline-flex items-center gap-2 text-base font-bold text-[#0F172A] tabular-nums">
                  <Target className="h-5 w-5 text-[#2563EB]" aria-hidden="true" />
                  Score: {active.score}/{active.maxMarks}
                </p>
                {renderTrendDelta(active.accuracyDelta)}
              </div>
              <p className="flex items-center justify-center gap-2 text-base font-bold text-[#0F172A] tabular-nums sm:justify-start">
                <AlertTriangle className="h-5 w-5 text-[#F59E0B]" aria-hidden="true" />
                Missed: {active.missedCount} Qs
              </p>
              <p className="text-sm font-medium text-[#64748B] tabular-nums">
                {active.attempted} / {active.totalQuestions} Questions Attempted
              </p>
            </div>
          </motion.section>

          {/* Subject-Scoped Negative-Marking Leak Card */}
          {active.negativeLeak && (
            <motion.section
              key={`leak-${active.subject}-${timeWindow}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.06, ease: EASE_OUT }}
              className="app-card rounded-3xl p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#FECDD3] hover:shadow-[0_10px_24px_-10px_rgba(225,29,72,0.16)] sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFF1F2] text-[#E11D48]">
                    <TrendingDown className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="font-display text-sm font-bold text-[#0F172A] sm:text-base">
                      Negative-Marking Leak ({active.subject})
                    </h2>
                    <p className="text-[11px] text-[#64748B]">
                      {active.negativeLeak.marksLost > 0
                        ? `-${active.negativeLeak.marksLost} marks from ${active.negativeLeak.wrongNegativeCount} wrong ${active.negativeLeak.wrongNegativeCount === 1 ? 'Q' : 'Qs'}`
                        : 'No negative marks lost in this subject'}
                    </p>
                  </div>
                </div>
                {active.negativeLeak.marksLost > 0 ? (
                  <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                    <span className="rounded-full bg-[#FFF1F2] px-2.5 py-1 font-bold text-[#E11D48]">
                      -{active.negativeLeak.marksLost}
                    </span>
                    <span className="rounded-full bg-[#EFF6FF] px-2.5 py-1 font-bold text-[#2563EB]">
                      Potential: {active.negativeLeak.potentialScore}
                    </span>
                  </div>
                ) : (
                  <span className="rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-bold text-[#059669]">
                    Clean
                  </span>
                )}
              </div>
            </motion.section>
          )}

          {/* Chapter-wise & Topic-wise Breakdown Mastery Bars */}
          <motion.section
            key={`bars-${active.subject}-${activeDim}-${timeWindow}`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.08, ease: EASE_OUT }}
            className="app-card rounded-3xl p-5 transition-all duration-200 hover:border-[#CBD5E1] hover:shadow-[0_10px_28px_-12px_rgba(15,23,42,0.12)] sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="inline-flex items-center gap-2 font-display text-base font-bold text-[#0F172A] sm:text-lg">
                <ListChecks className="h-5 w-5 text-[#2563EB]" aria-hidden="true" />
                Chapter-wise &amp; Topic-wise Breakdown
              </h2>

              {hasChapters && hasTopics && (
                <div className="flex items-center gap-1 rounded-full bg-[#EEF2F8] p-1">
                  <button
                    type="button"
                    onClick={() => setDimension('chapters')}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                      activeDim === 'chapters'
                        ? 'bg-white text-[#2563EB] shadow-2xs'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    Chapters ({active.chapters.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDimension('topics')}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                      activeDim === 'topics'
                        ? 'bg-white text-[#2563EB] shadow-2xs'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    Topics ({active.topics.length})
                  </button>
                </div>
              )}
            </div>

            {rows.length === 0 ? (
              <p className="mt-4 text-xs text-[#64748B]">
                No chapter or topic details recorded for {active.subject} yet.
              </p>
            ) : (
              <div className="mt-4 space-y-2">
                {rows.map((row, idx) => (
                  <motion.div
                    key={`${activeDim}-${row.label}-${row.chapter ?? ''}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.28,
                      delay: Math.min(idx * 0.025, 0.3),
                      ease: EASE_OUT,
                    }}
                    className="group -mx-2.5 space-y-1.5 rounded-xl px-2.5 py-2 transition-all duration-150 hover:bg-[#F4F8FF] hover:shadow-[0_2px_10px_-4px_rgba(37,99,235,0.15)]"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="truncate text-sm font-medium text-[#0F172A] transition-colors group-hover:text-[#1E3A8A]">
                        {row.label}
                        {activeDim === 'topics' && row.chapter ? (
                          <span className="ml-1.5 text-xs text-[#64748B]">({row.chapter})</span>
                        ) : null}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {activeDim === 'chapters' && renderTrendDelta(row.accuracyDelta)}
                        <span
                          className={`font-mono text-sm font-bold tabular-nums transition-transform duration-150 group-hover:scale-105 ${textColor(
                            row.band
                          )}`}
                        >
                          {Math.round(row.accuracy)}%
                        </span>
                      </div>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EEF2F8] transition-transform duration-150 group-hover:scale-y-125">
                      <motion.div
                        className={`h-full rounded-full ${barColor(row.band)}`}
                        style={{
                          width: `${Math.max(4, Math.min(100, row.accuracy))}%`,
                          transformOrigin: 'left center',
                        }}
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{
                          duration: 0.5,
                          delay: 0.06 + Math.min(idx * 0.025, 0.32),
                          ease: EASE_OUT,
                        }}
                      />
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </motion.section>

          {/* Missed Questions & Weak Topics Card */}
          <section className="rounded-3xl border border-[#DCEAFE] bg-[#F2F7FF] p-5 sm:p-6">
            <h2 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
              Missed Questions &amp; Weak Topics
            </h2>

            {active.weakTopics.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {active.weakTopics.map((topic) => (
                  <span
                    key={topic}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-medium text-[#334155] border border-[#E2E8F0]"
                  >
                    <Tag className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                    {topic}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-[#64748B]">
                Review any wrong or skipped {active.subject} questions in your Mistake Notebook.
              </p>
            )}

            <button
              type="button"
              onClick={() => onOpenMistakeNotebook(active.subject)}
              className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-5 py-3 text-sm font-semibold text-white shadow-[0_8px_20px_-6px_rgba(37,99,235,0.5)] transition-colors hover:bg-[#1E3A8A]"
            >
              Re-attempt Missed Questions
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </section>

          {/* Compact Subject-Scoped Time-Sink Traps Card */}
          <section className="app-card rounded-3xl p-5 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FEF2F2] text-[#DC2626]">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-display text-base font-bold text-[#0F172A]">
                    Time-Sink Traps ({active.subject})
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    &gt; {formatDurationShort(getSubjectTimeSinkThresholdSec(active.subject))} spent, still wrong or unattempted
                  </p>
                </div>
              </div>
              {subjectTraps.trapCount > 0 && (
                <span className="rounded-full bg-[#FEF2F2] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#DC2626] tabular-nums">
                  {subjectTraps.trapCount} {subjectTraps.trapCount === 1 ? 'trap' : 'traps'} · +{subjectTraps.estimatedRecoverableMarks} marks
                </span>
              )}
            </div>

            {subjectTraps.trapCount === 0 ? (
              <p className="rounded-2xl bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-medium text-[#065F46]">
                Zero time-sink traps in {active.subject}. Great pacing!
              </p>
            ) : (
              <>
                <p className="text-xs text-[#64748B] font-mono tabular-nums">
                  {subjectTraps.totalMinutesLost} min lost · up to{' '}
                  <strong className="text-[#0F172A]">{subjectTraps.estimatedRecoverableMarks} recoverable marks</strong>
                </p>
                <div className="space-y-2">
                  {subjectTraps.items.slice(0, 4).map((item) => {
                    const matchedAttempt = attempts.find((a) => a.attemptId === item.attemptId);
                    return (
                      <button
                        key={`${item.attemptId}-${item.questionId}`}
                        type="button"
                        onClick={() => {
                          if (matchedAttempt && onReviewAttempt) {
                            onReviewAttempt(matchedAttempt);
                          } else {
                            onOpenMistakeNotebook(active.subject);
                          }
                        }}
                        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#EEF2F8] bg-[#F8FAFC] px-3.5 py-2.5 text-left transition-colors hover:border-[#BFDBFE] hover:bg-[#EFF6FF]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[#0F172A]">
                            Q.{item.qNo} · {item.chapter || item.topic || item.paperTitle}
                          </p>
                          <p className="truncate text-[11px] text-[#64748B]">
                            {item.paperTitle} ·{' '}
                            <span className={item.status === 'wrong' ? 'text-[#DC2626] font-semibold' : 'text-[#475569] font-semibold'}>
                              {item.status === 'wrong' ? 'Wrong' : 'Skipped'}
                            </span>
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-xs font-bold text-[#DC2626] tabular-nums">
                          {formatDurationShort(item.activeTimeSeconds)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
    </MotionConfig>
  );
};
