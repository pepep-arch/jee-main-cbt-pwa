import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, MotionConfig } from 'motion/react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart2,
  Bell,
  BookOpen,
  Bug,
  Check,
  ChevronDown,
  ClipboardCheck,
  Clock,
  Cloud,
  FileDown,
  FileText,
  FileUp,
  HardDrive,
  Layers,
  Loader2,
  NotebookPen,
  RotateCcw,
  Settings,
  Smartphone,
  Sparkles,
  Trash2,
  TrendingDown,
  Upload,
  User,
  Zap,
} from 'lucide-react';
import type {
  BugReport,
  CustomFolder,
  CustomFolderItem,
  DeveloperNotification,
  ExamAttempt,
  FolderColorKey,
  FourthStatKind,
  ImportedAnalysis,
  InProgressExam,
  MistakeMeta,
  MistakeReasonTag,
  OfflineTestAnalysis,
  PublicPaperCategory,
  PublicPaperEntry,
  PyqCatalogEntry,
  StorageSummary,
  TestPaper,
  UserPreferences,
  UserRequestItem,
  UserRequestKind,
  UserRequestStatus,
} from '../types/exam';
import {
  type ResultExportOptions,
  MISC_TEST_CATEGORY_LABEL,
  computeRemainingSeconds,
  filterStandard300MarkOffline,
  formatCountdown,
  ATTEMPT_CATEGORY_LABELS,
  formatDurationShort,
  formatPartialAttemptBadge,
  isStandard300MarkExam,
  resolveAttemptCategory,
} from '../utils/scoring';
import {
  FOURTH_STAT_META,
  formatFriendlyDate,
  getTimeGreeting,
} from '../utils/appPrefs';
import {
  buildCombinedSubjectBreakdown,
  computeCombinedDashboardMetrics,
} from '../utils/offlineAnalysis';
import {
  type TrendCategoryFilter,
  buildCategoryTrendPoints,
} from '../utils/categoryAnalytics';
import {
  type AnalysisTimeWindow,
  computeCrossAttemptAnalytics,
  computeFocusRecommendations,
  filterCombinedByTimeWindow,
} from '../utils/analytics';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import {
  computeSubjectOrderInsights,
  computeTimeSinkTraps,
  filterAttemptsForOverallAnalysis,
  filterAttemptsForSubjectAnalysis,
} from '../utils/insights';
import { registerOverlayBackHandler } from '../utils/historyNav';
import {
  hasNativeAllFilesAccess,
  hasNativeBackupFolderSupport,
  requestNativeAllFilesAccess,
} from '../utils/fileDownload';
import {
  hasNativeNotificationPermission,
  hasNativeNotificationsBridge,
  requestNativeNotificationPermission,
} from '../utils/appNotifications';
import { JeeLogoMark, WaveBackdrop } from './AppBrand';
import {
  buildDailyRetryQueue,
  buildMistakeNotebook,
  computeMistakeSummary,
  computeReasonMarksCost,
  countReviewedToday,
  filterItemsBySrsScope,
  getExamCountdown,
  isDueForSrs,
} from '../utils/mistakeNotebook';
import { countSavedQuestionsAcrossFolders } from '../utils/customFolders';
import type { ImportActionResult } from './ImportFilesModal';
import { OverallTrendChart } from './OverallTrendChart';
import type { TestsSubView } from './TestsView';
import type { MaintenanceStatus } from '../utils/maintenance';

const BugReportsDrawer = lazy(() =>
  import('./BugReportsDrawer').then((m) => ({ default: m.BugReportsDrawer }))
);
const CategoryAnalyticsView = lazy(() =>
  import('./CategoryAnalyticsView').then((m) => ({ default: m.CategoryAnalyticsView }))
);
const ChapterTopicAnalyticsView = lazy(() =>
  import('./ChapterTopicAnalyticsView').then((m) => ({ default: m.ChapterTopicAnalyticsView }))
);
const CompareAttemptsModal = lazy(() =>
  import('./CompareAttemptsModal').then((m) => ({ default: m.CompareAttemptsModal }))
);
const CustomFoldersView = lazy(() =>
  import('./CustomFoldersView').then((m) => ({ default: m.CustomFoldersView }))
);
const DeveloperUpdatesDrawer = lazy(() =>
  import('./DeveloperUpdatesDrawer').then((m) => ({ default: m.DeveloperUpdatesDrawer }))
);
const ExportResultModal = lazy(() =>
  import('./ExportResultModal').then((m) => ({ default: m.ExportResultModal }))
);
const ImportFilesModal = lazy(() =>
  import('./ImportFilesModal').then((m) => ({ default: m.ImportFilesModal }))
);
const MistakeNotebook = lazy(() =>
  import('./MistakeNotebook').then((m) => ({ default: m.MistakeNotebook }))
);
const ProfileView = lazy(() =>
  import('./ProfileView').then((m) => ({ default: m.ProfileView }))
);
const SubjectAnalysisView = lazy(() =>
  import('./SubjectAnalysisView').then((m) => ({ default: m.SubjectAnalysisView }))
);
const SyllabusTracker = lazy(() =>
  import('./SyllabusTracker').then((m) => ({ default: m.SyllabusTracker }))
);
const TestsView = lazy(() =>
  import('./TestsView').then((m) => ({ default: m.TestsView }))
);

interface DashboardProps {
  papers: TestPaper[];
  attempts: ExamAttempt[];
  offlineAnalyses: OfflineTestAnalysis[];
  analyses: ImportedAnalysis[];
  bugReports: BugReport[];
  mistakeMeta: MistakeMeta[];
  customFolders?: CustomFolder[];
  inProgress: InProgressExam | null;
  storageSummary: StorageSummary;
  userPrefs: UserPreferences;
  notifications: DeveloperNotification[];
  publicPapers: PublicPaperEntry[];
  loadingPublicPaperId?: string | null;
  staticPyqCatalog?: PyqCatalogEntry[];
  pyqCatalog: PyqCatalogEntry[];
  pyqYears: readonly number[];
  authUser: FirebaseUser | null;
  syncingCloud: boolean;
  pyqCatalogIsLive: boolean;
  notificationsAreLive: boolean;
  initialTab?: 'tests' | 'analysis' | 'mistakes' | 'profile';
  onDownloadAll2026Pyqs?: () => Promise<void>;
  downloadingAllPyqs?: boolean;
  pyqDownloadProgress?: { done: number; total: number } | null;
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
  userRequests: UserRequestItem[];
  userRequestsLoading: boolean;
  onSubmitUserRequest: (params: {
    kind: UserRequestKind;
    title: string;
    details: string;
    examMeta?: string;
  }) => Promise<void>;
  onRefreshUserRequests: () => Promise<void>;
  onUpdateUserRequestStatus: (params: {
    requestId: string;
    status: UserRequestStatus;
    adminNote?: string;
  }) => Promise<void>;
  onDeleteUserRequest: (requestId: string) => Promise<void>;
  maintenanceStatus?: MaintenanceStatus;
  maintenanceEnvOverride?: boolean;
  onSaveMaintenanceStatus?: (params: {
    maintenanceMode: boolean;
    message: string;
    eta?: string;
    minSupportedVersion?: string;
  }) => Promise<void>;
  onStartPaper: (paper: TestPaper) => void;
  onStartPublicPaper: (entry: PublicPaperEntry) => void;
  onStartPyqEntry?: (entry: PyqCatalogEntry) => void;
  onLaunchReattempt: (paper: TestPaper) => void;
  onSaveMistakeMeta: (meta: MistakeMeta) => Promise<void>;
  onCreateCustomFolder?: (params: { name: string; color: FolderColorKey }) => Promise<CustomFolder>;
  onUpdateCustomFolder?: (folder: CustomFolder) => Promise<void>;
  onDeleteCustomFolder?: (folderId: string) => Promise<void>;
  onSaveQuestionToFolders?: (item: CustomFolderItem, selectedFolderIds: string[]) => Promise<void>;
  onRemoveItemFromFolder?: (folderId: string, metaId: string) => Promise<void>;
  onToggleAttemptIncludeInAnalysis: (attemptId: string) => void;
  onResumeExam: () => void;
  onDiscardInProgress: () => void;
  onDeletePaper: (testId: string) => void;
  onReviewAttempt: (attempt: ExamAttempt) => void;
  onReviewOffline: (offline: OfflineTestAnalysis) => void;
  onExportAttemptResult: (attempt: ExamAttempt, options?: ResultExportOptions) => void;
  onImportAnalysisForAttempt: (attemptId: string, file: File) => Promise<boolean | void>;
  onDeleteAttempt: (attemptId: string) => void;
  onDownloadSampleTest: () => void;
  onDownloadSampleAnalysis: () => void;
  onBackupData: () => Promise<void>;
  onRunAutoBackupNow?: () => Promise<import('../utils/appNotifications').AutoBackupMeta | null>;
  onRestoreData: (file: File) => Promise<void>;
  onOpenBugReport: () => void;
  onDownloadBugReport: (report: BugReport) => void;
  onDownloadAllBugReports: () => void;
  onDeleteBugReport: (reportId: string) => void;
  onClearAllBugReports: () => void;
  feedbackMessage: { type: 'success' | 'warning' | 'error'; text: string } | null;
  onDismissFeedback: () => void;
}

type BottomTab = 'tests' | 'analysis' | 'mistakes' | 'profile';
type AnalysisSubView = 'overall' | 'categories' | 'chapters' | 'subject' | 'syllabus';

