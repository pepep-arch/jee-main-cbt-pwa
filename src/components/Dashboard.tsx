import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  Bug,
  Database,
  Download,
  FileDown,
  FileUp,
  Play,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  BugReport,
  ExamAttempt,
  ImportedAnalysis,
  InProgressExam,
  StorageSummary,
  TestPaper,
} from '../types/exam';
import {
  type ResultExportOptions,
  computeDashboardKPIs,
  computeRemainingSeconds,
  formatCountdown,
  formatDurationShort,
  getPaperSubjects,
} from '../utils/scoring';
import { registerOverlayBackHandler } from '../utils/historyNav';
import { BugReportsDrawer } from './BugReportsDrawer';
import { ExportResultModal } from './ExportResultModal';
import { OfflineHeaderBadge, PWAInstallButton } from './PWAInstallButton';
import { ScoreAccuracyChart } from './ScoreAccuracyChart';

interface DashboardProps {
  papers: TestPaper[];
  attempts: ExamAttempt[];
  analyses: ImportedAnalysis[];
  bugReports: BugReport[];
  inProgress: InProgressExam | null;
  storageSummary: StorageSummary;
  onImportTestJson: (file: File) => Promise<void>;
  onStartPaper: (paper: TestPaper) => void;
  onResumeExam: () => void;
  onDiscardInProgress: () => void;
  onDeletePaper: (testId: string) => void;
  onReviewAttempt: (attempt: ExamAttempt) => void;
  onExportAttemptResult: (attempt: ExamAttempt, options?: ResultExportOptions) => void;
  onImportAnalysisForAttempt: (attemptId: string, file: File) => Promise<void>;
  onDeleteAttempt: (attemptId: string) => void;
  onDownloadSampleTest: () => void;
  onDownloadSampleAnalysis: () => void;
  onBackupData: () => Promise<void>;
  onRestoreData: (file: File) => Promise<void>;
  onOpenBugReport: () => void;
  onDownloadBugReport: (report: BugReport) => void;
  onDownloadAllBugReports: () => void;
  onDeleteBugReport: (reportId: string) => void;
  onClearAllBugReports: () => void;
  feedbackMessage: { type: 'success' | 'warning' | 'error'; text: string } | null;
  onDismissFeedback: () => void;
}

function formatQuestionBreakdown(paper: TestPaper): string {
  const parts: string[] = [];
  if (paper.mcqCount > 0) parts.push(`${paper.mcqCount} MCQ`);
  if ((paper.msqCount ?? 0) > 0) parts.push(`${paper.msqCount} MSQ`);
  if (paper.numericalCount > 0) parts.push(`${paper.numericalCount} Num`);
  if ((paper.textCount ?? 0) > 0) parts.push(`${paper.textCount} Text`);
  return parts.length > 0 ? `(${parts.join(' / ')})` : '';
}

function formatDurationLabel(paper: TestPaper): string {
  if (paper.durationMinutes === null || paper.durationMinutes <= 0) {
    return 'Untimed';
  }
  const hasSectionTimers = Boolean(
    paper.sections?.some((s) => typeof s.durationMinutes === 'number' && s.durationMinutes > 0)
  );
  return hasSectionTimers
    ? `${paper.durationMinutes} min (Sectional)`
    : `${paper.durationMinutes} min`;
}

