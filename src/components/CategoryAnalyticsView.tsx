import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  Clock,
  Eye,
  Gauge,
  Layers,
  ShieldAlert,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  AttemptCategory,
  ExamAttempt,
  MistakeMeta,
  OfflineTestAnalysis,
} from '../types/exam';
import type { AnalysisTimeWindow } from '../utils/analytics';
import {
  type FullTestCategoryFilter,
  type PcmSubject,
  type UnifiedFullTestRecord,
  computeCategoryAnalytics,
} from '../utils/categoryAnalytics';
import { formatDurationShort } from '../utils/scoring';
import { OverallTrendChart } from './OverallTrendChart';

interface CategoryAnalyticsViewProps {
  attempts: ExamAttempt[];
  offlineAnalyses: OfflineTestAnalysis[];
  mistakeMeta: MistakeMeta[];
  targetScore?: number;
  timeWindow: AnalysisTimeWindow;
  onTimeWindowChange: (window: AnalysisTimeWindow) => void;
  onSwitchToOverall: () => void;
  onSwitchToChapters: () => void;
  onSwitchToSubject: () => void;
  onSwitchToSyllabus: () => void;
  onReviewAttempt: (attempt: ExamAttempt) => void;
  onReviewOffline: (offline: OfflineTestAnalysis) => void;
}

const CATEGORY_TABS: Array<{ key: FullTestCategoryFilter; label: string }> = [
  { key: 'all', label: 'All Full Tests' },
  { key: 'gtm_official', label: 'GTMs (Official)' },
  { key: 'gtm_igtm', label: 'IGTMs' },
  { key: 'pyq', label: 'PYQs' },
];

const WINDOW_OPTIONS: Array<{ key: AnalysisTimeWindow; label: string }> = [
  { key: 'all', label: 'All Time' },
  { key: 'last_30_days', label: '30 Days' },
  { key: 'last_5', label: 'Last 5' },
];

const SUBJECT_BAR_COLORS: Record<PcmSubject, string> = {
  Physics: '#2563EB',
  Chemistry: '#10B981',
  Mathematics: '#F59E0B',
};

const CATEGORY_BADGE_META: Record<AttemptCategory, { label: string; cls: string }> = {
  gtm_official: { label: 'GTM', cls: 'bg-[#DBEAFE] text-[#1E3A8A]' },
  gtm_igtm: { label: 'IGTM', cls: 'bg-[#EDE9FE] text-[#5B21B6]' },
  pyq: { label: 'PYQ', cls: 'bg-[#FEF3C7] text-[#92400E]' },
  misc: { label: 'Misc', cls: 'bg-[#F1F5F9] text-[#475569]' },
};

type SortField = 'date' | 'score' | 'accuracy' | 'physics' | 'chemistry' | 'mathematics';

function formatShortDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  return new Date(ms).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  });
}

function formatSecOrDash(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '—';
  return formatDurationShort(sec);
}