export const Dashboard: React.FC<DashboardProps> = ({
  papers,
  attempts,
  offlineAnalyses,
  analyses,
  bugReports,
  mistakeMeta,
  customFolders = [],
  inProgress,
  storageSummary,
  userPrefs,
  notifications,
  publicPapers,
  loadingPublicPaperId = null,
  staticPyqCatalog = [],
  pyqCatalog,
  pyqYears,
  authUser,
  syncingCloud,
  pyqCatalogIsLive,
  notificationsAreLive,
  initialTab = 'analysis',
  onDownloadAll2026Pyqs,
  downloadingAllPyqs = false,
  pyqDownloadProgress = null,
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
  userRequests,
  userRequestsLoading,
  onSubmitUserRequest,
  onRefreshUserRequests,
  onUpdateUserRequestStatus,
  onDeleteUserRequest,
  maintenanceStatus,
  maintenanceEnvOverride,
  onSaveMaintenanceStatus,
  onStartPaper,
  onStartPublicPaper,
  onStartPyqEntry,
  onLaunchReattempt,
  onSaveMistakeMeta,
  onCreateCustomFolder,
  onUpdateCustomFolder,
  onDeleteCustomFolder,
  onSaveQuestionToFolders,
  onRemoveItemFromFolder,
  onToggleAttemptIncludeInAnalysis,
  onResumeExam,
  onDiscardInProgress,
  onDeletePaper,
  onReviewAttempt,
  onReviewOffline,
  onExportAttemptResult,
  onImportAnalysisForAttempt,
  onDeleteAttempt,
  onDownloadSampleTest,
  onDownloadSampleAnalysis,
  onBackupData,
  onRunAutoBackupNow,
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
  const [profileSubView, setProfileSubView] = useState<'main' | 'files'>('main');
  const savedFolderQuestionsCount = useMemo(
    () => countSavedQuestionsAcrossFolders(customFolders),
    [customFolders]
  );
  const totalComparableCount = attempts.length + offlineAnalyses.length;
  useEffect(() => {
    window.scrollTo({ top: 0 });
    if (bottomTab !== 'profile') {
      setProfileSubView('main');
    }
  }, [bottomTab]);
  const [testsMenuOpen, setTestsMenuOpen] = useState(false);
  const [testsSubView, setTestsSubView] = useState<TestsSubView>('pyqs');
  const [analysisView, setAnalysisView] = useState<AnalysisSubView>('overall');
  const [timeWindow, setTimeWindow] = useState<AnalysisTimeWindow>('all');
  const [trendFilter, setTrendFilter] = useState<TrendCategoryFilter>('all');
  const [mistakePrefilter, setMistakePrefilter] = useState<string>('All');
  const [mistakeChapterPrefilter, setMistakeChapterPrefilter] = useState<string>('All');
  const [mistakeReasonPrefilter, setMistakeReasonPrefilter] = useState<MistakeReasonTag | 'All'>('All');
  const [mistakeStatusPrefilter, setMistakeStatusPrefilter] = useState<
    'all' | 'wrong' | 'unattempted' | 'partial' | 'bookmarked' | 'mastered'
  >('all');
  const [expandedOfflineId, setExpandedOfflineId] = useState<string | null>(null);
  const [expandedOfflineTopicsIds, setExpandedOfflineTopicsIds] = useState<Set<string>>(
    () => new Set()
  );

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importInitialMode, setImportInitialMode] = useState<'paper' | 'offline'>('paper');
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [fourthStatPickerOpen, setFourthStatPickerOpen] = useState(false);
  const [pendingAnalysisAttemptId, setPendingAnalysisAttemptId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<
    { kind: 'paper' | 'attempt' | 'offline'; id: string; label: string } | null
  >(null);
  const [exportAttemptTarget, setExportAttemptTarget] = useState<ExamAttempt | null>(null);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [subjectViewInitial, setSubjectViewInitial] = useState<string | null>(null);
  const [historyCategoryFilter, setHistoryCategoryFilter] = useState<
    'all' | 'gtm' | 'pyq' | 'misc'
  >('all');
  const [historyGtmSubFilter, setHistoryGtmSubFilter] = useState<
    'all' | 'gtm_official' | 'gtm_igtm'
  >('all');
  const [dailyRetryNonce, setDailyRetryNonce] = useState(0);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);
  const [bugDrawerOpen, setBugDrawerOpen] = useState(false);
  const [nativeSetupDismissed, setNativeSetupDismissed] = useState(false);
  const [nativeStorageGranted, setNativeStorageGranted] = useState<boolean | null>(() =>
    hasNativeAllFilesAccess()
  );
  const [nativeNotifGranted, setNativeNotifGranted] = useState<boolean | null>(() =>
    hasNativeNotificationPermission()
  );

  const analysisFileInputRef = useRef<HTMLInputElement>(null);
  const restoreFileInputRef = useRef<HTMLInputElement>(null);
  const testsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const syncNativePerms = () => {
      setNativeStorageGranted(hasNativeAllFilesAccess());
      setNativeNotifGranted(hasNativeNotificationPermission());
    };
    window.addEventListener('jee-cbt-native-permissions-changed', syncNativePerms);
    window.addEventListener('focus', syncNativePerms);
    return () => {
      window.removeEventListener('jee-cbt-native-permissions-changed', syncNativePerms);
      window.removeEventListener('focus', syncNativePerms);
    };
  }, []);

  useBodyScrollLock(fourthStatPickerOpen || Boolean(confirmDelete));

  useEffect(() => {
    if (!confirmDelete) return;
    return registerOverlayBackHandler('dashboard-confirm-delete', () => setConfirmDelete(null));
  }, [confirmDelete]);

  useEffect(() => {
    if (!fourthStatPickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFourthStatPickerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const unregister = registerOverlayBackHandler('dashboard-stat-picker', () =>
      setFourthStatPickerOpen(false)
    );
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unregister();
    };
  }, [fourthStatPickerOpen]);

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
    () => filterAttemptsForSubjectAnalysis(attempts),
    [attempts]
  );

  const windowed = useMemo(
    () => filterCombinedByTimeWindow(analysisAttempts, offlineAnalyses, timeWindow),
    [analysisAttempts, offlineAnalyses, timeWindow]
  );

  const windowedAttempts = windowed.attempts;
  const windowedOffline = windowed.offlineAnalyses;

  // Overall 300-mark analysis strictly excludes partial-subject and non-300-mark exams
  const overallAttempts = useMemo(
    () => filterAttemptsForOverallAnalysis(windowedAttempts),
    [windowedAttempts]
  );
  const overallOffline = useMemo(
    () => filterStandard300MarkOffline(windowedOffline),
    [windowedOffline]
  );
  const excludedMiscCount =
    windowedAttempts.length - overallAttempts.length +
    (windowedOffline.length - overallOffline.length);

  // Subject-wise, Chapter/Topic-wise, Syllabus & Mistake Notebook still include ALL exams
  const crossAnalytics = useMemo(
    () => computeCrossAttemptAnalytics(windowedAttempts),
    [windowedAttempts]
  );

  const subjectViews = useMemo(
    () => buildCombinedSubjectBreakdown(windowedAttempts, windowedOffline),
    [windowedAttempts, windowedOffline]
  );

  const metrics = useMemo(
    () => computeCombinedDashboardMetrics(overallAttempts, overallOffline),
    [overallAttempts, overallOffline]
  );

  const isOnOverallAnalysis = bottomTab === 'analysis' && analysisView === 'overall';

  const trendPoints = useMemo(
    () =>
      isOnOverallAnalysis
        ? buildCategoryTrendPoints(overallAttempts, overallOffline, trendFilter)
        : [],
    [isOnOverallAnalysis, overallAttempts, overallOffline, trendFilter]
  );

  const timeSinkSummary = useMemo(
    () =>
      isOnOverallAnalysis
        ? computeTimeSinkTraps(windowedAttempts, { subjectAware: true })
        : {
            thresholdSeconds: 0,
            trapCount: 0,
            totalSecondsLost: 0,
            totalMinutesLost: 0,
            estimatedRecoverableMarks: 0,
            items: [],
          },
    [isOnOverallAnalysis, windowedAttempts]
  );

  const subjectOrderInsights = useMemo(
    () =>
      isOnOverallAnalysis
        ? computeSubjectOrderInsights(overallAttempts)
        : {
            totalIncludedAttempts: 0,
            hasEnoughData: false,
            rows: [],
            bestRow: null,
          },
    [isOnOverallAnalysis, overallAttempts]
  );

  const focusRecommendations = useMemo(
    () =>
      isOnOverallAnalysis
        ? computeFocusRecommendations(crossAnalytics, { maxChapters: 3, maxTopics: 4 })
        : {
            weakChapters: [],
            focusTopics: [],
            totalWeakChapters: 0,
            totalWeakTopics: 0,
            totalTimeOnWeakChaptersSec: 0,
          },
    [isOnOverallAnalysis, crossAnalytics]
  );

  // Pass ALL attempts (including includeInAnalysis === false drills) so originMetaId re-attempts update Mistake Notebook
  const mistakeNotebookItems = useMemo(
    () => buildMistakeNotebook(attempts, mistakeMeta, offlineAnalyses, papers),
    [attempts, mistakeMeta, offlineAnalyses, papers]
  );

  const [dayTick, setDayTick] = useState(0);

  useEffect(() => {
    const refreshIfNewDay = () => setDayTick((t) => t + 1);
    const now = new Date();
    const nextMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      0,
      0,
      5
    );
    const msUntilMidnight = Math.max(1000, nextMidnight.getTime() - now.getTime());
    const timer = window.setTimeout(refreshIfNewDay, msUntilMidnight);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshIfNewDay();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [dayTick]);

  const currentNowMs = useMemo(() => {
    void dayTick;
    return Date.now();
  }, [dayTick]);

  const currentDayKey = useMemo(() => {
    const d = new Date(currentNowMs);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  }, [currentNowMs]);

  const mistakeSummary = useMemo(
    () => computeMistakeSummary(mistakeNotebookItems, currentNowMs),
    [mistakeNotebookItems, currentNowMs]
  );

  const reasonMarksCost = useMemo(
    () => computeReasonMarksCost(mistakeNotebookItems),
    [mistakeNotebookItems]
  );

  const sillyMistakeCost = useMemo(
    () => reasonMarksCost.find((r) => r.tag === 'Silly Mistake') ?? null,
    [reasonMarksCost]
  );

  const isOnSyllabusView = bottomTab === 'analysis' && analysisView === 'syllabus';

  const allTimeCrossAnalytics = useMemo(() => {
    if (!isOnSyllabusView) {
      return crossAnalytics;
    }
    if (timeWindow === 'all') {
      return crossAnalytics;
    }
    return computeCrossAttemptAnalytics(analysisAttempts);
  }, [isOnSyllabusView, timeWindow, crossAnalytics, analysisAttempts]);

  const dailyRetryGoal = Math.max(5, Math.min(30, userPrefs.dailyRetryGoal ?? 10));
  const [dailyGoalPickerOpen, setDailyGoalPickerOpen] = useState(false);

  const dailyRetryPreview = useMemo(() => {
    const { queue, dueCount, starredFillCount, activeFillCount } = buildDailyRetryQueue(
      mistakeNotebookItems,
      currentNowMs,
      dailyRetryGoal
    );
    return {
      dueCount,
      starredFillCount,
      activeFillCount,
      totalCount: queue.length,
    };
  }, [mistakeNotebookItems, currentNowMs, dailyRetryGoal]);

  const reviewedTodayCount = useMemo(
    () => countReviewedToday(mistakeNotebookItems, currentNowMs),
    [mistakeNotebookItems, currentNowMs]
  );
  const examCountdown = useMemo(
    () => getExamCountdown(userPrefs.targetExamDate, userPrefs.targetExam, currentNowMs),
    [userPrefs.targetExamDate, userPrefs.targetExam, currentNowMs]
  );

  const mistakeBadgeCount = useMemo(() => {
    if (!userPrefs.mistakeSrsEnabled) return mistakeSummary.totalActive;
    const scopedPool = filterItemsBySrsScope(
      mistakeNotebookItems,
      userPrefs.srsScope ?? 'starred'
    );
    return scopedPool.filter((i) => isDueForSrs(i, currentNowMs)).length;
  }, [
    userPrefs.mistakeSrsEnabled,
    userPrefs.srsScope,
    mistakeSummary.totalActive,
    mistakeNotebookItems,
    currentNowMs,
  ]);

  const bookmarkedCount = mistakeSummary.bookmarkedCount;

  const openMistakeLibrary = (opts?: {
    subject?: string;
    chapter?: string;
    status?: 'all' | 'wrong' | 'unattempted' | 'partial' | 'bookmarked' | 'mastered';
    reasonTag?: MistakeReasonTag | 'All';
  }) => {
    setMistakePrefilter(opts?.subject ?? 'All');
    setMistakeChapterPrefilter(opts?.chapter ?? 'All');
    setMistakeStatusPrefilter(opts?.status ?? 'all');
    setMistakeReasonPrefilter(opts?.reasonTag ?? 'All');
    setBottomTab('mistakes');
  };

  const handleExportSummaryPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    setPdfNotice(null);
    try {
      const { exportAnalyticsSummaryPdfReport } = await import('../utils/pdfReport');
      const outcome = await exportAnalyticsSummaryPdfReport({
        displayName: userPrefs.displayName,
        timeWindow,
        metrics,
        crossAnalytics,
        subjectViews,
        timeSinks: timeSinkSummary,
        attempts: overallAttempts,
        offlineAnalyses: overallOffline,
      });
      if (outcome !== 'cancelled') {
        setPdfNotice(outcome === 'shared' ? 'PDF ready to share' : 'PDF report downloaded');
        window.setTimeout(() => setPdfNotice(null), 3000);
      }
    } catch {
      setPdfNotice('Could not generate PDF');
      window.setTimeout(() => setPdfNotice(null), 3000);
    } finally {
      setExportingPdf(false);
    }
  };

  const combinedHistory = useMemo(() => {
    if (!isOnOverallAnalysis) return [];
    const matchesCategory = (cat: 'gtm_official' | 'gtm_igtm' | 'pyq' | 'misc') => {
      if (historyCategoryFilter === 'all') return true;
      if (historyCategoryFilter === 'gtm') {
        if (historyGtmSubFilter === 'all') {
          return cat === 'gtm_official' || cat === 'gtm_igtm';
        }
        return cat === historyGtmSubFilter;
      }
      return cat === historyCategoryFilter;
    };

    const items: Array<
      | { kind: 'cbt'; sortTs: number; attempt: ExamAttempt }
      | { kind: 'offline'; sortTs: number; offline: OfflineTestAnalysis }
    > = [];
    for (const a of attempts) {
      const cat = resolveAttemptCategory(a);
      if (matchesCategory(cat)) {
        items.push({ kind: 'cbt', sortTs: a.submittedAt, attempt: a });
      }
    }
    for (const o of offlineAnalyses) {
      const cat = !isStandard300MarkExam(o)
        ? 'misc'
        : resolveAttemptCategory({
            paperTitle: o.title,
            maxMarks: o.maxMarks,
            examType: o.examType,
          });
      if (matchesCategory(cat)) {
        items.push({ kind: 'offline', sortTs: o.testDate, offline: o });
      }
    }
    return items.sort((a, b) => b.sortTs - a.sortTs);
  }, [isOnOverallAnalysis, attempts, offlineAnalyses, historyCategoryFilter, historyGtmSubFilter]);

  const readSet = useMemo(() => new Set(userPrefs.readNotificationIds), [userPrefs.readNotificationIds]);
  const unreadCount = useMemo(
    () => notifications.filter((n) => !readSet.has(n.id)).length,
    [notifications, readSet]
  );

  const analysisCountByAttempt = useMemo(() => {
    const map = new Map<string, number>();
    for (const an of analyses) {
      map.set(an.attemptId, (map.get(an.attemptId) ?? 0) + 1);
    }
    return map;
  }, [analyses]);

  const greeting = useMemo(
    () => getTimeGreeting(new Date(currentNowMs).getHours()),
    [currentNowMs]
  );
  const dateLabel = useMemo(
    () => formatFriendlyDate(new Date(currentNowMs)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentDayKey]
  );

  const allTimeMetrics = useMemo(() => {
    if (
      timeWindow === 'all' &&
      overallAttempts.length === analysisAttempts.length &&
      overallOffline.length === offlineAnalyses.length
    ) {
      return metrics;
    }
    return computeCombinedDashboardMetrics(analysisAttempts, offlineAnalyses);
  }, [timeWindow, overallAttempts.length, overallOffline.length, metrics, analysisAttempts, offlineAnalyses]);

  // 4th customizable KPI stat value
  const fourthStatLabel = FOURTH_STAT_META[userPrefs.fourthStatKind].shortLabel;
  const fourthStatValue = (() => {
    switch (userPrefs.fourthStatKind) {
      case 'best_score':
        return metrics.bestScore !== null ? `${metrics.bestScore}/${metrics.bestMaxMarks}` : '—';
      case 'study_streak':
        return `${allTimeMetrics.studyStreak}d`;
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
    <div className="relative flex min-h-[100dvh] flex-col bg-[#F4F7FC] text-[#0F172A]">
      <WaveBackdrop />

      {/* Hidden File Inputs */}
      <input
        ref={analysisFileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Import saved analysis file"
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
        aria-label="Restore backup file"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) await onRestoreData(file);
        }}
      />

      {/* Persistent Top Header Bar (Ref: Screen 2) */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] pt-[var(--safe-top)]">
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
      <main className="relative z-10 mx-auto w-full min-w-0 max-w-5xl flex-1 space-y-5 px-4 pt-5 pb-[calc(7.5rem+env(safe-area-inset-bottom))] sm:px-6">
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
                          computeRemainingSeconds(
                            inProgress.startedAt,
                            inProgress.durationSeconds,
                            Date.now(),
                            inProgress.totalPausedMs ?? 0,
                            inProgress.pausedAt ?? null
                          )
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

        {!nativeSetupDismissed &&
          ((hasNativeBackupFolderSupport() && nativeStorageGranted === false) ||
            (hasNativeNotificationsBridge() && nativeNotifGranted === false)) && (
            <div className="mb-5 flex flex-col justify-between gap-3 rounded-3xl border border-[#BFDBFE] bg-[#EFF6FF] p-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <HardDrive className="mt-0.5 h-5 w-5 shrink-0 text-[#2563EB]" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#1E3A8A]">
                    Finish setting up backups &amp; alerts
                  </p>
                  <p className="mt-0.5 text-xs text-[#334155]">
                    {nativeStorageGranted === false && nativeNotifGranted === false
                      ? 'Allow All Files Access for Internal storage/jee cbt/backup & exports, and turn on Notifications for daily updates.'
                      : nativeStorageGranted === false
                        ? 'Allow All Files Access so daily backups and exports save to Internal storage/jee cbt/.'
                        : 'Turn on Notifications for daily backup confirmations, new PYQs, and revision alerts.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {hasNativeBackupFolderSupport() && nativeStorageGranted === false && (
                  <button
                    type="button"
                    onClick={() => requestNativeAllFilesAccess()}
                    className="min-h-[38px] rounded-xl bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1E3A8A]"
                  >
                    Grant Storage
                  </button>
                )}
                {hasNativeNotificationsBridge() && nativeNotifGranted === false && (
                  <button
                    type="button"
                    onClick={() => requestNativeNotificationPermission()}
                    className="min-h-[38px] rounded-xl border border-[#93C5FD] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1E3A8A] hover:bg-[#DBEAFE]"
                  >
                    Allow Alerts
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNativeSetupDismissed(true)}
                  className="min-h-[38px] rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[#64748B] hover:text-[#0F172A]"
                >
                  Later
                </button>
              </div>
            </div>
          )}

        {/* TAB: TESTS (Ref: Screen 3) */}
        {bottomTab === 'tests' && (
          <Suspense
            fallback={
              <div className="app-card rounded-3xl p-6 text-center text-sm font-medium text-[#64748B]">
                Loading tests…
              </div>
            }
          >
            <TestsView
              subView={testsSubView}
              onChangeSubView={setTestsSubView}
              papers={papers}
              attempts={attempts}
              staticPyqCatalog={staticPyqCatalog}
              pyqCatalog={pyqCatalog}
              publicPapers={publicPapers}
              loadingPublicPaperId={loadingPublicPaperId}
              pyqYears={pyqYears}
              cloudSignedIn={Boolean(authUser)}
              storageMode={userPrefs.storageMode}
              cloudEmail={authUser?.email ?? null}
              syncingCloud={syncingCloud}
              pyqCatalogIsLive={pyqCatalogIsLive}
              onStartPaper={onStartPaper}
              onStartPublicPaper={onStartPublicPaper}
              onStartPyqEntry={onStartPyqEntry}
              onRequestDeletePaper={(p) =>
                setConfirmDelete({ kind: 'paper', id: p.testId, label: p.title })
              }
              onOpenImportPaper={() => {
                setImportInitialMode('paper');
                setImportModalOpen(true);
              }}
              onDownloadAll2026Pyqs={onDownloadAll2026Pyqs}
              downloadingAllPyqs={downloadingAllPyqs}
              pyqDownloadProgress={pyqDownloadProgress}
              bookmarkedCount={bookmarkedCount}
              onOpenBookmarked={() => openMistakeLibrary({ status: 'bookmarked' })}
              onOpenProfileCloud={() => setBottomTab('profile')}
              onSyncCloudNow={() => void onSyncCloudNow()}
            />
          </Suspense>
        )}

        {/* TAB: ANALYSIS — OVERALL (Default Home View, Ref: Screen 2) */}
        {bottomTab === 'analysis' && analysisView === 'overall' && (
          <MotionConfig reducedMotion="user">
          <div className="space-y-5 ui-fade-in">
            {/* Greeting Banner + Time-Window Selector + Export PDF */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
                  {greeting}, {userPrefs.displayName}
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <p className="text-sm text-[#64748B]">{dateLabel}</p>
                  {examCountdown && (
                    <button
                      type="button"
                      onClick={() => setBottomTab('profile')}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors ${
                        examCountdown.isPast
                          ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] hover:bg-[#FEF3C7]'
                          : examCountdown.isToday
                            ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                            : 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A] hover:bg-[#DBEAFE]'
                      }`}
                    >
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {examCountdown.label}
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="tablist"
                  aria-label="Analysis time window"
                  className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-2xl border border-[#DCE5F2] bg-white p-1 shadow-2xs"
                >
                  {(
                    [
                      { key: 'all', label: 'All Time' },
                      { key: 'last_5', label: 'Last 5 Tests' },
                      { key: 'last_30_days', label: 'Last 30 Days' },
                    ] as const
                  ).map((opt) => {
                    const active = timeWindow === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setTimeWindow(opt.key)}
                        className={`min-h-[34px] rounded-full px-2.5 text-[11px] font-semibold transition-all duration-150 whitespace-nowrap sm:px-3 sm:text-xs ${
                          active
                            ? 'bg-[#2563EB] text-white shadow-xs'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {metrics.totalAttempts > 0 && (
                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={() => void handleExportSummaryPdf()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 text-xs font-semibold text-[#1E3A8A] shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:border-[#93C5FD] hover:bg-[#DBEAFE] hover:shadow-xs disabled:opacity-60 whitespace-nowrap"
                  >
                    {exportingPdf ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {exportingPdf ? 'Exporting...' : pdfNotice ?? 'Export PDF'}
                  </button>
                )}
              </div>
            </div>

            {excludedMiscCount > 0 && (
              <p className="-mt-2 text-xs text-[#64748B]">
                Overall KPIs &amp; trend track <strong className="text-[#0F172A]">300-mark mocks only</strong>
                {' · '}
                {excludedMiscCount} misc/chapterwise {excludedMiscCount === 1 ? 'test' : 'tests'} excluded (still included in Subject, Chapters, Syllabus &amp; Mistake Notebook).
              </p>
            )}

            {/* Obsidian 4-KPI Hero Card (matches UI-03) */}
            <section
              aria-label="Performance summary metrics"
              className="card-hero-dark rounded-[20px] px-2 py-5 sm:px-4 sm:py-6"
            >
              <div className="grid grid-cols-4 divide-x divide-white/10">
                <div className="flex flex-col items-center justify-center px-1.5 text-center sm:px-3">
                  <p className="font-display text-xl font-bold text-white tabular-nums sm:text-3xl">
                    {metrics.totalAttempts}
                  </p>
                  <p className="mt-1 text-[10px] font-semibold tracking-wide text-[#A0A6B3] sm:text-xs">
                    Attempts
                  </p>
                </div>

                <div className="flex flex-col items-center justify-center px-1.5 text-center sm:px-3">
                  <p className="font-display text-xl font-bold text-white tabular-nums sm:text-3xl">
                    {metrics.avgScore !== null ? metrics.avgScore : '—'}
                  </p>
                  <p className="mt-1 text-[10px] font-semibold tracking-wide text-[#A0A6B3] sm:text-xs">
                    Avg Score
                  </p>
                </div>

                <div className="flex flex-col items-center justify-center px-1.5 text-center sm:px-3">
                  <p className="font-display text-xl font-bold text-[#34D399] tabular-nums sm:text-3xl">
                    {metrics.totalAttempts > 0 ? `${metrics.avgAccuracy.toFixed(0)}%` : '0%'}
                  </p>
                  <p className="mt-1 text-[10px] font-semibold tracking-wide text-[#A0A6B3] sm:text-xs">
                    Accuracy
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setFourthStatPickerOpen(true)}
                  aria-label={`Customize 4th stat card: ${fourthStatLabel}`}
                  className="flex flex-col items-center justify-center px-1.5 text-center transition-opacity hover:opacity-85 sm:px-3"
                >
                  <p className="font-display text-xl font-bold text-white tabular-nums sm:text-3xl">
                    {fourthStatValue}
                  </p>
                  <p className="mt-1 flex items-center gap-1 text-[10px] font-semibold tracking-wide text-[#A0A6B3] sm:text-xs">
                    <span className="truncate">{fourthStatLabel}</span>
                    <Settings className="hidden h-3 w-3 shrink-0 sm:inline" aria-hidden="true" />
                  </p>
                </button>
              </div>
            </section>

            {/* Quick Action: Daily Retry + Weekly Marks Gain Plan */}
            {(() => {
              const focusWeakChapters = focusRecommendations.weakChapters.filter(
                (ch) => ch.accuracy < 85
              );
              const hasActiveMistakes = mistakeNotebookItems.some((i) => !i.mastered);
              const showDailyCard =
                dailyRetryPreview.totalCount > 0 ||
                reviewedTodayCount > 0 ||
                hasActiveMistakes;
              const showFocusCard =
                focusWeakChapters.length > 0 ||
                sillyMistakeCost !== null ||
                crossAnalytics.negativeLeak.totalMarksLost > 0;
              if (!showDailyCard && !showFocusCard) return null;
              const twoCols = showDailyCard && showFocusCard;
              const goalDone = reviewedTodayCount >= dailyRetryGoal;
              const isCaughtUp =
                dailyRetryPreview.totalCount === 0 &&
                (reviewedTodayCount > 0 || !hasActiveMistakes);
              return (
              <section
                aria-label="Daily practice and weekly marks plan"
                className={`grid gap-3.5 ${twoCols ? 'md:grid-cols-2' : 'grid-cols-1'}`}
              >
                {showDailyCard && (
                  <div className="app-card flex flex-col justify-between gap-3 rounded-3xl border-[#BFDBFE] bg-[#EFF6FF] p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="inline-flex items-center gap-1.5 rounded-full bg-[#2563EB]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#1E3A8A]">
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          Daily Retry · Untimed
                        </div>
                        <h2 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                          {dailyRetryPreview.totalCount > 0
                            ? `Quick ${dailyRetryPreview.totalCount}-question refresh`
                            : goalDone
                              ? 'Daily goal hit — great work!'
                              : isCaughtUp
                                ? 'All caught up for today'
                                : 'No interactive retry questions yet'}
                        </h2>
                        <p className="text-xs leading-relaxed text-[#475569]">
                          {dailyRetryPreview.totalCount > 0
                            ? (() => {
                                const parts: string[] = [];
                                if (dailyRetryPreview.dueCount > 0) {
                                  parts.push(
                                    `${dailyRetryPreview.dueCount} due mistake${dailyRetryPreview.dueCount === 1 ? '' : 's'}`
                                  );
                                }
                                if (dailyRetryPreview.starredFillCount > 0) {
                                  parts.push(
                                    `${dailyRetryPreview.starredFillCount} starred question${dailyRetryPreview.starredFillCount === 1 ? '' : 's'}`
                                  );
                                }
                                if (dailyRetryPreview.activeFillCount > 0) {
                                  parts.push(
                                    `${dailyRetryPreview.activeFillCount} active mistake${dailyRetryPreview.activeFillCount === 1 ? '' : 's'}`
                                  );
                                }
                                return parts.length > 0
                                  ? `${parts.join(' + ')} · instant answer feedback.`
                                  : `${dailyRetryPreview.totalCount} saved question${dailyRetryPreview.totalCount === 1 ? '' : 's'} ready for practice · instant answer feedback.`;
                              })()
                            : goalDone
                              ? `You reviewed ${reviewedTodayCount} question${reviewedTodayCount === 1 ? '' : 's'} today. Tap the ring to adjust your daily target.`
                              : isCaughtUp
                                ? 'No due questions left right now. Check the Mistake Notebook to browse or practice more.'
                                : 'No interactive retry questions yet — complete a CBT mock to practice questions with instant feedback.'}
                        </p>
                      </div>
                      {/* Tappable Daily Goal Ring */}
                      {(() => {
                        const pct = Math.min(1, reviewedTodayCount / Math.max(1, dailyRetryGoal));
                        const r = 24;
                        const circ = 2 * Math.PI * r;
                        const ratioText = `${reviewedTodayCount}/${dailyRetryGoal}`;
                        const ringTextCls =
                          ratioText.length >= 6 ? 'text-[9px]' : 'text-[10px]';
                        return (
                          <button
                            type="button"
                            aria-expanded={dailyGoalPickerOpen}
                            aria-label={`Daily goal: ${reviewedTodayCount} of ${dailyRetryGoal} done today. Tap to change target.`}
                            onClick={() => setDailyGoalPickerOpen((v) => !v)}
                            className="flex shrink-0 flex-col items-center gap-0.5 rounded-2xl p-1 transition-colors hover:bg-[#DBEAFE]/60 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
                            title="Tap to change daily goal"
                          >
                            <div className="relative h-14 w-14">
                              <svg className="h-14 w-14 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
                                <circle
                                  cx="28"
                                  cy="28"
                                  r={r}
                                  fill="none"
                                  stroke="#CBD5E1"
                                  strokeOpacity="0.45"
                                  strokeWidth="4.5"
                                />
                                <circle
                                  cx="28"
                                  cy="28"
                                  r={r}
                                  fill="none"
                                  stroke={goalDone ? '#059669' : '#2563EB'}
                                  strokeWidth="4.5"
                                  strokeLinecap="round"
                                  strokeDasharray={circ}
                                  strokeDashoffset={circ * (1 - pct)}
                                />
                              </svg>
                              <span className={`absolute inset-0 flex items-center justify-center font-mono ${ringTextCls} font-bold text-[#0F172A] tabular-nums`}>
                                {ratioText}
                              </span>
                            </div>
                            <span className="text-[10px] font-semibold text-[#64748B]">
                              {goalDone ? 'Goal hit!' : 'Edit goal'}
                            </span>
                          </button>
                        );
                      })()}
                    </div>
                    {dailyGoalPickerOpen && (
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#BFDBFE] bg-white px-3 py-2"
                        role="group"
                        aria-label="Choose daily retry goal"
                      >
                        <span className="text-[11px] font-semibold text-[#475569]">
                          Daily goal:
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {([5, 10, 15, 20, 30] as const).map((goal) => {
                            const active = dailyRetryGoal === goal;
                            return (
                              <button
                                key={goal}
                                type="button"
                                aria-pressed={active}
                                onClick={() => {
                                  onUpdatePrefs({ dailyRetryGoal: goal });
                                  setDailyGoalPickerOpen(false);
                                }}
                                className={`min-h-[40px] min-w-[40px] rounded-xl px-2.5 font-mono text-xs font-bold tabular-nums transition-colors ${
                                  active
                                    ? 'bg-[#2563EB] text-white'
                                    : 'bg-[#EEF2F8] text-[#334155] hover:bg-[#DBEAFE] hover:text-[#1E3A8A]'
                                }`}
                              >
                                {goal}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      {dailyRetryPreview.totalCount > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            setMistakePrefilter('All');
                            setMistakeChapterPrefilter('All');
                            setMistakeStatusPrefilter('all');
                            setMistakeReasonPrefilter('All');
                            setBottomTab('mistakes');
                            setDailyRetryNonce((n) => n + 1);
                          }}
                          className="inline-flex min-h-[40px] items-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#1E3A8A] sm:text-sm"
                        >
                          <Zap className="h-4 w-4 fill-current" aria-hidden="true" />
                          Start Daily Retry ({dailyRetryPreview.totalCount} Qs)
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openMistakeLibrary({ subject: 'All', chapter: 'All', status: 'all' })}
                          className="inline-flex min-h-[40px] items-center gap-2 rounded-2xl border border-[#BFDBFE] bg-white px-4 py-2 text-xs font-bold text-[#1E3A8A] transition-colors hover:bg-[#DBEAFE] sm:text-sm"
                        >
                          Open Mistake Notebook
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {showFocusCard && (
                  <div className="app-card flex flex-col justify-between gap-3 rounded-3xl p-5">
                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-bold text-[#92400E]">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        Focus Plan
                      </div>
                      <h2 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                        Where to gain the most marks next week
                      </h2>
                    </div>

                    <div className="space-y-2">
                      {focusWeakChapters.slice(0, 3).map((ch) => {
                        const potentialGap = Math.max(0, Math.round(ch.maxMarks - ch.score));
                        return (
                          <div
                            key={ch.id}
                            className="flex items-center justify-between gap-2 rounded-2xl border border-[#EEF2F8] bg-[#F8FAFC] px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold text-[#0F172A]">
                                {ch.chapter}
                              </p>
                              <p className="text-[11px] text-[#64748B] tabular-nums">
                                {ch.subject} · {Math.round(ch.accuracy)}% acc
                                {potentialGap > 0 ? ` · ${potentialGap}m gap (${ch.questionsCount} Qs)` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                openMistakeLibrary({
                                  subject: ch.subject,
                                  chapter: ch.chapter,
                                  status: 'all',
                                })
                              }
                              className="shrink-0 rounded-xl border border-[#BFDBFE] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2563EB] hover:bg-[#EFF6FF] whitespace-nowrap"
                            >
                              Practice
                            </button>
                          </div>
                        );
                      })}

                      {sillyMistakeCost && (
                        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs">
                          <span className="font-semibold text-[#991B1B]">
                            {`Silly mistakes: up to +${sillyMistakeCost.marksLost}m recoverable (${sillyMistakeCost.count} Qs · all time)`}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              openMistakeLibrary({
                                subject: 'All',
                                chapter: 'All',
                                status: 'all',
                                reasonTag: 'Silly Mistake',
                              })
                            }
                            className="shrink-0 font-bold text-[#DC2626] hover:underline whitespace-nowrap"
                          >
                            Fix
                          </button>
                        </div>
                      )}

                      {crossAnalytics.negativeLeak.totalMarksLost > 0 && (
                        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs">
                          <span className="font-semibold text-[#991B1B]">
                            {`Penalized wrong answers: −${crossAnalytics.negativeLeak.totalMarksLost}m negative (${crossAnalytics.negativeLeak.wrongNegativeCount} Qs)`}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              openMistakeLibrary({
                                subject: 'All',
                                chapter: 'All',
                                status: 'wrong',
                              })
                            }
                            className="shrink-0 font-bold text-[#DC2626] hover:underline whitespace-nowrap"
                          >
                            Fix
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>
              );
            })()}

            {/* Overall Performance Dual-Line/Area Card */}
            <section className="app-card rounded-3xl p-5 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#0F172A] sm:text-xl">
                    Overall Performance
                  </h2>
                  <p className="mt-0.5 text-xs text-[#64748B]">Score &amp; Accuracy Trend</p>
                </div>

                {/* Segmented Toggle: Overall | GTMs / PYQs | Chapters | Subject-wise | Syllabus */}
                <div
                  className="inline-flex w-fit max-w-full flex-wrap items-center rounded-2xl bg-[#EEF2F8] p-1"
                  role="tablist"
                  aria-label="Analysis navigation"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={true}
                    className="min-h-[36px] rounded-full bg-[#2563EB] px-3 text-xs font-semibold text-white shadow-xs whitespace-nowrap sm:px-3.5"
                  >
                    Overall
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={false}
                    onClick={() => setAnalysisView('categories')}
                    className="min-h-[36px] rounded-full px-3 text-xs font-semibold text-[#475569] transition-colors hover:text-[#0F172A] whitespace-nowrap sm:px-3.5"
                  >
                    GTMs / PYQs
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={false}
                    onClick={() => setAnalysisView('chapters')}
                    className="min-h-[36px] rounded-full px-3 text-xs font-semibold text-[#475569] transition-colors hover:text-[#0F172A] whitespace-nowrap sm:px-3.5"
                  >
                    Chapters
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={false}
                    onClick={() => setAnalysisView('subject')}
                    className="min-h-[36px] rounded-full px-3 text-xs font-semibold text-[#475569] transition-colors hover:text-[#0F172A] whitespace-nowrap sm:px-3.5"
                  >
                    Subject-wise
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={false}
                    onClick={() => setAnalysisView('syllabus')}
                    className="min-h-[36px] rounded-full px-3 text-xs font-semibold text-[#475569] transition-colors hover:text-[#0F172A] whitespace-nowrap sm:px-3.5"
                  >
                    Syllabus
                  </button>
                </div>
              </div>

              <div className="mt-4">
                <OverallTrendChart
                  points={trendPoints}
                  categoryFilter={trendFilter}
                  onCategoryFilterChange={setTrendFilter}
                  targetScore={userPrefs.targetScore}
                />
              </div>
            </section>

            {/* Subject Score Breakdown Cards (with animated mastery bars & hover lift) */}
            {subjectViews.length > 0 && (
              <motion.section
                key={`subj-breakdown-${timeWindow}`}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                    Subject Score Breakdown
                  </h2>
                  <button
                    type="button"
                    onClick={() => setAnalysisView('subject')}
                    className="text-xs font-semibold text-[#2563EB] transition-colors hover:text-[#1E3A8A] hover:underline"
                  >
                    Open Topic Drilldown
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                  {subjectViews.map((sv, idx) => {
                    const barCls =
                      sv.accuracy >= 75
                        ? 'bg-[#10B981]'
                        : sv.accuracy >= 50
                          ? 'bg-[#F59E0B]'
                          : 'bg-[#EF4444]';
                    const txtCls =
                      sv.accuracy >= 75
                        ? 'text-[#059669]'
                        : sv.accuracy >= 50
                          ? 'text-[#D97706]'
                          : 'text-[#DC2626]';
                    return (
                      <motion.button
                        key={sv.subject}
                        type="button"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.32,
                          delay: Math.min(idx * 0.06, 0.24),
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        whileHover={{ y: -3 }}
                        whileTap={{ scale: 0.99 }}
                        onClick={() => {
                          setSubjectViewInitial(sv.subject);
                          setAnalysisView('subject');
                        }}
                        className="group app-card rounded-3xl p-4 text-left transition-all duration-200 hover:border-[#BFDBFE] hover:shadow-[0_12px_28px_-10px_rgba(37,99,235,0.2)] sm:p-5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="truncate font-display text-sm font-bold text-[#0F172A] transition-colors group-hover:text-[#1E3A8A] sm:text-base">
                            {sv.subject}
                          </span>
                          <span className={`shrink-0 font-mono text-xs font-bold tabular-nums ${txtCls}`}>
                            {Math.round(sv.accuracy)}%
                          </span>
                        </div>
                        <div className="mt-2 flex items-baseline justify-between gap-2">
                          <span className="font-display text-xl font-bold text-[#2563EB] tabular-nums">
                            {sv.score}
                            <span className="text-xs font-semibold text-[#64748B]">/{sv.maxMarks}</span>
                          </span>
                          {sv.accuracyDelta !== null && Math.abs(sv.accuracyDelta) >= 1 && (
                            <span
                              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                                sv.accuracyDelta > 0
                                  ? 'bg-[#ECFDF5] text-[#059669]'
                                  : 'bg-[#FEF2F2] text-[#DC2626]'
                              }`}
                            >
                              {sv.accuracyDelta > 0 ? '↑' : '↓'} {Math.abs(Math.round(sv.accuracyDelta))}%
                            </span>
                          )}
                        </div>
                        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#EEF2F8] transition-transform duration-150 group-hover:scale-y-125">
                          <motion.div
                            className={`h-full rounded-full ${barCls}`}
                            style={{
                              width: `${Math.max(4, Math.min(100, sv.accuracy))}%`,
                              transformOrigin: 'left center',
                            }}
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: 1 }}
                            transition={{
                              duration: 0.55,
                              delay: 0.08 + Math.min(idx * 0.07, 0.28),
                              ease: [0.16, 1, 0.3, 1],
                            }}
                          />
                        </div>
                        <p className="mt-2 text-[11px] font-medium text-[#64748B] tabular-nums">
                          {sv.attempted}/{sv.totalQuestions} attempted · {sv.wrongCount} wrong ·{' '}
                          {sv.unattemptedCount} skipped
                        </p>
                      </motion.button>
                    );
                  })}
                </div>
              </motion.section>
            )}

            {/* Weak Areas & Recommended Focus Topics Spotlight */}
            {windowedAttempts.length > 0 && (() => {
              const spotlightChapters = focusRecommendations.weakChapters.filter(
                (item) => item.accuracy < 85
              );
              const spotlightTopics = focusRecommendations.focusTopics.filter(
                (tp) => tp.accuracy < 85
              );
              if (spotlightChapters.length === 0 && spotlightTopics.length === 0) return null;
              const accToneCls = (acc: number) =>
                acc >= 75 ? 'text-[#059669]' : acc >= 50 ? 'text-[#D97706]' : 'text-[#DC2626]';
              return (
                <section className="app-card rounded-3xl p-5 sm:p-6 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
                        <Sparkles className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div>
                        <h2 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                          Weak Areas &amp; Focus Topics
                        </h2>
                        <p className="text-xs text-[#64748B]">
                          CBT mocks only · aggregated by chapter accuracy and time spent
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAnalysisView('chapters')}
                      className="rounded-full bg-[#EFF6FF] px-3 py-1.5 text-xs font-semibold text-[#2563EB] transition-colors hover:bg-[#DBEAFE] whitespace-nowrap"
                    >
                      View All Chapters
                    </button>
                  </div>

                  {spotlightChapters.length > 0 && (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
                      {spotlightChapters.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => openMistakeLibrary({ subject: item.subject, chapter: item.chapter })}
                          className="rounded-2xl border border-[#EEF2F8] bg-[#F8FAFC] p-3.5 text-left transition-all hover:border-[#BFDBFE] hover:bg-[#F4F8FF]"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="truncate font-display text-sm font-bold text-[#0F172A]">
                              {item.chapter}
                            </span>
                            <span className={`shrink-0 font-mono text-xs font-bold tabular-nums ${accToneCls(item.accuracy)}`}>
                              {item.accuracy.toFixed(0)}%
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] font-mono text-[#64748B] tabular-nums">
                            {item.subject} · {formatDurationShort(item.activeTimeSeconds)} spent
                          </p>
                          <p className="mt-1.5 text-[11px] font-semibold text-[#2563EB]">
                            {item.reasonLabel} · Tap to revise
                          </p>
                        </button>
                      ))}
                    </div>
                  )}

                  {spotlightTopics.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <span className="text-[11px] font-semibold text-[#64748B]">Focus topics:</span>
                      {spotlightTopics.map((tp) => (
                        <button
                          key={tp.id}
                          type="button"
                          onClick={() =>
                            openMistakeLibrary({
                              subject: tp.subject,
                              chapter: tp.chapter || undefined,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE5F2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334155] hover:border-[#BFDBFE] hover:text-[#1E3A8A]"
                        >
                          <span>{tp.topic}</span>
                          <span className={`font-mono tabular-nums ${accToneCls(tp.accuracy)}`}>
                            {tp.accuracy.toFixed(0)}%
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              );
            })()}

            {/* Negative-Marking Leak & Speed-vs-Accuracy Quadrant */}
            {windowedAttempts.length > 0 && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {/* Negative-Marking Leak Card */}
                <motion.section
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
                  className="app-card rounded-3xl p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#FECDD3] hover:shadow-[0_12px_28px_-10px_rgba(225,29,72,0.14)] sm:p-6 space-y-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FFF1F2] text-[#E11D48]">
                        <TrendingDown className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div>
                        <h2 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                          Negative-Marking Leak
                        </h2>
                        <p className="text-xs text-[#64748B]">
                          Exact marks lost to wrong penalized answers
                        </p>
                      </div>
                    </div>
                  </div>

                  {crossAnalytics.negativeLeak.totalMarksLost <= 0 ? (
                    <p className="rounded-2xl bg-[#ECFDF5] px-4 py-3 text-xs font-medium text-[#065F46]">
                      Zero negative marks lost in this window. Outstanding accuracy discipline!
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] p-3.5">
                          <p className="text-[11px] font-medium text-[#9F1239]">Marks Lost</p>
                          <p className="mt-1 font-display text-2xl font-bold text-[#E11D48] tabular-nums">
                            -{crossAnalytics.negativeLeak.totalMarksLost}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#9F1239]">
                            from {crossAnalytics.negativeLeak.wrongNegativeCount} wrong{' '}
                            {crossAnalytics.negativeLeak.wrongNegativeCount === 1 ? 'Q' : 'Qs'}
                          </p>
                        </div>
                        <div className="rounded-2xl border border-[#BFDBFE] bg-[#EFF6FF] p-3.5">
                          <p className="text-[11px] font-medium text-[#1E40AF]">Without Wrong Guesses</p>
                          <p className="mt-1 font-display text-2xl font-bold text-[#2563EB] tabular-nums">
                            {crossAnalytics.negativeLeak.potentialScoreWithoutNegatives}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#1E40AF]">
                            vs {crossAnalytics.negativeLeak.currentScore} current
                          </p>
                        </div>
                      </div>

                      {crossAnalytics.negativeLeak.worstSubject && (
                        <p className="rounded-2xl bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#475569]">
                          Biggest leak:{' '}
                          <strong className="text-[#0F172A]">
                            {crossAnalytics.negativeLeak.worstSubject.subject}
                          </strong>{' '}
                          <span className="font-mono font-bold text-[#E11D48] tabular-nums">
                            (-{crossAnalytics.negativeLeak.worstSubject.marksLost} marks
                          </span>{' '}
                          from {crossAnalytics.negativeLeak.worstSubject.wrongNegativeCount} wrong)
                        </p>
                      )}

                      {crossAnalytics.negativeLeak.perSubject.length > 1 && (
                        <div className="flex flex-wrap gap-2">
                          {crossAnalytics.negativeLeak.perSubject.map((s) => (
                            <span
                              key={s.subject}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#334155] tabular-nums"
                            >
                              <span>{s.subject}:</span>
                              <strong className={s.marksLost > 0 ? 'font-mono text-[#E11D48]' : 'font-mono text-[#059669]'}>
                                {s.marksLost > 0 ? `-${s.marksLost}` : '0'}
                              </strong>
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </motion.section>

                {/* Speed vs. Accuracy Quadrant Summary */}
                <motion.section
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
                  className="app-card rounded-3xl p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#BFDBFE] hover:shadow-[0_12px_28px_-10px_rgba(37,99,235,0.14)] sm:p-6 space-y-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
                        <Zap className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div>
                        <h2 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                          Speed vs. Accuracy
                        </h2>
                        <p className="text-xs text-[#64748B]">
                          Chem &le; 1m 30s · Phy &le; 2m 30s · Math &le; 3m 30s per attempted Q
                        </p>
                      </div>
                    </div>
                  </div>

                  {crossAnalytics.quadrants.totalClassified === 0 ? (
                    <p className="rounded-2xl bg-[#F8FAFC] px-4 py-3 text-xs text-[#64748B]">
                      Attempted question timing data will appear here after your next test.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5">
                      {(
                        [
                          {
                            label: 'Fast & Correct',
                            hint: 'Ideal pace',
                            count: crossAnalytics.quadrants.fastCorrect,
                            box: 'border-[#A7F3D0] bg-[#ECFDF5]',
                            num: 'text-[#059669]',
                            txt: 'text-[#065F46]',
                          },
                          {
                            label: 'Slow & Correct',
                            hint: 'Speed drills',
                            count: crossAnalytics.quadrants.slowCorrect,
                            box: 'border-[#FDE68A] bg-[#FFFBEB]',
                            num: 'text-[#D97706]',
                            txt: 'text-[#92400E]',
                          },
                          {
                            label: 'Fast & Wrong',
                            hint: 'Silly / rushed',
                            count: crossAnalytics.quadrants.fastWrong,
                            box: 'border-[#FED7AA] bg-[#FFF7ED]',
                            num: 'text-[#EA580C]',
                            txt: 'text-[#9A3412]',
                          },
                          {
                            label: 'Slow & Wrong',
                            hint: 'Time-sink traps',
                            count: crossAnalytics.quadrants.slowWrong,
                            box: 'border-[#FECDD3] bg-[#FFF1F2]',
                            num: 'text-[#E11D48]',
                            txt: 'text-[#9F1239]',
                          },
                        ] as const
                      ).map((q) => {
                        const pct = Math.round(
                          (q.count / Math.max(1, crossAnalytics.quadrants.totalClassified)) * 100
                        );
                        return (
                          <div
                            key={q.label}
                            className={`rounded-2xl border p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-xs ${q.box}`}
                          >
                            <p className={`text-[11px] font-bold ${q.txt}`}>{q.label}</p>
                            <div className="mt-1 flex items-baseline justify-between gap-1">
                              <span className={`font-display text-2xl font-bold tabular-nums ${q.num}`}>
                                {q.count}
                              </span>
                              <span className={`font-mono text-[11px] font-semibold tabular-nums ${q.txt}`}>
                                {pct}%
                              </span>
                            </div>
                            <p className={`mt-0.5 text-[10px] font-medium ${q.txt} opacity-80`}>{q.hint}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </motion.section>
              </div>
            )}

            {/* Time-Sink Traps Card (Overall, respects includeInAnalysis & time window) */}
            {windowedAttempts.length > 0 && (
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
                        Chem &gt; 1m 30s · Phy &gt; 2m 30s · Math &gt; 3m 30s (wrong or unattempted)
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
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-[#0F172A] sm:text-lg">
                  Exam History ({combinedHistory.length})
                </h2>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => openMistakeLibrary({ subject: 'All', chapter: 'All', status: 'all' })}
                    className="text-xs font-semibold text-[#2563EB] hover:underline"
                  >
                    Mistake Notebook
                  </button>
                </div>
              </div>

              {/* Primary Category Navigation: All | GTMs | PYQs | Misc + Compare */}
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="tablist"
                    aria-label="Filter exam history by category"
                    className="inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-full border border-[#DCE5F2] bg-white p-0.5 text-xs font-semibold"
                  >
                    {(
                      [
                        { key: 'all', label: 'All' },
                        { key: 'gtm', label: 'GTMs' },
                        { key: 'pyq', label: 'PYQs' },
                        { key: 'misc', label: 'Misc' },
                      ] as const
                    ).map((opt) => {
                      const active = historyCategoryFilter === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => {
                            setHistoryCategoryFilter(opt.key);
                            if (opt.key !== 'gtm') setHistoryGtmSubFilter('all');
                          }}
                          className={`min-h-[32px] rounded-full px-3.5 transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#2563EB] text-white'
                              : 'text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    disabled={totalComparableCount < 2}
                    title={
                      totalComparableCount < 2
                        ? 'Add at least 2 tests to compare'
                        : 'Compare any two CBT or Offline tests'
                    }
                    onClick={() => setCompareModalOpen(true)}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
                      totalComparableCount >= 2
                        ? 'border-[#C7D2FE] bg-[#EEF2FF] text-[#4F46E5] hover:bg-[#E0E7FF]'
                        : 'cursor-not-allowed border-[#E8E6E0] bg-[#F5F4F0] text-[#94A3B8]'
                    }`}
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                    Compare
                  </button>
                </div>
                {historyCategoryFilter === 'gtm' && (
                  <div
                    role="tablist"
                    aria-label="Filter GTMs by sub-category"
                    className="inline-flex w-fit items-center gap-1 rounded-full border border-[#BFDBFE] bg-[#EFF6FF] p-0.5 text-[11px] font-semibold"
                  >
                    {(
                      [
                        { key: 'all', label: 'All GTMs' },
                        { key: 'gtm_official', label: 'GTMs (Official)' },
                        { key: 'gtm_igtm', label: 'IGTMs' },
                      ] as const
                    ).map((sub) => {
                      const active = historyGtmSubFilter === sub.key;
                      return (
                        <button
                          key={sub.key}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setHistoryGtmSubFilter(sub.key)}
                          className={`min-h-[28px] rounded-full px-2.5 transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#1E3A8A] text-white'
                              : 'text-[#1E3A8A] hover:bg-white/70'
                          }`}
                        >
                          {sub.label}
                        </button>
                      );
                    })}
                  </div>
                )}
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
                      const isMisc = !isStandard300MarkExam(attempt);
                      const attemptCat = resolveAttemptCategory(attempt);
                      const partialBadge = formatPartialAttemptBadge(attempt);
                      const isExcluded =
                        attempt.includeInSubjectAnalysis === false ||
                        attempt.includeInAnalysis === false;
                      return (
                        <article
                          key={attempt.attemptId}
                          className="app-card rounded-3xl p-5 transition-colors hover:border-[#CBD5E1]"
                        >
                          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                            <div className="min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-bold text-[#2563EB]">
                                  CBT
                                </span>
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                    attemptCat === 'misc'
                                      ? 'border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                                      : 'border border-[#DCE5F2] bg-[#F8FAFC] text-[#334155]'
                                  }`}
                                >
                                  {ATTEMPT_CATEGORY_LABELS[attemptCat]}
                                </span>
                                {partialBadge && (
                                  <>
                                    <span className="rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-0.5 text-[10px] font-bold text-[#1E3A8A]">
                                      {partialBadge}
                                    </span>
                                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700">
                                      Subject-wise Only
                                    </span>
                                  </>
                                )}
                                {!partialBadge && isMisc && attemptCat !== 'misc' && (
                                  <span className="rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-[10px] font-bold text-[#92400E]">
                                    {MISC_TEST_CATEGORY_LABEL}
                                  </span>
                                )}
                                {isExcluded && (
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

                            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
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
                    const isMiscOff = !isStandard300MarkExam(off);
                    return (
                      <article key={off.id} className="app-card rounded-3xl p-5">
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-bold text-[#059669]">
                                Offline
                              </span>
                              {isMiscOff && (
                                <span className="rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-[10px] font-bold text-[#92400E]">
                                  {MISC_TEST_CATEGORY_LABEL}
                                </span>
                              )}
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

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {Array.isArray(off.questions) && off.questions.length > 0 && (
                              <button
                                type="button"
                                onClick={() => onReviewOffline(off)}
                                className="min-h-[38px] rounded-xl bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] whitespace-nowrap"
                              >
                                Review
                              </button>
                            )}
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
                            {off.missedTopics.length > 0 && (() => {
                              const topicsExpanded = expandedOfflineTopicsIds.has(off.id);
                              const maxVisible = 5;
                              const visibleTopics = topicsExpanded
                                ? off.missedTopics
                                : off.missedTopics.slice(0, maxVisible);
                              const hiddenCount = off.missedTopics.length - maxVisible;
                              return (
                                <div className="space-y-1.5">
                                  <p className="text-[11px] font-semibold text-[#0F172A]">
                                    Missed topics
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {visibleTopics.map((m, idx) => (
                                      <span
                                        key={`${m.topic}-${idx}`}
                                        className="inline-flex max-w-full items-center truncate rounded-full border border-[#DCE5F2] bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium text-[#334155]"
                                      >
                                        {m.topic}
                                      </span>
                                    ))}
                                    {hiddenCount > 0 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedOfflineTopicsIds((prev) => {
                                            const next = new Set(prev);
                                            if (next.has(off.id)) next.delete(off.id);
                                            else next.add(off.id);
                                            return next;
                                          })
                                        }
                                        className="inline-flex items-center rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1E3A8A] transition-colors hover:bg-[#DBEAFE]"
                                      >
                                        {topicsExpanded ? 'Show less' : `+${hiddenCount} more`}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
          </MotionConfig>
        )}

        <Suspense
          fallback={
            <div className="app-card rounded-3xl p-6 text-center text-sm font-medium text-[#64748B]">
              Loading view…
            </div>
          }
        >
        {/* TAB: ANALYSIS — GTMs / IGTMs / PYQs DEEP DIVE */}
        {bottomTab === 'analysis' && analysisView === 'categories' && (
          <CategoryAnalyticsView
            attempts={windowedAttempts}
            offlineAnalyses={windowedOffline}
            mistakeMeta={mistakeMeta}
            targetScore={userPrefs.targetScore}
            timeWindow={timeWindow}
            onTimeWindowChange={setTimeWindow}
            onSwitchToOverall={() => setAnalysisView('overall')}
            onSwitchToChapters={() => setAnalysisView('chapters')}
            onSwitchToSubject={() => setAnalysisView('subject')}
            onSwitchToSyllabus={() => setAnalysisView('syllabus')}
            onReviewAttempt={onReviewAttempt}
            onReviewOffline={onReviewOffline}
          />
        )}

        {/* TAB: ANALYSIS — CHAPTERS & FOCUS TOPICS */}
        {bottomTab === 'analysis' && analysisView === 'chapters' && (
          <ChapterTopicAnalyticsView
            attempts={windowedAttempts}
            timeWindow={timeWindow}
            onTimeWindowChange={setTimeWindow}
            onSwitchToOverall={() => setAnalysisView('overall')}
            onSwitchToSubject={() => setAnalysisView('subject')}
            onPracticeWeak={(subject, chapter) =>
              openMistakeLibrary({ subject, chapter: chapter ?? 'All', status: 'all' })
            }
          />
        )}

        {/* TAB: ANALYSIS — SUBJECT-WISE DRILLDOWN (Ref: Screen 4) */}
        {bottomTab === 'analysis' && analysisView === 'subject' && (
          <SubjectAnalysisView
            attempts={windowedAttempts}
            offlineAnalyses={windowedOffline}
            initialSubject={subjectViewInitial}
            timeWindow={timeWindow}
            onTimeWindowChange={setTimeWindow}
            onSwitchToOverall={() => setAnalysisView('overall')}
            onSwitchToChapters={() => setAnalysisView('chapters')}
            onOpenMistakeNotebook={(subject) =>
              openMistakeLibrary({ subject, chapter: 'All', status: 'all' })
            }
            onReviewAttempt={onReviewAttempt}
          />
        )}

        {/* TAB: ANALYSIS — SYLLABUS & REVISION TRACKER */}
        {bottomTab === 'analysis' && analysisView === 'syllabus' && (
          <SyllabusTracker
            analytics={allTimeCrossAnalytics}
            offlineAnalyses={offlineAnalyses}
            chapterStatusMap={userPrefs.chapterStatusMap ?? {}}
            onChangeChapterStatus={(key, status) => {
              const next = { ...(userPrefs.chapterStatusMap ?? {}) };
              if (status === 'not_started') {
                delete next[key];
              } else {
                next[key] = status;
              }
              onUpdatePrefs({ chapterStatusMap: next });
            }}
            onPracticeChapter={(subject, chapter) =>
              openMistakeLibrary({ subject, chapter, status: 'wrong' })
            }
            onBackToOverall={() => setAnalysisView('overall')}
          />
        )}

        {/* TAB: MISTAKES (Dedicated Mistake Notebook & Revision Tab) */}
        {bottomTab === 'mistakes' && (
          <div className="space-y-4 ui-fade-in">
            <MistakeNotebook
              attempts={attempts}
              offlineAnalyses={offlineAnalyses}
              papers={papers}
              mistakeMeta={mistakeMeta}
              precomputedItems={mistakeNotebookItems}
              initialSubject={mistakePrefilter}
              initialChapter={mistakeChapterPrefilter}
              initialStatus={mistakeStatusPrefilter}
              initialReasonFilter={mistakeReasonPrefilter}
              srsEnabled={Boolean(userPrefs.mistakeSrsEnabled)}
              onToggleSrs={(enabled) => onUpdatePrefs({ mistakeSrsEnabled: enabled })}
              srsDailyLimit={userPrefs.srsDailyLimit ?? 20}
              onChangeSrsDailyLimit={(limit) => onUpdatePrefs({ srsDailyLimit: limit })}
              srsScope={userPrefs.srsScope ?? 'starred'}
              onChangeSrsScope={(scope) => onUpdatePrefs({ srsScope: scope })}
              srsIntroDismissed={Boolean(userPrefs.srsIntroDismissed)}
              onDismissSrsIntro={(dismissed) => onUpdatePrefs({ srsIntroDismissed: dismissed })}
              targetExamDate={userPrefs.targetExamDate}
              studentName={userPrefs.displayName}
              autoStartDailyRetryNonce={dailyRetryNonce}
              onConsumeDailyRetryNonce={() => setDailyRetryNonce(0)}
              dailyRetryGoal={dailyRetryGoal}
              onSaveMeta={onSaveMistakeMeta}
              onLaunchReattempt={onLaunchReattempt}
              customFolders={customFolders}
              onCreateCustomFolder={onCreateCustomFolder}
              onSaveQuestionToFolders={onSaveQuestionToFolders}
            />
          </div>
        )}

        {/* TAB: PROFILE (Ref: Screen 5) */}
        {bottomTab === 'profile' &&
          (profileSubView === 'files' &&
          onCreateCustomFolder &&
          onUpdateCustomFolder &&
          onDeleteCustomFolder &&
          onRemoveItemFromFolder ? (
            <CustomFoldersView
              folders={customFolders}
              onBackToProfile={() => setProfileSubView('main')}
              onCreateFolder={onCreateCustomFolder}
              onUpdateFolder={onUpdateCustomFolder}
              onDeleteFolder={onDeleteCustomFolder}
              onRemoveItemFromFolder={onRemoveItemFromFolder}
              onLaunchPractice={onLaunchReattempt}
            />
          ) : (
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
              folderCount={customFolders.length}
              savedFolderQuestionsCount={savedFolderQuestionsCount}
              onOpenFiles={onCreateCustomFolder ? () => setProfileSubView('files') : undefined}
              onUpdatePrefs={onUpdatePrefs}
              onBackupData={onBackupData}
              onRunAutoBackupNow={onRunAutoBackupNow}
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
              userRequests={userRequests}
              userRequestsLoading={userRequestsLoading}
              onSubmitUserRequest={onSubmitUserRequest}
              onRefreshUserRequests={onRefreshUserRequests}
              onUpdateUserRequestStatus={onUpdateUserRequestStatus}
              onDeleteUserRequest={onDeleteUserRequest}
              maintenanceStatus={maintenanceStatus}
              maintenanceEnvOverride={maintenanceEnvOverride}
              onSaveMaintenanceStatus={onSaveMaintenanceStatus}
            />
          ))}
        </Suspense>
      </main>

      {/* Strictly 4-Tab Docked Bottom Navigation Bar (solid opaque surface, single source of truth) */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] pb-[var(--safe-bottom)] md:bottom-[calc(1rem+var(--safe-bottom))] md:left-1/2 md:right-auto md:w-[calc(100%-2rem)] md:max-w-md md:-translate-x-1/2 md:rounded-full md:border md:border-[var(--border-strong)] md:pb-0 md:shadow-lg"
      >
        <div className="mx-auto grid h-[64px] max-w-5xl grid-cols-4 items-center px-2 sm:px-4 md:px-2">
          {/* Tab 1: Tests */}
          <button
            type="button"
            aria-current={bottomTab === 'tests' ? 'page' : undefined}
            onClick={() => {
              setTestsMenuOpen(false);
              setBottomTab('tests');
            }}
            className="flex h-full items-center justify-center"
          >
            <span
              className={`flex min-h-[48px] w-full max-w-[116px] flex-col items-center justify-center rounded-2xl px-3 py-1 ${
                bottomTab === 'tests'
                  ? 'text-[var(--accent-indigo)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
              <span className="mt-0.5 text-[11px] font-bold">Tests</span>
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
              className={`flex min-h-[48px] w-full max-w-[116px] flex-col items-center justify-center rounded-2xl px-3 py-1 ${
                bottomTab === 'analysis'
                  ? 'text-[var(--accent-indigo)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <BarChart2 className="h-5 w-5" aria-hidden="true" />
              <span className="mt-0.5 text-[11px] font-bold">Analysis</span>
            </span>
          </button>

          {/* Tab 3: Mistakes */}
          <button
            type="button"
            aria-current={bottomTab === 'mistakes' ? 'page' : undefined}
            onClick={() => {
              setTestsMenuOpen(false);
              setBottomTab('mistakes');
            }}
            className="flex h-full items-center justify-center"
          >
            <span
              className={`relative flex min-h-[48px] w-full max-w-[116px] flex-col items-center justify-center rounded-2xl px-2 py-1 ${
                bottomTab === 'mistakes'
                  ? 'text-[var(--accent-indigo)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="relative">
                <NotebookPen className="h-5 w-5" aria-hidden="true" />
                {mistakeBadgeCount > 0 && (
                  <span
                    aria-label={`${mistakeBadgeCount} ${userPrefs.mistakeSrsEnabled ? 'due' : 'active'} items`}
                    className="absolute -right-3 -top-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-[#EF4444] px-1 py-0.5 text-[9px] font-bold leading-none text-white"
                  >
                    {mistakeBadgeCount > 99 ? '99+' : mistakeBadgeCount}
                  </span>
                )}
              </span>
              <span className="mt-0.5 text-[11px] font-bold">Mistakes</span>
            </span>
          </button>

          {/* Tab 4: Profile */}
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
              className={`flex min-h-[48px] w-full max-w-[116px] flex-col items-center justify-center rounded-2xl px-3 py-1 ${
                bottomTab === 'profile'
                  ? 'text-[var(--accent-indigo)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <User className="h-5 w-5" aria-hidden="true" />
              <span className="mt-0.5 text-[11px] font-bold">Profile</span>
            </span>
          </button>
        </div>
      </nav>

      {/* Quick 4th Stat Card Picker Modal */}
      {fourthStatPickerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0F172A]/55 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Customize 4th Stat Card"
            onClick={() => setFourthStatPickerOpen(false)}
          >
            <div
              className="w-full max-w-sm max-h-[85dvh] overflow-y-auto rounded-3xl bg-white p-6 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-lg font-bold text-[#0F172A]">
                  Customize 4th Stat Card
                </h3>
                <button
                  type="button"
                  onClick={() => setFourthStatPickerOpen(false)}
                  className="rounded-lg px-2 py-1 text-xs font-semibold text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                  aria-label="Close Customize 4th Stat Card dialog"
                >
                  Close
                </button>
              </div>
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
            className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0F172A]/55 p-4"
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

      <Suspense fallback={null}>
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

      {compareModalOpen && totalComparableCount >= 2 && (
        <CompareAttemptsModal
          attempts={attempts}
          offlineAnalyses={offlineAnalyses}
          onClose={() => setCompareModalOpen(false)}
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
      </Suspense>
    </div>
  );
};