export const Dashboard: React.FC<DashboardProps> = ({
  papers,
  attempts,
  analyses,
  bugReports,
  inProgress,
  storageSummary,
  onImportTestJson,
  onStartPaper,
  onResumeExam,
  onDiscardInProgress,
  onDeletePaper,
  onReviewAttempt,
  onExportAttemptResult,
  onImportAnalysisForAttempt,
  onDeleteAttempt,
  onDownloadSampleTest,
  onDownloadSampleAnalysis,
  onBackupData,
  onRestoreData,
  onOpenBugReport,
  onDownloadBugReport,
  onDownloadAllBugReports,
  onDeleteBugReport,
  onClearAllBugReports,
  feedbackMessage,
  onDismissFeedback,
}) => {
  const [activeTab, setActiveTab] = useState<'history' | 'library'>('history');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [pendingAnalysisAttemptId, setPendingAnalysisAttemptId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<
    { kind: 'paper' | 'attempt'; id: string; label: string } | null
  >(null);
  const [exportAttemptTarget, setExportAttemptTarget] = useState<ExamAttempt | null>(null);
  const [bugDrawerOpen, setBugDrawerOpen] = useState(false);

  const testFileInputRef = useRef<HTMLInputElement>(null);
  const analysisFileInputRef = useRef<HTMLInputElement>(null);
  const restoreFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!confirmDelete) return;
    return registerOverlayBackHandler('dashboard-confirm-delete', () => {
      setConfirmDelete(null);
    });
  }, [confirmDelete]);

  // Dynamically derive filter chips from unique examType and tags in imported library
  const libraryCategories = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const p of papers) {
      if (p.examType?.trim() && !seen.has(p.examType.trim())) {
        seen.add(p.examType.trim());
        list.push(p.examType.trim());
      }
      if (Array.isArray(p.tags)) {
        for (const tag of p.tags) {
          const clean = tag.trim();
          if (clean && !seen.has(clean)) {
            seen.add(clean);
            list.push(clean);
          }
        }
      }
    }
    return list;
  }, [papers]);

  useEffect(() => {
    if (categoryFilter !== 'All' && !libraryCategories.includes(categoryFilter)) {
      setCategoryFilter('All');
    }
  }, [categoryFilter, libraryCategories]);

  const filteredPapers = useMemo(() => {
    if (categoryFilter === 'All') return papers;
    return papers.filter((p) => {
      if (p.examType?.trim() === categoryFilter) return true;
      if (Array.isArray(p.tags) && p.tags.some((t) => t.trim() === categoryFilter)) return true;
      return false;
    });
  }, [papers, categoryFilter]);

  const kpis = computeDashboardKPIs(attempts);
  const latestPaper = papers[0] ?? null;

  const analysisCountByAttempt = new Map<string, number>();
  for (const an of analyses) {
    analysisCountByAttempt.set(an.attemptId, (analysisCountByAttempt.get(an.attemptId) ?? 0) + 1);
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F8]">
      {/* Hidden File Inputs */}
      <input
        ref={testFileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Import test JSON file"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) await onImportTestJson(file);
        }}
      />
      <input
        ref={analysisFileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Import external analysis JSON file"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file && pendingAnalysisAttemptId) {
            await onImportAnalysisForAttempt(pendingAnalysisAttemptId, file);
            setPendingAnalysisAttemptId(null);
          }
        }}
      />
      <input
        ref={restoreFileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Restore backup JSON archive"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) await onRestoreData(file);
        }}
      />

      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-3 sm:gap-4 sm:px-6 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <img
              src="/assets/aistudio/1796991996817_b594f91a.png"
              alt="CBT Practice Engine logo"
              className="h-8 w-8 shrink-0 rounded-lg object-cover shadow-xs sm:h-9 sm:w-9"
            />
            <h1 className="truncate text-base font-bold tracking-tight text-[#1E3A8A] sm:text-xl">
              CBT Practice
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <OfflineHeaderBadge />
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => testFileInputRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-2.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#172D6E] sm:gap-2 sm:px-4 sm:text-sm whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <span>
                Import<span className="hidden sm:inline"> JSON</span>
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenBugReport}
              aria-label="Report a bug"
              title="Report a bug"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-[#1E3A8A] sm:h-9 sm:w-9"
            >
              <Bug className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        {/* Feedback Banner */}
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
            <button
              type="button"
              onClick={onDismissFeedback}
              className="text-xs font-semibold underline underline-offset-2 hover:opacity-80 shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Resume Unfinished Exam Banner */}
        {inProgress && (
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div>
                <h2 className="text-sm font-bold text-amber-950">
                  In-Progress Test Saved Locally
                </h2>
                <p className="mt-0.5 text-xs text-amber-900">
                  {inProgress.paperTitle} ·{' '}
                  {inProgress.timerMode === 'untimed' || inProgress.durationSeconds <= 0 ? (
                    <span className="font-mono font-semibold">Untimed Practice</span>
                  ) : (
                    <>
                      Remaining{' '}
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCountdown(
                          computeRemainingSeconds(
                            inProgress.startedAt,
                            inProgress.durationSeconds
                          )
                        )}
                      </span>
                    </>
                  )}{' '}
                  · {inProgress.strictMode ? 'Strict Mode' : 'Standard Mode'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onResumeExam}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#172D6E] whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Resume Test
              </button>
              {!inProgress.strictMode && (
                <button
                  type="button"
                  onClick={onDiscardInProgress}
                  className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                >
                  Discard
                </button>
              )}
            </div>
          </div>
        )}

        {/* 4 KPI Summary Cards */}
        <section aria-label="Performance summary metrics">
          <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">Completed Attempts</p>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums sm:text-3xl">
                {kpis.completedAttempts}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">Latest Score</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#1E3A8A] tabular-nums sm:text-3xl">
                {kpis.latestScore !== null ? `${kpis.latestScore}` : '—'}
                {kpis.latestMaxMarks > 0 && (
                  <span className="text-sm font-medium text-slate-400">
                    {' '}
                    / {kpis.latestMaxMarks}
                  </span>
                )}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">Average Accuracy</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#16A34A] tabular-nums sm:text-3xl">
                {kpis.completedAttempts > 0 ? `${kpis.averageAccuracy.toFixed(1)}%` : '0.0%'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">Mean Focus Exits</p>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums sm:text-3xl">
                {kpis.meanFocusExits.toFixed(1)}
              </p>
            </div>
          </div>
        </section>

        {/* Main Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'history'}
              onClick={() => setActiveTab('history')}
              className={`rounded-md px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'history'
                  ? 'bg-white text-[#1E3A8A] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Exam History
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'library'}
              onClick={() => setActiveTab('library')}
              className={`rounded-md px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'library'
                  ? 'bg-white text-[#1E3A8A] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Paper Library ({papers.length})
            </button>
          </div>

          {activeTab === 'history' && latestPaper && (
            <button
              type="button"
              onClick={() => onStartPaper(latestPaper)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#16A34A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#15803D] sm:text-sm whitespace-nowrap shrink-0"
            >
              <Play className="h-4 w-4 fill-current" />
              Take Latest Paper
            </button>
          )}
        </div>

        {/* TAB 1: Exam History */}
        {activeTab === 'history' && (
          <div className="space-y-6">
            {/* Score & Accuracy Trend Card */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-4">
                <h2 className="text-base font-bold text-slate-900">
                  Score &amp; Accuracy Trend
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Hover or focus any attempt marker to inspect exact score, max marks, and accuracy (%).
                </p>
              </div>
              <ScoreAccuracyChart attempts={attempts} />
            </section>

            {/* Exam Attempts List */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  Exam Attempts ({attempts.length})
                </h2>
              </div>

              {attempts.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
                  <p className="text-sm font-semibold text-slate-800">
                    No exam attempts recorded yet
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Open Paper Library or import a test JSON file to begin your first mock test.
                  </p>
                  {latestPaper && (
                    <button
                      type="button"
                      onClick={() => onStartPaper(latestPaper)}
                      className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#172D6E]"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Take Latest Paper
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {attempts.map((attempt) => {
                    const linkedAnalysesCount = analysisCountByAttempt.get(attempt.attemptId) ?? 0;
                    const resolvedExamType = attempt.examType ?? attempt.paperSnapshot?.examType;
                    return (
                      <article
                        key={attempt.attemptId}
                        className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
                      >
                        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                              <h3 className="text-base font-bold text-slate-900">
                                {attempt.paperTitle}
                              </h3>
                              {resolvedExamType && (
                                <span className="text-xs font-semibold text-[#1E3A8A]">
                                  {resolvedExamType}
                                </span>
                              )}
                              {attempt.strictMode && (
                                <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-[#1E3A8A]">
                                  <ShieldAlert className="h-3 w-3" />
                                  Strict Mode
                                </span>
                              )}
                              {attempt.autoSubmitted && (
                                <span className="inline-flex items-center rounded bg-red-50 px-2 py-0.5 text-xs font-semibold text-[#DC2626]">
                                  Auto-Submitted:{' '}
                                  {attempt.autoSubmitReason === 'strict_mode_internet_detected'
                                    ? 'Internet Detected'
                                    : attempt.autoSubmitReason === 'strict_mode_exit_timeout_30s'
                                      ? 'Exit >30s'
                                      : 'Time Expired'}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600">
                              <span>
                                {new Date(attempt.submittedAt).toLocaleString(undefined, {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-semibold text-[#1E3A8A] tabular-nums">
                                Score {attempt.totalScore}/{attempt.maxMarks}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-semibold text-[#16A34A] tabular-nums">
                                Accuracy {attempt.accuracy.toFixed(1)}%
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                Time {formatDurationShort(attempt.totalTimeSeconds)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                Focus Exits: {attempt.focusExitCount}
                              </span>
                              {linkedAnalysesCount > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-[#7C3AED]">
                                    {linkedAnalysesCount} Analysis Attached
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => onReviewAttempt(attempt)}
                              className="rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#172D6E] whitespace-nowrap"
                            >
                              Review
                            </button>
                            <button
                              type="button"
                              onClick={() => setExportAttemptTarget(attempt)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                            >
                              <FileDown className="h-3.5 w-3.5" />
                              Export Result
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPendingAnalysisAttemptId(attempt.attemptId);
                                analysisFileInputRef.current?.click();
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                            >
                              <FileUp className="h-3.5 w-3.5" />
                              Import Analysis
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete attempt ${attempt.paperTitle}`}
                              onClick={() =>
                                setConfirmDelete({
                                  kind: 'attempt',
                                  id: attempt.attemptId,
                                  label: `${attempt.paperTitle} (${attempt.totalScore}/${attempt.maxMarks})`,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-red-50 whitespace-nowrap"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: Paper Library */}
        {activeTab === 'library' && (
          <div className="space-y-5">
            {/* Sample Download Bar */}
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Schema Templates &amp; Sample Files
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Download schema-compliant JSON samples or import any custom test paper JSON directly.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onDownloadSampleTest}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 text-[#1E3A8A]" />
                  Download Sample Test_01.json
                </button>
                <button
                  type="button"
                  onClick={onDownloadSampleAnalysis}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 text-[#7C3AED]" />
                  Download Sample Analysis_01.json
                </button>
              </div>
            </div>

            {/* Dynamic Filter Bar (auto-generated from imported papers' examType / tags) */}
            {libraryCategories.length > 0 && (
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Filter papers by category"
              >
                {(['All', ...libraryCategories] as const).map((cat) => {
                  const isActive = categoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        isActive
                          ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Imported Papers List */}
            {filteredPapers.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
                <p className="text-sm font-semibold text-slate-800">
                  {papers.length === 0
                    ? 'Your offline Paper Library is empty'
                    : `No papers match "${categoryFilter}"`}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {papers.length === 0
                    ? 'Click Import JSON in the header or download Sample Test_01.json above to import a paper.'
                    : 'Choose another category filter or clear the filter to view all papers.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredPapers.map((paper) => {
                  const paperSubjects = getPaperSubjects(paper);
                  const maxMarks = paper.maxMarks ?? paper.totalMarks;
                  const typeSummary = formatQuestionBreakdown(paper);
                  const durationText = formatDurationLabel(paper);
                  const sectionNames = paper.sections?.map((s) => s.name).filter(Boolean) ?? [];

                  return (
                    <article
                      key={paper.testId}
                      className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <h3 className="text-base font-bold text-slate-900">{paper.title}</h3>
                          {paper.examType && (
                            <span className="rounded bg-blue-50 px-2 py-0.5 text-xs font-semibold text-[#1E3A8A]">
                              {paper.examType}
                            </span>
                          )}
                        </div>
                        {paper.subtitle && (
                          <p className="text-xs text-slate-600">{paper.subtitle}</p>
                        )}
                        <p className="text-xs text-slate-600 font-mono tabular-nums">
                          {paper.testId} · {paper.questions.length} Qs {typeSummary} · {durationText} ·{' '}
                          {maxMarks} marks
                          {paperSubjects.length > 0 ? ` · ${paperSubjects.join(', ')}` : ''}
                          {sectionNames.length > 1 ? ` · Sections: ${sectionNames.join(', ')}` : ''} ·{' '}
                          Imported {new Date(paper.importedAt).toLocaleDateString()}
                        </p>
                        {paper.tags && paper.tags.length > 0 && (
                          <p className="text-[11px] font-medium text-slate-500">
                            {paper.tags.join(' · ')}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onStartPaper(paper)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#172D6E] whitespace-nowrap"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          Start Test
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete paper ${paper.title}`}
                          onClick={() =>
                            setConfirmDelete({
                              kind: 'paper',
                              id: paper.testId,
                              label: paper.title,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-red-50 whitespace-nowrap"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Footer Storage Summary & Backup/Restore Bar */}
      <footer className="mt-10 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-600 font-mono tabular-nums">
            <Database className="h-3.5 w-3.5 text-[#1E3A8A] shrink-0" />
            <span>
              Local Device Storage · {storageSummary.paperCount}{' '}
              {storageSummary.paperCount === 1 ? 'paper' : 'papers'} ·{' '}
              {storageSummary.attemptCount}{' '}
              {storageSummary.attemptCount === 1 ? 'attempt' : 'attempts'} ·{' '}
              {storageSummary.analysisCount}{' '}
              {storageSummary.analysisCount === 1 ? 'analysis' : 'analyses'}
              {storageSummary.bugReportCount > 0
                ? ` · ${storageSummary.bugReportCount} ${storageSummary.bugReportCount === 1 ? 'bug report' : 'bug reports'}`
                : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenBugReport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <Bug className="h-3.5 w-3.5 text-[#1E3A8A]" />
              Report Bug
            </button>
            <button
              type="button"
              onClick={() => setBugDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              Saved Bug Reports
              {bugReports.length > 0 && (
                <span className="rounded bg-[#1E3A8A]/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1E3A8A] tabular-nums">
                  {bugReports.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={onBackupData}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Backup Data
            </button>
            <button
              type="button"
              onClick={() => restoreFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <ArchiveRestore className="h-3.5 w-3.5" />
              Restore Data
            </button>
          </div>
        </div>
      </footer>

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDelete(null);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 id="confirm-delete-title" className="text-base font-bold text-slate-900">
              Confirm Deletion
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Are you sure you want to permanently remove{' '}
              <strong className="text-slate-900">{confirmDelete.label}</strong> from local device
              storage?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmDelete.kind === 'paper') onDeletePaper(confirmDelete.id);
                  else onDeleteAttempt(confirmDelete.id);
                  setConfirmDelete(null);
                }}
                className="rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C]"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {exportAttemptTarget && (
        <ExportResultModal
          attempt={exportAttemptTarget}
          onClose={() => setExportAttemptTarget(null)}
          onConfirmExport={onExportAttemptResult}
        />
      )}

      {bugDrawerOpen && (
        <BugReportsDrawer
          reports={bugReports}
          onClose={() => setBugDrawerOpen(false)}
          onNewReport={onOpenBugReport}
          onDownloadReport={onDownloadBugReport}
          onDownloadAllReports={onDownloadAllBugReports}
          onDeleteReport={onDeleteBugReport}
          onClearAllReports={onClearAllBugReports}
        />
      )}
    </div>
  );
};
