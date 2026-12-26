import React, { useMemo, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  Clock,
  Flame,
  Search,
  Sparkles,
  Target,
} from 'lucide-react';
import type { ExamAttempt } from '../types/exam';
import {
  type AnalysisTimeWindow,
  type FocusRecommendationReason,
  type MasteryBand,
  computeCrossAttemptAnalytics,
  computeFocusRecommendations,
  filterRowsBySubject,
  masteryBandLabel,
} from '../utils/analytics';
import { formatDurationShort } from '../utils/scoring';
import { getSubjectTimeSinkThresholdSec } from '../utils/insights';

interface ChapterTopicAnalyticsViewProps {
  attempts: ExamAttempt[];
  timeWindow: AnalysisTimeWindow;
  onTimeWindowChange: (window: AnalysisTimeWindow) => void;
  onSwitchToOverall: () => void;
  onSwitchToSubject: () => void;
  onPracticeWeak: (subject: string, chapter?: string) => void;
}

function bandBarColor(band: MasteryBand): string {
  switch (band) {
    case 'weak':
      return 'bg-[#EF4444]';
    case 'developing':
      return 'bg-[#F59E0B]';
    case 'strong':
      return 'bg-[#10B981]';
    case 'unattempted':
      return 'bg-slate-300';
  }
}

function bandTextColor(band: MasteryBand): string {
  switch (band) {
    case 'weak':
      return 'text-[#DC2626]';
    case 'developing':
      return 'text-[#D97706]';
    case 'strong':
      return 'text-[#059669]';
    case 'unattempted':
      return 'text-slate-500';
  }
}

function reasonPillClass(reason: FocusRecommendationReason): string {
  switch (reason) {
    case 'time_sink':
      return 'bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]';
    case 'concept_gap':
      return 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]';
    case 'fast_errors':
      return 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]';
    case 'declining':
      return 'bg-[#FEFCE8] text-[#A16207] border-[#FDE68A]';
    case 'skipped_often':
      return 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]';
    case 'needs_practice':
      return 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]';
  }
}

