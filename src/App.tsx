import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { auth, db } from './firebase';
import type {
  AttemptErrorTag,
  BugReport,
  BugReportContext,
  CustomFolder,
  CustomFolderItem,
  DeveloperNotification,
  ExamAttempt,
  FolderColorKey,
  ImportedAnalysis,
  InProgressExam,
  MistakeMeta,
  OfflineTestAnalysis,
  PublicPaperCategory,
  PublicPaperEntry,
  PyqCatalogEntry,
  StorageMode,
  StorageSummary,
  TestPaper,
  UserPreferences,
  UserRequestItem,
  UserRequestKind,
  UserRequestStatus,
} from './types/exam';
import {
  clearAllBugReports,
  clearAllUserData,
  clearInProgressExam,
  commitExamSubmission,
  deleteAttempt,
  deleteBugReport,
  deleteCustomFolder,
  deleteOfflineAnalysis,
  deletePaper,
  exportFullBackup,
  getAllAnalyses,
  getAllAttempts,
  getAllBugReports,
  getAllCustomFolders,
  getAllMistakeMeta,
  getAllOfflineAnalyses,
  getAllPapers,
  getInProgressExam,
  getLocalDataOwner,
  getPaperById,
  getStorageSummary,
  mergeLocalRecords,
  normalizeImportedAnalysis,
  resolveAccountDataIsolation,
  restoreFullBackup,
  saveAnalysis,
  saveAttempt,
  saveBugReport,
  saveCustomFolder,
  saveInProgressExam,
  saveMistakeMeta,
  saveOfflineAnalysis,
  savePaper,
  savePapersBatch,
  setLocalDataOwner,
  setStrictExitTimestamp,
  toggleQuestionInFolders,
} from './utils/db';
import {
  deleteCloudAnalysis,
  deleteCloudAttempt,
  deleteCloudCustomFolder,
  deleteCloudOfflineAnalysis,
  deleteCloudPaper,
  deleteDeveloperNotification,
  deletePublicPaper,
  deletePublicPyq,
  deleteUserRequest,
  fetchDeveloperNotifications,
  fetchPublicPapers,
  fetchPublicPyqs,
  fetchUserProfileFromCloud,
  fetchUserRequests,
  friendlyAuthError,
  loadFullPublicPaper,
  publishDeveloperNotification,
  publishPublicPaper,
  pullCloudBackupRecords,
  pushLocalBackupToCloud,
  sendVerificationEmailToUser,
  setPublicPaperHidden,
  signInWithEmailPassword,
  signInWithGoogleForBackup,
  signOutFromBackup,
  signUpWithEmailPassword,
  submitUserRequest,
  updateUserRequestStatus,
} from './utils/cloudSync';
import { friendlyFirestoreError } from './utils/firestoreErrors';
import { getAppVersion } from './utils/appVersion';
import { isAdminEmail } from './utils/adminConfig';
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  evaluateMaintenanceGate,
  fetchLiveMaintenanceStatus,
  getEnvMaintenanceMode,
  readCachedMaintenanceStatus,
  setMaintenanceStatus,
  subscribeMaintenanceStatus,
  type MaintenanceStatus,
} from './utils/maintenance';
import {
  type ResultExportOptions,
  buildPartialSubjectPaper,
  buildResultExportPayload,
  createInitialQuestionStates,
  getPaperSubjects,
  getSectionKey,
  isStandard300MarkExam,
  isUntimedDuration,
  resolveAttemptCategory,
  validateAndNormalizePaper,
} from './utils/scoring';
import { createInitialTelemetrySession } from './utils/telemetry';
import {
  type DeletedRecordTombstones,
  clearDeletedTombstones,
  createEmptyTombstones,
  loadDeletedTombstones,
  loadUserPreferences,
  mergeDeletedTombstones,
  mergePreferencesNewestWins,
  saveDeletedTombstones,
  saveUserPreferences,
} from './utils/appPrefs';
import {
  SAMPLE_OFFLINE_ANALYSIS_TEMPLATE,
  extractMetaPatchesFromAttemptAnalysis,
  extractMetaPatchesFromOfflineAnalysis,
  normalizeOfflineTestAnalysis,
} from './utils/offlineAnalysis';
import { mergeImportedMetaEntries } from './utils/mistakeNotebook';
import { createCustomFolder } from './utils/customFolders';
import { repairLatexJsonBackslashes } from './utils/paperValidator';
import {
  DEFAULT_DEVELOPER_NOTIFICATIONS,
  PYQ_YEARS,
  fetchStaticPyqIndex,
  getLocalPyqCatalog,
} from './data/phase1Catalog';
import { SAMPLE_TEST_01_RAW, createSeedData } from './data/sampleTest';
import { Dashboard } from './components/Dashboard';
import type { LaunchTimerConfig } from './components/InstructionsScreen';
import type { ImportActionResult } from './components/ImportFilesModal';
import { JeeLogoMark } from './components/AppBrand';
import { consumeOverlayPopstate } from './utils/historyNav';
import { pwaUpdateController } from './utils/pwaUpdate';

const InstructionsScreen = lazy(() =>
  import('./components/InstructionsScreen').then((m) => ({ default: m.InstructionsScreen }))
);
const ExamInterface = lazy(() =>
  import('./components/ExamInterface').then((m) => ({ default: m.ExamInterface }))
);
const AttemptReview = lazy(() =>
  import('./components/AttemptReview').then((m) => ({ default: m.AttemptReview }))
);
const OfflineAttemptReview = lazy(() =>
  import('./components/OfflineAttemptReview').then((m) => ({ default: m.OfflineAttemptReview }))
);
const BugReportModal = lazy(() =>
  import('./components/BugReportModal').then((m) => ({ default: m.BugReportModal }))
);
const OpeningSplashDemo = lazy(() =>
  import('./components/OpeningSplashDemo').then((m) => ({ default: m.OpeningSplashDemo }))
);
const MaintenanceScreen = lazy(() =>
  import('./components/MaintenanceScreen').then((m) => ({ default: m.MaintenanceScreen }))
);

const LazyViewFallback = (
  <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col items-center justify-center gap-3 px-4">
    <JeeLogoMark size="sm" />
    <div className="flex items-center gap-2 text-xs font-medium text-[#64748B]">
      <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5]" aria-hidden="true" />
      <span>Loading…</span>
    </div>
  </div>
);

type AppView =
  | { name: 'dashboard' }
  | { name: 'instructions'; paper: TestPaper }
  | { name: 'exam'; paper: TestPaper; session: InProgressExam }
  | { name: 'review'; attemptId: string }
  | { name: 'offline_review'; offlineId: string };

import {
  DAILY_AUTO_BACKUP_FILENAME,
  downloadJsonFile,
  hasNativeAllFilesAccess,
  hasNativeBackupFolderSupport,
  saveAutoBackupJsonToDevice,
} from './utils/fileDownload';
import {
  type AutoBackupMeta,
  LAST_APK_CHECK_DAY_KEY,
  LAST_BACKUP_NOTIF_DAY_KEY,
  LAST_PERM_NOTIF_DAY_KEY,
  LAST_SRS_NOTIF_DAY_KEY,
  NOTIFIED_APK_VERSION_KEY,
  NOTIFIED_DEV_IDS_KEY,
  getLocalDayKey,
  hasNativeNotificationsBridge,
  markDailyKeyNotified,
  readAutoBackupMeta,
  readNotifiedIdSet,
  sendAppNotification,
  shouldNotifyDailyKey,
  writeAutoBackupMeta,
  writeNotifiedIdSet,
} from './utils/appNotifications';
import { fetchLatestApkRelease } from './utils/appUpdate';

type DashboardTab = 'tests' | 'analysis' | 'mistakes' | 'profile';
const VALID_DASHBOARD_TABS = new Set<DashboardTab>(['tests', 'analysis', 'mistakes', 'profile']);

function readInitialTabFromUrl(): DashboardTab | undefined {
  if (typeof window === 'undefined') return undefined;
  const raw = new URLSearchParams(window.location.search).get('tab')?.trim().toLowerCase() ?? '';
  return VALID_DASHBOARD_TABS.has(raw as DashboardTab) ? (raw as DashboardTab) : undefined;
}

