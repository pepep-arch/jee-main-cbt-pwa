import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  AlertTriangle,
  BarChart2,
  Bell,
  BookOpen,
  Bug,
  Check,
  ChevronDown,
  ChevronLeft,
  ClipboardCheck,
  Clock,
  Cloud,
  FileDown,
  FileUp,
  Layers,
  RotateCcw,
  Settings,
  Smartphone,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import type {
  BugReport,
  DeveloperNotification,
  ExamAttempt,
  FourthStatKind,
  ImportedAnalysis,
  InProgressExam,
  MistakeMeta,
  OfflineTestAnalysis,
  PublicPaperCategory,
  PublicPaperEntry,
  PyqCatalogEntry,
  StorageSummary,
  TestPaper,
  UserPreferences,
} from '../types/exam';
import {
  type ResultExportOptions,
  computeRemainingSeconds,
  formatCountdown,
  formatDurationShort,
} from '../utils/scoring';
import {
  FOURTH_STAT_META,
  formatFriendlyDate,
  getTimeGreeting,
} from '../utils/appPrefs';
import {
  buildCombinedTrendPoints,
  computeCombinedDashboardMetrics,
} from '../utils/offlineAnalysis';
import {
  computeSubjectOrderInsights,
  computeTimeSinkTraps,
  filterAttemptsForAnalysis,
} from '../utils/insights';
import { registerOverlayBackHandler } from '../utils/historyNav';
import { JeeLogoMark, WaveBackdrop } from './AppBrand';
import { BugReportsDrawer } from './BugReportsDrawer';
import { DeveloperUpdatesDrawer } from './DeveloperUpdatesDrawer';
import { ExportResultModal } from './ExportResultModal';
import { ImportFilesModal, type ImportActionResult } from './ImportFilesModal';
import { MistakeNotebook } from './MistakeNotebook';
import { OverallTrendChart } from './OverallTrendChart';
import { ProfileView } from './ProfileView';
import { SubjectAnalysisView } from './SubjectAnalysisView';
import { TestsView, type TestsSubView } from './TestsView';