export const CategoryAnalyticsView: React.FC<CategoryAnalyticsViewProps> = ({
  attempts,
  offlineAnalyses,
  mistakeMeta,
  targetScore,
  timeWindow,
  onTimeWindowChange,
  onSwitchToOverall,
  onSwitchToChapters,
  onSwitchToSubject,
  onSwitchToSyllabus,
  onReviewAttempt,
  onReviewOffline,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<FullTestCategoryFilter>('all');
  const [sortField, setSortField] = useState<SortField>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const data = useMemo(
    () => computeCategoryAnalytics(attempts, offlineAnalyses, mistakeMeta, selectedCategory),
    [attempts, offlineAnalyses, mistakeMeta, selectedCategory]
  );

  const sortedRecords = useMemo(() => {
    const list = [...data.records];
    const dir = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      switch (sortField) {
        case 'score':
          return (a.score - b.score) * dir;
        case 'accuracy':
          return (a.accuracy - b.accuracy) * dir;
        case 'physics':
          return ((a.subjects.Physics?.score ?? -999) - (b.subjects.Physics?.score ?? -999)) * dir;
        case 'chemistry':
          return ((a.subjects.Chemistry?.score ?? -999) - (b.subjects.Chemistry?.score ?? -999)) * dir;
        case 'mathematics':
          return (
            ((a.subjects.Mathematics?.score ?? -999) - (b.subjects.Mathematics?.score ?? -999)) *
            dir
          );
        case 'date':
        default:
          return (a.dateMs - b.dateMs) * dir;
      }
    });
    return list;
  }, [data.records, sortField, sortDir]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3 w-3 opacity-45" aria-hidden="true" />;
    }
    return sortDir === 'desc' ? (
      <ArrowDown className="h-3 w-3 text-[#2563EB]" aria-hidden="true" />
    ) : (
      <ArrowUp className="h-3 w-3 text-[#2563EB]" aria-hidden="true" />
    );
  };

  const handleReviewRow = (rec: UnifiedFullTestRecord) => {
    if (rec.kind === 'cbt' && rec.rawAttempt) {
      onReviewAttempt(rec.rawAttempt);
    } else if (rec.kind === 'offline' && rec.rawOffline) {
      onReviewOffline(rec.rawOffline);
    }
  };

  const { kpis, telemetry } = data;
  const maxReasonMarks = Math.max(1, ...data.mistakeReasons.map((r) => r.marksLost));
  const hasAnyReason = data.mistakeReasons.some((r) => r.count > 0 || r.marksLost > 0);
  const hasAnySectionSplit = data.subjects.some((s) => s.hasSectionSplit);
  const hasAnyBenchmark = kpis.benchmarkTestCount > 0;

  return (
    <div className="space-y-5 ui-fade-in">
      {/* Top Navigation & Sub-View Switcher */}
      <section className="app-card rounded-3xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-2.5">
            <button
              type="button"
              onClick={onSwitchToOverall}
              className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#DCE5F2] bg-white text-[#475569] transition-colors hover:bg-[#EFF6FF] hover:text-[#1E3A8A]"
              aria-label="Back to Overall"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div>
              <h2 className="font-display text-lg font-bold text-[#0F172A] sm:text-xl">
                GTMs, IGTMs &amp; PYQs Analysis
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Deep comparison across 300-mark full-length tests (CBT &amp; Offline)
              </p>
            </div>
          </div>

          <div
            className="inline-flex w-fit max-w-full flex-wrap items-center rounded-2xl bg-[#EEF2F8] p-1"
            role="tablist"
            aria-label="Analysis navigation"
          >
            <button
              type="button"
              role="tab"
              aria-selected={false}
              onClick={onSwitchToOverall}
              className="min-h-[34px] rounded-full px-3 text-xs font-semibold text-[#475569] transition-colors hover:text-[#0F172A] whitespace-nowrap"
            >
              Overall
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={true}
              className="min-h-[34px] rounded-full bg-[#2563EB] px-3 text-xs font-semibold text-white shadow-xs whitespace-nowrap"
            >
              GTMs / PYQs
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={false}
              onClick={onSwitchToChapters}
              className="min-h-[34px] rounded-full px-3 text-xs font-semibold text-[#475569] transition-colors hover:text-[#0F172A] whitespace-nowrap"
            >
              Chapters
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={false}
              onClick={onSwitchToSubject}
              className="min-h-[34px] rounded-full px-3 text-xs font-semibold text-[#475569] transition-colors hover:text-[#0F172A] whitespace-nowrap"
            >
              Subject-wise
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={false}
              onClick={onSwitchToSyllabus}
              className="min-h-[34px] rounded-full px-3 text-xs font-semibold text-[#475569] transition-colors hover:text-[#0F172A] whitespace-nowrap"
            >
              Syllabus
            </button>
          </div>
        </div>

        {/* Category Switcher + Time Window */}
        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div
            className="inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-2xl border border-[#DCE5F2] bg-[#F8FAFC] p-1"
            role="tablist"
            aria-label="Filter full-test category"
          >
            {CATEGORY_TABS.map((tab) => {
              const active = selectedCategory === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedCategory(tab.key)}
                  className={`min-h-[32px] rounded-full px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#1E3A8A] text-white shadow-xs'
                      : 'text-[#475569] hover:bg-white hover:text-[#0F172A]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div
            className="inline-flex w-fit items-center gap-1 rounded-full bg-[#EEF2F8] p-1"
            role="group"
            aria-label="Time window"
          >
            {WINDOW_OPTIONS.map((opt) => {
              const active = timeWindow === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onTimeWindowChange(opt.key)}
                  className={`min-h-[28px] rounded-full px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white text-[#1E3A8A] shadow-xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {kpis.testCount === 0 ? (
        <section className="app-card rounded-3xl p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
            <Layers className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-3 font-display text-base font-bold text-[#0F172A]">
            No full-length tests in this category yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#64748B]">
            Take a 300-mark CBT mock or import an Offline Analysis JSON matching this category
            ({CATEGORY_TABS.find((t) => t.key === selectedCategory)?.label}) to unlock deep stats.
          </p>
        </section>
      ) : (
        <>
          {/* 1. Core Score & Trend KPIs (Zero Percentile) */}
          <section aria-label="Core score and trend metrics" className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="app-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
                <span>Tests Analyzed</span>
                <Layers className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 font-display text-2xl font-bold text-[#0F172A] tabular-nums">
                {kpis.testCount}
              </p>
              <p className="mt-0.5 text-[11px] text-[#64748B] tabular-nums">
                {kpis.cbtCount} CBT · {kpis.offlineCount} Offline
              </p>
            </div>

            <div className="app-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
                <span>Avg Score</span>
                <Target className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 font-display text-2xl font-bold text-[#2563EB] tabular-nums">
                {kpis.avgScore !== null ? kpis.avgScore : '—'}
                <span className="text-xs font-semibold text-[#64748B]">/300</span>
              </p>
              <p className="mt-0.5 text-[11px] text-[#64748B] tabular-nums">
                Best: <span className="font-semibold text-[#0F172A]">{kpis.bestScore ?? '—'}</span>
              </p>
            </div>

            <div className="app-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
                <span>Latest Score</span>
                {kpis.scoreDeltaVsPrev !== null && kpis.scoreDeltaVsPrev < 0 ? (
                  <TrendingDown className="h-3.5 w-3.5 text-[#DC2626]" aria-hidden="true" />
                ) : (
                  <TrendingUp className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
                )}
              </div>
              <p className="mt-1.5 font-display text-2xl font-bold text-[#0F172A] tabular-nums">
                {kpis.latestScore !== null ? kpis.latestScore : '—'}
                <span className="text-xs font-semibold text-[#64748B]">/300</span>
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums">
                {kpis.scoreDeltaVsPrev === null ? (
                  <span className="text-[#64748B]">Need 2+ tests for delta</span>
                ) : (
                  <span
                    className={`font-semibold ${
                      kpis.scoreDeltaVsPrev > 0
                        ? 'text-[#059669]'
                        : kpis.scoreDeltaVsPrev < 0
                          ? 'text-[#DC2626]'
                          : 'text-[#64748B]'
                    }`}
                  >
                    {kpis.scoreDeltaVsPrev > 0 ? '+' : ''}
                    {kpis.scoreDeltaVsPrev} vs prev test
                  </span>
                )}
              </p>
            </div>

            <div className="app-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
                <span>Avg Accuracy</span>
                <Gauge className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 font-display text-2xl font-bold text-[#059669] tabular-nums">
                {kpis.avgAccuracy !== null ? `${kpis.avgAccuracy.toFixed(1)}%` : '—'}
              </p>
              <p className="mt-0.5 text-[11px] text-[#64748B] tabular-nums">
                Best:{' '}
                <span className="font-semibold text-[#0F172A]">
                  {kpis.bestAccuracy !== null ? `${kpis.bestAccuracy.toFixed(1)}%` : '—'}
                </span>
              </p>
            </div>

            <div className="app-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
                <span>Avg Attempt Rate</span>
                <Activity className="h-3.5 w-3.5 text-[#6366F1]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 font-display text-2xl font-bold text-[#0F172A] tabular-nums">
                {kpis.avgAttemptRatePct !== null ? `${kpis.avgAttemptRatePct.toFixed(1)}%` : '—'}
              </p>
              <p className="mt-0.5 text-[11px] text-[#64748B] tabular-nums">
                {kpis.avgAttemptRatePct !== null
                  ? `~${Math.round((kpis.avgAttemptRatePct / 100) * 75)}/75 Qs`
                  : '—'}
              </p>
            </div>

            <div className="app-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
                <span>Avg Negative Cost</span>
                <ShieldAlert className="h-3.5 w-3.5 text-[#DC2626]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 font-display text-2xl font-bold text-[#DC2626] tabular-nums">
                {kpis.avgNegCost !== null ? `−${kpis.avgNegCost}` : '—'}
                <span className="text-xs font-semibold text-[#64748B]"> m</span>
              </p>
              <p className="mt-0.5 text-[11px] text-[#64748B] tabular-nums">
                Total swing:{' '}
                <span className="font-semibold text-[#991B1B]">
                  {kpis.avgSwingCost !== null ? `${kpis.avgSwingCost}m` : '—'}
                </span>
              </p>
            </div>

            {hasAnyBenchmark && (
              <>
                <div className="app-card rounded-3xl p-4">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
                    <span>Latest Class Rank</span>
                  </div>
                  <p className="mt-1.5 font-display text-2xl font-bold text-[#0F172A] tabular-nums">
                    {kpis.latestClassRank ?? '—'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#64748B] tabular-nums">
                    From {kpis.benchmarkTestCount} offline benchmark
                    {kpis.benchmarkTestCount === 1 ? '' : 's'}
                  </p>
                </div>

                <div className="app-card rounded-3xl p-4">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
                    <span>Gap to Topper</span>
                  </div>
                  <p className="mt-1.5 font-display text-2xl font-bold text-[#D97706] tabular-nums">
                    {kpis.avgGapToTopper !== null ? `${kpis.avgGapToTopper}m` : '—'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#64748B] tabular-nums">
                    Topper:{' '}
                    <span className="font-semibold text-[#0F172A]">
                      {kpis.latestClassTopperScore !== null
                        ? `${kpis.latestClassTopperScore}/300`
                        : '—'}
                    </span>
                  </p>
                </div>
              </>
            )}
          </section>

          {/* 2. Score & Accuracy Trend Chart */}
          <section className="app-card rounded-3xl p-5 sm:p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                  Score &amp; Accuracy Progression
                </h3>
                <p className="text-xs text-[#64748B]">
                  Hover or tap any point to view test title, date, category &amp; CBT/Offline mode
                </p>
              </div>
            </div>
            <OverallTrendChart
              points={data.trendPoints}
              showFilters={false}
              targetScore={targetScore}
            />
          </section>

          {/* 3. Subject-Wise Deep Comparison */}
          <section className="app-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                Subject-Wise Deep Comparison
              </h3>
              <p className="text-xs text-[#64748B]">
                Physics, Chemistry &amp; Mathematics performance across {kpis.testCount} test
                {kpis.testCount === 1 ? '' : 's'}
              </p>
            </div>

            {/* Compact side-by-side bar comparison */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
              {data.subjects.map((row) => {
                const scorePct = row.avgScore !== null ? Math.max(0, Math.min(100, row.avgScore)) : 0;
                const accPct = row.avgAccuracy !== null ? Math.max(0, Math.min(100, row.avgAccuracy)) : 0;
                return (
                  <div
                    key={row.subject}
                    className="rounded-2xl border border-[#EEF2F8] bg-[#F8FAFC] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-bold text-[#0F172A]">
                        {row.subject}
                      </span>
                      <span className="font-mono text-xs font-bold text-[#64748B] tabular-nums">
                        {row.scoreSharePct !== null ? `${row.scoreSharePct}% share` : '—'}
                      </span>
                    </div>
                    <div className="mt-2.5 space-y-2 text-[11px]">
                      <div>
                        <div className="mb-1 flex justify-between text-[#475569] tabular-nums">
                          <span>Avg Score</span>
                          <span className="font-bold text-[#0F172A]">
                            {row.avgScore !== null ? `${row.avgScore}/100` : '—'}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${scorePct}%`,
                              backgroundColor: SUBJECT_BAR_COLORS[row.subject],
                            }}
                          />
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[#475569] tabular-nums">
                          <span>Avg Accuracy</span>
                          <span className="font-bold text-[#059669]">
                            {row.avgAccuracy !== null ? `${row.avgAccuracy.toFixed(1)}%` : '—'}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                          <div
                            className="h-full rounded-full bg-[#10B981] transition-all duration-300"
                            style={{ width: `${accPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="overflow-x-auto -mx-2 px-2">
              <table className="w-full min-w-[580px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    <th className="py-2 pr-3">Subject</th>
                    <th className="py-2 px-2 text-right">Avg / 100</th>
                    <th className="py-2 px-2 text-right">Best / Low</th>
                    <th className="py-2 px-2 text-right">Accuracy</th>
                    <th className="py-2 px-2 text-right">Avg C / W / U</th>
                    <th className="py-2 px-2 text-right">Neg Loss</th>
                    {hasAnySectionSplit && (
                      <th className="py-2 px-2 text-right">Sec-I / Sec-II</th>
                    )}
                    <th className="py-2 pl-2 text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F8] tabular-nums">
                  {data.subjects.map((row) => (
                    <tr key={row.subject} className="text-[#0F172A]">
                      <td className="py-2.5 pr-3 font-semibold">{row.subject}</td>
                      <td className="py-2.5 px-2 text-right font-mono font-bold text-[#2563EB]">
                        {row.avgScore !== null ? row.avgScore : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-[#475569]">
                        {row.bestScore !== null ? row.bestScore : '—'} /{' '}
                        {row.lowestScore !== null ? row.lowestScore : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-semibold text-[#059669]">
                        {row.avgAccuracy !== null ? `${row.avgAccuracy.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-[#475569]">
                        {row.avgCorrect ?? '—'} / {row.avgWrong ?? '—'} / {row.avgUnattempted ?? '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-semibold text-[#DC2626]">
                        {row.avgNegLoss !== null ? `−${row.avgNegLoss}` : '—'}
                      </td>
                      {hasAnySectionSplit && (
                        <td className="py-2.5 px-2 text-right font-mono text-[#475569]">
                          {row.hasSectionSplit
                            ? `${row.sec1ScoreAvg ?? '—'} / ${row.sec2ScoreAvg ?? '—'}`
                            : '—'}
                        </td>
                      )}
                      <td className="py-2.5 pl-2 text-right font-mono font-semibold">
                        {row.scoreSharePct !== null ? `${row.scoreSharePct}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 4. Behavior & Time Telemetry (CBT only) */}
          <section className="app-card rounded-3xl p-5 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                  Behavior &amp; Time Telemetry
                </h3>
                <p className="text-xs text-[#64748B]">
                  Recorded from CBT exams only — offline paper timings are never estimated
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1E3A8A]">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {telemetry.hasTelemetry
                  ? `${telemetry.cbtWithTelemetryCount} CBT test${telemetry.cbtWithTelemetryCount === 1 ? '' : 's'}`
                  : 'Offline'}
              </span>
            </div>

            {!telemetry.hasTelemetry ? (
              <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-6 text-center text-xs text-[#64748B]">
                Offline — time telemetry, option switches, and focus-exit metrics are not recorded
                for offline tests.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <div className="rounded-2xl bg-[#F8FAFC] p-3.5 border border-[#EEF2F8]">
                  <p className="text-[11px] font-semibold text-[#64748B]">Avg Time / Q (Correct)</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#059669] tabular-nums">
                    {formatSecOrDash(telemetry.avgTimeCorrectSec)}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F8FAFC] p-3.5 border border-[#EEF2F8]">
                  <p className="text-[11px] font-semibold text-[#64748B]">Avg Time / Q (Wrong)</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#DC2626] tabular-nums">
                    {formatSecOrDash(telemetry.avgTimeWrongSec)}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F8FAFC] p-3.5 border border-[#EEF2F8]">
                  <p className="text-[11px] font-semibold text-[#64748B]">Avg Time / Q (Skipped)</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#475569] tabular-nums">
                    {formatSecOrDash(telemetry.avgTimeSkippedSec)}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F8FAFC] p-3.5 border border-[#EEF2F8]">
                  <p className="text-[11px] font-semibold text-[#64748B]">Option Switches</p>
                  <p className="mt-1 font-mono text-sm font-bold tabular-nums">
                    <span className="text-[#DC2626]">{telemetry.rightToWrongCount} R→W</span>
                    <span className="mx-1.5 text-[#CBD5E1]">·</span>
                    <span className="text-[#059669]">{telemetry.wrongToRightCount} W→R</span>
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F8FAFC] p-3.5 border border-[#EEF2F8]">
                  <p className="text-[11px] font-semibold text-[#64748B]">Avg Focus Exits</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#0F172A] tabular-nums">
                    {telemetry.avgFocusExits !== null ? telemetry.avgFocusExits : '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F8FAFC] p-3.5 border border-[#EEF2F8]">
                  <p className="text-[11px] font-semibold text-[#64748B]">Total Away Time</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#0F172A] tabular-nums">
                    {formatDurationShort(telemetry.totalAwayTimeSec)}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F8FAFC] p-3.5 border border-[#EEF2F8]">
                  <p className="text-[11px] font-semibold text-[#64748B]">Time Sinks (&gt;180s)</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#D97706] tabular-nums">
                    {telemetry.timeSinkCount} Qs
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F8FAFC] p-3.5 border border-[#EEF2F8]">
                  <p className="text-[11px] font-semibold text-[#64748B]">Wasted Time</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#D97706] tabular-nums">
                    {formatDurationShort(telemetry.wastedTimeSec)}
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* 5. Chapter & Mistake-Tag Intelligence */}
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="app-card rounded-3xl p-5 space-y-4">
              <div>
                <h3 className="font-display text-base font-bold text-[#0F172A]">
                  Chapter Intelligence
                </h3>
                <p className="text-xs text-[#64748B]">
                  Top 5 weakest and strongest chapters in this category
                </p>
              </div>

              <div className="space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wide text-[#DC2626]">
                  Top 5 Weakest Chapters
                </h4>
                {data.weakestChapters.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No chapter-level attempts recorded yet.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {data.weakestChapters.map((ch) => (
                      <li
                        key={`w-${ch.subject}-${ch.chapter}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#FECACA]/70 bg-[#FEF2F2]/60 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#0F172A]">{ch.chapter}</p>
                          <p className="text-[11px] text-[#64748B] tabular-nums">
                            {ch.subject} · {ch.correct}C / {ch.wrong}W / {ch.unattempted}U
                          </p>
                        </div>
                        <span className="shrink-0 font-mono font-bold text-[#DC2626] tabular-nums">
                          {ch.accuracy.toFixed(0)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2 pt-1">
                <h4 className="text-[11px] font-bold uppercase tracking-wide text-[#059669]">
                  Top 5 Strongest Chapters
                </h4>
                {data.strongestChapters.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No correct chapter attempts recorded yet.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {data.strongestChapters.map((ch) => (
                      <li
                        key={`s-${ch.subject}-${ch.chapter}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#A7F3D0]/70 bg-[#ECFDF5]/60 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#0F172A]">{ch.chapter}</p>
                          <p className="text-[11px] text-[#64748B] tabular-nums">
                            {ch.subject} · {ch.correct}C / {ch.wrong}W / {ch.unattempted}U
                          </p>
                        </div>
                        <span className="shrink-0 font-mono font-bold text-[#059669] tabular-nums">
                          {ch.accuracy.toFixed(0)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="app-card rounded-3xl p-5 space-y-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#0F172A]">
                  Mistake Reason Breakdown
                </h3>
                <p className="text-xs text-[#64748B]">
                  All 9 mistake tags and estimated marks lost across this category
                </p>
              </div>
              {!hasAnyReason && (
                <p className="rounded-xl bg-[#F8FAFC] px-3 py-2 text-[11px] text-[#64748B]">
                  Tag questions inside Review or the Mistake Notebook to track marks lost by reason.
                </p>
              )}
              <div className="space-y-2.5">
                {data.mistakeReasons.map((row) => {
                  const barPct =
                    row.marksLost > 0 ? Math.max(4, Math.round((row.marksLost / maxReasonMarks) * 100)) : 0;
                  return (
                    <div key={row.tag} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2 tabular-nums">
                        <span className="font-medium text-[#0F172A]">{row.tag}</span>
                        <span className="font-mono text-[11px] text-[#475569]">
                          {row.count} Q{row.count === 1 ? '' : 's'}
                          {row.marksLost > 0 && (
                            <span className="ml-1.5 font-bold text-[#DC2626]">
                              −{row.marksLost}m
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#EEF2F8]">
                        <div
                          className="h-full rounded-full bg-[#EF4444] transition-all duration-300"
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 6. Test-by-Test Comparison Table */}
          <section className="app-card rounded-3xl p-5 sm:p-6 space-y-3">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                Test-by-Test Comparison ({sortedRecords.length})
              </h3>
              <p className="text-xs text-[#64748B]">
                Click column headers to sort · tap Review to inspect solutions and mistakes
              </p>
            </div>

            <div className="overflow-x-auto -mx-2 px-2">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    <th className="sticky left-0 z-10 bg-[var(--bg-surface)] py-2 pr-2">
                      <button
                        type="button"
                        onClick={() => toggleSort('date')}
                        className="inline-flex items-center gap-1 hover:text-[#0F172A]"
                      >
                        Date {renderSortIcon('date')}
                      </button>
                    </th>
                    <th className="py-2 px-2">Test Title</th>
                    <th className="py-2 px-2">Tag</th>
                    <th className="py-2 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('score')}
                        className="inline-flex items-center gap-1 hover:text-[#0F172A]"
                      >
                        Score {renderSortIcon('score')}
                      </button>
                    </th>
                    <th className="py-2 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('accuracy')}
                        className="inline-flex items-center gap-1 hover:text-[#0F172A]"
                      >
                        Acc % {renderSortIcon('accuracy')}
                      </button>
                    </th>
                    <th className="py-2 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('physics')}
                        className="inline-flex items-center gap-1 hover:text-[#0F172A]"
                      >
                        P {renderSortIcon('physics')}
                      </button>
                    </th>
                    <th className="py-2 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('chemistry')}
                        className="inline-flex items-center gap-1 hover:text-[#0F172A]"
                      >
                        C {renderSortIcon('chemistry')}
                      </button>
                    </th>
                    <th className="py-2 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('mathematics')}
                        className="inline-flex items-center gap-1 hover:text-[#0F172A]"
                      >
                        M {renderSortIcon('mathematics')}
                      </button>
                    </th>
                    {hasAnyBenchmark && <th className="py-2 px-2 text-right">Rank / Topper</th>}
                    <th className="py-2 pl-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F8] tabular-nums">
                  {sortedRecords.map((rec) => {
                    const catMeta = CATEGORY_BADGE_META[rec.category];
                    const canReview =
                      rec.kind === 'cbt' ||
                      Boolean(rec.rawOffline?.questions && rec.rawOffline.questions.length > 0);
                    return (
                      <tr key={rec.id} className="group hover:bg-[#F8FAFC]/80">
                        <td className="sticky left-0 bg-[var(--bg-surface)] py-2.5 pr-2 text-[#64748B] whitespace-nowrap group-hover:bg-[#F8FAFC]">
                          {formatShortDate(rec.dateMs)}
                        </td>
                        <td className="py-2.5 px-2 font-semibold text-[#0F172A] max-w-[220px] truncate">
                          {rec.title}
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${catMeta.cls}`}
                            >
                              {catMeta.label}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                rec.kind === 'cbt'
                                  ? 'bg-[#EFF6FF] text-[#2563EB]'
                                  : 'bg-[#ECFDF5] text-[#059669]'
                              }`}
                            >
                              {rec.kind === 'cbt' ? 'CBT' : 'Offline'}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-bold text-[#2563EB] whitespace-nowrap">
                          {rec.score}/{rec.maxMarks}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold text-[#059669] whitespace-nowrap">
                          {rec.accuracy.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-[#475569]">
                          {rec.subjects.Physics?.score ?? '—'}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-[#475569]">
                          {rec.subjects.Chemistry?.score ?? '—'}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-[#475569]">
                          {rec.subjects.Mathematics?.score ?? '—'}
                        </td>
                        {hasAnyBenchmark && (
                          <td className="py-2.5 px-2 text-right font-mono text-[#475569] whitespace-nowrap">
                            {rec.classRank ?? '—'}
                            {rec.classTopperScore !== null ? ` / ${rec.classTopperScore}` : ''}
                          </td>
                        )}
                        <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                          {canReview ? (
                            <button
                              type="button"
                              onClick={() => handleReviewRow(rec)}
                              className="inline-flex items-center gap-1 rounded-full bg-[#2563EB] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
                            >
                              <Eye className="h-3 w-3" aria-hidden="true" />
                              Review
                            </button>
                          ) : (
                            <span className="text-[11px] text-[#94A3B8]">Summary</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