export default function App() {
  const [initialDashboardTab, setInitialDashboardTab] = useState<DashboardTab | undefined>(() =>
    readInitialTabFromUrl()
  );
  const [userPrefs, setUserPrefs] = useState<UserPreferences>(() => loadUserPreferences());
  const [loading, setLoading] = useState(true);
  const [splashDone, setSplashDone] = useState(false);

  // Clear ?tab= after capturing it so refreshing the page does not force the shortcut tab again
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('tab')) return;
    url.searchParams.delete('tab');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const maintenanceEnvOverride = getEnvMaintenanceMode();
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [cachedMaintenanceStatus, setCachedMaintenanceStatus] = useState<MaintenanceStatus | null>(
    () => readCachedMaintenanceStatus()
  );
  const [liveMaintenanceStatus, setLiveMaintenanceStatus] = useState<MaintenanceStatus | null>(null);
  const [liveVerifiedThisSession, setLiveVerifiedThisSession] = useState(false);
  const [maintenanceChecking, setMaintenanceChecking] = useState(true);
  const [maintenanceRefreshing, setMaintenanceRefreshing] = useState(false);
  const [turningOffMaintenance, setTurningOffMaintenance] = useState(false);
  const maintenanceSeqRef = useRef(0);
  const maintenanceBlockedRef = useRef(false);
  const lastDirectBackPopRef = useRef(false);
  const [publicPapers, setPublicPapers] = useState<PublicPaperEntry[]>([]);
  const [loadingPublicPaperId, setLoadingPublicPaperId] = useState<string | null>(null);
  const [staticPyqCatalog, setStaticPyqCatalog] = useState<PyqCatalogEntry[]>([]);
  const [pyqCatalog, setPyqCatalog] = useState<PyqCatalogEntry[]>(() => getLocalPyqCatalog());
  const [pyqCatalogIsLive, setPyqCatalogIsLive] = useState(false);
  const [notifications, setNotifications] = useState<DeveloperNotification[]>(
    DEFAULT_DEVELOPER_NOTIFICATIONS
  );
  const [notificationsAreLive, setNotificationsAreLive] = useState(false);
  const [userRequests, setUserRequests] = useState<UserRequestItem[]>([]);
  const [userRequestsLoading, setUserRequestsLoading] = useState(false);

  const [papers, setPapers] = useState<TestPaper[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [offlineAnalyses, setOfflineAnalyses] = useState<OfflineTestAnalysis[]>([]);
  const [analyses, setAnalyses] = useState<ImportedAnalysis[]>([]);
  const [bugReports, setBugReports] = useState<BugReport[]>([]);
  const [mistakeMeta, setMistakeMeta] = useState<MistakeMeta[]>([]);
  const [customFolders, setCustomFolders] = useState<CustomFolder[]>([]);
  const [inProgress, setInProgress] = useState<InProgressExam | null>(null);
  const [downloadingAllPyqs, setDownloadingAllPyqs] = useState(false);
  const [pyqDownloadProgress, setPyqDownloadProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [storageSummary, setStorageSummary] = useState<StorageSummary>({
    paperCount: 0,
    attemptCount: 0,
    analysisCount: 0,
    bugReportCount: 0,
    folderCount: 0,
    hasInProgress: false,
  });
  const [view, setView] = useState<AppView>({ name: 'dashboard' });
  const [examBackBlockedTick, setExamBackBlockedTick] = useState(0);
  const [bugReportContext, setBugReportContext] = useState<Omit<
    BugReportContext,
    'viewport' | 'timestamp'
  > | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [accountConflict, setAccountConflict] = useState<{
    user: FirebaseUser;
    previousOwnerUid: string;
    pendingProfile?: { displayName?: string; username?: string; storageMode?: StorageMode };
  } | null>(null);
  const [accountConflictBusy, setAccountConflictBusy] = useState(false);
  const [accountConflictError, setAccountConflictError] = useState<string | null>(null);
  const [pendingFailedAttempt, setPendingFailedAttempt] = useState<{
    attempt: ExamAttempt;
    error: string;
  } | null>(null);
  const [failedAttemptDownloadError, setFailedAttemptDownloadError] = useState<string | null>(null);
  const [retryingSaveAttempt, setRetryingSaveAttempt] = useState(false);

  const viewRef = useRef<AppView>(view);
  viewRef.current = view;
  const userPrefsRef = useRef<UserPreferences>(userPrefs);
  userPrefsRef.current = userPrefs;
  const pyqCatalogRef = useRef<PyqCatalogEntry[]>(pyqCatalog);
  pyqCatalogRef.current = pyqCatalog;
  const authUserRef = useRef<FirebaseUser | null>(authUser);
  authUserRef.current = authUser;
  const syncPausedForConflictRef = useRef(false);
  const bgSyncTimerRef = useRef<number | null>(null);
  const bgSyncInFlightRef = useRef(false);
  const bgSyncPromiseRef = useRef<Promise<void> | null>(null);
  const bgSyncDirtyRef = useRef(false);
  const scheduleBgSyncRef = useRef<((delayMs?: number) => void) | null>(null);
  const oversizedWarnedKeysRef = useRef<Set<string>>(new Set());
  const deletedTombstonesRef = useRef<DeletedRecordTombstones>(loadDeletedTombstones());
  const deletedDuringSyncRef = useRef<{
    papers: Set<string>;
    attempts: Set<string>;
    analyses: Set<string>;
    offlineAnalyses: Set<string>;
    customFolders: Set<string>;
  }>({
    papers: new Set(),
    attempts: new Set(),
    analyses: new Set(),
    offlineAnalyses: new Set(),
    customFolders: new Set(),
  });

  const recordTombstone = useCallback(
    (kind: keyof DeletedRecordTombstones, id: string) => {
      const now = Date.now();
      deletedDuringSyncRef.current[kind].add(id);
      deletedTombstonesRef.current = mergeDeletedTombstones(deletedTombstonesRef.current, {
        [kind]: { [id]: now },
      });
      saveDeletedTombstones(deletedTombstonesRef.current, authUserRef.current?.uid);
    },
    []
  );

  const clearTombstone = useCallback((kind: keyof DeletedRecordTombstones, id: string) => {
    deletedDuringSyncRef.current[kind].delete(id);
    const bucket = deletedTombstonesRef.current[kind];
    if (bucket && bucket[id]) {
      const nextBucket = { ...bucket };
      delete nextBucket[id];
      deletedTombstonesRef.current = {
        ...deletedTombstonesRef.current,
        [kind]: nextBucket,
      };
      saveDeletedTombstones(deletedTombstonesRef.current, authUserRef.current?.uid);
    }
  }, []);

  useEffect(() => {
    if (!loading && view.name !== 'dashboard' && initialDashboardTab) {
      setInitialDashboardTab(undefined);
    }
  }, [loading, view.name, initialDashboardTab]);

  const storageModeEpochRef = useRef(0);

  const updatePrefs = useCallback(
    (patch: Partial<UserPreferences>, options?: { skipSync?: boolean }) => {
      const skipSync = Boolean(options?.skipSync);
      const switchingToLocal = patch.storageMode === 'local';
      if (patch.storageMode !== undefined) {
        storageModeEpochRef.current += 1;
      }
      if (switchingToLocal && bgSyncTimerRef.current !== null) {
        window.clearTimeout(bgSyncTimerRef.current);
        bgSyncTimerRef.current = null;
        bgSyncDirtyRef.current = false;
      }
      const next: UserPreferences = {
        ...userPrefsRef.current,
        ...patch,
        ...(!skipSync && !switchingToLocal
          ? { prefsUpdatedAt: patch.prefsUpdatedAt ?? Date.now() }
          : {}),
      };
      userPrefsRef.current = next;
      saveUserPreferences(next);
      setUserPrefs(next);
      if (!skipSync && !switchingToLocal && next.storageMode === 'cloud') {
        scheduleBgSyncRef.current?.();
      }
    },
    []
  );

  // Apply selected display theme (light | dark | system | warm) immediately across the document
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const pref = userPrefs.themeMode ?? 'light';
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const resolved =
        pref === 'system' ? (media?.matches ? 'dark' : 'light') : pref;
      document.documentElement.setAttribute('data-theme', resolved);
      document.documentElement.classList.toggle('dark', resolved === 'dark');
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute(
          'content',
          resolved === 'dark' ? '#0B1120' : resolved === 'warm' ? '#F3F2ED' : '#2563EB'
        );
      }
    };

    applyTheme();
    if (pref !== 'system' || !media) return;
    media.addEventListener('change', applyTheme);
    return () => media.removeEventListener('change', applyTheme);
  }, [userPrefs.themeMode]);

  const syncHistory = useCallback(
    (mode: 'push' | 'replace', nextView: AppView['name'], attemptId?: string) => {
      if (typeof window === 'undefined') return;
      const state = attemptId
        ? { jeeCbtView: nextView, attemptId }
        : { jeeCbtView: nextView };
      try {
        if (mode === 'push') {
          const cur = window.history.state as { jeeCbtView?: string; attemptId?: string } | null;
          if (cur?.jeeCbtView === nextView && cur?.attemptId === attemptId) {
            return;
          }
          window.history.pushState(state, '');
        } else {
          window.history.replaceState(state, '');
        }
      } catch {
        // Ignore history restrictions in sandboxed environments
      }
    },
    []
  );

  const navigateBackToDashboard = useCallback(() => {
    const cur =
      typeof window !== 'undefined'
        ? (window.history.state as { jeeCbtView?: string } | null)
        : null;
    if (
      cur?.jeeCbtView === 'instructions' ||
      cur?.jeeCbtView === 'review' ||
      cur?.jeeCbtView === 'offline_review'
    ) {
      window.history.back();
    } else {
      setView({ name: 'dashboard' });
      window.scrollTo(0, 0);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const cur = window.history.state as { jeeCbtView?: string; jeeCbtOverlay?: string } | null;
    if (!cur?.jeeCbtView && !cur?.jeeCbtOverlay) {
      syncHistory('replace', 'dashboard');
    }
  }, [syncHistory]);

  useEffect(() => {
    const handleBackAction = (fromPopState: boolean): boolean => {
      if (fromPopState && lastDirectBackPopRef.current) {
        lastDirectBackPopRef.current = false;
        return true;
      }
      if (maintenanceBlockedRef.current) {
        return false;
      }
      const overlayOutcome = consumeOverlayPopstate();
      if (overlayOutcome === 'ignored' || overlayOutcome === 'overlay_closed') {
        return true;
      }
      const currentView = viewRef.current;
      const histState =
        typeof window !== 'undefined'
          ? (window.history.state as { jeeCbtView?: string } | null)
          : null;
      if (
        currentView.name === 'instructions' ||
        currentView.name === 'review' ||
        currentView.name === 'offline_review'
      ) {
        const nextView: AppView = { name: 'dashboard' };
        viewRef.current = nextView;
        setView(nextView);
        window.scrollTo(0, 0);
        const shouldPopHistory =
          (!fromPopState &&
            (histState?.jeeCbtView === 'instructions' ||
              histState?.jeeCbtView === 'review' ||
              histState?.jeeCbtView === 'offline_review' ||
              histState?.jeeCbtView === 'exam')) ||
          (currentView.name === 'review' && histState?.jeeCbtView === 'exam');
        if (shouldPopHistory) {
          try {
            lastDirectBackPopRef.current = !fromPopState;
            window.history.back();
          } catch {
            lastDirectBackPopRef.current = false;
          }
        }
        return true;
      }
      if (currentView.name === 'exam') {
        try {
          window.history.pushState({ jeeCbtView: 'exam' }, '');
        } catch {
          // Ignore history restrictions
        }
        setExamBackBlockedTick((n) => n + 1);
        return true;
      }
      return false;
    };

    const handlePopState = () => {
      handleBackAction(true);
    };

    (window as unknown as { __jeeCbtHandleBack?: () => boolean }).__jeeCbtHandleBack = () =>
      handleBackAction(false);
    window.addEventListener('popstate', handlePopState);
    return () => {
      delete (window as unknown as { __jeeCbtHandleBack?: () => boolean }).__jeeCbtHandleBack;
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const activeReviewId =
    view.name === 'review'
      ? view.attemptId
      : view.name === 'offline_review'
        ? view.offlineId
        : '';
  useEffect(() => {
    if (
      view.name === 'dashboard' ||
      view.name === 'instructions' ||
      view.name === 'review' ||
      view.name === 'offline_review'
    ) {
      window.scrollTo(0, 0);
    }
  }, [view.name, activeReviewId]);

  const refreshAllFromDB = useCallback(async () => {
    const [p, a, off, an, br, mm, cf, active, summary] = await Promise.all([
      getAllPapers(),
      getAllAttempts(),
      getAllOfflineAnalyses(),
      getAllAnalyses(),
      getAllBugReports(),
      getAllMistakeMeta(),
      getAllCustomFolders(),
      getInProgressExam(),
      getStorageSummary(),
    ]);
    setPapers(p);
    setAttempts(a);
    setOfflineAnalyses(off);
    setAnalyses(an);
    setBugReports(br);
    setMistakeMeta(mm);
    setCustomFolders(cf);
    setInProgress(active);
    setStorageSummary(summary);
    return {
      papers: p,
      attempts: a,
      offlineAnalyses: off,
      analyses: an,
      bugReports: br,
      mistakeMeta: mm,
      customFolders: cf,
      active,
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    async function init() {
      try {
        if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
          void navigator.storage.persist();
        }
        const seededFlag = localStorage.getItem('jee_cbt_seeded_v1');
        let initial = await refreshAllFromDB();

        // One-time idempotent cleanup of legacy seeded 209/300 demo attempt
        const demoCleanupKey = 'jee_cbt_demo_cleanup_v1';
        if (!localStorage.getItem(demoCleanupKey)) {
          const legacyDemos = initial.attempts.filter(
            (a) =>
              a.testId === SAMPLE_TEST_01_RAW.testId &&
              a.totalScore === 209 &&
              a.focusExitEvents?.[0]?.durationSeconds === 8.4
          );
          if (legacyDemos.length > 0) {
            for (const demo of legacyDemos) {
              recordTombstone('attempts', demo.attemptId);
              await deleteAttempt(demo.attemptId);
            }
            initial = await refreshAllFromDB();
          }
          localStorage.setItem(demoCleanupKey, '1');
        }

        if (!seededFlag && initial.papers.length === 0 && initial.attempts.length === 0) {
          const { paper } = createSeedData();
          await savePaper(paper);
          localStorage.setItem('jee_cbt_seeded_v1', '1');
          const afterSeed = await refreshAllFromDB();
          if (mounted && afterSeed.active) {
            const matchedPaper = afterSeed.papers.find((x) => x.testId === afterSeed.active?.testId);
            if (matchedPaper) {
              setSplashDone(true);
              pwaUpdateController.setExamState('exam');
              syncHistory('replace', 'dashboard');
              syncHistory('push', 'exam');
              setView({ name: 'exam', paper: matchedPaper, session: afterSeed.active });
            }
          }
        } else if (mounted && initial.active) {
          // CRITICAL: Never show opening animation when resuming/returning to an active exam!
          const matchedPaper =
            initial.active.paperSnapshot ??
            initial.papers.find((x) => x.testId === initial.active?.testId) ??
            pyqCatalogRef.current.find((entry) => entry.paper?.testId === initial.active?.testId)?.paper;
          setSplashDone(true);
          if (matchedPaper) {
            if (initial.active.pausedAt) {
              setStrictExitTimestamp('', null);
            }
            pwaUpdateController.setExamState('exam');
            syncHistory('replace', 'dashboard');
            syncHistory('push', 'exam');
            setView({ name: 'exam', paper: matchedPaper, session: initial.active });
          }
        } else if (mounted && typeof window !== 'undefined') {
          const histState = window.history.state as
            | { jeeCbtView?: string; attemptId?: string }
            | null;
          if (
            histState?.jeeCbtView === 'review' &&
            histState.attemptId &&
            initial.attempts.some((a) => a.attemptId === histState.attemptId)
          ) {
            setSplashDone(true);
            setView({ name: 'review', attemptId: histState.attemptId });
          }
        }
      } catch (err) {
        if (mounted) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : "Couldn't open storage on this device. Please refresh and try again.",
          });
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void init();
    return () => {
      mounted = false;
    };
  }, [recordTombstone, refreshAllFromDB, syncHistory]);

  // Listen for Firebase Auth session changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      const prevUid = authUserRef.current?.uid ?? null;
      const nextUid = user?.uid ?? null;
      if (prevUid !== nextUid) {
        deletedTombstonesRef.current = nextUid
          ? loadDeletedTombstones(nextUid)
          : createEmptyTombstones();
        deletedDuringSyncRef.current = {
          papers: new Set(),
          attempts: new Set(),
          analyses: new Set(),
          offlineAnalyses: new Set(),
          customFolders: new Set(),
        };
        oversizedWarnedKeysRef.current.clear();
      }
      setAuthUser(user);
      setAuthReady(true);
      if (user) {
        const existingOwner = getLocalDataOwner();
        if (resolveAccountDataIsolation(existingOwner, user.uid) === 'conflict' && existingOwner) {
          syncPausedForConflictRef.current = true;
          setAccountConflict((prev) =>
            prev?.user.uid === user.uid
              ? prev
              : {
                  user,
                  previousOwnerUid: existingOwner,
                  pendingProfile: { storageMode: 'cloud' },
                }
          );
        } else {
          syncPausedForConflictRef.current = false;
          setAccountConflict(null);
          if (!existingOwner) {
            setLocalDataOwner(user.uid);
          }
        }
        updatePrefs(
          {
            cloudSignedIn: true,
            email: user.email ?? userPrefsRef.current.email,
          },
          { skipSync: true }
        );
      } else {
        syncPausedForConflictRef.current = false;
        setAccountConflict(null);
        updatePrefs({ cloudSignedIn: false }, { skipSync: true });
      }
    });
    return () => unsubscribe();
  }, [updatePrefs]);

  // Load bundled static PYQ index immediately (independent of Firestore)
  useEffect(() => {
    let active = true;
    fetchStaticPyqIndex()
      .then((entries) => {
        if (active) setStaticPyqCatalog(entries);
      })
      .catch((err) => {
        console.warn('Could not load /pyqs/index.json:', err);
      });
    return () => {
      active = false;
    };
  }, []);

  // Match firestore.rules isAdmin(): bootstrapped verified email OR admins/{uid} doc
  const [adminDocUid, setAdminDocUid] = useState<string | null>(null);
  useEffect(() => {
    if (!authUser || !authUser.emailVerified || isAdminEmail(authUser.email)) {
      setAdminDocUid(null);
      return;
    }
    let active = true;
    const uid = authUser.uid;
    getDoc(doc(db, 'admins', uid))
      .then((snap) => {
        if (active) setAdminDocUid(snap.exists() ? uid : null);
      })
      .catch(() => {
        if (active) setAdminDocUid(null);
      });
    return () => {
      active = false;
    };
  }, [authUser]);

  const isAdminSignedIn = Boolean(
    authUser &&
      authUser.emailVerified &&
      (isAdminEmail(authUser.email) || adminDocUid === authUser.uid)
  );

  // Live server Maintenance Mode check + real-time listener + online/offline/visibility re-checks
  const checkLiveMaintenance = useCallback(async (opts?: { showRefreshing?: boolean }) => {
    const seq = ++maintenanceSeqRef.current;
    if (opts?.showRefreshing) setMaintenanceRefreshing(true);
    try {
      const result = await fetchLiveMaintenanceStatus();
      if (seq !== maintenanceSeqRef.current) return;
      if (result.verified && result.status) {
        setLiveMaintenanceStatus(result.status);
        setCachedMaintenanceStatus(result.status);
        setLiveVerifiedThisSession(true);
      } else if (result.status) {
        setCachedMaintenanceStatus(result.status);
      }
    } finally {
      if (seq === maintenanceSeqRef.current) {
        setMaintenanceChecking(false);
        if (opts?.showRefreshing) setMaintenanceRefreshing(false);
      } else if (opts?.showRefreshing) {
        setMaintenanceRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    void checkLiveMaintenance();

    const unsubscribe = subscribeMaintenanceStatus(
      ({ status, fromCache }) => {
        if (!active) return;
        if (!fromCache) {
          maintenanceSeqRef.current += 1;
          setLiveMaintenanceStatus(status);
          setCachedMaintenanceStatus(status);
          setLiveVerifiedThisSession(true);
          setMaintenanceChecking(false);
        } else if (status.maintenanceMode) {
          setCachedMaintenanceStatus(status);
        }
      },
      (err) => {
        console.warn('Maintenance status listener warning:', err);
      }
    );

    const handleOnline = () => {
      setIsOnline(true);
      void checkLiveMaintenance();
    };
    const handleOffline = () => {
      setIsOnline(false);
      void checkLiveMaintenance();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkLiveMaintenance();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [checkLiveMaintenance]);

  const effectiveMaintenanceStatus: MaintenanceStatus = liveMaintenanceStatus ??
    cachedMaintenanceStatus ?? {
      maintenanceMode: maintenanceEnvOverride,
      message: DEFAULT_MAINTENANCE_MESSAGE,
      verifiedAt: 0,
    };

  const maintenanceGate = evaluateMaintenanceGate({
    isAdminSignedIn,
    envOverride: maintenanceEnvOverride,
    checkingInitial: maintenanceChecking,
    isOnline,
    liveVerifiedThisSession,
    liveStatus: liveMaintenanceStatus,
    cachedStatus: cachedMaintenanceStatus,
    currentAppVersion: getAppVersion(),
  });

  // Never abruptly unmount an active in-memory exam.
  // When offline/unverified with a saved STRICT-MODE exam, keep Dashboard locked and allow resuming
  // only that strict-mode exam directly from MaintenanceScreen.
  const canResumeOfflineStrictExam =
    !maintenanceEnvOverride &&
    maintenanceGate.reason === 'offline_unverified' &&
    Boolean(inProgress && inProgress.strictMode);
  const bypassMaintenanceForExam =
    !maintenanceEnvOverride && view.name === 'exam';
  const isMaintenanceBlocking = maintenanceGate.access === 'block' && !bypassMaintenanceForExam;
  maintenanceBlockedRef.current = isMaintenanceBlocking;

  useEffect(() => {
    if (loading || maintenanceGate.access === 'loading') {
      pwaUpdateController.setExamState('booting');
    } else if (isMaintenanceBlocking) {
      pwaUpdateController.setExamState('idle');
    } else if (view.name === 'exam') {
      pwaUpdateController.setExamState('exam');
    } else {
      pwaUpdateController.setExamState('idle');
    }
  }, [loading, maintenanceGate.access, isMaintenanceBlocking, view.name]);

  const handleSaveMaintenanceStatus = useCallback(
    async (params: {
      maintenanceMode: boolean;
      message: string;
      eta?: string;
      minSupportedVersion?: string;
    }) => {
      const updated = await setMaintenanceStatus(params);
      maintenanceSeqRef.current += 1;
      setLiveMaintenanceStatus(updated);
      setCachedMaintenanceStatus(updated);
      setLiveVerifiedThisSession(true);
      setFeedback({
        type: 'success',
        text: updated.maintenanceMode
          ? 'Maintenance Mode enabled. Only you (Developer) can access the app.'
          : updated.minSupportedVersion
            ? `App is LIVE (minimum version ${updated.minSupportedVersion} enforced).`
            : 'Maintenance Mode disabled. App is now LIVE for everyone.',
      });
    },
    []
  );

  const handleQuickTurnOffMaintenance = useCallback(async () => {
    setTurningOffMaintenance(true);
    try {
      await handleSaveMaintenanceStatus({
        maintenanceMode: false,
        message: effectiveMaintenanceStatus.message || DEFAULT_MAINTENANCE_MESSAGE,
        eta: undefined,
        minSupportedVersion: effectiveMaintenanceStatus.minSupportedVersion,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: friendlyFirestoreError(err),
      });
    } finally {
      setTurningOffMaintenance(false);
    }
  }, [
    effectiveMaintenanceStatus.message,
    effectiveMaintenanceStatus.minSupportedVersion,
    handleSaveMaintenanceStatus,
  ]);
  useEffect(() => {
    let active = true;
    async function loadLiveCatalog() {
      const [pyqRes, notifRes, pubRes] = await Promise.allSettled([
        fetchPublicPyqs(),
        fetchDeveloperNotifications(),
        fetchPublicPapers({ includeHidden: isAdminSignedIn }),
      ]);
      if (!active) return;
      if (pyqRes.status === 'fulfilled' && pyqRes.value.length > 0) {
        setPyqCatalog(pyqRes.value);
        setPyqCatalogIsLive(true);
      } else {
        setPyqCatalog(getLocalPyqCatalog());
        setPyqCatalogIsLive(false);
      }
      if (notifRes.status === 'fulfilled' && notifRes.value.length > 0) {
        setNotifications(notifRes.value);
        setNotificationsAreLive(true);
      } else {
        setNotifications(DEFAULT_DEVELOPER_NOTIFICATIONS);
        setNotificationsAreLive(false);
      }
      if (pubRes.status === 'fulfilled') {
        setPublicPapers(pubRes.value);
        if (pubRes.value.some((p) => !p.isHidden && p.category === 'pyq')) {
          setPyqCatalogIsLive(true);
        }
      }
    }
    void loadLiveCatalog();
    return () => {
      active = false;
    };
  }, [isAdminSignedIn]);

  const dailyBackupRunningRef = useRef(false);

  const runDailyDeviceBackup = useCallback(
    async (options?: { force?: boolean; silent?: boolean }): Promise<AutoBackupMeta | null> => {
      if (!hasNativeBackupFolderSupport()) return null;
      if (dailyBackupRunningRef.current) return readAutoBackupMeta();
      const now = new Date();
      const today = getLocalDayKey(now);
      const existing = readAutoBackupMeta();

      if (!hasNativeAllFilesAccess()) {
        const meta: AutoBackupMeta = {
          lastDate: existing?.lastDate ?? '',
          lastAt: existing?.lastAt ?? 0,
          status: 'needs_permission',
          path: 'Internal storage/jee cbt/backup/' + DAILY_AUTO_BACKUP_FILENAME,
          error: 'Grant All Files Access in Profile to enable daily backups.',
        };
        writeAutoBackupMeta(meta);
        if (!options?.silent) {
          setFeedback({
            type: 'warning',
            text: 'Grant All Files Access in Profile so daily backups save to Internal storage/jee cbt/backup.',
          });
        } else if (shouldNotifyDailyKey(LAST_PERM_NOTIF_DAY_KEY, now)) {
          const sent = sendAppNotification({
            id: 'jee-cbt-storage-perm',
            channel: 'jee_cbt_backup',
            title: 'Storage permission needed for backups',
            body: 'Open Profile → All Files Access so daily backups save to Internal storage/jee cbt/backup.',
          });
          if (sent) markDailyKeyNotified(LAST_PERM_NOTIF_DAY_KEY, now);
        }
        return meta;
      }

      if (!options?.force && existing?.status === 'ok' && existing.lastDate === today) {
        return existing;
      }

      dailyBackupRunningRef.current = true;
      try {
        const archive = await exportFullBackup();
        const hasAnyData =
          archive.papers.length > 0 ||
          archive.attempts.length > 0 ||
          (archive.offlineAnalyses?.length ?? 0) > 0 ||
          archive.analyses.length > 0 ||
          (archive.mistakeMeta?.length ?? 0) > 0 ||
          (archive.customFolders?.length ?? 0) > 0;

        if (!options?.force && !hasAnyData) {
          return existing;
        }

        const res = await saveAutoBackupJsonToDevice(archive, DAILY_AUTO_BACKUP_FILENAME);
        if (res.status === 'ok') {
          const meta: AutoBackupMeta = {
            lastDate: today,
            lastAt: now.getTime(),
            status: 'ok',
            path: res.detail,
          };
          writeAutoBackupMeta(meta);
          if (!options?.silent) {
            setFeedback({
              type: 'success',
              text: `Daily backup updated: ${res.detail}`,
            });
          } else if (shouldNotifyDailyKey(LAST_BACKUP_NOTIF_DAY_KEY, now)) {
            const sent = sendAppNotification({
              id: 'jee-cbt-daily-backup',
              channel: 'jee_cbt_backup',
              title: 'Daily backup updated',
              body: `Saved ${archive.attempts.length} attempts & ${archive.papers.length} papers to Internal storage/jee cbt/backup/${DAILY_AUTO_BACKUP_FILENAME}.`,
            });
            if (sent) markDailyKeyNotified(LAST_BACKUP_NOTIF_DAY_KEY, now);
          }
          return meta;
        }
        if (res.status === 'needs_permission') {
          const meta: AutoBackupMeta = {
            lastDate: existing?.lastDate ?? '',
            lastAt: existing?.lastAt ?? 0,
            status: 'needs_permission',
            path: 'Internal storage/jee cbt/backup/' + DAILY_AUTO_BACKUP_FILENAME,
            error: res.detail,
          };
          writeAutoBackupMeta(meta);
          if (!options?.silent) {
            setFeedback({ type: 'warning', text: res.detail });
          }
          return meta;
        }
        const meta: AutoBackupMeta = {
          lastDate: existing?.lastDate ?? '',
          lastAt: existing?.lastAt ?? 0,
          status: 'error',
          path: 'Internal storage/jee cbt/backup/' + DAILY_AUTO_BACKUP_FILENAME,
          error: res.detail,
        };
        writeAutoBackupMeta(meta);
        if (!options?.silent) {
          setFeedback({ type: 'error', text: res.detail });
        }
        return meta;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Daily backup failed.';
        const meta: AutoBackupMeta = {
          lastDate: existing?.lastDate ?? '',
          lastAt: existing?.lastAt ?? 0,
          status: 'error',
          path: 'Internal storage/jee cbt/backup/' + DAILY_AUTO_BACKUP_FILENAME,
          error: msg,
        };
        writeAutoBackupMeta(meta);
        if (!options?.silent) {
          setFeedback({ type: 'error', text: msg });
        }
        return meta;
      } finally {
        dailyBackupRunningRef.current = false;
      }
    },
    []
  );

  // Trigger daily backup to Internal storage/jee cbt/backup on app open, return to foreground, permission grant, and across midnight
  useEffect(() => {
    if (loading || !hasNativeBackupFolderSupport()) return;
    const runCheck = () => {
      void runDailyDeviceBackup({ silent: true });
    };
    const timer = window.setTimeout(runCheck, 1500);
    const interval = window.setInterval(runCheck, 30 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') runCheck();
    };
    window.addEventListener('jee-cbt-native-permissions-changed', runCheck);
    window.addEventListener('focus', runCheck);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener('jee-cbt-native-permissions-changed', runCheck);
      window.removeEventListener('focus', runCheck);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loading, runDailyDeviceBackup]);

  // Notify Android user once for each new unread live DeveloperNotification
  useEffect(() => {
    if (!hasNativeNotificationsBridge() || !notificationsAreLive || notifications.length === 0) {
      return;
    }
    const existing = readNotifiedIdSet(NOTIFIED_DEV_IDS_KEY);
    if (existing === null) {
      // Seed defaults on first launch so pre-existing notices do not spam
      writeNotifiedIdSet(
        NOTIFIED_DEV_IDS_KEY,
        [...DEFAULT_DEVELOPER_NOTIFICATIONS.map((n) => n.id), ...(userPrefs.readNotificationIds ?? [])]
      );
      return;
    }
    const readSet = new Set(userPrefs.readNotificationIds ?? []);
    const nextIds = new Set(existing);
    let notifiedAny = false;
    for (const item of notifications) {
      if (readSet.has(item.id) || existing.has(item.id)) continue;
      const sent = sendAppNotification({
        id: `dev-notif-${item.id}`,
        channel: 'jee_cbt_updates',
        title: `${item.badge}: ${item.title}`,
        body: item.body,
      });
      if (sent) {
        nextIds.add(item.id);
        notifiedAny = true;
      }
    }
    if (notifiedAny) {
      writeNotifiedIdSet(NOTIFIED_DEV_IDS_KEY, nextIds);
    }
  }, [notifications, notificationsAreLive, userPrefs.readNotificationIds]);

  // Daily check for new APK release & Mistake Notebook SRS due cards (Android APK only)
  useEffect(() => {
    if (loading || !hasNativeNotificationsBridge()) return;
    const now = new Date();
    if (isOnline && shouldNotifyDailyKey(LAST_APK_CHECK_DAY_KEY, now)) {
      markDailyKeyNotified(LAST_APK_CHECK_DAY_KEY, now);
      void fetchLatestApkRelease().then((info) => {
        if (info.status !== 'available' || !info.latestVersion) return;
        try {
          const prev = localStorage.getItem(NOTIFIED_APK_VERSION_KEY);
          if (prev === info.latestVersion) return;
          const sent = sendAppNotification({
            id: `apk-update-${info.latestVersion}`,
            channel: 'jee_cbt_updates',
            title: 'App Update Available',
            body: `Version ${info.latestVersion} is ready to install right over your existing app without losing data. Open Profile → App Updates.`,
          });
          if (sent) localStorage.setItem(NOTIFIED_APK_VERSION_KEY, info.latestVersion);
        } catch {
          // Ignore storage errors
        }
      });
    }

    if (userPrefs.mistakeSrsEnabled && shouldNotifyDailyKey(LAST_SRS_NOTIF_DAY_KEY, now)) {
      const dueCount = mistakeMeta.filter(
        (m) => !m.mastered && !m.syllabusPending && m.srs?.enabled && m.srs.dueAt <= now.getTime()
      ).length;
      if (dueCount > 0) {
        const sent = sendAppNotification({
          id: 'jee-cbt-srs-due',
          channel: 'jee_cbt_reminders',
          title: 'Revision cards due today',
          body: `You have ${dueCount} mistake notebook ${dueCount === 1 ? 'card' : 'cards'} due for review.`,
        });
        if (sent) markDailyKeyNotified(LAST_SRS_NOTIF_DAY_KEY, now);
      }
    }
  }, [loading, isOnline, mistakeMeta, userPrefs.mistakeSrsEnabled]);

  // Load private QP & feature requests (all for verified admin, own for signed-in users)
  const refreshUserRequests = useCallback(async () => {
    const activeUser = authUserRef.current;
    if (!activeUser) {
      setUserRequests([]);
      return;
    }
    setUserRequestsLoading(true);
    try {
      const isAdmin = Boolean(
        activeUser.emailVerified &&
          (isAdminEmail(activeUser.email) || adminDocUid === activeUser.uid)
      );
      const items = await fetchUserRequests({
        user: activeUser,
        isAdmin,
      });
      setUserRequests(items);
    } catch {
      // Non-fatal when offline or before rules deploy
    } finally {
      setUserRequestsLoading(false);
    }
  }, [adminDocUid]);

  useEffect(() => {
    if (!authUser) {
      setUserRequests([]);
      return;
    }
    void refreshUserRequests();
  }, [authUser, isAdminSignedIn, refreshUserRequests]);

  const runUnifiedCloudSync = useCallback(
    async (params: {
      targetUser: FirebaseUser;
      silent: boolean;
      overrideProfile?: { displayName?: string; username?: string; storageMode?: StorageMode };
    }) => {
      const { targetUser, silent, overrideProfile } = params;
      const storageModeEpochAtStart = storageModeEpochRef.current;
      const local = await refreshAllFromDB();
      const curPrefs = userPrefsRef.current;
      const cloudProfile = await fetchUserProfileFromCloud(targetUser.uid);

      // Merge persistent deletion tombstones (local + cloud)
      let tombstones = mergeDeletedTombstones(
        deletedTombstonesRef.current,
        cloudProfile?.deletedRecords
      );
      deletedTombstonesRef.current = tombstones;
      saveDeletedTombstones(tombstones, targetUser.uid);

      // Pull cloud records FIRST so another device's newer edits are never overwritten
      const pulled = await pullCloudBackupRecords(targetUser.uid);

      const isTombstoned = (kind: keyof DeletedRecordTombstones, id: string) =>
        Boolean(tombstones[kind]?.[id] || deletedDuringSyncRef.current[kind].has(id));

      // Propagate tombstones: remove tombstoned records locally & retry failed cloud deletes
      let localTombstoneDeletes = 0;
      const cloudDeletePromises: Promise<unknown>[] = [];

      for (const p of local.papers) {
        if (isTombstoned('papers', p.testId)) {
          await deletePaper(p.testId);
          localTombstoneDeletes += 1;
        }
      }
      for (const a of local.attempts) {
        if (isTombstoned('attempts', a.attemptId)) {
          await deleteAttempt(a.attemptId);
          localTombstoneDeletes += 1;
        }
      }
      for (const off of local.offlineAnalyses) {
        if (isTombstoned('offlineAnalyses', off.id)) {
          await deleteOfflineAnalysis(off.id);
          localTombstoneDeletes += 1;
        }
      }
      for (const cf of local.customFolders) {
        if (isTombstoned('customFolders', cf.folderId)) {
          await deleteCustomFolder(cf.folderId);
          localTombstoneDeletes += 1;
        }
      }

      for (const p of pulled.papers) {
        if (isTombstoned('papers', p.testId)) {
          cloudDeletePromises.push(deleteCloudPaper(targetUser.uid, p.testId).catch(() => {}));
        }
      }
      for (const a of pulled.attempts) {
        if (isTombstoned('attempts', a.attemptId)) {
          cloudDeletePromises.push(deleteCloudAttempt(targetUser.uid, a.attemptId).catch(() => {}));
        }
      }
      for (const an of pulled.analyses) {
        if (isTombstoned('analyses', an.analysisId) || isTombstoned('attempts', an.attemptId)) {
          cloudDeletePromises.push(deleteCloudAnalysis(targetUser.uid, an.analysisId).catch(() => {}));
        }
      }
      for (const off of pulled.offlineAnalyses) {
        if (isTombstoned('offlineAnalyses', off.id)) {
          cloudDeletePromises.push(
            deleteCloudOfflineAnalysis(targetUser.uid, off.id).catch(() => {})
          );
        }
      }
      if (!pulled.foldersUnavailable) {
        for (const cf of pulled.customFolders) {
          if (isTombstoned('customFolders', cf.folderId)) {
            cloudDeletePromises.push(
              deleteCloudCustomFolder(targetUser.uid, cf.folderId).catch(() => {})
            );
          }
        }
      }
      if (cloudDeletePromises.length > 0) {
        await Promise.all(cloudDeletePromises);
      }

      // Filter live records against tombstones (also refresh in case deletes happened during cloud wait)
      const safeLocalPapers = local.papers.filter((p) => !isTombstoned('papers', p.testId));
      const safeLocalAttempts = local.attempts.filter((a) => !isTombstoned('attempts', a.attemptId));
      const safeLocalAnalyses = local.analyses.filter(
        (an) => !isTombstoned('analyses', an.analysisId) && !isTombstoned('attempts', an.attemptId)
      );
      const safeLocalOffline = local.offlineAnalyses.filter(
        (o) => !isTombstoned('offlineAnalyses', o.id)
      );
      const safeLocalFolders = local.customFolders.filter(
        (cf) => !isTombstoned('customFolders', cf.folderId)
      );

      const safePulled = {
        papers: pulled.papers.filter((x) => !isTombstoned('papers', x.testId)),
        attempts: pulled.attempts.filter((x) => !isTombstoned('attempts', x.attemptId)),
        mistakeMeta: pulled.mistakeMeta,
        analyses: pulled.analyses.filter(
          (x) => !isTombstoned('analyses', x.analysisId) && !isTombstoned('attempts', x.attemptId)
        ),
        offlineAnalyses: pulled.offlineAnalyses.filter(
          (x) => !isTombstoned('offlineAnalyses', x.id)
        ),
        customFolders: pulled.customFolders.filter(
          (x) => !isTombstoned('customFolders', x.folderId)
        ),
      };

      const cloudPaperMap = new Map(safePulled.papers.map((p) => [p.testId, p]));
      const cloudAttemptMap = new Map(safePulled.attempts.map((a) => [a.attemptId, a]));
      const cloudMetaMap = new Map(safePulled.mistakeMeta.map((m) => [m.metaId, m]));
      const cloudAnalysisMap = new Map(safePulled.analyses.map((an) => [an.analysisId, an]));
      const cloudOfflineIds = new Set(safePulled.offlineAnalyses.map((o) => o.id));
      const cloudFolderMap = new Map(safePulled.customFolders.map((cf) => [cf.folderId, cf]));

      const papersToPush = safeLocalPapers.filter((p) => {
        const c = cloudPaperMap.get(p.testId);
        if (!c) return true;
        return (p.updatedAt ?? p.importedAt ?? 0) > (c.updatedAt ?? c.importedAt ?? 0);
      });
      const attemptsToPush = safeLocalAttempts.filter((a) => {
        const c = cloudAttemptMap.get(a.attemptId);
        return !c || (a.updatedAt ?? 0) > (c.updatedAt ?? 0);
      });
      const metaToPush = local.mistakeMeta.filter((m) => {
        const c = cloudMetaMap.get(m.metaId);
        return !c || m.updatedAt > c.updatedAt;
      });
      const analysesToPush = safeLocalAnalyses.filter((an) => {
        const c = cloudAnalysisMap.get(an.analysisId);
        if (!c) return true;
        return (an.updatedAt ?? an.importedAt ?? 0) > (c.updatedAt ?? c.importedAt ?? 0);
      });
      const offlineToPush = safeLocalOffline.filter((o) => !cloudOfflineIds.has(o.id));
      const foldersToPush = pulled.foldersUnavailable
        ? []
        : safeLocalFolders.filter((cf) => {
            const c = cloudFolderMap.get(cf.folderId);
            return !c || cf.updatedAt > c.updatedAt;
          });

      const localPrefsTs =
        typeof curPrefs.prefsUpdatedAt === 'number' && Number.isFinite(curPrefs.prefsUpdatedAt)
          ? curPrefs.prefsUpdatedAt
          : 0;
      const cloudPrefsTs =
        typeof cloudProfile?.preferences?.prefsUpdatedAt === 'number' &&
        Number.isFinite(cloudProfile.preferences.prefsUpdatedAt)
          ? cloudProfile.preferences.prefsUpdatedAt
          : 0;
      const cloudWins = cloudPrefsTs > localPrefsTs;
      const mergedPrefsBase = mergePreferencesNewestWins(curPrefs, cloudProfile?.preferences);
      const mergedPrefs: UserPreferences = {
        ...mergedPrefsBase,
        ...(overrideProfile?.displayName
          ? { displayName: overrideProfile.displayName }
          : cloudProfile?.displayName && (cloudWins || !curPrefs.hasCompletedOnboarding)
            ? { displayName: cloudProfile.displayName }
            : {}),
        ...(overrideProfile?.username
          ? { username: overrideProfile.username }
          : cloudProfile?.username && (cloudWins || !curPrefs.hasCompletedOnboarding)
            ? { username: cloudProfile.username }
            : {}),
      };
      const resolvedDisplayName =
        overrideProfile?.displayName ??
        mergedPrefs.displayName ??
        targetUser.displayName ??
        'Student';
      const resolvedUsername = overrideProfile?.username ?? mergedPrefs.username;
      const resolvedStorageMode: StorageMode =
        storageModeEpochRef.current !== storageModeEpochAtStart
          ? userPrefsRef.current.storageMode
          : (overrideProfile?.storageMode ?? userPrefsRef.current.storageMode);

      const mergedCounts = {
        paperCount: new Set([
          ...safeLocalPapers.map((x) => x.testId),
          ...safePulled.papers.map((x) => x.testId),
        ]).size,
        attemptCount: new Set([
          ...safeLocalAttempts.map((x) => x.attemptId),
          ...safePulled.attempts.map((x) => x.attemptId),
        ]).size,
        mistakeMetaCount: new Set([
          ...local.mistakeMeta.map((x) => x.metaId),
          ...safePulled.mistakeMeta.map((x) => x.metaId),
        ]).size,
        analysisCount: new Set([
          ...safeLocalAnalyses.map((x) => x.analysisId),
          ...safePulled.analyses.map((x) => x.analysisId),
        ]).size,
        offlineAnalysisCount: new Set([
          ...safeLocalOffline.map((x) => x.id),
          ...safePulled.offlineAnalyses.map((x) => x.id),
        ]).size,
        ...(!pulled.foldersUnavailable
          ? {
              customFolderCount: new Set([
                ...safeLocalFolders.map((x) => x.folderId),
                ...safePulled.customFolders.map((x) => x.folderId),
              ]).size,
            }
          : {}),
      };

      // Re-merge any tombstones created while awaiting cloud pulls
      tombstones = mergeDeletedTombstones(deletedTombstonesRef.current, tombstones);
      deletedTombstonesRef.current = tombstones;

      // Push only new or locally-newer records & merged profile with accurate TOTAL counts
      const pushRes = await pushLocalBackupToCloud({
        user: targetUser,
        papers: papersToPush,
        attempts: attemptsToPush,
        mistakeMeta: metaToPush,
        analyses: analysesToPush,
        offlineAnalyses: offlineToPush,
        customFolders: foldersToPush,
        profile: {
          displayName: resolvedDisplayName,
          username: resolvedUsername,
          storageMode: resolvedStorageMode,
          preferences: mergedPrefs,
          deletedRecords: tombstones,
        },
        profileCounts: mergedCounts,
        knownExistingIds: pulled.existingDocIds,
        skipCustomFolders: pulled.foldersUnavailable,
      });

      // Re-filter against any deletions made while uploading
      const finalPulled = {
        papers: safePulled.papers.filter((x) => !isTombstoned('papers', x.testId)),
        attempts: safePulled.attempts.filter((x) => !isTombstoned('attempts', x.attemptId)),
        mistakeMeta: safePulled.mistakeMeta,
        analyses: safePulled.analyses.filter(
          (x) => !isTombstoned('analyses', x.analysisId) && !isTombstoned('attempts', x.attemptId)
        ),
        offlineAnalyses: safePulled.offlineAnalyses.filter(
          (x) => !isTombstoned('offlineAnalyses', x.id)
        ),
        customFolders: safePulled.customFolders.filter(
          (x) => !isTombstoned('customFolders', x.folderId)
        ),
      };

      const merged = await mergeLocalRecords(finalPulled);

      const finalStorageMode: StorageMode =
        storageModeEpochRef.current !== storageModeEpochAtStart
          ? userPrefsRef.current.storageMode
          : resolvedStorageMode;

      updatePrefs(
        {
          ...mergedPrefs,
          storageMode: finalStorageMode,
          ...(silent
            ? {}
            : {
                cloudSignedIn: true,
                displayName: resolvedDisplayName,
                username: resolvedUsername,
                email: targetUser.email ?? cloudProfile?.email ?? curPrefs.email,
              }),
        },
        { skipSync: true }
      );

      const pulledTotal =
        merged.papersAdded +
        merged.attemptsAdded +
        merged.analysesAdded +
        merged.mistakeMetaMerged +
        merged.offlineAnalysesAdded +
        merged.customFoldersMerged;

      if (!silent || pulledTotal > 0 || localTombstoneDeletes > 0) {
        await refreshAllFromDB();
      }

      const chunksUnavailable = Boolean(pushRes.chunksUnavailable || pulled.chunksUnavailable);
      if (silent) {
        const newlyWarned = pushRes.skippedOversized.filter(
          (label) => !oversizedWarnedKeysRef.current.has(label)
        );
        if (newlyWarned.length > 0) {
          for (const label of newlyWarned) oversizedWarnedKeysRef.current.add(label);
          setFeedback({
            type: 'warning',
            text: chunksUnavailable
              ? `${newlyWarned.length} large item${newlyWarned.length === 1 ? '' : 's'} could not sync until updated Firestore rules are deployed. Export a local JSON backup to keep everything safe.`
              : `${newlyWarned.length} oversized item${newlyWarned.length === 1 ? '' : 's'} (over the ~27.5 MB chunk limit) skipped during cloud backup. Export a local JSON backup to keep everything safe.`,
          });
        } else if (
          chunksUnavailable &&
          !oversizedWarnedKeysRef.current.has('__chunks_unavailable__')
        ) {
          oversizedWarnedKeysRef.current.add('__chunks_unavailable__');
          setFeedback({
            type: 'warning',
            text: 'Large records (>700 KB) need updated Firestore rules deployed before chunked cloud sync can run.',
          });
        }
      } else {
        const pushedTotal =
          pushRes.papersSynced +
          pushRes.attemptsSynced +
          pushRes.mistakeMetaSynced +
          pushRes.analysesSynced +
          pushRes.offlineAnalysesSynced +
          pushRes.customFoldersSynced;
        const skippedNote =
          pushRes.skippedOversized.length > 0
            ? chunksUnavailable
              ? ` (${pushRes.skippedOversized.length} large item${pushRes.skippedOversized.length === 1 ? '' : 's'} skipped — rules update needed)`
              : ` (${pushRes.skippedOversized.length} oversized >27.5 MB skipped)`
            : '';
        const invalidNote =
          pushRes.skippedInvalid.length > 0
            ? ` (${pushRes.skippedInvalid.length} rejected: ${pushRes.skippedInvalid[0]})`
            : '';
        const foldersNote = pulled.foldersUnavailable
          ? ' Custom folders kept local until latest Firestore rules are deployed.'
          : '';
        const chunksNote = chunksUnavailable
          ? ' Large records (>700 KB) require deploying updated Firestore rules to sync.'
          : '';
        const hasWarn =
          pushRes.skippedOversized.length > 0 ||
          pushRes.skippedInvalid.length > 0 ||
          Boolean(pulled.foldersUnavailable) ||
          chunksUnavailable;
        setFeedback({
          type: hasWarn ? 'warning' : 'success',
          text:
            pushedTotal === 0 && pulledTotal === 0 && localTombstoneDeletes === 0
              ? `Cloud backup is up to date (${mergedCounts.paperCount} papers, ${mergedCounts.attemptCount} attempts, ${mergedCounts.offlineAnalysisCount} offline tests)${skippedNote}${invalidNote}.${foldersNote}${chunksNote}`
              : `Cloud backup synced: ${pushedTotal} updated, ${pulledTotal} pulled (${mergedCounts.paperCount} papers, ${mergedCounts.attemptCount} attempts total)${skippedNote}${invalidNote}.${foldersNote}${chunksNote}`,
        });
      }
    },
    [refreshAllFromDB, updatePrefs]
  );

  const syncWithFirebase = useCallback(
    async (
      targetUser: FirebaseUser,
      overrideProfile?: { displayName?: string; username?: string; storageMode?: StorageMode }
    ) => {
      const existingOwner = getLocalDataOwner();
      if (resolveAccountDataIsolation(existingOwner, targetUser.uid) === 'conflict' && existingOwner) {
        syncPausedForConflictRef.current = true;
        setAccountConflict({
          user: targetUser,
          previousOwnerUid: existingOwner,
          pendingProfile: overrideProfile,
        });
        return;
      }
      if (!existingOwner) {
        setLocalDataOwner(targetUser.uid);
      }
      syncPausedForConflictRef.current = false;
      setSyncingCloud(true);
      try {
        while (bgSyncInFlightRef.current && bgSyncPromiseRef.current) {
          await bgSyncPromiseRef.current.catch(() => {});
        }
        bgSyncInFlightRef.current = true;
        const task = runUnifiedCloudSync({
          targetUser,
          silent: false,
          overrideProfile,
        });
        bgSyncPromiseRef.current = task;
        await task;
      } catch (err) {
        setFeedback({
          type: 'error',
          text: `Cloud sync failed: ${friendlyFirestoreError(err)}`,
        });
        throw err;
      } finally {
        bgSyncInFlightRef.current = false;
        bgSyncPromiseRef.current = null;
        if (bgSyncDirtyRef.current) {
          bgSyncDirtyRef.current = false;
          scheduleBgSyncRef.current?.(1200);
        }
        setSyncingCloud(false);
      }
    },
    [runUnifiedCloudSync]
  );

  const runSilentBackgroundSync = useCallback(
    async (options?: { immediate?: boolean }) => {
      const targetUser = authUserRef.current;
      const curPrefs = userPrefsRef.current;
      if (!targetUser || curPrefs.storageMode !== 'cloud') return;
      if (syncPausedForConflictRef.current) return;
      const existingOwner = getLocalDataOwner();
      if (resolveAccountDataIsolation(existingOwner, targetUser.uid) === 'conflict') {
        syncPausedForConflictRef.current = true;
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      if (bgSyncInFlightRef.current && bgSyncPromiseRef.current) {
        bgSyncDirtyRef.current = true;
        await bgSyncPromiseRef.current.catch(() => {});
        if (!options?.immediate) return;
      }

      if (bgSyncInFlightRef.current) {
        bgSyncDirtyRef.current = true;
        return;
      }

      bgSyncInFlightRef.current = true;
      const task = (async () => {
        try {
          do {
            bgSyncDirtyRef.current = false;
            await runUnifiedCloudSync({ targetUser, silent: true });
          } while (options?.immediate && bgSyncDirtyRef.current);
        } catch {
          // Silent local-first background sync: ignore offline / quota hiccups without disrupting the user.
        } finally {
          bgSyncInFlightRef.current = false;
          bgSyncPromiseRef.current = null;
          if (bgSyncDirtyRef.current && !options?.immediate) {
            bgSyncDirtyRef.current = false;
            scheduleBgSyncRef.current?.(1200);
          }
        }
      })();
      bgSyncPromiseRef.current = task;
      await task;
    },
    [runUnifiedCloudSync]
  );

  const scheduleBackgroundSync = useCallback(
    (delayMs = 1800) => {
      const targetUser = authUserRef.current;
      if (!targetUser || userPrefsRef.current.storageMode !== 'cloud') return;
      if (syncPausedForConflictRef.current) return;
      if (bgSyncTimerRef.current !== null) {
        window.clearTimeout(bgSyncTimerRef.current);
      }
      bgSyncTimerRef.current = window.setTimeout(() => {
        bgSyncTimerRef.current = null;
        void runSilentBackgroundSync();
      }, delayMs);
    },
    [runSilentBackgroundSync]
  );

  useEffect(() => {
    scheduleBgSyncRef.current = scheduleBackgroundSync;
  }, [scheduleBackgroundSync]);

  useEffect(() => {
    return () => {
      if (bgSyncTimerRef.current !== null) {
        window.clearTimeout(bgSyncTimerRef.current);
      }
    };
  }, []);

  const handleEmailSignUp = useCallback(
    async (params: {
      email: string;
      password: string;
      username: string;
      displayName: string;
    }) => {
      const user = await signUpWithEmailPassword({
        email: params.email,
        password: params.password,
        displayName: params.displayName,
      });
      updatePrefs(
        {
          displayName: params.displayName,
          username: params.username,
          email: params.email,
          storageMode: 'cloud',
          cloudSignedIn: true,
        },
        { skipSync: true }
      );
      const prevOwner = getLocalDataOwner();
      const pendingProfile = {
        displayName: params.displayName,
        username: params.username,
        storageMode: 'cloud' as StorageMode,
      };
      if (resolveAccountDataIsolation(prevOwner, user.uid) === 'conflict' && prevOwner) {
        syncPausedForConflictRef.current = true;
        setAccountConflict({ user, previousOwnerUid: prevOwner, pendingProfile });
        return;
      }
      setLocalDataOwner(user.uid);
      syncPausedForConflictRef.current = false;
      await syncWithFirebase(user, pendingProfile);
    },
    [syncWithFirebase, updatePrefs]
  );

  const handleEmailSignIn = useCallback(
    async (params: { email: string; password: string }) => {
      const user = await signInWithEmailPassword(params);
      const prevOwner = getLocalDataOwner();
      if (resolveAccountDataIsolation(prevOwner, user.uid) === 'conflict' && prevOwner) {
        syncPausedForConflictRef.current = true;
        setAccountConflict({
          user,
          previousOwnerUid: prevOwner,
          pendingProfile: { storageMode: 'cloud' },
        });
        return;
      }
      setLocalDataOwner(user.uid);
      syncPausedForConflictRef.current = false;
      await syncWithFirebase(user, { storageMode: 'cloud' });
    },
    [syncWithFirebase]
  );

  const handleGoogleSignIn = useCallback(async () => {
    const user = await signInWithGoogleForBackup();
    const prevOwner = getLocalDataOwner();
    if (resolveAccountDataIsolation(prevOwner, user.uid) === 'conflict' && prevOwner) {
      syncPausedForConflictRef.current = true;
      setAccountConflict({
        user,
        previousOwnerUid: prevOwner,
        pendingProfile: { storageMode: 'cloud' },
      });
      return;
    }
    setLocalDataOwner(user.uid);
    syncPausedForConflictRef.current = false;
    await syncWithFirebase(user, { storageMode: 'cloud' });
  }, [syncWithFirebase]);

  const handleMaintenanceDevSignIn = useCallback(async () => {
    try {
      const user = await signInWithGoogleForBackup();
      if (isAdminEmail(user.email) && user.emailVerified) {
        const prevOwner = getLocalDataOwner();
        if (resolveAccountDataIsolation(prevOwner, user.uid) === 'conflict' && prevOwner) {
          syncPausedForConflictRef.current = true;
          setAccountConflict({
            user,
            previousOwnerUid: prevOwner,
            pendingProfile: { storageMode: 'cloud' },
          });
        } else {
          setLocalDataOwner(user.uid);
          syncPausedForConflictRef.current = false;
          void syncWithFirebase(user, { storageMode: 'cloud' }).catch((err) => {
            console.warn('Background sync after admin maintenance sign-in failed:', err);
          });
        }
      }
    } catch (err) {
      throw new Error(friendlyAuthError(err));
    }
  }, [syncWithFirebase]);

  const handleCloudSignOut = useCallback(async () => {
    try {
      const prevUid = authUserRef.current?.uid ?? null;
      await signOutFromBackup();
      syncPausedForConflictRef.current = false;
      setAccountConflict(null);
      deletedTombstonesRef.current = createEmptyTombstones();
      deletedDuringSyncRef.current = {
        papers: new Set(),
        attempts: new Set(),
        analyses: new Set(),
        offlineAnalyses: new Set(),
        customFolders: new Set(),
      };
      oversizedWarnedKeysRef.current.clear();
      clearDeletedTombstones(prevUid);
      // Keep jee_cbt_data_owner stamped so a different account signing in later triggers isolation check
      updatePrefs({ cloudSignedIn: false, storageMode: 'local' }, { skipSync: true });
      setFeedback({
        type: 'success',
        text: 'Signed out. Switched back to Local Device offline mode.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: `Sign out failed: ${friendlyAuthError(err)}`,
      });
      throw err;
    }
  }, [updatePrefs]);

  const handleResolveAccountConflict = useCallback(
    async (action: 'export_and_clear' | 'merge') => {
      if (!accountConflict) return;
      const { user, previousOwnerUid, pendingProfile } = accountConflict;
      setAccountConflictError(null);
      setAccountConflictBusy(true);
      try {
        if (action === 'export_and_clear') {
          const archive = await exportFullBackup();
          const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
          try {
            await downloadJsonFile(`JEE_Main_CBT_AccountBackup_${ts}.json`, archive);
          } catch (dlErr) {
            const msg = `Backup export failed, so your local data was not cleared: ${
              dlErr instanceof Error ? dlErr.message : 'Could not save backup file.'
            }`;
            setAccountConflictError(msg);
            setFeedback({ type: 'error', text: msg });
            return;
          }
          await clearAllUserData();
          clearDeletedTombstones(previousOwnerUid);
          deletedTombstonesRef.current = loadDeletedTombstones(user.uid);
          await refreshAllFromDB();
        }
        setLocalDataOwner(user.uid);
        syncPausedForConflictRef.current = false;
        setAccountConflict(null);
        setAccountConflictError(null);
        await syncWithFirebase(user, { storageMode: 'cloud', ...pendingProfile });
      } catch (err) {
        const msg = `Could not complete account switch: ${friendlyAuthError(err)}`;
        setAccountConflictError(msg);
        setFeedback({ type: 'error', text: msg });
      } finally {
        setAccountConflictBusy(false);
      }
    },
    [accountConflict, refreshAllFromDB, syncWithFirebase]
  );

  const handleSyncCloudNow = useCallback(async () => {
    if (!authUser) {
      setFeedback({ type: 'warning', text: 'Sign in on Profile to back up your data.' });
      return;
    }
    await syncWithFirebase(authUser, { storageMode: userPrefsRef.current.storageMode });
  }, [authUser, syncWithFirebase]);

  const handleResendVerification = useCallback(async () => {
    if (!authUser) return;
    try {
      await sendVerificationEmailToUser(authUser);
      setFeedback({
        type: 'success',
        text: `Verification email sent to ${authUser.email}. Refresh after verifying.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: friendlyAuthError(err) });
    }
  }, [authUser]);

  const handlePublishPublicPaper = useCallback(
    async (params: {
      category: PublicPaperCategory;
      year: number;
      shiftLabel: string;
      title: string;
      badge: string;
      paper: TestPaper;
      alsoNotify: boolean;
      onProgress?: (label: string) => void;
    }) => {
      if (!authUser) throw new Error('Sign in as admin first.');
      const { alsoNotify, ...pubParams } = params;
      const entry = await publishPublicPaper({ user: authUser, ...pubParams });
      setPublicPapers((prev) => [entry, ...prev.filter((item) => item.id !== entry.id)]);
      if (entry.category === 'pyq') setPyqCatalogIsLive(true);
      if (alsoNotify) {
        try {
          const notif = await publishDeveloperNotification({
            user: authUser,
            badge: entry.category === 'pyq' ? 'NEW PYQ' : 'UPDATE',
            title:
              entry.category === 'pyq'
                ? `New PYQ: ${entry.title}`
                : `New Public Paper: ${entry.title}`,
            body: `${entry.questionCount} Qs · ${entry.durationMinutes > 0 ? `${entry.durationMinutes} min` : 'Untimed'} · ${entry.markingLabel}. Available now in Tests → ${entry.category === 'pyq' ? 'PYQs' : 'Cloud'}.`,
          });
          setNotifications((prev) => [notif, ...prev.filter((n) => n.id !== notif.id)]);
          setNotificationsAreLive(true);
        } catch {
          // Non-fatal; paper itself published cleanly
        }
      }
      setFeedback({
        type: 'success',
        text: `Published "${entry.title}" to ${entry.category === 'pyq' ? 'Tests → PYQs' : 'Tests → Cloud'}${entry.isChunked ? ` (${entry.chunkCount} parts)` : ''}.`,
      });
    },
    [authUser]
  );

  const handleTogglePublicPaperHidden = useCallback(async (entry: PublicPaperEntry) => {
    const nextHidden = !entry.isHidden;
    await setPublicPaperHidden(entry.id, nextHidden);
    setPublicPapers((prev) =>
      prev.map((p) => (p.id === entry.id ? { ...p, isHidden: nextHidden } : p))
    );
    setFeedback({
      type: 'success',
      text: nextHidden ? `Hidden "${entry.title}" from users.` : `"${entry.title}" is now visible to everyone.`,
    });
  }, []);

  const handleDeletePublicPaper = useCallback(async (entry: PublicPaperEntry) => {
    await deletePublicPaper(entry.id, entry.chunkCount);
    setPublicPapers((prev) => prev.filter((p) => p.id !== entry.id));
    setFeedback({ type: 'success', text: `Deleted "${entry.title}" from public catalog.` });
  }, []);

  const handleDeletePyq = useCallback(async (pyqId: string) => {
    await deletePublicPyq(pyqId);
    setPyqCatalog((prev) => prev.filter((item) => item.id !== pyqId));
    setFeedback({ type: 'success', text: 'Paper removed.' });
  }, []);

  const handlePublishNotification = useCallback(
    async (params: { badge: DeveloperNotification['badge']; title: string; body: string }) => {
      if (!authUser) throw new Error('Sign in as admin first.');
      const notif = await publishDeveloperNotification({ user: authUser, ...params });
      setNotifications((prev) => [notif, ...prev.filter((n) => n.id !== notif.id)]);
      setNotificationsAreLive(true);
      setFeedback({ type: 'success', text: `Posted update "${notif.title}".` });
    },
    [authUser]
  );

  const handleDeleteNotification = useCallback(async (notifId: string) => {
    await deleteDeveloperNotification(notifId);
    setNotifications((prev) => prev.filter((n) => n.id !== notifId));
    setFeedback({ type: 'success', text: 'Announcement removed.' });
  }, []);

  const handleSubmitUserRequest = useCallback(
    async (params: {
      kind: UserRequestKind;
      title: string;
      details: string;
      examMeta?: string;
    }) => {
      if (!authUser) throw new Error('Sign in first to send a request directly.');
      const created = await submitUserRequest({
        user: authUser,
        ...params,
        displayName: userPrefsRef.current.displayName,
      });
      setUserRequests((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
    },
    [authUser]
  );

  const handleUpdateUserRequestStatus = useCallback(
    async (params: { requestId: string; status: UserRequestStatus; adminNote?: string }) => {
      await updateUserRequestStatus(params);
      const cleanNote = params.adminNote?.trim();
      setUserRequests((prev) =>
        prev.map((item) =>
          item.id === params.requestId
            ? {
                ...item,
                status: params.status,
                ...(cleanNote ? { adminNote: cleanNote } : { adminNote: undefined }),
                updatedAtMs: Date.now(),
              }
            : item
        )
      );
    },
    []
  );

  const handleDeleteUserRequest = useCallback(async (requestId: string) => {
    await deleteUserRequest(requestId);
    setUserRequests((prev) => prev.filter((item) => item.id !== requestId));
  }, []);

  const handleImportTestJson = async (file: File): Promise<ImportActionResult> => {
    try {
      const text = await file.text();
      const { repaired } = repairLatexJsonBackslashes(text);
      const parsed = JSON.parse(repaired);
      const now = Date.now();
      const paper: TestPaper = { ...validateAndNormalizePaper(parsed), updatedAt: now };
      clearTombstone('papers', paper.testId);
      await savePaper(paper);
      await refreshAllFromDB();
      scheduleBackgroundSync();
      setFeedback({
        type: 'success',
        text: `Imported "${paper.title}" (${paper.questions.length} questions, ${paper.totalMarks} marks).`,
      });
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid paper file.';
      setFeedback({
        type: 'error',
        text: `Import failed: ${msg}`,
      });
      return { ok: false, error: msg };
    }
  };

  const handleImportOfflineAnalysis = async (file: File): Promise<ImportActionResult> => {
    try {
      const text = await file.text();
      const { repaired } = repairLatexJsonBackslashes(text);
      const parsed = JSON.parse(repaired);
      const normalized = normalizeOfflineTestAnalysis(parsed);
      clearTombstone('offlineAnalyses', normalized.id);
      await saveOfflineAnalysis(normalized);
      const patches = extractMetaPatchesFromOfflineAnalysis(normalized);
      let syncedRemarksCount = 0;
      if (patches.length > 0) {
        const latestMeta = await getAllMistakeMeta();
        const mergedMeta = mergeImportedMetaEntries(latestMeta, patches);
        for (const metaEntry of mergedMeta) {
          await saveMistakeMeta(metaEntry);
        }
        syncedRemarksCount = mergedMeta.length;
      }
      await refreshAllFromDB();
      scheduleBackgroundSync();
      setFeedback({
        type: 'success',
        text: `Imported offline test "${normalized.title}" (${normalized.totalScore}/${normalized.maxMarks}, ${normalized.accuracy.toFixed(1)}% accuracy)${
          syncedRemarksCount > 0 ? ` · synced ${syncedRemarksCount} question notes to Mistakes.` : '.'
        }`,
      });
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid analysis file.';
      setFeedback({
        type: 'error',
        text: `Offline analysis import failed: ${msg}`,
      });
      return { ok: false, error: msg };
    }
  };

  const handleDeleteOfflineAnalysis = async (id: string) => {
    recordTombstone('offlineAnalyses', id);
    await deleteOfflineAnalysis(id);
    const activeUser = authUserRef.current;
    if (activeUser && userPrefsRef.current.storageMode === 'cloud') {
      void deleteCloudOfflineAnalysis(activeUser.uid, id).catch(() => {});
      scheduleBackgroundSync();
    }
    await refreshAllFromDB();
    setFeedback({ type: 'success', text: 'Offline test analysis removed.' });
  };

  const handleStartPaperInstructions = (paper: TestPaper) => {
    setFeedback(null);
    syncHistory('push', 'instructions');
    setView({ name: 'instructions', paper });
  };

  const handleStartPublicPaper = useCallback(
    async (entry: PublicPaperEntry) => {
      setFeedback(null);
      setLoadingPublicPaperId(entry.id);
      try {
        const paper = await loadFullPublicPaper(entry);
        // Cache locally in IndexedDB for instant offline reuse
        clearTombstone('papers', paper.testId);
        await savePaper(paper);
        setPublicPapers((prev) =>
          prev.map((item) => (item.id === entry.id ? { ...item, paper } : item))
        );
        await refreshAllFromDB();
        syncHistory('push', 'instructions');
        setView({ name: 'instructions', paper });
      } catch (err) {
        setFeedback({
          type: 'error',
          text: `Could not load "${entry.title}": ${err instanceof Error ? err.message : 'Download failed.'}`,
        });
      } finally {
        setLoadingPublicPaperId(null);
      }
    },
    [clearTombstone, refreshAllFromDB, syncHistory]
  );

  const handleStartPyqEntry = useCallback(
    async (entry: PyqCatalogEntry) => {
      setFeedback(null);
      if (entry.paper) {
        syncHistory('push', 'instructions');
        setView({ name: 'instructions', paper: entry.paper });
        return;
      }
      setLoadingPublicPaperId(entry.id);
      try {
        // Check IndexedDB cache first for instant offline reuse
        let paper = await getPaperById(entry.id);
        if (!paper) {
          if (!entry.filePath) {
            throw new Error('Paper file path is missing.');
          }
          const res = await fetch(entry.filePath);
          if (!res.ok) {
            throw new Error(`HTTP ${res.status} while loading paper.`);
          }
          const raw = await res.json();
          paper = {
            ...validateAndNormalizePaper(raw),
            importedAt: Date.now(),
          };
          clearTombstone('papers', paper.testId);
          await savePaper(paper);
        }
        setStaticPyqCatalog((prev) =>
          prev.map((item) => (item.id === entry.id ? { ...item, paper } : item))
        );
        await refreshAllFromDB();
        syncHistory('push', 'instructions');
        setView({ name: 'instructions', paper });
      } catch (err) {
        setFeedback({
          type: 'error',
          text: `Could not load "${entry.title}": ${err instanceof Error ? err.message : 'Load failed.'}`,
        });
      } finally {
        setLoadingPublicPaperId(null);
      }
    },
    [clearTombstone, refreshAllFromDB, syncHistory]
  );

  const handleDownloadAll2026Pyqs = useCallback(async () => {
    if (downloadingAllPyqs) return;
    const targets = staticPyqCatalog.filter((e) => e.year === 2026 && e.filePath);
    if (targets.length === 0) {
      setFeedback({
        type: 'warning',
        text: 'No 2026 PYQ papers are available in the catalog yet.',
      });
      return;
    }

    setDownloadingAllPyqs(true);
    setPyqDownloadProgress({ done: 0, total: targets.length });
    setFeedback(null);

    try {
      const existingIds = new Set(papers.map((p) => p.testId));
      const downloaded: TestPaper[] = [];
      let failed = 0;
      let done = 0;

      for (const entry of targets) {
        try {
          if (!existingIds.has(entry.id) && entry.filePath) {
            const res = await fetch(entry.filePath);
            if (!res.ok) {
              throw new Error(`HTTP ${res.status}`);
            }
            const raw = await res.json();
            const normalized = {
              ...validateAndNormalizePaper(raw),
              importedAt: Date.now(),
            };
            clearTombstone('papers', normalized.testId);
            downloaded.push(normalized);
          }
        } catch {
          failed += 1;
        } finally {
          done += 1;
          setPyqDownloadProgress({ done, total: targets.length });
        }
      }

      if (downloaded.length > 0) {
        await savePapersBatch(downloaded);
        const downloadedMap = new Map(downloaded.map((p) => [p.testId, p]));
        setStaticPyqCatalog((prev) =>
          prev.map((item) => {
            const found = downloadedMap.get(item.id);
            return found ? { ...item, paper: found } : item;
          })
        );
        await refreshAllFromDB();
      }

      if (failed === 0) {
        setFeedback({
          type: 'success',
          text:
            downloaded.length > 0
              ? `Saved ${downloaded.length} new 2026 papers (${targets.length}/${targets.length} ready offline).`
              : `All ${targets.length} 2026 papers are already saved offline.`,
        });
      } else {
        setFeedback({
          type: 'warning',
          text: `Saved ${targets.length - failed}/${targets.length} 2026 papers offline. ${failed} could not be downloaded right now.`,
        });
      }
    } finally {
      setDownloadingAllPyqs(false);
      window.setTimeout(() => setPyqDownloadProgress(null), 1500);
    }
  }, [clearTombstone, downloadingAllPyqs, papers, refreshAllFromDB, staticPyqCatalog]);

  const handleLaunchExam = async (
    paper: TestPaper,
    strictMode: boolean,
    timerConfig?: LaunchTimerConfig
  ) => {
    const now = Date.now();
    const isPartialSubjectAttempt = Boolean(
      timerConfig?.isPartialSubjectAttempt &&
        timerConfig.selectedSubjects &&
        timerConfig.selectedSubjects.length > 0
    );
    const resolvedTimerMode =
      timerConfig?.timerMode ??
      (isUntimedDuration(paper.durationMinutes) ? 'untimed' : 'default');
    const resolvedMinutes =
      resolvedTimerMode === 'untimed'
        ? 0
        : resolvedTimerMode === 'custom'
          ? Math.max(1, Math.round(timerConfig?.durationMinutes ?? 60))
          : isPartialSubjectAttempt &&
              typeof timerConfig?.durationMinutes === 'number' &&
              timerConfig.durationMinutes > 0
            ? timerConfig.durationMinutes
            : paper.durationMinutes && paper.durationMinutes > 0
              ? paper.durationMinutes
              : 0;
    const durationSeconds = Math.round(resolvedMinutes * 60);

    const activePaper = isPartialSubjectAttempt
      ? buildPartialSubjectPaper(
          paper,
          timerConfig!.selectedSubjects!,
          resolvedTimerMode === 'untimed' ? null : resolvedMinutes
        )
      : paper;

    const paperSubjects = getPaperSubjects(activePaper);
    const hasSubjects = paperSubjects.length > 0;
    const attemptedSubjects = isPartialSubjectAttempt
      ? paperSubjects
      : timerConfig?.selectedSubjects?.length
        ? timerConfig.selectedSubjects
        : paperSubjects;
    const attemptCategory = isPartialSubjectAttempt
      ? 'misc'
      : resolveAttemptCategory({
          attemptCategory: timerConfig?.attemptCategory,
          paperTitle: activePaper.title,
          maxMarks: activePaper.totalMarks,
          isPartialSubjectAttempt,
        });
    const includeInSubjectAnalysis =
      timerConfig?.includeInSubjectAnalysis ?? timerConfig?.includeInAnalysis ?? true;
    const includeInOverallAnalysis =
      !isPartialSubjectAttempt &&
      isStandard300MarkExam(activePaper) &&
      (timerConfig?.includeInOverallAnalysis ?? includeInSubjectAnalysis);

    let sectionRemainingSeconds: Record<string, number> | undefined;
    if (
      !isPartialSubjectAttempt &&
      resolvedTimerMode === 'default' &&
      activePaper.sections?.some(
        (s) => typeof s.durationMinutes === 'number' && s.durationMinutes > 0
      )
    ) {
      sectionRemainingSeconds = {};
      for (const sec of activePaper.sections) {
        if (typeof sec.durationMinutes === 'number' && sec.durationMinutes > 0) {
          const key = sec.subject
            ? getSectionKey(sec.subject, sec.name, hasSubjects)
            : sec.name.trim();
          sectionRemainingSeconds[key] = Math.round(sec.durationMinutes * 60);
        }
      }
    }

    const activeSubject = activePaper.questions[0]?.subject ?? paperSubjects[0] ?? 'General';
    const allowCalculator = Boolean(
      timerConfig?.allowCalculator ?? activePaper.allowCalculator ?? false
    );
    const allowScratchpad = Boolean(
      timerConfig?.allowScratchpad ?? userPrefsRef.current.defaultAllowScratchpad ?? false
    );
    const softPacingAlert = Boolean(
      !strictMode &&
        (timerConfig?.softPacingAlert ?? userPrefsRef.current.softPacingAlertEnabled ?? true)
    );
    const questionStates = createInitialQuestionStates(activePaper.questions);
    const telemetrySession = createInitialTelemetrySession({
      questions: activePaper.questions,
      activeSubject,
      allowCalculator,
      questionStates,
    });

    const newSession: InProgressExam = {
      id: 'active',
      sessionId: `SES-${activePaper.testId}-${now}`,
      testId: activePaper.testId,
      paperTitle: activePaper.title,
      startedAt: now,
      lastSavedAt: now,
      remainingSeconds: durationSeconds,
      durationSeconds,
      timerMode: resolvedTimerMode,
      allowCalculator,
      allowScratchpad,
      softPacingAlert,
      pausedAt: null,
      totalPausedMs: 0,
      strictPauseUsed: false,
      pauseCount: 0,
      ...(sectionRemainingSeconds ? { sectionRemainingSeconds, lockedSections: {} } : {}),
      currentQuestionIndex: 0,
      activeSubject,
      strictMode,
      isPartialSubjectAttempt,
      attemptedSubjects,
      attemptCategory,
      includeInAnalysis: includeInSubjectAnalysis,
      includeInSubjectAnalysis,
      includeInOverallAnalysis,
      strictExitStartedAt: null,
      focusExitCount: 0,
      focusExitEvents: [],
      questionStates,
      telemetrySession,
      paperSnapshot: activePaper,
    };
    await saveInProgressExam(newSession);
    await refreshAllFromDB();
    setSplashDone(true);
    pwaUpdateController.setExamState('exam');
    syncHistory('replace', 'exam');
    setView({ name: 'exam', paper: activePaper, session: newSession });
  };

  const handleResumeExam = () => {
    if (!inProgress) return;
    const paper =
      inProgress.paperSnapshot ??
      papers.find((p) => p.testId === inProgress.testId) ??
      pyqCatalog.find((e) => e.paper?.testId === inProgress.testId)?.paper;
    if (!paper) {
      setFeedback({
        type: 'error',
        text: 'Original paper for the saved session was deleted. Discarding session.',
      });
      void clearInProgressExam().then(() => refreshAllFromDB());
      return;
    }
    if (inProgress.pausedAt) {
      setStrictExitTimestamp('', null);
    }
    setSplashDone(true);
    pwaUpdateController.setExamState('exam');
    syncHistory('push', 'exam');
    setView({ name: 'exam', paper, session: inProgress });
  };

  const handleDiscardInProgress = async () => {
    await clearInProgressExam();
    await refreshAllFromDB();
    setFeedback({ type: 'success', text: 'Discarded unfinished exam session.' });
  };

  const handleExamSubmitted = async (attempt: ExamAttempt): Promise<void> => {
    setBugReportContext(null);
    const stampedAttempt: ExamAttempt = { ...attempt, updatedAt: Date.now() };
    let committed: ExamAttempt;
    try {
      committed = await commitExamSubmission(stampedAttempt);
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? err.message
          : 'Could not save your attempt to device storage.';
      setPendingFailedAttempt({ attempt: stampedAttempt, error: errMsg });
      setFeedback({
        type: 'error',
        text: `Submission save failed: ${errMsg}`,
      });
      sendAppNotification({
        id: `exam-save-failed-${stampedAttempt.attemptId}`,
        channel: 'jee_cbt_alerts',
        title: 'Exam save failed — action needed',
        body: 'Open JEE Main CBT to retry saving or export your attempt JSON right away.',
      });
      throw err;
    }
    setPendingFailedAttempt(null);
    await refreshAllFromDB();
    void runDailyDeviceBackup({ force: true, silent: true });
    syncHistory('replace', 'review', committed.attemptId);
    setView({ name: 'review', attemptId: committed.attemptId });
    const shouldSyncBeforeReload =
      Boolean(authUserRef.current) &&
      userPrefsRef.current.storageMode === 'cloud' &&
      !syncPausedForConflictRef.current &&
      (typeof navigator === 'undefined' || navigator.onLine !== false);
    if (shouldSyncBeforeReload) {
      let timerId: number | null = null;
      try {
        await Promise.race([
          runSilentBackgroundSync({ immediate: true }),
          new Promise<void>((resolve) => {
            timerId = window.setTimeout(resolve, 4000);
          }),
        ]);
      } finally {
        if (timerId !== null) window.clearTimeout(timerId);
      }
    } else {
      scheduleBackgroundSync(1000);
    }
    if (viewRef.current.name !== 'exam') {
      void pwaUpdateController.applyDeferredUpdateAfterExam();
    }
  };

  const handleRetrySavePendingAttempt = async () => {
    if (!pendingFailedAttempt || retryingSaveAttempt) return;
    setRetryingSaveAttempt(true);
    try {
      await handleExamSubmitted(pendingFailedAttempt.attempt);
    } catch {
      // handleExamSubmitted already updated pendingFailedAttempt and error feedback.
    } finally {
      setRetryingSaveAttempt(false);
    }
  };

  const handleDeletePaper = async (testId: string) => {
    recordTombstone('papers', testId);
    await deletePaper(testId);
    const activeUser = authUserRef.current;
    if (activeUser && userPrefsRef.current.storageMode === 'cloud') {
      void deleteCloudPaper(activeUser.uid, testId).catch(() => {});
      scheduleBackgroundSync();
    }
    await refreshAllFromDB();
    setFeedback({ type: 'success', text: 'Paper deleted from local device storage.' });
  };

  const handleDeleteAttempt = async (attemptId: string) => {
    recordTombstone('attempts', attemptId);
    const linkedAnalysisIds = analyses
      .filter((an) => an.attemptId === attemptId)
      .map((an) => an.analysisId);
    for (const analysisId of linkedAnalysisIds) {
      recordTombstone('analyses', analysisId);
    }
    await deleteAttempt(attemptId);
    const activeUser = authUserRef.current;
    if (activeUser && userPrefsRef.current.storageMode === 'cloud') {
      void deleteCloudAttempt(activeUser.uid, attemptId).catch(() => {});
      for (const analysisId of linkedAnalysisIds) {
        void deleteCloudAnalysis(activeUser.uid, analysisId).catch(() => {});
      }
      scheduleBackgroundSync();
    }
    await refreshAllFromDB();
    setFeedback({ type: 'success', text: 'Attempt and linked analyses deleted.' });
  };

  const handleToggleAttemptIncludeInAnalysis = useCallback(
    async (attemptId: string) => {
      const target = attempts.find((a) => a.attemptId === attemptId);
      if (!target) return;
      const currentlyIncluded =
        target.includeInSubjectAnalysis !== false && target.includeInAnalysis !== false;
      const nextIncluded = !currentlyIncluded;
      const nextOverall =
        nextIncluded &&
        !target.isPartialSubjectAttempt &&
        isStandard300MarkExam(target);
      const updated: ExamAttempt = {
        ...target,
        includeInAnalysis: nextIncluded,
        includeInSubjectAnalysis: nextIncluded,
        includeInOverallAnalysis: nextOverall,
        updatedAt: Date.now(),
      };
      await saveAttempt(updated);
      await refreshAllFromDB();
      scheduleBackgroundSync();
      setFeedback({
        type: 'success',
        text: nextIncluded
          ? target.isPartialSubjectAttempt || !isStandard300MarkExam(target)
            ? `"${target.paperTitle}" is now included in Subject-wise & Topic-wise analysis.`
            : `"${target.paperTitle}" is now included in analysis & charts.`
          : `"${target.paperTitle}" excluded from analysis & charts.`,
      });
    },
    [attempts, refreshAllFromDB, scheduleBackgroundSync]
  );

  const handleUpdateAttemptReflection = useCallback(
    async (
      attemptId: string,
      patch: { reflectionNote: string; errorTags: AttemptErrorTag[] }
    ) => {
      const target = attempts.find((a) => a.attemptId === attemptId);
      if (!target) return;
      const updated: ExamAttempt = {
        ...target,
        reflectionNote: patch.reflectionNote,
        errorTags: patch.errorTags,
        updatedAt: Date.now(),
      };
      await saveAttempt(updated);
      await refreshAllFromDB();
      scheduleBackgroundSync();
      setFeedback({
        type: 'success',
        text: 'Saved post-exam reflection & error tags.',
      });
    },
    [attempts, refreshAllFromDB, scheduleBackgroundSync]
  );

  const handleExportAttemptResult = (attempt: ExamAttempt, options?: ResultExportOptions) => {
    const ts = new Date(attempt.submittedAt).toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const suffix = options?.includeQuestionsAndSolutions ? '_AIReview' : '';
    const filename = `Result_${attempt.testId}_${ts}${suffix}.json`;
    void (async () => {
      try {
        await downloadJsonFile(filename, buildResultExportPayload(attempt, options));
        setFeedback({
          type: 'success',
          text: options?.includeQuestionsAndSolutions
            ? `Exported ${filename} (with full question text & solutions).`
            : `Exported ${filename}.`,
        });
      } catch (err) {
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : `Could not export ${filename}.`,
        });
      }
    })();
  };

  const handleImportAnalysis = async (attemptId: string, file: File): Promise<boolean> => {
    try {
      const text = await file.text();
      const { repaired } = repairLatexJsonBackslashes(text);
      const parsed = JSON.parse(repaired);
      const now = Date.now();
      const analysis: ImportedAnalysis = {
        ...normalizeImportedAnalysis(parsed, attemptId),
        updatedAt: now,
      };
      await saveAnalysis(analysis);
      const attempt = attempts.find((a) => a.attemptId === attemptId);
      let syncedRemarksCount = 0;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const patches = extractMetaPatchesFromAttemptAnalysis(
          parsed as Record<string, unknown>,
          attempt?.testId
        );
        if (patches.length > 0) {
          const latestMeta = await getAllMistakeMeta();
          const mergedMeta = mergeImportedMetaEntries(latestMeta, patches);
          for (const metaEntry of mergedMeta) {
            await saveMistakeMeta(metaEntry);
          }
          syncedRemarksCount = mergedMeta.length;
        }
      }
      await refreshAllFromDB();
      scheduleBackgroundSync();
      setFeedback({
        type: 'success',
        text: `Attached analysis "${analysis.title}" to attempt${
          syncedRemarksCount > 0 ? ` · synced ${syncedRemarksCount} question notes to Mistakes.` : '.'
        }`,
      });
      return true;
    } catch (err) {
      setFeedback({
        type: 'error',
        text: `Analysis import failed: ${err instanceof Error ? err.message : 'Invalid file.'}`,
      });
      return false;
    }
  };

  const handleBackupData = async () => {
    try {
      const archive = await exportFullBackup();
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      await downloadJsonFile(`JEE_Main_CBT_Backup_${ts}.json`, archive);
      setFeedback({
        type: 'success',
        text: `Exported full backup (${archive.papers.length} papers, ${archive.attempts.length} attempts, ${archive.offlineAnalyses?.length ?? 0} offline tests).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Backup export failed.',
      });
    }
  };

  const handleRestoreData = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const summary = await restoreFullBackup(parsed);
      const refreshed = await refreshAllFromDB();
      for (const p of refreshed.papers) clearTombstone('papers', p.testId);
      for (const a of refreshed.attempts) clearTombstone('attempts', a.attemptId);
      for (const an of refreshed.analyses) clearTombstone('analyses', an.analysisId);
      for (const off of refreshed.offlineAnalyses) clearTombstone('offlineAnalyses', off.id);
      for (const cf of refreshed.customFolders) clearTombstone('customFolders', cf.folderId);
      scheduleBackgroundSync();
      setFeedback({
        type: summary.skippedPapers.length > 0 ? 'warning' : 'success',
        text: `Restored backup: ${summary.paperCount} papers, ${summary.attemptCount} attempts, ${summary.offlineAnalysisCount ?? 0} offline tests.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: `Restore failed: ${err instanceof Error ? err.message : 'Invalid backup file.'}`,
      });
    }
  };

  const handleSubmitBugReport = async (report: BugReport) => {
    await saveBugReport(report);
    await refreshAllFromDB();
  };

  const handleDownloadBugReport = (report: BugReport) => {
    void downloadJsonFile(`BugReport_${report.reportId}.json`, report).catch((err) => {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not download bug report.',
      });
    });
  };

  const handleDownloadAllBugReports = () => {
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `JEE_Main_CBT_BugReports_${ts}.json`;
    void (async () => {
      try {
        await downloadJsonFile(filename, {
          exportedAt: new Date().toISOString(),
          count: bugReports.length,
          bugReports,
        });
        setFeedback({ type: 'success', text: `Exported ${bugReports.length} bug reports.` });
      } catch (err) {
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Could not export bug reports.',
        });
      }
    })();
  };

  const handleDeleteBugReport = async (reportId: string) => {
    await deleteBugReport(reportId);
    await refreshAllFromDB();
    setFeedback({ type: 'success', text: 'Bug report deleted.' });
  };

  const handleClearAllBugReports = async () => {
    await clearAllBugReports();
    await refreshAllFromDB();
    setFeedback({ type: 'success', text: 'Cleared all saved bug reports.' });
  };

  const handleSaveMistakeMeta = useCallback(
    async (meta: MistakeMeta) => {
      await saveMistakeMeta(meta);
      await refreshAllFromDB();
      scheduleBackgroundSync(2000);
    },
    [refreshAllFromDB, scheduleBackgroundSync]
  );

  const handleCreateCustomFolder = useCallback(
    async (params: { name: string; color: FolderColorKey }): Promise<CustomFolder> => {
      const folder = createCustomFolder(params);
      await saveCustomFolder(folder);
      await refreshAllFromDB();
      scheduleBackgroundSync(2000);
      return folder;
    },
    [refreshAllFromDB, scheduleBackgroundSync]
  );

  const handleUpdateCustomFolder = useCallback(
    async (folder: CustomFolder): Promise<void> => {
      const next: CustomFolder = {
        ...folder,
        name: folder.name.trim().slice(0, 80) || folder.name,
        updatedAt: Date.now(),
      };
      await saveCustomFolder(next);
      await refreshAllFromDB();
      scheduleBackgroundSync(2000);
    },
    [refreshAllFromDB, scheduleBackgroundSync]
  );

  const handleDeleteCustomFolder = useCallback(
    async (folderId: string): Promise<void> => {
      recordTombstone('customFolders', folderId);
      await deleteCustomFolder(folderId);
      const activeUser = authUserRef.current;
      if (activeUser && userPrefsRef.current.storageMode === 'cloud') {
        void deleteCloudCustomFolder(activeUser.uid, folderId).catch(() => {});
        scheduleBackgroundSync(1500);
      }
      await refreshAllFromDB();
      setFeedback({ type: 'success', text: 'Folder deleted.' });
    },
    [recordTombstone, refreshAllFromDB, scheduleBackgroundSync]
  );

  const handleSaveQuestionToFolders = useCallback(
    async (item: CustomFolderItem, selectedFolderIds: string[]): Promise<void> => {
      const { savedCount } = await toggleQuestionInFolders(item, selectedFolderIds);
      await refreshAllFromDB();
      scheduleBackgroundSync(2000);
      setFeedback({
        type: 'success',
        text:
          savedCount === 0
            ? `Removed Q.${item.questionNumber} from folders.`
            : `Saved to ${savedCount} folder${savedCount === 1 ? '' : 's'}.`,
      });
    },
    [refreshAllFromDB, scheduleBackgroundSync]
  );

  const handleRemoveItemFromFolder = useCallback(
    async (folderId: string, metaId: string): Promise<void> => {
      const all = await getAllCustomFolders();
      const target = all.find((f) => f.folderId === folderId);
      if (!target) return;
      const next: CustomFolder = {
        ...target,
        items: target.items.filter((item) => item.metaId !== metaId),
        updatedAt: Date.now(),
      };
      await saveCustomFolder(next);
      await refreshAllFromDB();
      scheduleBackgroundSync(2000);
    },
    [refreshAllFromDB, scheduleBackgroundSync]
  );

  const handleLaunchReattempt = useCallback(
    (drillPaper: TestPaper) => {
      setFeedback(null);
      void handleLaunchExam(drillPaper, false, {
        timerMode:
          drillPaper.durationMinutes && drillPaper.durationMinutes > 0 ? 'custom' : 'untimed',
        durationMinutes: drillPaper.durationMinutes ?? null,
        allowCalculator: Boolean(drillPaper.allowCalculator),
        includeInAnalysis: false,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const handleSplashComplete = useCallback(
    (chosenMode: StorageMode) => {
      const effectiveMode: StorageMode =
        chosenMode === 'cloud' && !authUserRef.current ? 'local' : chosenMode;
      updatePrefs(
        { hasCompletedOnboarding: true, storageMode: effectiveMode },
        { skipSync: true }
      );
      setSplashDone(true);
    },
    [updatePrefs]
  );

  const handleSkipDemo = useCallback(() => {
    updatePrefs({ hasCompletedOnboarding: true }, { skipSync: true });
    setSplashDone(true);
  }, [updatePrefs]);

  // Wait for IndexedDB hydration, Firebase auth state, and initial live maintenance check
  // before rendering the main app or splash (never flash the main app underneath).
  if (loading || !authReady || maintenanceGate.access === 'loading') {
    return (
      <div className="min-h-screen bg-[#F5F4F0] flex flex-col items-center justify-center gap-4 px-4">
        <JeeLogoMark size="md" />
        <div className="flex items-center gap-2 text-xs font-medium text-[#64748B]">
          <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5]" aria-hidden="true" />
          <span>Checking status…</span>
        </div>
      </div>
    );
  }

  // Block all non-admin users when Maintenance Mode is ON, update is required, or offline/unverified
  // (active in-memory exams finish cleanly; strict-mode offline exams can only be resumed directly here).
  if (isMaintenanceBlocking) {
    return (
      <Suspense fallback={LazyViewFallback}>
        <MaintenanceScreen
          message={maintenanceGate.displayMessage}
          eta={maintenanceGate.displayEta}
          isOfflineUnverified={maintenanceGate.reason === 'offline_unverified'}
          isUpdateRequired={maintenanceGate.reason === 'update_required'}
          requiredVersion={maintenanceGate.requiredVersion}
          checking={maintenanceRefreshing}
          signedInEmail={authUser?.email ?? null}
          isNonAdminSignedIn={Boolean(authUser && !isAdminSignedIn)}
          canResumeOfflineStrictExam={canResumeOfflineStrictExam}
          offlineStrictExamTitle={inProgress?.paperTitle}
          onResumeOfflineStrictExam={canResumeOfflineStrictExam ? handleResumeExam : undefined}
          onRefreshStatus={() => checkLiveMaintenance({ showRefreshing: true })}
          onDeveloperSignIn={handleMaintenanceDevSignIn}
          onSignOut={handleCloudSignOut}
        />
      </Suspense>
    );
  }

  // Opening Animation + First-Time Interactive Entry Demo (STRICTLY skipped during active/in-progress exam!)
  const isExamActive = view.name === 'exam' || inProgress !== null;
  if (!splashDone && !isExamActive) {
    return (
      <>
        {isAdminSignedIn && maintenanceGate.isMaintenanceOn && (
          <div
            role="status"
            className="sticky top-0 z-[95] flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 border-b border-[#F59E0B]/40 bg-[#FEF3C7] px-3 py-2 text-xs font-semibold text-[#92400E]"
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" aria-hidden="true" />
              <span>Maintenance Mode is ON — Only you (Developer) can access the app</span>
            </span>
            {!maintenanceEnvOverride && (
              <button
                type="button"
                disabled={turningOffMaintenance}
                onClick={() => void handleQuickTurnOffMaintenance()}
                className="inline-flex items-center gap-1 rounded-full bg-[#92400E] px-2.5 py-0.5 text-[11px] font-bold text-white transition-colors hover:bg-[#78350F] disabled:opacity-60"
              >
                {turningOffMaintenance ? 'Turning Off…' : 'Turn Off'}
              </button>
            )}
          </div>
        )}
        <Suspense fallback={LazyViewFallback}>
          <OpeningSplashDemo
            showSplashFirst={true}
            showEntryDemo={!userPrefs.hasCompletedOnboarding}
            initialStorageMode={userPrefs.storageMode}
            onComplete={handleSplashComplete}
            onSkip={handleSkipDemo}
          />
        </Suspense>
      </>
    );
  }

  return (
    <>
      {isAdminSignedIn && maintenanceGate.isMaintenanceOn && (
        <div
          role="status"
          className="sticky top-0 z-[95] flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 border-b border-[#F59E0B]/40 bg-[#FEF3C7] px-3 py-2 text-xs font-semibold text-[#92400E]"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" aria-hidden="true" />
            <span>Maintenance Mode is ON — Only you (Developer) can access the app</span>
          </span>
          {!maintenanceEnvOverride && (
            <button
              type="button"
              disabled={turningOffMaintenance}
              onClick={() => void handleQuickTurnOffMaintenance()}
              className="inline-flex items-center gap-1 rounded-full bg-[#92400E] px-2.5 py-0.5 text-[11px] font-bold text-white transition-colors hover:bg-[#78350F] disabled:opacity-60"
            >
              {turningOffMaintenance ? 'Turning Off…' : 'Turn Off'}
            </button>
          )}
        </div>
      )}
      {view.name === 'dashboard' && (
        <Dashboard
          papers={papers}
          attempts={attempts}
          offlineAnalyses={offlineAnalyses}
          analyses={analyses}
          bugReports={bugReports}
          mistakeMeta={mistakeMeta}
          customFolders={customFolders}
          inProgress={inProgress}
          storageSummary={storageSummary}
          userPrefs={userPrefs}
          notifications={notifications}
          publicPapers={publicPapers}
          loadingPublicPaperId={loadingPublicPaperId}
          staticPyqCatalog={staticPyqCatalog}
          pyqCatalog={pyqCatalog}
          pyqYears={PYQ_YEARS}
          authUser={authUser}
          syncingCloud={syncingCloud}
          pyqCatalogIsLive={pyqCatalogIsLive}
          notificationsAreLive={notificationsAreLive}
          initialTab={initialDashboardTab}
          onUpdatePrefs={updatePrefs}
          onImportTestJson={handleImportTestJson}
          onImportOfflineAnalysis={handleImportOfflineAnalysis}
          onDeleteOfflineAnalysis={handleDeleteOfflineAnalysis}
          onEmailSignUp={handleEmailSignUp}
          onEmailSignIn={handleEmailSignIn}
          onGoogleSignIn={handleGoogleSignIn}
          onCloudSignOut={handleCloudSignOut}
          onSyncCloudNow={handleSyncCloudNow}
          onResendVerification={handleResendVerification}
          onPublishPublicPaper={handlePublishPublicPaper}
          onTogglePublicPaperHidden={handleTogglePublicPaperHidden}
          onDeletePublicPaper={handleDeletePublicPaper}
          onDeletePyq={handleDeletePyq}
          onPublishNotification={handlePublishNotification}
          onDeleteNotification={handleDeleteNotification}
          userRequests={userRequests}
          userRequestsLoading={userRequestsLoading}
          onSubmitUserRequest={handleSubmitUserRequest}
          onRefreshUserRequests={refreshUserRequests}
          onUpdateUserRequestStatus={handleUpdateUserRequestStatus}
          onDeleteUserRequest={handleDeleteUserRequest}
          maintenanceStatus={effectiveMaintenanceStatus}
          maintenanceEnvOverride={maintenanceEnvOverride}
          onSaveMaintenanceStatus={handleSaveMaintenanceStatus}
          onStartPaper={handleStartPaperInstructions}
          onStartPublicPaper={(entry) => void handleStartPublicPaper(entry)}
          onStartPyqEntry={(entry) => void handleStartPyqEntry(entry)}
          onDownloadAll2026Pyqs={handleDownloadAll2026Pyqs}
          downloadingAllPyqs={downloadingAllPyqs}
          pyqDownloadProgress={pyqDownloadProgress}
          onLaunchReattempt={handleLaunchReattempt}
          onSaveMistakeMeta={handleSaveMistakeMeta}
          onCreateCustomFolder={handleCreateCustomFolder}
          onUpdateCustomFolder={handleUpdateCustomFolder}
          onDeleteCustomFolder={handleDeleteCustomFolder}
          onSaveQuestionToFolders={handleSaveQuestionToFolders}
          onRemoveItemFromFolder={handleRemoveItemFromFolder}
          onToggleAttemptIncludeInAnalysis={(id) => void handleToggleAttemptIncludeInAnalysis(id)}
          onResumeExam={handleResumeExam}
          onDiscardInProgress={handleDiscardInProgress}
          onDeletePaper={handleDeletePaper}
          onReviewAttempt={(att) => {
            syncHistory('push', 'review', att.attemptId);
            setView({ name: 'review', attemptId: att.attemptId });
          }}
          onReviewOffline={(off) => {
            syncHistory('push', 'offline_review', off.id);
            setView({ name: 'offline_review', offlineId: off.id });
          }}
          onExportAttemptResult={handleExportAttemptResult}
          onImportAnalysisForAttempt={handleImportAnalysis}
          onDeleteAttempt={handleDeleteAttempt}
          onDownloadSampleTest={() => {
            void downloadJsonFile('Sample Test_01.json', SAMPLE_TEST_01_RAW, 'exports/others').catch((err) => {
              setFeedback({
                type: 'error',
                text: err instanceof Error ? err.message : 'Could not download sample test.',
              });
            });
          }}
          onDownloadSampleAnalysis={() => {
            void downloadJsonFile(
              'Sample Analysis_01.json',
              SAMPLE_OFFLINE_ANALYSIS_TEMPLATE,
              'exports/others'
            ).catch((err) => {
              setFeedback({
                type: 'error',
                text: err instanceof Error ? err.message : 'Could not download sample analysis.',
              });
            });
          }}
          onBackupData={handleBackupData}
          onRunAutoBackupNow={() => runDailyDeviceBackup({ force: true, silent: false })}
          onRestoreData={handleRestoreData}
          onOpenBugReport={() => setBugReportContext({ view: 'dashboard' })}
          onDownloadBugReport={handleDownloadBugReport}
          onDownloadAllBugReports={handleDownloadAllBugReports}
          onDeleteBugReport={(id) => void handleDeleteBugReport(id)}
          onClearAllBugReports={() => void handleClearAllBugReports()}
          feedbackMessage={feedback}
          onDismissFeedback={() => setFeedback(null)}
        />
      )}

      {view.name === 'instructions' && (
        <Suspense fallback={LazyViewFallback}>
          <InstructionsScreen
            paper={view.paper}
            initialTimerMode={userPrefs.defaultTimerMode ?? 'default'}
            initialAllowScratchpad={Boolean(userPrefs.defaultAllowScratchpad)}
            initialSoftPacingAlert={userPrefs.softPacingAlertEnabled !== false}
            onCancel={navigateBackToDashboard}
            onStartExam={(strictMode, timerConfig) =>
              void handleLaunchExam(view.paper, strictMode, timerConfig)
            }
          />
        </Suspense>
      )}

      {view.name === 'exam' && (
        <Suspense fallback={LazyViewFallback}>
          <ExamInterface
            paper={view.paper}
            initialSession={view.session}
            mistakeMeta={mistakeMeta}
            onSaveMistakeMeta={handleSaveMistakeMeta}
            onExamSubmitted={handleExamSubmitted}
            onSaveAndExit={() => {
              void refreshAllFromDB();
              navigateBackToDashboard();
            }}
            backBlockedTick={examBackBlockedTick}
            onOpenBugReport={(ctx) => setBugReportContext({ view: 'exam', ...ctx })}
          />
        </Suspense>
      )}

      {view.name === 'review' && (() => {
        const activeAttempt = attempts.find((a) => a.attemptId === view.attemptId);
        if (!activeAttempt) {
          return (
            <div className="flex min-h-screen flex-col items-center justify-center bg-[#F4F7FC] p-6">
              <p className="text-sm font-semibold text-slate-700">Attempt record not found.</p>
              <button
                type="button"
                onClick={navigateBackToDashboard}
                className="mt-3 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white"
              >
                Return to Analysis
              </button>
            </div>
          );
        }
        const linkedAnalyses = analyses.filter((an) => an.attemptId === activeAttempt.attemptId);
        return (
          <Suspense fallback={LazyViewFallback}>
            <AttemptReview
              key={activeAttempt.attemptId}
              attempt={activeAttempt}
              analyses={linkedAnalyses}
              mistakeMeta={mistakeMeta}
              onSaveMistakeMeta={handleSaveMistakeMeta}
              customFolders={customFolders}
              onCreateCustomFolder={handleCreateCustomFolder}
              onSaveQuestionToFolders={handleSaveQuestionToFolders}
              onUpdateReflection={handleUpdateAttemptReflection}
              onBackToDashboard={navigateBackToDashboard}
              onExportResult={handleExportAttemptResult}
              onImportAnalysis={handleImportAnalysis}
              onOpenBugReport={(ctx) => setBugReportContext({ view: 'review', ...ctx })}
              feedbackMessage={feedback}
              onDismissFeedback={() => setFeedback(null)}
            />
          </Suspense>
        );
      })()}

      {view.name === 'offline_review' && (() => {
        const activeOffline = offlineAnalyses.find((o) => o.id === view.offlineId);
        if (!activeOffline) {
          return (
            <div className="flex min-h-screen flex-col items-center justify-center bg-[#F4F7FC] p-6">
              <p className="text-sm font-semibold text-slate-700">Offline test record not found.</p>
              <button
                type="button"
                onClick={navigateBackToDashboard}
                className="mt-3 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white"
              >
                Return to Dashboard
              </button>
            </div>
          );
        }
        return (
          <Suspense fallback={LazyViewFallback}>
            <OfflineAttemptReview
              key={activeOffline.id}
              offline={activeOffline}
              mistakeMeta={mistakeMeta}
              onSaveMistakeMeta={handleSaveMistakeMeta}
              customFolders={customFolders}
              onCreateCustomFolder={handleCreateCustomFolder}
              onSaveQuestionToFolders={handleSaveQuestionToFolders}
              onBackToDashboard={navigateBackToDashboard}
            />
          </Suspense>
        );
      })()}

      {bugReportContext && (
        <Suspense fallback={null}>
          <BugReportModal
            context={bugReportContext}
            onClose={() => setBugReportContext(null)}
            onSubmitReport={handleSubmitBugReport}
            onDownloadReport={handleDownloadBugReport}
          />
        </Suspense>
      )}

      {pendingFailedAttempt && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Exam Save Failed"
          className="fixed inset-x-4 top-[calc(var(--safe-top)+0.75rem)] z-[96] mx-auto max-w-lg rounded-2xl border border-red-300 bg-red-50 p-4 shadow-xl"
        >
          <p className="text-sm font-bold text-red-900">
            Could not save your exam attempt to this device
          </p>
          <p className="mt-1 text-xs leading-relaxed text-red-800">
            Your evaluated answers are still safe in memory ({pendingFailedAttempt.error}). Retry saving or download the attempt JSON backup right now.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={retryingSaveAttempt}
              onClick={() => {
                setFailedAttemptDownloadError(null);
                void handleRetrySavePendingAttempt();
              }}
              className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              {retryingSaveAttempt ? 'Retrying…' : 'Retry Save'}
            </button>
            <button
              type="button"
              onClick={() => {
                setFailedAttemptDownloadError(null);
                void downloadJsonFile(
                  `UnsavedAttempt_${pendingFailedAttempt.attempt.attemptId}.json`,
                  pendingFailedAttempt.attempt
                ).catch((err) => {
                  const msg =
                    err instanceof Error
                      ? err.message
                      : 'Could not download unsaved attempt backup.';
                  setFailedAttemptDownloadError(msg);
                  setFeedback({ type: 'error', text: msg });
                });
              }}
              className="rounded-xl border border-red-300 bg-white px-4 py-2 text-xs font-semibold text-red-900 hover:bg-red-100"
            >
              Download Attempt JSON
            </button>
          </div>
          {failedAttemptDownloadError && (
            <p className="mt-2 rounded-lg border border-red-300 bg-white px-3 py-2 text-xs text-red-800">
              Backup download failed: {failedAttemptDownloadError}
            </p>
          )}
        </div>
      )}

      {accountConflict && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Local Account Data Isolation"
          className="fixed inset-0 z-[97] flex items-center justify-center bg-slate-900/65 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <h2 className="text-base font-bold text-slate-900">
              Different Account Data Found
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              This device holds local data from another account. Do you want to{' '}
              <strong>Export &amp; Clear</strong> this device&apos;s local data before syncing
              your account, or <strong>Merge</strong> it into your account?
            </p>
            <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Cloud sync is paused until you choose so no records are mixed across accounts.
            </p>
            {accountConflictError && (
              <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {accountConflictError}
              </p>
            )}
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                disabled={accountConflictBusy}
                onClick={() => void handleResolveAccountConflict('export_and_clear')}
                className="w-full rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-60"
              >
                {accountConflictBusy ? 'Working…' : 'Export & Clear'}
              </button>
              <button
                type="button"
                disabled={accountConflictBusy}
                onClick={() => void handleResolveAccountConflict('merge')}
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                Merge into My Account
              </button>
              <button
                type="button"
                disabled={accountConflictBusy}
                onClick={() => void handleCloudSignOut()}
                className="w-full rounded-xl px-4 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-60"
              >
                Cancel &amp; Sign Out
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