interface DashboardProps {
  papers: TestPaper[];
  attempts: ExamAttempt[];
  offlineAnalyses: OfflineTestAnalysis[];
  analyses: ImportedAnalysis[];
  bugReports: BugReport[];
  mistakeMeta: MistakeMeta[];
  inProgress: InProgressExam | null;
  storageSummary: StorageSummary;
  userPrefs: UserPreferences;
  notifications: DeveloperNotification[];
  publicPapers: PublicPaperEntry[];
  loadingPublicPaperId?: string | null;
  pyqCatalog: PyqCatalogEntry[];
  pyqYears: readonly number[];
  authUser: FirebaseUser | null;
  syncingCloud: boolean;
  pyqCatalogIsLive: boolean;
  notificationsAreLive: boolean;
  initialTab?: 'tests' | 'analysis' | 'profile';
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onImportTestJson: (file: File) => Promise<ImportActionResult | void>;
  onImportOfflineAnalysis: (file: File) => Promise<ImportActionResult | void>;
  onDeleteOfflineAnalysis: (id: string) => Promise<void>;
  onEmailSignUp: (params: {
    email: string;
    password: string;
    username: string;
    displayName: string;
  }) => Promise<void>;
  onEmailSignIn: (params: { email: string; password: string }) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
  onCloudSignOut: () => Promise<void>;
  onSyncCloudNow: () => Promise<void>;
  onResendVerification: () => Promise<void>;
  onPublishPublicPaper: (params: {
    category: PublicPaperCategory;
    year: number;
    shiftLabel: string;
    title: string;
    badge: string;
    paper: TestPaper;
    alsoNotify: boolean;
    onProgress?: (label: string) => void;
  }) => Promise<void>;
  onTogglePublicPaperHidden: (entry: PublicPaperEntry) => Promise<void>;
  onDeletePublicPaper: (entry: PublicPaperEntry) => Promise<void>;
  onDeletePyq: (pyqId: string) => Promise<void>;
  onPublishNotification: (params: {
    badge: DeveloperNotification['badge'];
    title: string;
    body: string;
  }) => Promise<void>;
  onDeleteNotification: (notifId: string) => Promise<void>;
  onStartPaper: (paper: TestPaper) => void;
  onStartPublicPaper: (entry: PublicPaperEntry) => void;
  onLaunchReattempt: (paper: TestPaper) => void;
  onSaveMistakeMeta: (meta: MistakeMeta) => Promise<void>;
  onToggleAttemptIncludeInAnalysis: (attemptId: string) => void;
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

type BottomTab = 'tests' | 'analysis' | 'profile';
type AnalysisSubView = 'overall' | 'subject' | 'mistakes';

export const Dashboard: React.FC<DashboardProps> = ({
  papers,
  attempts,
  offlineAnalyses,
  analyses,
  bugReports,
  mistakeMeta,
  inProgress,
  storageSummary,
  userPrefs,
  notifications,
  publicPapers,
  loadingPublicPaperId = null,
  pyqCatalog,
  pyqYears,
  authUser,
  syncingCloud,
  pyqCatalogIsLive,
  notificationsAreLive,
  initialTab = 'analysis',
  onUpdatePrefs,
  onImportTestJson,
  onImportOfflineAnalysis,
  onDeleteOfflineAnalysis,
  onEmailSignUp,
  onEmailSignIn,
  onGoogleSignIn,
  onCloudSignOut,
  onSyncCloudNow,
  onResendVerification,
  onPublishPublicPaper,
  onTogglePublicPaperHidden,
  onDeletePublicPaper,
  onDeletePyq,
  onPublishNotification,
  onDeleteNotification,
  onStartPaper,
  onStartPublicPaper,
  onLaunchReattempt,
  onSaveMistakeMeta,
  onToggleAttemptIncludeInAnalysis,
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
  const [bottomTab, setBottomTab] = useState<BottomTab>(initialTab);
  const [testsMenuOpen, setTestsMenuOpen] = useState(false);
  const [testsSubView, setTestsSubView] = useState<TestsSubView>('pyqs');
  const [analysisView, setAnalysisView] = useState<AnalysisSubView>('overall');
  const [trendFilter, setTrendFilter] = useState<'all' | 'cbt' | 'offline'>('all');
  const [mistakePrefilter, setMistakePrefilter] = useState<string>('All');
  const [expandedOfflineId, setExpandedOfflineId] = useState<string | null>(null);

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importInitialMode, setImportInitialMode] = useState<'paper' | 'offline'>('paper');
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [fourthStatPickerOpen, setFourthStatPickerOpen] = useState(false);
  const [pendingAnalysisAttemptId, setPendingAnalysisAttemptId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<
    { kind: 'paper' | 'attempt' | 'offline'; id: string; label: string } | null
  >(null);
  const [exportAttemptTarget, setExportAttemptTarget] = useState<ExamAttempt | null>(null);
  const [bugDrawerOpen, setBugDrawerOpen] = useState(false);

  const analysisFileInputRef = useRef<HTMLInputElement>(null);
  const restoreFileInputRef = useRef<HTMLInputElement>(null);
  const testsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!confirmDelete) return;
    return registerOverlayBackHandler('dashboard-confirm-delete', () => setConfirmDelete(null));
  }, [confirmDelete]);

  useEffect(() => {
    if (!testsMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (testsMenuRef.current && !testsMenuRef.current.contains(e.target as Node)) {
        setTestsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [testsMenuOpen]);

  const analysisAttempts = useMemo(
    () => filterAttemptsForAnalysis(attempts),
    [attempts]
  );

  const metrics = useMemo(
    () => computeCombinedDashboardMetrics(analysisAttempts, offlineAnalyses),
    [analysisAttempts, offlineAnalyses]
  );

  const trendPoints = useMemo(
    () => buildCombinedTrendPoints(analysisAttempts, offlineAnalyses, trendFilter),
    [analysisAttempts, offlineAnalyses, trendFilter]
  );

  const timeSinkSummary = useMemo(
    () => computeTimeSinkTraps(analysisAttempts),
    [analysisAttempts]
  );

  const subjectOrderInsights = useMemo(
    () => computeSubjectOrderInsights(analysisAttempts),
    [analysisAttempts]
  );

  const combinedHistory = useMemo(() => {
    const items: Array<
      | { kind: 'cbt'; sortTs: number; attempt: ExamAttempt }
      | { kind: 'offline'; sortTs: number; offline: OfflineTestAnalysis }
    > = [];
    if (trendFilter === 'all' || trendFilter === 'cbt') {
      for (const a of attempts) items.push({ kind: 'cbt', sortTs: a.submittedAt, attempt: a });
    }
    if (trendFilter === 'all' || trendFilter === 'offline') {
      for (const o of offlineAnalyses) items.push({ kind: 'offline', sortTs: o.testDate, offline: o });
    }
    return items.sort((a, b) => b.sortTs - a.sortTs);
  }, [attempts, offlineAnalyses, trendFilter]);

  const readSet = useMemo(() => new Set(userPrefs.readNotificationIds), [userPrefs.readNotificationIds]);
  const unreadCount = notifications.filter((n) => !readSet.has(n.id)).length;

  const analysisCountByAttempt = useMemo(() => {
    const map = new Map<string, number>();
    for (const an of analyses) {
      map.set(an.attemptId, (map.get(an.attemptId) ?? 0) + 1);
    }
    return map;
  }, [analyses]);

  const greeting = getTimeGreeting(new Date().getHours());
  const dateLabel = formatFriendlyDate(new Date());

  // 4th customizable KPI stat value
  const fourthStatLabel = FOURTH_STAT_META[userPrefs.fourthStatKind].shortLabel;
  const fourthStatValue = (() => {
    switch (userPrefs.fourthStatKind) {
      case 'best_score':
        return metrics.bestScore !== null ? `${metrics.bestScore}` : '—';
      case 'study_streak':
        return `${metrics.studyStreak}d`;
      case 'focus_exits':
        return metrics.meanFocusExits.toFixed(1);
      case 'target_score':
        return `${userPrefs.targetScore}`;
    }
  })();

  const handleMarkAllRead = () => {
    onUpdatePrefs({ readNotificationIds: notifications.map((n) => n.id) });
  };

  const handleMarkOneRead = (id: string) => {
    if (readSet.has(id)) return;
    onUpdatePrefs({ readNotificationIds: [...userPrefs.readNotificationIds, id] });
  };

  return (
    <div className="relative flex min-h-screen flex-col bg-[#F4F7FC] text-[#0F172A]">
      <WaveBackdrop />

      {/* Hidden File Inputs */}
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

      {/* Persistent Top Header Bar (Ref: Screen 2) */}
      <header className="sticky top-0 z-30 border-b border-[#E6ECF5]/80 bg-[#F4F7FC]/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => {
              setBottomTab('analysis');
              setAnalysisView('overall');
              setTestsMenuOpen(false);
            }}
            className="flex items-center gap-2.5 text-left"
          >
            <JeeLogoMark size="sm" />
            <span className="font-display text-lg font-bold tracking-tight text-[#0F172A] sm:text-xl whitespace-nowrap">
              JEE CBT
            </span>
          </button>

          <div className="flex items-center gap-2">
            {/* 1. Notification Bell w/ Red Unread Dot */}
            <button
              type="button"
              onClick={() => setUpdatesOpen(true)}
              aria-label={`Developer updates${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
              title="Developer Updates"
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#E6ECF5] bg-white text-[#0F172A] shadow-2xs transition-colors hover:bg-[#F8FAFC]"
            >
              <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
              {unreadCount > 0 && (
                <span
                  className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-[#EF4444] ring-2 ring-white"
                  aria-hidden="true"
                />
              )}
            </button>

            {/* 2. Import Button */}
            <button
              type="button"
              onClick={() => {
                setImportInitialMode(bottomTab === 'tests' ? 'paper' : 'offline');
                setImportModalOpen(true);
              }}
              aria-label="Import Files"
              title="Import Test Paper or Offline Analysis"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#E6ECF5] bg-white text-[#0F172A] shadow-2xs transition-colors hover:bg-[#F8FAFC] sm:w-auto sm:gap-1.5 sm:px-3.5"
            >
              <Upload className="h-[18px] w-[18px]" aria-hidden="true" />
              <span className="hidden text-xs font-semibold sm:inline">Import</span>
            </button>

            {/* 3. Bug Report Icon */}
            <button
              type="button"
              onClick={onOpenBugReport}
              aria-label="Report a bug"
              title="Report a bug"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#E6ECF5] bg-white text-[#0F172A] shadow-2xs transition-colors hover:bg-[#F8FAFC]"
            >
              <Bug className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 mx-auto w-full max-w-5xl flex-1 space-y-5 px-4 pb-28 pt-5 sm:px-6">
        {/* Feedback Banner */}
        {feedbackMessage && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm shadow-2xs ${
              feedbackMessage.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-800'
                : feedbackMessage.type === 'warning'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
          >
            <span>{feedbackMessage.text}</span>
            <button
              type="button"
              onClick={onDismissFeedback}
              className="shrink-0 text-xs font-semibold underline underline-offset-2"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Resume Unfinished Exam Banner */}
        {inProgress && (
          <div className="flex flex-col justify-between gap-3 rounded-3xl border border-[#FDE68A] bg-[#FFFBEB] p-4 shadow-2xs sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706]" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-bold text-[#78350F]">In-Progress Test Saved</h2>
                <p className="mt-0.5 text-xs text-[#92400E]">
                  {inProgress.paperTitle} ·{' '}
                  {inProgress.timerMode === 'untimed' || inProgress.durationSeconds <= 0 ? (
                    <span className="font-mono font-semibold">Untimed Practice</span>
                  ) : (
                    <>
                      Remaining{' '}
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCountdown(
                          computeRemainingSeconds(inProgress.startedAt, inProgress.durationSeconds)
                        )}
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onResumeExam}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E3A8A]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Resume
              </button>
              {!inProgress.strictMode && (
                <button
                  type="button"
                  onClick={onDiscardInProgress}
                  className="min-h-[40px] rounded-xl border border-[#FCD34D] bg-white px-3 py-2 text-xs font-semibold text-[#92400E] hover:bg-[#FEF3C7]"
                >
                  Discard
                </button>
              )}
            </div>
          </div>
        )}

        {/* TAB: TESTS (Ref: Screen 3) */}
        {bottomTab === 'tests' && (
          <TestsView
            subView={testsSubView}
            papers={papers}
            pyqCatalog={pyqCatalog}
            publicPapers={publicPapers}
            loadingPublicPaperId={loadingPublicPaperId}
            pyqYears={pyqYears}
            cloudSignedIn={Boolean(authUser)}
            cloudEmail={authUser?.email ?? null}
            syncingCloud={syncingCloud}
            pyqCatalogIsLive={pyqCatalogIsLive}
            onStartPaper={onStartPaper}
            onStartPublicPaper={onStartPublicPaper}
            onRequestDeletePaper={(p) =>
              setConfirmDelete({ kind: 'paper', id: p.testId, label: p.title })
            }
            onOpenImportPaper={() => {
              setImportInitialMode('paper');
              setImportModalOpen(true);
            }}
            onOpenProfileCloud={() => setBottomTab('profile')}
            onSyncCloudNow={() => void onSyncCloudNow()}
          />
        )}

        {/* TAB: ANALYSIS — OVERALL (Default Home View, Ref: Screen 2) */}
        {bottomTab === 'analysis' && analysisView === 'overall' && (
          <div className="space-y-5 ui-fade-in">
            {/* Greeting Banner */}
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
                {greeting}, {userPrefs.displayName}
              </h1>
              <p className="mt-1 text-sm text-[#64748B]">{dateLabel}</p>
            </div>

            {/* 2x2 KPI Stats Grid */}
            <section aria-label="Performance summary metrics" className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
              <div className="app-card rounded-3xl p-4 sm:p-5">
                <p className="text-xs font-medium text-[#64748B] sm:text-sm">Total Attempts</p>
                <p className="mt-2 font-display text-2xl font-bold text-[#0F172A] tabular-nums sm:text-3xl">
                  {metrics.totalAttempts}
                </p>
              </div>

              <div className="app-card rounded-3xl p-4 sm:p-5">
                <p className="text-xs font-medium text-[#64748B] sm:text-sm">Avg. Score</p>
                <p className="mt-2 font-display text-2xl font-bold text-[#2563EB] tabular-nums sm:text-3xl">
                  {metrics.avgScore !== null ? (
                    <>
                      {metrics.avgScore}
                      <span className="text-lg font-semibold sm:text-xl">/{metrics.avgMaxMarks}</span>
                    </>
                  ) : (
                    '—'
                  )}
                </p>
              </div>

              <div className="app-card rounded-3xl p-4 sm:p-5">
                <p className="text-xs font-medium text-[#64748B] sm:text-sm">Avg. Accuracy</p>
                <p className="mt-2 font-display text-2xl font-bold text-[#10B981] tabular-nums sm:text-3xl">
                  {metrics.totalAttempts > 0 ? `${metrics.avgAccuracy.toFixed(1)}%` : '0.0%'}
                </p>
              </div>

              <div className="app-card relative rounded-3xl p-4 sm:p-5">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-[#64748B] sm:text-sm">{fourthStatLabel}</p>
                  <button
                    type="button"
                    onClick={() => setFourthStatPickerOpen(true)}
                    aria-label="Customize 4th stat card"
                    className="rounded-lg p-1 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                  >
                    <Settings className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <p className="mt-1.5 font-display text-2xl font-bold text-[#0F172A] tabular-nums sm:text-3xl">
                  {fourthStatValue}
                </p>
              </div>
            </section>

            {/* Overall Performance Dual-Line/Area Card */}
            <section className="app-card rounded-3xl p-5 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#0F172A] sm:text-xl">
                    Overall Performance
                  </h2>
                  <p className="mt-0.5 text-xs text-[#64748B]">Score &amp; Accuracy Trend</p>
                </div>

                {/* Segmented Toggle: Overall | Subject-wise */}
                <div
                  className="inline-flex w-fit items-center rounded-full bg-[#EEF2F8] p-1"
                  role="tablist"
                  aria-label="Analysis navigation"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={true}
                    className="min-h-[36px] rounded-full bg-[#2563EB] px-4 text-xs font-semibold text-white shadow-xs whitespace-nowrap"
                  >
                    Overall
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={false}
                    onClick={() => setAnalysisView('subject')}
                    className="min-h-[36px] rounded-full px-4 text-xs font-semibold text-[#475569] transition-colors hover:text-[#0F172A] whitespace-nowrap"
                  >
                    Subject-wise
                  </button>
                </div>
              </div>

              <div className="mt-4">
                <OverallTrendChart
                  points={trendPoints}
                  sourceFilter={trendFilter}
                  onSourceFilterChange={setTrendFilter}
                />
              </div>
            </section>

            {/* Time-Sink Traps Card (Overall, respects includeInAnalysis) */}
            {analysisAttempts.length > 0 && (
              <section className="app-card rounded-3xl p-5 sm:p-6 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FEF2F2] text-[#DC2626]">
                      <Clock className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <h2 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                        Time-Sink Traps
                      </h2>
                      <p className="text-xs text-[#64748B]">
                        Questions with &gt; 2m 30s spent yet wrong or unattempted
                      </p>
                    </div>
                  </div>
                  {timeSinkSummary.trapCount > 0 && (
                    <span className="rounded-full bg-[#FEF2F2] px-3 py-1 font-mono text-xs font-bold text-[#DC2626] tabular-nums">
                      {timeSinkSummary.trapCount} {timeSinkSummary.trapCount === 1 ? 'trap' : 'traps'}
                    </span>
                  )}
                </div>

                {timeSinkSummary.trapCount === 0 ? (
                  <p className="rounded-2xl bg-[#ECFDF5] px-4 py-3 text-xs font-medium text-[#065F46]">
                    No time-sink traps detected across your included attempts. Great time discipline!
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="rounded-2xl bg-[#F8FAFC] p-3 text-center">
                        <p className="font-display text-xl font-bold text-[#DC2626] tabular-nums">
                          {timeSinkSummary.trapCount}
                        </p>
                        <p className="text-[11px] font-medium text-[#64748B]">Trap Qs</p>
                      </div>
                      <div className="rounded-2xl bg-[#F8FAFC] p-3 text-center">
                        <p className="font-display text-xl font-bold text-[#0F172A] tabular-nums">
                          {timeSinkSummary.totalMinutesLost}m
                        </p>
                        <p className="text-[11px] font-medium text-[#64748B]">Time Lost</p>
                      </div>
                      <div className="rounded-2xl bg-[#EFF6FF] p-3 text-center">
                        <p className="font-display text-xl font-bold text-[#2563EB] tabular-nums">
                          +{timeSinkSummary.estimatedRecoverableMarks}
                        </p>
                        <p className="text-[11px] font-medium text-[#64748B]">Recoverable</p>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {timeSinkSummary.items.slice(0, 5).map((item) => {
                        const matched = analysisAttempts.find((a) => a.attemptId === item.attemptId);
                        return (
                          <button
                            key={`${item.attemptId}-${item.questionId}`}
                            type="button"
                            onClick={() => {
                              if (matched) onReviewAttempt(matched);
                            }}
                            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#EEF2F8] bg-[#F8FAFC] px-4 py-2.5 text-left transition-colors hover:border-[#BFDBFE] hover:bg-[#EFF6FF]"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold text-[#0F172A]">
                                Q.{item.qNo} · {item.subject}
                                {item.chapter ? ` · ${item.chapter}` : ''}
                              </p>
                              <p className="truncate text-[11px] text-[#64748B]">
                                {item.paperTitle} ·{' '}
                                <span
                                  className={
                                    item.status === 'wrong'
                                      ? 'font-semibold text-[#DC2626]'
                                      : 'font-semibold text-[#475569]'
                                  }
                                >
                                  {item.status === 'wrong' ? 'Wrong' : 'Skipped'}
                                </span>{' '}
                                · {item.marksLost}m impact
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
            )}

            {/* Subject Attempt-Order Insight Card (shown once 2+ included multi-subject attempts exist) */}
            {subjectOrderInsights.hasEnoughData && (
              <section className="app-card rounded-3xl p-5 sm:p-6 space-y-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
                    <Layers className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                      Subject Attempt-Order Insight
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      Average score &amp; accuracy by the order you tackled subjects
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  {subjectOrderInsights.rows.map((row, idx) => (
                    <div
                      key={row.sequenceKey}
                      className={`flex flex-col justify-between gap-2 rounded-2xl border px-4 py-3 sm:flex-row sm:items-center ${
                        idx === 0
                          ? 'border-[#BFDBFE] bg-[#EFF6FF]'
                          : 'border-[#EEF2F8] bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-sm font-bold text-[#0F172A]">
                            {row.label}
                          </span>
                          {idx === 0 && subjectOrderInsights.rows.length > 1 && (
                            <span className="rounded-full bg-[#2563EB] px-2 py-0.5 text-[10px] font-bold text-white">
                              Best Avg
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#64748B]">
                          {row.attemptCount} {row.attemptCount === 1 ? 'attempt' : 'attempts'}
                        </p>
                      </div>
                      <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
                        <span className="font-bold text-[#2563EB]">
                          {row.avgScore}/{row.avgMaxMarks}{' '}
                          <span className="text-[#64748B] font-normal">({row.avgScorePercent}%)</span>
                        </span>
                        <span className="font-bold text-[#10B981]">
                          {row.avgAccuracy.toFixed(1)}% acc
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Combined Exam History (CBT + Offline) */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                  Exam History ({combinedHistory.length})
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setMistakePrefilter('All');
                    setAnalysisView('mistakes');
                  }}
                  className="text-xs font-semibold text-[#2563EB] hover:underline"
                >
                  Mistake Notebook
                </button>
              </div>

              {combinedHistory.length === 0 ? (
                <div className="app-card rounded-3xl p-8 text-center">
                  <p className="text-sm font-semibold text-[#0F172A]">No tests recorded yet</p>
                  <p className="mt-1 text-xs text-[#64748B]">
                    Open Tests to start a CBT mock or import an Offline Analysis (.json) file.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {combinedHistory.map((item) => {
                    if (item.kind === 'cbt') {
                      const attempt = item.attempt;
                      const linkedCount = analysisCountByAttempt.get(attempt.attemptId) ?? 0;
                      return (
                        <article
                          key={attempt.attemptId}
                          className="app-card rounded-3xl p-5 transition-colors hover:border-[#CBD5E1]"
                        >
                          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                            <div className="min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-bold text-[#2563EB]">
                                  CBT
                                </span>
                                {attempt.includeInAnalysis === false && (
                                  <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-[10px] font-bold text-[#64748B]">
                                    Excluded
                                  </span>
                                )}
                                <h3 className="text-base font-bold text-[#0F172A]">
                                  {attempt.paperTitle}
                                </h3>
                              </div>
                              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#64748B] font-mono tabular-nums">
                                <span>
                                  {new Date(attempt.submittedAt).toLocaleDateString(undefined, {
                                    dateStyle: 'medium',
                                  })}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-[#2563EB]">
                                  {attempt.totalScore}/{attempt.maxMarks}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-[#10B981]">
                                  {attempt.accuracy.toFixed(1)}% acc
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{formatDurationShort(attempt.totalTimeSeconds)}</span>
                                {linkedCount > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-sans text-[#6366F1]">
                                      {linkedCount} analysis
                                    </span>
                                  </>
                                )}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => onReviewAttempt(attempt)}
                                className="min-h-[38px] rounded-xl bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] whitespace-nowrap"
                              >
                                Review
                              </button>
                              <button
                                type="button"
                                onClick={() => onToggleAttemptIncludeInAnalysis(attempt.attemptId)}
                                className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                                  attempt.includeInAnalysis === false
                                    ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB] hover:bg-[#DBEAFE]'
                                    : 'border-[#DCE5F2] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                                }`}
                              >
                                {attempt.includeInAnalysis === false ? 'Include' : 'Exclude'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setExportAttemptTarget(attempt)}
                                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#DCE5F2] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] whitespace-nowrap"
                              >
                                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                                Export
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setPendingAnalysisAttemptId(attempt.attemptId);
                                  analysisFileInputRef.current?.click();
                                }}
                                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#DCE5F2] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] whitespace-nowrap"
                              >
                                <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                                Attach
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
                                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#FEE2E2] bg-white text-[#EF4444] hover:bg-[#FEF2F2]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    }

                    const off = item.offline;
                    const expanded = expandedOfflineId === off.id;
                    return (
                      <article key={off.id} className="app-card rounded-3xl p-5">
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-bold text-[#059669]">
                                Offline
                              </span>
                              <h3 className="text-base font-bold text-[#0F172A]">{off.title}</h3>
                            </div>
                            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#64748B] font-mono tabular-nums">
                              <span>
                                {new Date(off.testDate).toLocaleDateString(undefined, {
                                  dateStyle: 'medium',
                                })}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-[#2563EB]">
                                {off.totalScore}/{off.maxMarks}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-[#10B981]">
                                {off.accuracy.toFixed(1)}% acc
                              </span>
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setExpandedOfflineId(expanded ? null : off.id)}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#DCE5F2] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                            >
                              Details
                              <ChevronDown
                                className={`h-3.5 w-3.5 transition-transform ${
                                  expanded ? 'rotate-180' : ''
                                }`}
                                aria-hidden="true"
                              />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete offline analysis ${off.title}`}
                              onClick={() =>
                                setConfirmDelete({ kind: 'offline', id: off.id, label: off.title })
                              }
                              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#FEE2E2] bg-white text-[#EF4444] hover:bg-[#FEF2F2]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {expanded && (
                          <div className="mt-4 space-y-2 border-t border-[#EEF2F8] pt-3 text-xs text-[#475569]">
                            {off.notes && <p>{off.notes}</p>}
                            {off.subjects.length > 0 && (
                              <div className="flex flex-wrap gap-3 font-mono tabular-nums">
                                {off.subjects.map((s) => (
                                  <span key={s.subject}>
                                    <strong className="font-sans text-[#0F172A]">{s.subject}:</strong>{' '}
                                    {s.score}/{s.maxMarks} ({s.accuracy.toFixed(0)}%)
                                  </span>
                                ))}
                              </div>
                            )}
                            {off.missedTopics.length > 0 && (
                              <p>
                                <strong className="text-[#0F172A]">Missed topics:</strong>{' '}
                                {off.missedTopics.map((m) => m.topic).join(', ')}
                              </p>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB: ANALYSIS — SUBJECT-WISE DRILLDOWN (Ref: Screen 4) */}
        {bottomTab === 'analysis' && analysisView === 'subject' && (
          <SubjectAnalysisView
            attempts={analysisAttempts}
            offlineAnalyses={offlineAnalyses}
            onSwitchToOverall={() => setAnalysisView('overall')}
            onOpenMistakeNotebook={(subject) => {
              setMistakePrefilter(subject);
              setAnalysisView('mistakes');
            }}
            onReviewAttempt={onReviewAttempt}
          />
        )}

        {/* TAB: ANALYSIS — MISTAKE NOTEBOOK */}
        {bottomTab === 'analysis' && analysisView === 'mistakes' && (
          <div className="space-y-4 ui-fade-in">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setAnalysisView('subject')}
                aria-label="Back to Subject Analysis"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#E6ECF5] bg-white text-[#0F172A] shadow-xs hover:bg-[#F8FAFC]"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <h1 className="font-display text-xl font-bold text-[#0F172A] sm:text-2xl">
                Mistake Notebook
              </h1>
            </div>
            <MistakeNotebook
              attempts={analysisAttempts}
              mistakeMeta={mistakeMeta}
              initialSubject={mistakePrefilter}
              initialChapter="All"
              onSaveMeta={onSaveMistakeMeta}
              onLaunchReattempt={onLaunchReattempt}
            />
          </div>
        )}

        {/* TAB: PROFILE (Ref: Screen 5) */}
        {bottomTab === 'profile' && (
          <ProfileView
            prefs={userPrefs}
            storageSummary={storageSummary}
            bugReportsCount={bugReports.length}
            authUser={authUser}
            syncingCloud={syncingCloud}
            publicPapers={publicPapers}
            pyqCatalog={pyqCatalog}
            notifications={notifications}
            pyqCatalogIsLive={pyqCatalogIsLive}
            notificationsAreLive={notificationsAreLive}
            onUpdatePrefs={onUpdatePrefs}
            onBackupData={onBackupData}
            onTriggerRestore={() => restoreFileInputRef.current?.click()}
            onOpenBugReports={() => setBugDrawerOpen(true)}
            onEmailSignUp={onEmailSignUp}
            onEmailSignIn={onEmailSignIn}
            onGoogleSignIn={onGoogleSignIn}
            onCloudSignOut={onCloudSignOut}
            onSyncCloudNow={onSyncCloudNow}
            onResendVerification={onResendVerification}
            onPublishPublicPaper={onPublishPublicPaper}
            onTogglePublicPaperHidden={onTogglePublicPaperHidden}
            onDeletePublicPaper={onDeletePublicPaper}
            onDeletePyq={onDeletePyq}
            onPublishNotification={onPublishNotification}
            onDeleteNotification={onDeleteNotification}
          />
        )}
      </main>

      {/* Strictly 3-Tab Docked White Bottom Navigation Bar + Floating Tests Popup Menu */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#E6ECF5] bg-white/95 backdrop-blur-md"
      >
        <div className="relative mx-auto grid h-[68px] max-w-5xl grid-cols-3 items-center px-3 sm:px-6">
          {/* Floating 3-option Pop-up Menu directly above Tests tab (Ref: Screen 3) */}
          {testsMenuOpen && (
            <div
              ref={testsMenuRef}
              role="menu"
              aria-label="Select test source"
              className="app-elevated-card absolute bottom-[76px] left-3 z-50 w-64 rounded-3xl p-2 ui-fade-in sm:left-6"
            >
              {(
                [
                  {
                    id: 'local' as const,
                    label: 'Local',
                    sub: 'Saved on this device',
                    icon: Smartphone,
                  },
                  {
                    id: 'cloud' as const,
                    label: 'Cloud',
                    sub: 'Synced papers',
                    icon: Cloud,
                  },
                  {
                    id: 'pyqs' as const,
                    label: 'PYQs',
                    sub: 'Year-wise official papers',
                    icon: BookOpen,
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = bottomTab === 'tests' && testsSubView === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setTestsSubView(opt.id);
                      setBottomTab('tests');
                      setTestsMenuOpen(false);
                    }}
                    className={`flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-colors ${
                      active ? 'bg-[#EFF6FF] text-[#2563EB]' : 'text-[#0F172A] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <Icon
                      className={`h-5 w-5 shrink-0 ${active ? 'text-[#2563EB]' : 'text-[#64748B]'}`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold leading-tight">{opt.label}</span>
                      <span
                        className={`block truncate text-[11px] ${
                          active ? 'text-[#2563EB]/80' : 'text-[#64748B]'
                        }`}
                      >
                        {opt.sub}
                      </span>
                    </span>
                    {active && <Check className="h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}

          {/* Tab 1: Tests */}
          <button
            type="button"
            aria-current={bottomTab === 'tests' ? 'page' : undefined}
            aria-expanded={testsMenuOpen}
            aria-haspopup="menu"
            onClick={() => setTestsMenuOpen((open) => !open)}
            className="flex h-full items-center justify-center"
          >
            <span
              className={`flex min-h-[48px] w-full max-w-[116px] flex-col items-center justify-center rounded-2xl px-3 py-1 transition-colors ${
                bottomTab === 'tests'
                  ? 'bg-[#EAF1FF] text-[#2563EB]'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
              <span className="mt-0.5 text-[11px] font-semibold">Tests</span>
            </span>
          </button>

          {/* Tab 2: Analysis */}
          <button
            type="button"
            aria-current={bottomTab === 'analysis' ? 'page' : undefined}
            onClick={() => {
              setTestsMenuOpen(false);
              setBottomTab('analysis');
              setAnalysisView('overall');
            }}
            className="flex h-full items-center justify-center"
          >
            <span
              className={`flex min-h-[48px] w-full max-w-[116px] flex-col items-center justify-center rounded-2xl px-3 py-1 transition-colors ${
                bottomTab === 'analysis'
                  ? 'bg-[#EAF1FF] text-[#2563EB]'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              <BarChart2 className="h-5 w-5" aria-hidden="true" />
              <span className="mt-0.5 text-[11px] font-semibold">Analysis</span>
            </span>
          </button>

          {/* Tab 3: Profile */}
          <button
            type="button"
            aria-current={bottomTab === 'profile' ? 'page' : undefined}
            onClick={() => {
              setTestsMenuOpen(false);
              setBottomTab('profile');
            }}
            className="flex h-full items-center justify-center"
          >
            <span
              className={`flex min-h-[48px] w-full max-w-[116px] flex-col items-center justify-center rounded-2xl px-3 py-1 transition-colors ${
                bottomTab === 'profile'
                  ? 'bg-[#EAF1FF] text-[#2563EB]'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              <User className="h-5 w-5" aria-hidden="true" />
              <span className="mt-0.5 text-[11px] font-semibold">Profile</span>
            </span>
          </button>
        </div>
      </nav>

      {/* Quick 4th Stat Card Picker Modal */}
      {fourthStatPickerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-label="Customize 4th Stat Card"
            onClick={() => setFourthStatPickerOpen(false)}
          >
            <div
              className="w-full max-w-sm max-h-[85dvh] overflow-y-auto rounded-3xl bg-white p-6 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="font-display text-lg font-bold text-[#0F172A]">
                Customize 4th Stat Card
              </h3>
              <div className="mt-4 space-y-2">
                {(['best_score', 'study_streak', 'focus_exits', 'target_score'] as FourthStatKind[]).map(
                  (kind) => {
                    const meta = FOURTH_STAT_META[kind];
                    const active = userPrefs.fourthStatKind === kind;
                    return (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => {
                          onUpdatePrefs({ fourthStatKind: kind });
                          setFourthStatPickerOpen(false);
                        }}
                        className={`w-full rounded-2xl border p-3.5 text-left transition-colors ${
                          active
                            ? 'border-[#2563EB] bg-[#F8FBFF]'
                            : 'border-[#E6ECF5] hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <p className="text-sm font-bold text-[#0F172A]">{meta.label}</p>
                        <p className="mt-0.5 text-xs text-[#64748B]">{meta.description}</p>
                      </button>
                    );
                  }
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Confirm Delete Modal */}
      {confirmDelete &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-title"
            onClick={() => setConfirmDelete(null)}
          >
            <div
              className="w-full max-w-md max-h-[85dvh] overflow-y-auto rounded-3xl bg-white p-6 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 id="confirm-delete-title" className="font-display text-base font-bold text-[#0F172A]">
                Confirm Deletion
              </h3>
              <p className="mt-2 text-sm text-[#64748B]">
                Permanently remove <strong className="text-[#0F172A]">{confirmDelete.label}</strong>{' '}
                from this device?
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(null)}
                  className="min-h-[40px] rounded-xl border border-[#DCE5F2] bg-white px-4 py-2 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (confirmDelete.kind === 'paper') onDeletePaper(confirmDelete.id);
                    else if (confirmDelete.kind === 'attempt') onDeleteAttempt(confirmDelete.id);
                    else void onDeleteOfflineAnalysis(confirmDelete.id);
                    setConfirmDelete(null);
                  }}
                  className="min-h-[40px] rounded-xl bg-[#EF4444] px-4 py-2 text-xs font-semibold text-white hover:bg-[#DC2626]"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Unified Import Files Modal (Ref: Screen 7) */}
      {importModalOpen && (
        <ImportFilesModal
          initialMode={importInitialMode}
          showSampleTemplatesBanner={!userPrefs.hasUsedSampleTemplates}
          onClose={() => setImportModalOpen(false)}
          onImportTestPaper={onImportTestJson}
          onImportOfflineAnalysis={onImportOfflineAnalysis}
          onDownloadSampleTest={onDownloadSampleTest}
          onDownloadSampleAnalysis={onDownloadSampleAnalysis}
          onConsumeSampleTemplates={() => onUpdatePrefs({ hasUsedSampleTemplates: true })}
        />
      )}

      {/* Developer Updates Drawer (Ref: Screen 6) */}
      {updatesOpen && (
        <DeveloperUpdatesDrawer
          notifications={notifications}
          readIds={userPrefs.readNotificationIds}
          onMarkAllRead={handleMarkAllRead}
          onMarkOneRead={handleMarkOneRead}
          onClose={() => setUpdatesOpen(false)}
        />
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
