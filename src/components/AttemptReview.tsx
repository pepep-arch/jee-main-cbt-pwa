import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileDown,
  FileUp,
  ShieldAlert,
} from 'lucide-react';
import type {
  ExamAttempt,
  ImportedAnalysis,
  Question,
  QuestionResultStatus,
  QuestionTelemetry,
  SubjectName,
} from '../types/exam';
import {
  type ResultExportOptions,
  computeTimewiseAnalysis,
  formatDurationShort,
} from '../utils/scoring';
import { ExportResultModal } from './ExportResultModal';
import { MathContent } from './MathContent';

interface AttemptReviewProps {
  attempt: ExamAttempt;
  analyses: ImportedAnalysis[];
  onBackToDashboard: () => void;
  onExportResult: (attempt: ExamAttempt, options?: ResultExportOptions) => void;
  onImportAnalysis: (attemptId: string, file: File) => Promise<void>;
  onOpenBugReport?: (ctx: {
    testId: string;
    paperTitle: string;
    qNo?: number;
    questionId?: string;
  }) => void;
  feedbackMessage?: { type: 'success' | 'warning' | 'error'; text: string } | null;
  onDismissFeedback?: () => void;
}

export const AttemptReview: React.FC<AttemptReviewProps> = ({
  attempt,
  analyses,
  onBackToDashboard,
  onExportResult,
  onImportAnalysis,
  onOpenBugReport,
  feedbackMessage,
  onDismissFeedback,
}) => {
  const analysisInputRef = useRef<HTMLInputElement>(null);

  const [activeView, setActiveView] = useState<'scorecard' | 'analysis'>('scorecard');
  const [focusLogExpanded, setFocusLogExpanded] = useState(attempt.focusExitCount > 0);
  const [subjectFilter, setSubjectFilter] = useState<'All' | SubjectName>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | QuestionResultStatus>('All');
  const [expandedQuestionIds, setExpandedQuestionIds] = useState<Set<string>>(new Set());
  const [lastExpandedQuestion, setLastExpandedQuestion] = useState<{
    qNo: number;
    questionId: string;
  } | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  // Timewise Question Analysis controls
  const [timeSortOrder, setTimeSortOrder] = useState<'longest' | 'qno' | 'fastest'>('longest');
  const [timeSubjectFilter, setTimeSubjectFilter] = useState<'All' | SubjectName>('All');
  const [timeStatusFilter, setTimeStatusFilter] = useState<'All' | QuestionResultStatus>('All');

  const questionLookup = useMemo(() => {
    const map = new Map(attempt.paperSnapshot.questions.map((q) => [q.id, q]));
    return map;
  }, [attempt.paperSnapshot.questions]);

  const timewiseSummary = useMemo(() => computeTimewiseAnalysis(attempt), [attempt]);

  const timewiseRows = useMemo(() => {
    const filtered = attempt.questionTelemetry.filter((row) => {
      if (timeSubjectFilter !== 'All' && row.subject !== timeSubjectFilter) return false;
      if (timeStatusFilter !== 'All' && row.status !== timeStatusFilter) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (timeSortOrder === 'longest') {
        return b.activeTimeSeconds - a.activeTimeSeconds || a.qNo - b.qNo;
      }
      if (timeSortOrder === 'fastest') {
        return a.activeTimeSeconds - b.activeTimeSeconds || a.qNo - b.qNo;
      }
      return a.qNo - b.qNo;
    });
  }, [attempt.questionTelemetry, timeSubjectFilter, timeStatusFilter, timeSortOrder]);

  const filteredTelemetry = useMemo(() => {
    return attempt.questionTelemetry.filter((row) => {
      if (subjectFilter !== 'All' && row.subject !== subjectFilter) return false;
      if (statusFilter !== 'All' && row.status !== statusFilter) return false;
      return true;
    });
  }, [attempt.questionTelemetry, subjectFilter, statusFilter]);

  const toggleQuestion = (qId: string) => {
    setExpandedQuestionIds((prev) => {
      const next = new Set(prev);
      if (next.has(qId)) {
        next.delete(qId);
      } else {
        next.add(qId);
        const fullQ = questionLookup.get(qId);
        if (fullQ) {
          setLastExpandedQuestion({ qNo: fullQ.qNo, questionId: fullQ.id });
        }
      }
      return next;
    });
  };

  const renderExpandedSolutionPanel = (row: QuestionTelemetry, fullQ: Question) => (
    <div className="min-w-0 space-y-4">
      <div className="min-w-0">
        <p className="mb-1.5 text-xs font-semibold text-slate-500">
          Question {fullQ.qNo} · {fullQ.subject} · {fullQ.chapter} ({fullQ.topic})
        </p>
        <MathContent html={fullQ.questionHtml} className="min-w-0 text-sm sm:text-base" />
      </div>

      {fullQ.type === 'MCQ' && fullQ.options.length > 0 && (
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
          {fullQ.options.map((opt) => {
            const isKey = opt.key === fullQ.correctAnswer;
            const isChosen = opt.key === row.selectedAnswer;
            let boxClass = 'border-slate-200 bg-white';
            if (isKey) {
              boxClass = 'border-emerald-400 bg-emerald-50/80';
            } else if (isChosen && !isKey) {
              boxClass = 'border-red-300 bg-red-50/80';
            }
            return (
              <div
                key={opt.key}
                className={`flex min-w-0 items-start gap-2.5 rounded-lg border p-3 text-sm ${boxClass}`}
              >
                <span className="mt-0.5 shrink-0 font-mono text-xs font-bold text-slate-700">
                  ({opt.key})
                </span>
                <MathContent html={opt.html} className="min-w-0 flex-1 text-sm" />
                {isKey && (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#16A34A]" />
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="min-w-0 rounded-lg border border-blue-200 bg-white p-3.5 sm:p-4">
        <p className="mb-1.5 text-xs font-bold text-[#1E3A8A]">
          Step-by-Step Solution (Correct Key: {fullQ.correctAnswer})
        </p>
        <MathContent html={fullQ.solutionHtml} className="min-w-0 text-sm" />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F4F6F8] pb-12">
      <input
        ref={analysisInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Import Analysis JSON"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) {
            await onImportAnalysis(attempt.attemptId, file);
            setActiveView('analysis');
          }
        }}
      />

      {/* Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onBackToDashboard}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Dashboard
            </button>
            <h1 className="truncate text-sm font-bold text-slate-900 sm:text-base">
              {attempt.paperTitle}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenBugReport && (
              <button
                type="button"
                onClick={() =>
                  onOpenBugReport({
                    testId: attempt.testId,
                    paperTitle: attempt.paperTitle,
                    qNo: lastExpandedQuestion?.qNo,
                    questionId: lastExpandedQuestion?.questionId,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                <Bug className="h-3.5 w-3.5 text-[#1E3A8A]" />
                Report Bug
              </button>
            )}
            <button
              type="button"
              onClick={() => analysisInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <FileUp className="h-3.5 w-3.5" />
              Import Analysis
            </button>
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#172D6E] whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5" />
              Export Result JSON
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 pt-6 sm:px-6">
        {/* Feedback Banner (Analysis import / Result export confirmations & errors) */}
        {feedbackMessage && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
              feedbackMessage.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-800'
                : feedbackMessage.type === 'warning'
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
          >
            <span>{feedbackMessage.text}</span>
            {onDismissFeedback && (
              <button
                type="button"
                onClick={onDismissFeedback}
                className="text-xs font-semibold underline underline-offset-2 hover:opacity-80 shrink-0"
              >
                Dismiss
              </button>
            )}
          </div>
        )}

        {/* Auto-Submit Banner if triggered */}
        {attempt.autoSubmitted && (
          <div className="flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#DC2626]" />
            <div>
              <p className="font-bold text-[#DC2626]">
                {attempt.autoSubmitReason === 'strict_mode_internet_detected'
                  ? 'Exam Auto-Submitted — Strict Mode Internet Connection Detected'
                  : attempt.autoSubmitReason === 'strict_mode_exit_timeout_30s'
                    ? 'Exam Auto-Submitted — Strict Mode 30-Second Exit Limit Exceeded'
                    : 'Exam Auto-Submitted — Examination Time Expired'}
              </p>
              <p className="mt-0.5 text-xs text-red-800">
                Reason code: <code className="font-mono">{attempt.autoSubmitReason}</code> · All
                answered and answered-and-marked responses up to termination were evaluated per NTA rules.
              </p>
            </div>
          </div>
        )}

        {/* Sub-Tabs: Scorecard & Solutions vs Imported Analysis */}
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 w-fit" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'scorecard'}
            onClick={() => setActiveView('scorecard')}
            className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors sm:text-sm whitespace-nowrap ${
              activeView === 'scorecard'
                ? 'bg-white text-[#1E3A8A] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Scorecard &amp; Solutions ({attempt.questionTelemetry.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'analysis'}
            onClick={() => setActiveView('analysis')}
            className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors sm:text-sm whitespace-nowrap ${
              activeView === 'analysis'
                ? 'bg-white text-[#1E3A8A] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Imported Analysis ({analyses.length})
          </button>
        </div>

        {activeView === 'scorecard' ? (
          <div className="space-y-6">
            {/* Attempt Scorecard & Telemetry Card */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Submitted {new Date(attempt.submittedAt).toLocaleString()}
                  </p>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="font-mono text-4xl font-bold text-[#1E3A8A] tabular-nums">
                      {attempt.totalScore}
                    </span>
                    <span className="font-mono text-lg font-semibold text-slate-400 tabular-nums">
                      / {attempt.maxMarks}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-xs sm:grid-cols-4">
                  <div>
                    <p className="text-slate-500">Accuracy</p>
                    <p className="mt-0.5 font-mono text-base font-bold text-[#16A34A] tabular-nums">
                      {attempt.accuracy.toFixed(1)}%
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Total Time</p>
                    <p className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                      {formatDurationShort(attempt.totalTimeSeconds)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Mode</p>
                    <p className="mt-0.5 text-sm font-bold text-slate-900">
                      {attempt.strictMode ? 'Strict Mode' : 'Standard Mode'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Focus Exits</p>
                    <p
                      className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                        attempt.focusExitCount > 0 ? 'text-[#D97706]' : 'text-[#16A34A]'
                      }`}
                    >
                      {attempt.focusExitCount}
                    </p>
                  </div>
                </div>
              </div>

              {/* Subject-wise Breakdown Table */}
              <div className="mt-5 overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700">
                      <th className="px-3.5 py-2.5">Subject</th>
                      <th className="px-3.5 py-2.5 text-right">Score (/100)</th>
                      <th className="px-3.5 py-2.5 text-right text-[#16A34A]">Correct</th>
                      <th className="px-3.5 py-2.5 text-right text-[#DC2626]">Wrong</th>
                      <th className="px-3.5 py-2.5 text-right text-slate-500">Unattempted</th>
                      <th className="px-3.5 py-2.5 text-right">Accuracy (%)</th>
                      <th className="px-3.5 py-2.5 text-right">Active Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-mono tabular-nums text-slate-800">
                    {attempt.subjectStats.map((s) => (
                      <tr key={s.subject}>
                        <td className="px-3.5 py-2.5 font-sans font-semibold text-slate-900">
                          {s.subject}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-[#1E3A8A]">
                          {s.score} / {s.maxMarks}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-semibold text-[#16A34A]">
                          {s.correct}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-semibold text-[#DC2626]">
                          {s.wrong}
                        </td>
                        <td className="px-3.5 py-2.5 text-right text-slate-500">
                          {s.unattempted}
                        </td>
                        <td className="px-3.5 py-2.5 text-right">{s.accuracy.toFixed(1)}%</td>
                        <td className="px-3.5 py-2.5 text-right">
                          {formatDurationShort(s.activeTimeSeconds)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Expandable Focus & Integrity Telemetry Log */}
              <div className="mt-5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setFocusLogExpanded((v) => !v)}
                  aria-expanded={focusLogExpanded}
                  className="flex w-full items-center justify-between text-left text-xs font-semibold text-slate-700 hover:text-slate-900"
                >
                  <span className="inline-flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-[#1E3A8A]" />
                    Focus &amp; Integrity Telemetry Log ({attempt.focusExitEvents.length} recorded{' '}
                    {attempt.focusExitEvents.length === 1 ? 'exit' : 'exits'})
                  </span>
                  {focusLogExpanded ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>

                {focusLogExpanded && (
                  <div className="mt-3">
                    {attempt.focusExitEvents.length === 0 ? (
                      <p className="rounded-lg bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                        Clean session — zero tab switches, browser minimizes, or app exits were detected.
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                              <th className="px-3 py-2">#</th>
                              <th className="px-3 py-2">Exited At</th>
                              <th className="px-3 py-2">Returned At</th>
                              <th className="px-3 py-2 text-right">Duration Away</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 font-mono tabular-nums text-slate-700">
                            {attempt.focusExitEvents.map((ev, i) => (
                              <tr key={`${ev.exitedAt}-${i}`}>
                                <td className="px-3 py-2">{i + 1}</td>
                                <td className="px-3 py-2">
                                  {new Date(ev.exitedAt).toLocaleTimeString()}
                                </td>
                                <td className="px-3 py-2">
                                  {new Date(ev.returnedAt).toLocaleTimeString()}
                                </td>
                                <td
                                  className={`px-3 py-2 text-right font-semibold ${
                                    ev.durationSeconds > 30 ? 'text-[#DC2626]' : 'text-[#D97706]'
                                  }`}
                                >
                                  {ev.durationSeconds.toFixed(1)}s
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Timewise Question Analysis */}
            <section
              aria-label="Timewise Question Analysis"
              className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
            >
              <div className="flex flex-col justify-between gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-end">
                <div>
                  <h2 className="inline-flex items-center gap-2 text-base font-bold text-slate-900">
                    <Clock className="h-4 w-4 text-[#1E3A8A]" />
                    Timewise Question Analysis
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Time spent outside the app is excluded from per-question active time and counted in Total Time.
                  </p>
                </div>

                {/* Color Legend */}
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 shrink-0">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-[#16A34A]" />
                    Correct
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-[#DC2626]" />
                    Wrong
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-slate-400" />
                    Unattempted
                  </span>
                </div>
              </div>

              {/* 5 Summary Timing KPIs */}
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Total Time</p>
                  <p className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {formatDurationShort(timewiseSummary.totalTimeSeconds)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Includes away time</p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Active Question Time</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#1E3A8A] tabular-nums">
                    {formatDurationShort(timewiseSummary.totalActiveQuestionTimeSeconds)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Focused in-app only</p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Time Outside App</p>
                  <p
                    className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                      timewiseSummary.totalAwayTimeSeconds > 0
                        ? 'text-[#D97706]'
                        : 'text-[#16A34A]'
                    }`}
                  >
                    {timewiseSummary.totalAwayTimeSeconds < 60
                      ? `${timewiseSummary.totalAwayTimeSeconds.toFixed(1)}s`
                      : formatDurationShort(Math.round(timewiseSummary.totalAwayTimeSeconds))}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {attempt.focusExitCount} focus {attempt.focusExitCount === 1 ? 'exit' : 'exits'}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">
                    Avg Time (Correct vs. Wrong)
                  </p>
                  <p className="mt-1 font-mono text-base font-bold tabular-nums">
                    <span className="text-[#16A34A]">
                      {timewiseSummary.avgCorrectTimeSeconds !== null
                        ? formatDurationShort(timewiseSummary.avgCorrectTimeSeconds)
                        : '—'}
                    </span>
                    <span className="mx-1 text-xs font-normal text-slate-400">vs</span>
                    <span className="text-[#DC2626]">
                      {timewiseSummary.avgWrongTimeSeconds !== null
                        ? formatDurationShort(timewiseSummary.avgWrongTimeSeconds)
                        : '—'}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Per focused question</p>
                </div>

                <div className="col-span-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 sm:col-span-1">
                  <p className="text-[11px] font-semibold text-slate-500">Slowest Question</p>
                  <p className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {timewiseSummary.slowestQuestion
                      ? `Q.${timewiseSummary.slowestQuestion.qNo} · ${formatDurationShort(
                          timewiseSummary.slowestQuestion.activeTimeSeconds
                        )}`
                      : '—'}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500">
                    {timewiseSummary.slowestQuestion
                      ? `${timewiseSummary.slowestQuestion.subject} · ${timewiseSummary.slowestQuestion.chapter}`
                      : 'No data'}
                  </p>
                </div>
              </div>

              {/* Sort & Filter Toolbar */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="timewise-sort" className="text-xs font-semibold text-slate-600">
                    Sort by:
                  </label>
                  <select
                    id="timewise-sort"
                    value={timeSortOrder}
                    onChange={(e) =>
                      setTimeSortOrder(e.target.value as 'longest' | 'qno' | 'fastest')
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
                  >
                    <option value="longest">Longest Time First</option>
                    <option value="qno">Question Order</option>
                    <option value="fastest">Fastest First</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
                    role="group"
                    aria-label="Filter timewise analysis by subject"
                  >
                    {(['All', 'Physics', 'Chemistry', 'Mathematics'] as const).map((subj) => (
                      <button
                        key={subj}
                        type="button"
                        onClick={() => setTimeSubjectFilter(subj)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                          timeSubjectFilter === subj
                            ? 'bg-white text-[#1E3A8A] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {subj}
                      </button>
                    ))}
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
                    role="group"
                    aria-label="Filter timewise analysis by status"
                  >
                    {(
                      [
                        { id: 'All', label: 'All' },
                        { id: 'correct', label: 'Correct' },
                        { id: 'wrong', label: 'Wrong' },
                        { id: 'unattempted', label: 'Unattempted' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setTimeStatusFilter(st.id)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                          timeStatusFilter === st.id
                            ? 'bg-white text-[#1E3A8A] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Per-Question Horizontal Time Bars */}
              <div className="mt-4 max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
                {timewiseRows.length === 0 ? (
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                    No questions match the selected subject and status filters.
                  </p>
                ) : (
                  timewiseRows.map((row) => {
                    const maxSec = Math.max(1, timewiseSummary.maxQuestionTimeSeconds);
                    const pct =
                      row.activeTimeSeconds > 0
                        ? Math.max(2, Math.round((row.activeTimeSeconds / maxSec) * 100))
                        : 0;
                    const barColor =
                      row.status === 'correct'
                        ? 'bg-[#16A34A]'
                        : row.status === 'wrong'
                          ? 'bg-[#DC2626]'
                          : 'bg-slate-400';
                    const textColor =
                      row.status === 'correct'
                        ? 'text-[#16A34A]'
                        : row.status === 'wrong'
                          ? 'text-[#DC2626]'
                          : 'text-slate-500';

                    return (
                      <div
                        key={row.questionId}
                        className="rounded-lg border border-slate-100 bg-slate-50/50 px-3 py-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                              Q.{row.qNo}
                            </span>
                            <span className="truncate font-medium text-slate-700">
                              {row.chapter}
                            </span>
                            <span className="hidden text-[11px] text-slate-400 sm:inline shrink-0">
                              · {row.subject}
                            </span>
                          </div>

                          <div className="flex items-center gap-3 font-mono text-xs tabular-nums shrink-0">
                            <span className="text-slate-500">
                              {row.visitCount} {row.visitCount === 1 ? 'visit' : 'visits'}
                            </span>
                            <span className={`font-bold ${textColor}`}>
                              {formatDurationShort(row.activeTimeSeconds)}
                            </span>
                          </div>
                        </div>

                        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                          <div
                            className={`h-full rounded-full transition-all ${barColor}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Question Telemetry & Solutions (75) */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center">
                <h2 className="text-base font-bold text-slate-900">
                  Question Telemetry &amp; Solutions ({filteredTelemetry.length})
                </h2>

                <div className="flex flex-wrap items-center gap-3">
                  {/* Subject Filter */}
                  <div
                    className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
                    role="group"
                    aria-label="Filter by subject"
                  >
                    {(['All', 'Physics', 'Chemistry', 'Mathematics'] as const).map((subj) => (
                      <button
                        key={subj}
                        type="button"
                        onClick={() => setSubjectFilter(subj)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                          subjectFilter === subj
                            ? 'bg-white text-[#1E3A8A] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {subj}
                      </button>
                    ))}
                  </div>

                  {/* Status Filter */}
                  <div
                    className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
                    role="group"
                    aria-label="Filter by result status"
                  >
                    {(
                      [
                        { id: 'All', label: 'All' },
                        { id: 'correct', label: 'Correct' },
                        { id: 'wrong', label: 'Wrong' },
                        { id: 'unattempted', label: 'Unattempted' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setStatusFilter(st.id)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                          statusFilter === st.id
                            ? 'bg-white text-[#1E3A8A] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Mobile (< md) Stacked Full-Width Cards so Expanded Solutions Never Clip */}
              <div className="mt-4 space-y-3 md:hidden">
                {filteredTelemetry.map((row) => {
                  const isExpanded = expandedQuestionIds.has(row.questionId);
                  const fullQ = questionLookup.get(row.questionId);

                  return (
                    <article
                      key={row.questionId}
                      className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white"
                    >
                      <div className="p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                                Q.{row.qNo}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                                Sec {row.section}
                              </span>
                              <span className="text-xs font-medium text-slate-600">
                                {row.subject}
                              </span>
                            </div>
                            <p className="mt-1 truncate text-xs text-slate-500">{row.chapter}</p>
                          </div>

                          <span
                            className={`shrink-0 font-mono text-sm font-bold tabular-nums ${
                              row.status === 'correct'
                                ? 'text-[#16A34A]'
                                : row.status === 'wrong'
                                  ? 'text-[#DC2626]'
                                  : 'text-slate-400'
                            }`}
                          >
                            {row.marks > 0 ? `+${row.marks}` : row.marks}
                          </span>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-slate-600">
                            <span>
                              Ans: <strong className="text-slate-900">{row.selectedAnswer || '—'}</strong>
                            </span>
                            <span>
                              Key: <strong className="text-[#16A34A]">{row.correctAnswer}</strong>
                            </span>
                            <span>{formatDurationShort(row.activeTimeSeconds)}</span>
                            <span>
                              {row.visitCount} {row.visitCount === 1 ? 'visit' : 'visits'}
                            </span>
                          </div>

                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => toggleQuestion(row.questionId)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#1E3A8A] hover:bg-blue-50 whitespace-nowrap shrink-0"
                          >
                            Solution
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {isExpanded && fullQ && (
                        <div className="min-w-0 border-t border-slate-200 bg-slate-50/80 p-3.5">
                          {renderExpandedSolutionPanel(row, fullQ)}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {/* Desktop (>= md) Questions Table / Accordion */}
              <div className="mt-4 hidden overflow-x-auto md:block">
                <table className="w-full min-w-[740px] border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                      <th className="px-3 py-2.5">Q#</th>
                      <th className="px-3 py-2.5">Subject</th>
                      <th className="px-3 py-2.5">Sec</th>
                      <th className="px-3 py-2.5">Chapter</th>
                      <th className="px-3 py-2.5 text-center">Your Ans</th>
                      <th className="px-3 py-2.5 text-center">Key</th>
                      <th className="px-3 py-2.5 text-right">Marks</th>
                      <th className="px-3 py-2.5 text-right">Active Time</th>
                      <th className="px-3 py-2.5 text-right">Visits</th>
                      <th className="px-3 py-2.5 text-right">Solution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredTelemetry.map((row) => {
                      const isExpanded = expandedQuestionIds.has(row.questionId);
                      const fullQ = questionLookup.get(row.questionId);

                      return (
                        <React.Fragment key={row.questionId}>
                          <tr className="hover:bg-slate-50/70">
                            <td className="px-3 py-2.5 font-mono font-bold text-slate-900 tabular-nums">
                              Q.{row.qNo}
                            </td>
                            <td className="px-3 py-2.5 text-slate-700">{row.subject}</td>
                            <td className="px-3 py-2.5 font-mono text-slate-600">
                              {row.section}
                            </td>
                            <td className="px-3 py-2.5 text-slate-700 max-w-[180px] truncate">
                              {row.chapter}
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono font-semibold tabular-nums">
                              {row.selectedAnswer || '—'}
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono font-semibold text-[#16A34A] tabular-nums">
                              {row.correctAnswer}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-mono font-bold tabular-nums ${
                                row.status === 'correct'
                                  ? 'text-[#16A34A]'
                                  : row.status === 'wrong'
                                    ? 'text-[#DC2626]'
                                    : 'text-slate-400'
                              }`}
                            >
                              {row.marks > 0 ? `+${row.marks}` : row.marks}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                              {formatDurationShort(row.activeTimeSeconds)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                              {row.visitCount}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => toggleQuestion(row.questionId)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#1E3A8A] hover:bg-blue-50 whitespace-nowrap"
                              >
                                Solution
                                {isExpanded ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </td>
                          </tr>

                          {isExpanded && fullQ && (
                            <tr className="bg-slate-50/80">
                              <td colSpan={10} className="p-4 sm:p-5">
                                {renderExpandedSolutionPanel(row, fullQ)}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : (
          /* TAB 2: Imported Analysis Viewer */
          <section className="space-y-4">
            {analyses.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
                <h2 className="text-base font-bold text-slate-900">
                  No External Analysis Imported Yet
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Attach an external <code className="font-mono text-xs">Analysis_*.json</code> file
                  to inspect predicted percentiles, strengths, weaknesses, and chapter action plans offline.
                </p>
                <button
                  type="button"
                  onClick={() => analysisInputRef.current?.click()}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#172D6E]"
                >
                  <FileUp className="h-4 w-4" />
                  Import Analysis JSON
                </button>
              </div>
            ) : (
              analyses.map((an) => (
                <article
                  key={an.analysisId}
                  className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-4">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">{an.title}</h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Imported {new Date(an.importedAt).toLocaleString()}
                      </p>
                    </div>
                    {an.predictedPercentile && (
                      <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-right">
                        <p className="text-[11px] font-medium text-blue-700">
                          Estimated Percentile
                        </p>
                        <p className="font-mono text-sm font-bold text-[#1E3A8A]">
                          {an.predictedPercentile}
                        </p>
                      </div>
                    )}
                  </div>

                  {an.summary && (
                    <p className="text-sm leading-relaxed text-slate-700">{an.summary}</p>
                  )}

                  {(an.strengths?.length || an.weaknesses?.length) && (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {an.strengths && an.strengths.length > 0 && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-[#16A34A]">
                            Key Strengths
                          </h3>
                          <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-slate-800">
                            {an.strengths.map((s, idx) => (
                              <li key={idx}>{s}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {an.weaknesses && an.weaknesses.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-4">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-[#D97706]">
                            Priority Improvements
                          </h3>
                          <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-slate-800">
                            {an.weaknesses.map((w, idx) => (
                              <li key={idx}>{w}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {an.actionPlan && an.actionPlan.length > 0 && (
                    <div>
                      <h3 className="mb-2.5 text-sm font-bold text-slate-900">
                        Recommended Action Plan
                      </h3>
                      <div className="space-y-2.5">
                        {an.actionPlan.map((step, idx) => (
                          <div
                            key={idx}
                            className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-sm"
                          >
                            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">
                              {step.priority && (
                                <span className="text-[#1E3A8A]">{step.priority} Priority</span>
                              )}
                              {step.subject && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{step.subject}</span>
                                </>
                              )}
                              {step.chapter && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{step.chapter}</span>
                                </>
                              )}
                            </div>
                            <p className="mt-1 text-slate-800">{step.recommendation}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {an.chapterBreakdown && an.chapterBreakdown.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs sm:text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                            <th className="px-3 py-2">Subject</th>
                            <th className="px-3 py-2">Chapter</th>
                            <th className="px-3 py-2 text-right">Accuracy</th>
                            <th className="px-3 py-2 text-right">Avg Time</th>
                            <th className="px-3 py-2">Note</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {an.chapterBreakdown.map((ch, idx) => (
                            <tr key={idx}>
                              <td className="px-3 py-2 font-semibold text-slate-800">
                                {ch.subject}
                              </td>
                              <td className="px-3 py-2 text-slate-700">{ch.chapter}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {typeof ch.accuracy === 'number' ? `${ch.accuracy}%` : '—'}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {typeof ch.avgTimeSeconds === 'number'
                                  ? formatDurationShort(ch.avgTimeSeconds)
                                  : '—'}
                              </td>
                              <td className="px-3 py-2 text-slate-600">{ch.note ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </article>
              ))
            )}
          </section>
        )}
      </main>

      {exportModalOpen && (
        <ExportResultModal
          attempt={attempt}
          onClose={() => setExportModalOpen(false)}
          onConfirmExport={onExportResult}
        />
      )}
    </div>
  );
};