export const ChapterTopicAnalyticsView: React.FC<ChapterTopicAnalyticsViewProps> = ({
  attempts,
  timeWindow,
  onTimeWindowChange,
  onSwitchToOverall,
  onSwitchToSubject,
  onPracticeWeak,
}) => {
  const analytics = useMemo(() => computeCrossAttemptAnalytics(attempts), [attempts]);
  const [selectedSubject, setSelectedSubject] = useState<'All' | string>('All');
  const [dimension, setDimension] = useState<'chapters' | 'topics'>('chapters');
  const [bandFilter, setBandFilter] = useState<'all' | MasteryBand>('all');
  const [sortBy, setSortBy] = useState<'weakest' | 'time_total' | 'time_avg' | 'wrong' | 'strongest'>('weakest');
  const [query, setQuery] = useState('');

  const safeSubject =
    selectedSubject === 'All' || analytics.subjects.includes(selectedSubject)
      ? selectedSubject
      : 'All';

  const focusSummary = useMemo(
    () =>
      computeFocusRecommendations(analytics, {
        subject: safeSubject,
        maxChapters: 6,
        maxTopics: 8,
      }),
    [analytics, safeSubject]
  );

  const speedAccuracyQuadrants = useMemo(() => {
    const rows = filterRowsBySubject(analytics.chapterRows, safeSubject).filter(
      (r) => r.correct + r.wrong + r.partial > 0
    );
    const fastRight: typeof rows = [];
    const slowRight: typeof rows = [];
    const fastWrong: typeof rows = [];
    const slowWrong: typeof rows = [];
    for (const r of rows) {
      const limit = getSubjectTimeSinkThresholdSec(r.subject);
      const paceSec = r.avgTimePerAttemptedSec ?? r.avgTimePerQuestionSec;
      const isRight = r.accuracy >= 75;
      const isSlow = paceSec > limit;
      if (isRight && !isSlow) fastRight.push(r);
      else if (isRight && isSlow) slowRight.push(r);
      else if (!isRight && !isSlow) fastWrong.push(r);
      else slowWrong.push(r);
    }
    return {
      total: rows.length,
      fastRight,
      slowRight,
      fastWrong,
      slowWrong,
    };
  }, [analytics.chapterRows, safeSubject]);

  const visibleChapters = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = filterRowsBySubject(analytics.chapterRows, safeSubject).filter((row) => {
      if (bandFilter !== 'all' && row.band !== bandFilter) return false;
      if (q && !row.chapter.toLowerCase().includes(q) && !row.subject.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    return [...base].sort((a, b) => {
      if (sortBy === 'strongest') return b.accuracy - a.accuracy || b.questionsCount - a.questionsCount;
      if (sortBy === 'time_total') return b.activeTimeSeconds - a.activeTimeSeconds || a.accuracy - b.accuracy;
      if (sortBy === 'time_avg') return b.avgTimePerQuestionSec - a.avgTimePerQuestionSec || a.accuracy - b.accuracy;
      if (sortBy === 'wrong') return b.wrong - a.wrong || a.accuracy - b.accuracy;
      const aAtt = a.correct + a.wrong + a.partial;
      const bAtt = b.correct + b.wrong + b.partial;
      if ((aAtt > 0) !== (bAtt > 0)) return aAtt > 0 ? -1 : 1;
      return a.accuracy - b.accuracy || b.wrong - a.wrong || b.activeTimeSeconds - a.activeTimeSeconds;
    });
  }, [analytics.chapterRows, safeSubject, bandFilter, sortBy, query]);

  const visibleTopics = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = filterRowsBySubject(analytics.topicRows, safeSubject).filter((row) => {
      if (bandFilter !== 'all' && row.band !== bandFilter) return false;
      if (
        q &&
        !row.topic.toLowerCase().includes(q) &&
        !row.chapter.toLowerCase().includes(q) &&
        !row.subject.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    return [...base].sort((a, b) => {
      if (sortBy === 'strongest') return b.accuracy - a.accuracy || b.questionsCount - a.questionsCount;
      if (sortBy === 'time_total') return b.activeTimeSeconds - a.activeTimeSeconds || a.accuracy - b.accuracy;
      if (sortBy === 'time_avg') return b.avgTimePerQuestionSec - a.avgTimePerQuestionSec || a.accuracy - b.accuracy;
      if (sortBy === 'wrong') return b.wrong - a.wrong || a.accuracy - b.accuracy;
      const aAtt = a.correct + a.wrong + a.partial;
      const bAtt = b.correct + b.wrong + b.partial;
      if ((aAtt > 0) !== (bAtt > 0)) return aAtt > 0 ? -1 : 1;
      return a.accuracy - b.accuracy || b.wrong - a.wrong || b.activeTimeSeconds - a.activeTimeSeconds;
    });
  }, [analytics.topicRows, safeSubject, bandFilter, sortBy, query]);

  const hasChapters = analytics.chapterRows.length > 0;
  const hasTopics = analytics.topicRows.length > 0;
  const resolvedDim =
    dimension === 'topics' && hasTopics
      ? 'topics'
      : hasChapters
        ? 'chapters'
        : hasTopics
          ? 'topics'
          : 'chapters';

  const weakCount = filterRowsBySubject(analytics.chapterRows, safeSubject).filter(
    (c) => c.band === 'weak'
  ).length;
  const EASE_OUT = [0.16, 1, 0.3, 1] as const;

  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-5 ui-fade-in">
        {/* Sub-header */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onSwitchToOverall}
            aria-label="Back to Overall Analysis"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E6ECF5] bg-white text-[#0F172A] shadow-xs transition-colors hover:bg-[#F8FAFC]"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl">
              Chapters &amp; Focus Topics
            </h1>
            <p className="text-xs text-[#64748B]">
              Aggregated accuracy, time spent, and priority recommendations across all included tests
            </p>
          </div>
        </div>

        {/* Mode Segmented Toggle: Overall | Chapters & Topics | Subject-wise */}
        <div
          className="grid grid-cols-3 rounded-full border border-[#E6ECF5] bg-white p-1 shadow-2xs"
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
          <button
            type="button"
            role="tab"
            aria-selected={true}
            className="min-h-[38px] rounded-full bg-[#2563EB] px-2 text-xs font-semibold text-white shadow-[0_6px_14px_-4px_rgba(37,99,235,0.45)] sm:text-sm whitespace-nowrap"
          >
            Chapters
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={false}
            onClick={onSwitchToSubject}
            className="min-h-[38px] rounded-full px-2 text-xs font-semibold text-[#475569] transition-colors hover:text-[#0F172A] sm:text-sm whitespace-nowrap"
          >
            Subject-wise
          </button>
        </div>

        {/* Time Window Selector + Subject Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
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

          {analytics.subjects.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="tablist" aria-label="Filter by subject">
              {(['All', ...analytics.subjects] as const).map((subj) => {
                const active = safeSubject === subj;
                return (
                  <button
                    key={subj}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedSubject(subj)}
                    className={`min-h-[34px] shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#0F172A] text-white'
                        : 'border border-[#DCE5F2] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    {subj}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {attempts.length === 0 ? (
          <section className="app-card rounded-3xl p-8 text-center">
            <Target className="mx-auto h-7 w-7 text-[#64748B]" aria-hidden="true" />
            <h2 className="mt-3 font-display text-base font-bold text-[#0F172A]">
              No chapter or topic history yet
            </h2>
            <p className="mt-1 text-xs text-[#64748B]">
              Complete a CBT mock test to aggregate accuracy, time spent per chapter, weak areas, and focus topic recommendations.
            </p>
          </section>
        ) : (
          <>
            {/* Top Summary Strip */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="app-card rounded-3xl p-4">
                <p className="text-xs font-medium text-[#64748B]">Chapters Tracked</p>
                <p className="mt-1 font-display text-2xl font-bold text-[#0F172A] tabular-nums">
                  {filterRowsBySubject(analytics.chapterRows, safeSubject).length}
                </p>
                <p className="text-[11px] font-mono text-[#64748B] tabular-nums">
                  {filterRowsBySubject(analytics.topicRows, safeSubject).length} topics
                </p>
              </div>
              <div className="app-card rounded-3xl p-4">
                <p className="text-xs font-medium text-[#64748B]">Weak Chapters</p>
                <p className="mt-1 font-display text-2xl font-bold text-[#DC2626] tabular-nums">
                  {weakCount}
                </p>
                <p className="text-[11px] text-[#64748B]">Below 50% accuracy</p>
              </div>
              <div className="app-card rounded-3xl p-4">
                <p className="text-xs font-medium text-[#64748B]">Time on Weak Areas</p>
                <p className="mt-1 font-display text-2xl font-bold text-[#D97706] tabular-nums">
                  {formatDurationShort(focusSummary.totalTimeOnWeakChaptersSec)}
                </p>
                <p className="text-[11px] text-[#64748B]">Active study time</p>
              </div>
              <div className="app-card rounded-3xl p-4">
                <p className="text-xs font-medium text-[#64748B]">Focus Topics</p>
                <p className="mt-1 font-display text-2xl font-bold text-[#2563EB] tabular-nums">
                  {focusSummary.totalWeakTopics}
                </p>
                <p className="text-[11px] text-[#64748B]">Ranked by priority</p>
              </div>
            </section>

            {/* Speed vs. Accuracy Quadrant (subject-aware time baselines) */}
            {speedAccuracyQuadrants.total >= 2 && (
              <section
                aria-label="Speed vs accuracy quadrant"
                className="app-card rounded-3xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#0F172A]">
                      Speed vs. Accuracy Quadrant
                    </h2>
                    <p className="text-[11px] text-[#64748B]">
                      Uses subject-wise pace targets (Chem 1m 30s · Phy 2m 30s · Math 3m 30s). Tap any chapter to drill its mistakes.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {(
                    [
                      {
                        key: 'fast_right',
                        title: 'Fast & Right',
                        subtitle: 'Your scoring strengths',
                        rows: speedAccuracyQuadrants.fastRight,
                        box: 'border-[#A7F3D0] bg-[#ECFDF5]',
                        head: 'text-[#065F46]',
                        pill: 'bg-white text-[#065F46] border-[#A7F3D0]',
                      },
                      {
                        key: 'slow_right',
                        title: 'Slow & Right',
                        subtitle: 'Accurate — practice shortcuts',
                        rows: speedAccuracyQuadrants.slowRight,
                        box: 'border-[#BFDBFE] bg-[#EFF6FF]',
                        head: 'text-[#1E3A8A]',
                        pill: 'bg-white text-[#1E3A8A] border-[#BFDBFE]',
                      },
                      {
                        key: 'fast_wrong',
                        title: 'Fast & Wrong',
                        subtitle: 'Slow down — silly / rushing errors',
                        rows: speedAccuracyQuadrants.fastWrong,
                        box: 'border-[#FDE68A] bg-[#FFFBEB]',
                        head: 'text-[#92400E]',
                        pill: 'bg-white text-[#92400E] border-[#FDE68A]',
                      },
                      {
                        key: 'slow_wrong',
                        title: 'Slow & Wrong',
                        subtitle: 'Time traps — skip earlier next mock',
                        rows: speedAccuracyQuadrants.slowWrong,
                        box: 'border-[#FECACA] bg-[#FEF2F2]',
                        head: 'text-[#991B1B]',
                        pill: 'bg-white text-[#991B1B] border-[#FECACA]',
                      },
                    ] as const
                  ).map((q) => (
                    <div key={q.key} className={`rounded-2xl border p-3.5 space-y-2 ${q.box}`}>
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className={`text-xs font-bold ${q.head}`}>{q.title}</p>
                          <p className="text-[10px] text-[#64748B]">{q.subtitle}</p>
                        </div>
                        <span className={`font-mono text-xs font-bold tabular-nums ${q.head}`}>
                          {q.rows.length}
                        </span>
                      </div>
                      {q.rows.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {q.rows.slice(0, 6).map((ch) => {
                            const hasMistakes = ch.wrong + ch.unattempted + ch.partial > 0;
                            const paceSec = ch.avgTimePerAttemptedSec ?? ch.avgTimePerQuestionSec;
                            const labelText = `${ch.chapter} · ${Math.round(ch.accuracy)}%`;
                            const titleText = hasMistakes
                              ? `${ch.chapter} (${ch.subject}): ${Math.round(ch.accuracy)}% · ${formatDurationShort(paceSec)}/attempted Q`
                              : `${ch.chapter} (${ch.subject}): ${Math.round(ch.accuracy)}% · ${formatDurationShort(paceSec)}/attempted Q (no mistakes to drill)`;
                            return hasMistakes ? (
                              <button
                                key={`${q.key}-${ch.subject}-${ch.normalizedKey}`}
                                type="button"
                                onClick={() => onPracticeWeak(ch.subject, ch.chapter)}
                                className={`max-w-full truncate rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-opacity hover:opacity-80 ${q.pill}`}
                                title={titleText}
                              >
                                {labelText}
                              </button>
                            ) : (
                              <span
                                key={`${q.key}-${ch.subject}-${ch.normalizedKey}`}
                                className={`max-w-full truncate rounded-full border px-2.5 py-0.5 text-[11px] font-semibold opacity-85 ${q.pill}`}
                                title={titleText}
                              >
                                {labelText}
                              </span>
                            );
                          })}
                          {q.rows.length > 6 && (
                            <span className="self-center text-[10px] font-semibold text-[#64748B]">
                              +{q.rows.length - 6} more
                            </span>
                          )}
                        </div>
                      ) : (
                        <p className="text-[11px] text-[#64748B] italic">None in this window</p>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Recommended Focus Topics & Weak Areas */}
            <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Weak Chapters Priority List */}
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, ease: EASE_OUT }}
                className="app-card rounded-3xl p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FEF2F2] text-[#DC2626]">
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <h2 className="font-display text-base font-bold text-[#0F172A]">
                        Priority Weak Areas
                      </h2>
                      <p className="text-[11px] text-[#64748B]">
                        Ranked by accuracy deficit, mistakes &amp; time spent
                      </p>
                    </div>
                  </div>
                </div>

                {focusSummary.weakChapters.length === 0 ? (
                  <p className="rounded-2xl bg-[#ECFDF5] px-4 py-3 text-xs font-medium text-[#065F46]">
                    No weak chapters detected in this filter! Keep pushing your strong chapters.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {focusSummary.weakChapters.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-2xl border border-[#EEF2F8] bg-[#F8FAFC] p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate font-display text-sm font-bold text-[#0F172A]">
                              {item.chapter}
                            </p>
                            <p className="text-[11px] font-mono text-[#64748B] tabular-nums">
                              {item.subject} · {item.accuracy.toFixed(0)}% acc ·{' '}
                              <span className="whitespace-nowrap">
                                {formatDurationShort(item.activeTimeSeconds)} total
                              </span>{' '}
                              <span className="whitespace-nowrap">
                                ({formatDurationShort(item.avgTimePerQuestionSec)}/Q)
                              </span>
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${reasonPillClass(
                              item.reason
                            )}`}
                          >
                            {item.reasonLabel}
                          </span>
                        </div>
                        <p className="text-xs text-[#475569] leading-relaxed">
                          {item.recommendation}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <span className="font-mono text-[10px] font-bold text-[#64748B] tabular-nums whitespace-nowrap">
                            Priority {item.priorityScore}/100 · {item.wrong}W / {item.unattempted}U
                          </span>
                          <button
                            type="button"
                            onClick={() => onPracticeWeak(item.subject, item.chapter)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
                          >
                            Practice mistakes
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>

              {/* Recommended Focus Topics */}
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: 0.05, ease: EASE_OUT }}
                className="app-card rounded-3xl p-5 space-y-3.5"
              >
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB]">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="font-display text-base font-bold text-[#0F172A]">
                      Recommended Focus Topics
                    </h2>
                    <p className="text-[11px] text-[#64748B]">
                      Highest-impact sub-topics to drill next
                    </p>
                  </div>
                </div>

                {focusSummary.focusTopics.length === 0 ? (
                  <p className="rounded-2xl bg-[#F8FAFC] px-4 py-3 text-xs text-[#64748B]">
                    Topic-level tags from your tests will generate targeted focus recommendations here.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {focusSummary.focusTopics.map((tp, idx) => (
                      <button
                        key={tp.id}
                        type="button"
                        onClick={() => onPracticeWeak(tp.subject, tp.chapter || undefined)}
                        className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-[#EEF2F8] bg-white px-3.5 py-2.5 text-left transition-all hover:border-[#BFDBFE] hover:bg-[#F4F8FF]"
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EFF6FF] font-mono text-[10px] font-bold text-[#2563EB]">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-[#0F172A] group-hover:text-[#1E3A8A]">
                              {tp.topic}
                            </p>
                            <p className="truncate text-[11px] text-[#64748B]">
                              {tp.subject}
                              {tp.chapter ? ` · ${tp.chapter}` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono tabular-nums">
                          <p className={`text-xs font-bold ${bandTextColor(tp.band)}`}>
                            {tp.accuracy.toFixed(0)}%
                          </p>
                          <p className="inline-flex items-center gap-0.5 text-[10px] text-[#64748B]">
                            <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                            {formatDurationShort(tp.activeTimeSeconds)}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </motion.div>
            </section>

            {/* Full Aggregated Chapter & Topic Explorer Table */}
            {(hasChapters || hasTopics) && (
              <section className="app-card rounded-3xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="inline-flex w-fit items-center rounded-full bg-[#EEF2F8] p-1">
                    {hasChapters && (
                      <button
                        type="button"
                        onClick={() => setDimension('chapters')}
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          resolvedDim === 'chapters'
                            ? 'bg-white text-[#2563EB] shadow-2xs'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        Chapters ({visibleChapters.length})
                      </button>
                    )}
                    {hasTopics && (
                      <button
                        type="button"
                        onClick={() => setDimension('topics')}
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          resolvedDim === 'topics'
                            ? 'bg-white text-[#2563EB] shadow-2xs'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        Topics ({visibleTopics.length})
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 sm:w-48 sm:flex-initial">
                      <Search
                        className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={`Search ${resolvedDim}...`}
                        aria-label={`Search ${resolvedDim}`}
                        className="w-full rounded-xl border border-[#DCE5F2] bg-white py-1.5 pl-8 pr-2.5 text-base sm:text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
                      />
                    </div>
                    <select
                      aria-label="Sort chapters or topics"
                      value={sortBy}
                      onChange={(e) =>
                        setSortBy(
                          e.target.value as
                            | 'weakest'
                            | 'time_total'
                            | 'time_avg'
                            | 'wrong'
                            | 'strongest'
                        )
                      }
                      className="rounded-xl border border-[#DCE5F2] bg-white px-2.5 py-1.5 text-base sm:text-xs font-semibold text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                    >
                      <option value="weakest">Weakest Accuracy</option>
                      <option value="time_total">Most Total Time</option>
                      <option value="time_avg">Slowest Avg / Q</option>
                      <option value="wrong">Most Wrong</option>
                      <option value="strongest">Strongest First</option>
                    </select>
                  </div>
                </div>

                {/* Mastery Band Filter Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Filter by mastery level">
                  {(
                    [
                      { id: 'all', label: 'All Levels' },
                      { id: 'weak', label: 'Weak (<50%)' },
                      { id: 'developing', label: 'Improving (50–74%)' },
                      { id: 'strong', label: 'Strong (75%+)' },
                      { id: 'unattempted', label: 'Untested' },
                    ] as const
                  ).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      aria-pressed={bandFilter === b.id}
                      onClick={() => setBandFilter(b.id)}
                      className={`min-h-[30px] shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        bandFilter === b.id
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-[#EEF2F8] text-[#475569] hover:text-[#0F172A]'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>

                <div className="w-full max-w-full overflow-x-auto -mx-1 px-1">
                  {resolvedDim === 'chapters' ? (
                    visibleChapters.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#64748B]">
                        No chapters match your current filters.
                      </p>
                    ) : (() => {
                      const hasPartialCh = visibleChapters.some((c) => c.partial > 0);
                      return (
                      <table className="w-full min-w-[660px] border-collapse text-left text-xs sm:text-sm">
                        <thead>
                          <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] font-semibold text-[#475569]">
                            <th className="px-3 py-2.5">Chapter</th>
                            <th className="px-3 py-2.5">Subject</th>
                            <th className="px-3 py-2.5 text-right">Accuracy</th>
                            <th className="px-3 py-2.5 text-right">Score</th>
                            <th className="px-3 py-2.5 text-right">
                              {hasPartialCh ? 'C / W / P / U' : 'C / W / U'}
                            </th>
                            <th className="px-3 py-2.5 text-right">Total Time</th>
                            <th className="px-3 py-2.5 text-right">Avg / Q</th>
                            <th className="px-3 py-2.5">Status</th>
                            <th className="px-3 py-2.5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EEF2F8] font-mono tabular-nums text-[#0F172A]">
                          {visibleChapters.map((c) => (
                            <tr key={`${c.subject}::${c.normalizedKey}`} className="hover:bg-[#F4F8FF]">
                              <td className="px-3 py-2.5 font-sans font-semibold text-[#0F172A]">
                                <div>{c.chapter}</div>
                                <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-[#EEF2F8]">
                                  <div
                                    className={`h-full rounded-full ${bandBarColor(c.band)}`}
                                    style={{ width: `${Math.max(4, Math.min(100, c.accuracy))}%` }}
                                  />
                                </div>
                              </td>
                              <td className="px-3 py-2.5 font-sans text-[#475569]">{c.subject}</td>
                              <td className={`px-3 py-2.5 text-right font-bold ${bandTextColor(c.band)}`}>
                                {c.accuracy.toFixed(1)}%
                              </td>
                              <td className="px-3 py-2.5 text-right font-semibold text-[#1E3A8A]">
                                {c.score}/{c.maxMarks}
                              </td>
                              <td className="px-3 py-2.5 text-right text-xs">
                                <span className="text-[#059669]">{c.correct}</span>/
                                <span className="text-[#DC2626]">{c.wrong}</span>/
                                {hasPartialCh && (
                                  <>
                                    <span className="text-[#D97706]">{c.partial}</span>/
                                  </>
                                )}
                                <span className="text-[#64748B]">{c.unattempted}</span>
                              </td>
                              <td className="px-3 py-2.5 text-right text-[#334155]">
                                {formatDurationShort(c.activeTimeSeconds)}
                              </td>
                              <td className="px-3 py-2.5 text-right text-[#64748B]">
                                {formatDurationShort(c.avgTimePerQuestionSec)}
                              </td>
                              <td className={`px-3 py-2.5 font-sans text-xs font-semibold ${bandTextColor(c.band)}`}>
                                {masteryBandLabel(c.band)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-sans">
                                {c.wrong + c.unattempted + c.partial > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => onPracticeWeak(c.subject, c.chapter)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-[#EFF6FF] px-2.5 py-1 text-xs font-semibold text-[#2563EB] hover:bg-[#DBEAFE] whitespace-nowrap"
                                  >
                                    <Flame className="h-3 w-3" aria-hidden="true" />
                                    Drill
                                  </button>
                                ) : (
                                  <span className="text-xs text-[#94A3B8]">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      );
                    })()
                  ) : visibleTopics.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#64748B]">
                      No topics match your current filters.
                    </p>
                  ) : (() => {
                    const hasPartialTp = visibleTopics.some((t) => t.partial > 0);
                    return (
                    <table className="w-full min-w-[660px] border-collapse text-left text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] font-semibold text-[#475569]">
                          <th className="px-3 py-2.5">Topic</th>
                          <th className="px-3 py-2.5">Chapter</th>
                          <th className="px-3 py-2.5">Subject</th>
                          <th className="px-3 py-2.5 text-right">Accuracy</th>
                          <th className="px-3 py-2.5 text-right">
                            {hasPartialTp ? 'C / W / P / U' : 'C / W / U'}
                          </th>
                          <th className="px-3 py-2.5 text-right">Total Time</th>
                          <th className="px-3 py-2.5 text-right">Avg / Q</th>
                          <th className="px-3 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF2F8] font-mono tabular-nums text-[#0F172A]">
                        {visibleTopics.map((t) => (
                          <tr
                            key={`${t.subject}::${t.normalizedChapterKey}::${t.topic}`}
                            className="hover:bg-[#F4F8FF]"
                          >
                            <td className="px-3 py-2.5 font-sans font-semibold text-[#0F172A]">
                              {t.topic}
                            </td>
                            <td className="px-3 py-2.5 font-sans text-[#475569]">
                              {t.chapter || '—'}
                            </td>
                            <td className="px-3 py-2.5 font-sans text-[#475569]">{t.subject}</td>
                            <td className={`px-3 py-2.5 text-right font-bold ${bandTextColor(t.band)}`}>
                              {t.accuracy.toFixed(1)}%
                            </td>
                            <td className="px-3 py-2.5 text-right text-xs">
                              <span className="text-[#059669]">{t.correct}</span>/
                              <span className="text-[#DC2626]">{t.wrong}</span>/
                              {hasPartialTp && (
                                <>
                                  <span className="text-[#D97706]">{t.partial}</span>/
                                </>
                              )}
                              <span className="text-[#64748B]">{t.unattempted}</span>
                            </td>
                            <td className="px-3 py-2.5 text-right text-[#334155]">
                              {formatDurationShort(t.activeTimeSeconds)}
                            </td>
                            <td className="px-3 py-2.5 text-right text-[#64748B]">
                              {formatDurationShort(t.avgTimePerQuestionSec)}
                            </td>
                            <td className={`px-3 py-2.5 font-sans text-xs font-semibold ${bandTextColor(t.band)}`}>
                              {masteryBandLabel(t.band)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    );
                  })()}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </MotionConfig>
  );
};
