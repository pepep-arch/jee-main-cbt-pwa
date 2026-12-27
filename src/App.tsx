import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth } from './firebase';
import type {
  AttemptErrorTag,
  BugReport,
  BugReportContext,
  DeveloperNotification,
  ExamAttempt,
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
  clearInProgressExam,
  deleteAttempt,
  deleteBugReport,
  deleteOfflineAnalysis,
  deletePaper,
  exportFullBackup,
  getAllAnalyses,
  getAllAttempts,
  getAllBugReports,
  getAllMistakeMeta,
  getAllOfflineAnalyses,
  getAllPapers,
  getInProgressExam,
  getPaperById,
  getStorageSummary,
  mergeLocalRecords,
  normalizeImportedAnalysis,
  restoreFullBackup,
  saveAnalysis,
  saveAttempt,
  saveBugReport,
  saveInProgressExam,
  saveMistakeMeta,
  saveOfflineAnalysis,
  savePaper,
  savePapersBatch,
  setStrictExitTimestamp,
} from './utils/db';
import {
  deleteCloudAnalysis,
  deleteCloudAttempt,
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
import { isAdminEmail } from './utils/adminConfig';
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
import {
  DEFAULT_DEVELOPER_NOTIFICATIONS,
  PYQ_YEARS,
  fetchStaticPyqIndex,
  getLocalPyqCatalog,
} from './data/phase1Catalog';
import { SAMPLE_TEST_01_RAW, createSeedData } from './data/sampleTest';
import { Dashboard } from './components/Dashboard';
import { InstructionsScreen, type LaunchTimerConfig } from './components/InstructionsScreen';
import { ExamInterface } from './components/ExamInterface';
import { AttemptReview } from './components/AttemptReview';
import { OfflineAttemptReview } from './components/OfflineAttemptReview';
import { BugReportModal } from './components/BugReportModal';
import type { ImportActionResult } from './components/ImportFilesModal';
import { OpeningSplashDemo } from './components/OpeningSplashDemo';
import { consumeOverlayPopstate } from './utils/historyNav';
import { pwaUpdateController } from './utils/pwaUpdate';

type AppView =
  | { name: 'dashboard' }
  | { name: 'instructions'; paper: TestPaper }
  | { name: 'exam'; paper: TestPaper; session: InProgressExam }
  | { name: 'review'; attemptId: string }
  | { name: 'offline_review'; offlineId: string };

function downloadJsonFile(filename: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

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
  const [syncingCloud, setSyncingCloud] = useState(false);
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

  const viewRef = useRef<AppView>(view);
  viewRef.current = view;
  const userPrefsRef = useRef<UserPreferences>(userPrefs);
  userPrefsRef.current = userPrefs;
  const pyqCatalogRef = useRef<PyqCatalogEntry[]>(pyqCatalog);
  pyqCatalogRef.current = pyqCatalog;
  const authUserRef = useRef<FirebaseUser | null>(authUser);
  authUserRef.current = authUser;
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
  }>({
    papers: new Set(),
    attempts: new Set(),
    analyses: new Set(),
    offlineAnalyses: new Set(),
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
    if (deletedTombstonesRef.current[kind][id]) {
      const nextBucket = { ...deletedTombstonesRef.current[kind] };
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

  const updatePrefs = useCallback(
    (patch: Partial<UserPreferences>, options?: { skipSync?: boolean }) => {
      const skipSync = Boolean(options?.skipSync);
      setUserPrefs((prev) => {
        const next: UserPreferences = {
          ...prev,
          ...patch,
          ...(!skipSync ? { prefsUpdatedAt: patch.prefsUpdatedAt ?? Date.now() } : {}),
        };
        saveUserPreferences(next);
        return next;
      });
      if (!skipSync) {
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
    const handleBackAction = (): boolean => {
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
        if (currentView.name === 'review' && histState?.jeeCbtView === 'exam') {
          try {
            window.history.back();
          } catch {
            // Ignore history restrictions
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
      handleBackAction();
    };

    (window as unknown as { __jeeCbtHandleBack?: () => boolean }).__jeeCbtHandleBack =
      handleBackAction;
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

  useEffect(() => {
    if (loading) {
      pwaUpdateController.setExamState('booting');
    } else if (view.name === 'exam') {
      pwaUpdateController.setExamState('exam');
    } else {
      pwaUpdateController.setExamState('idle');
    }
  }, [loading, view.name]);

  const refreshAllFromDB = useCallback(async () => {
    const [p, a, off, an, br, mm, active, summary] = await Promise.all([
      getAllPapers(),
      getAllAttempts(),
      getAllOfflineAnalyses(),
      getAllAnalyses(),
      getAllBugReports(),
      getAllMistakeMeta(),
      getInProgressExam(),
      getStorageSummary(),
    ]);
    setPapers(p);
    setAttempts(a);
    setOfflineAnalyses(off);
    setAnalyses(an);
    setBugReports(br);
    setMistakeMeta(mm);
    setInProgress(active);
    setStorageSummary(summary);
    return { papers: p, attempts: a, offlineAnalyses: off, analyses: an, bugReports: br, mistakeMeta: mm, active };
  }, []);

  useEffect(() => {
    let mounted = true;
    async function init() {
      try {
        const seededFlag = localStorage.getItem('jee_cbt_seeded_v1');
        const initial = await refreshAllFromDB();

        if (!seededFlag && initial.papers.length === 0 && initial.attempts.length === 0) {
          const { paper, demoAttempt } = createSeedData();
          await savePaper(paper);
          await saveAttempt(demoAttempt);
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
  }, [refreshAllFromDB, syncHistory]);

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
        };
        oversizedWarnedKeysRef.current.clear();
      }
      setAuthUser(user);
      if (user) {
        updatePrefs(
          {
            cloudSignedIn: true,
            email: user.email ?? userPrefsRef.current.email,
          },
          { skipSync: true }
        );
      } else {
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

  // Load live PYQ catalog, Public Developer Papers & Developer Notifications from Firestore (clean offline fallback)
  const isAdminSignedIn = Boolean(
    authUser && isAdminEmail(authUser.email) && authUser.emailVerified
  );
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

  // Load private QP & feature requests (all for verified admin, own for signed-in users)
  const refreshUserRequests = useCallback(async () => {
    const activeUser = authUserRef.current;
    if (!activeUser) {
      setUserRequests([]);
      return;
    }
    setUserRequestsLoading(true);
    try {
      const items = await fetchUserRequests({
        user: activeUser,
        isAdmin: isAdminEmail(activeUser.email) && Boolean(activeUser.emailVerified),
      });
      setUserRequests(items);
    } catch {
      // Non-fatal when offline or before rules deploy
    } finally {
      setUserRequestsLoading(false);
    }
  }, []);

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
        Boolean(tombstones[kind][id] || deletedDuringSyncRef.current[kind].has(id));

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
      };

      const cloudPaperIds = new Set(safePulled.papers.map((p) => p.testId));
      const cloudAttemptMap = new Map(safePulled.attempts.map((a) => [a.attemptId, a]));
      const cloudMetaMap = new Map(safePulled.mistakeMeta.map((m) => [m.metaId, m]));
      const cloudAnalysisIds = new Set(safePulled.analyses.map((an) => an.analysisId));
      const cloudOfflineIds = new Set(safePulled.offlineAnalyses.map((o) => o.id));

      const papersToPush = safeLocalPapers.filter((p) => !cloudPaperIds.has(p.testId));
      const attemptsToPush = safeLocalAttempts.filter((a) => {
        const c = cloudAttemptMap.get(a.attemptId);
        return !c || (a.updatedAt ?? 0) > (c.updatedAt ?? 0);
      });
      const metaToPush = local.mistakeMeta.filter((m) => {
        const c = cloudMetaMap.get(m.metaId);
        return !c || m.updatedAt > c.updatedAt;
      });
      const analysesToPush = safeLocalAnalyses.filter((an) => !cloudAnalysisIds.has(an.analysisId));
      const offlineToPush = safeLocalOffline.filter((o) => !cloudOfflineIds.has(o.id));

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
      const resolvedStorageMode: StorageMode = overrideProfile?.storageMode ?? 'cloud';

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
        profile: {
          displayName: resolvedDisplayName,
          username: resolvedUsername,
          storageMode: resolvedStorageMode,
          preferences: mergedPrefs,
          deletedRecords: tombstones,
        },
        profileCounts: mergedCounts,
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
      };

      const merged = await mergeLocalRecords(finalPulled);

      updatePrefs(
        {
          ...mergedPrefs,
          ...(silent
            ? {}
            : {
                cloudSignedIn: true,
                storageMode: resolvedStorageMode,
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
        merged.offlineAnalysesAdded;

      if (!silent || pulledTotal > 0 || localTombstoneDeletes > 0) {
        await refreshAllFromDB();
      }

      if (silent) {
        const newlyWarned = pushRes.skippedOversized.filter(
          (label) => !oversizedWarnedKeysRef.current.has(label)
        );
        if (newlyWarned.length > 0) {
          for (const label of newlyWarned) oversizedWarnedKeysRef.current.add(label);
          setFeedback({
            type: 'warning',
            text: `${newlyWarned.length} oversized item${newlyWarned.length === 1 ? '' : 's'} (>900 KB) skipped during cloud backup. Export a local JSON backup to keep everything safe.`,
          });
        }
      } else {
        const pushedTotal =
          pushRes.papersSynced +
          pushRes.attemptsSynced +
          pushRes.mistakeMetaSynced +
          pushRes.analysesSynced +
          pushRes.offlineAnalysesSynced;
        const skippedNote =
          pushRes.skippedOversized.length > 0
            ? ` (${pushRes.skippedOversized.length} oversized >900 KB skipped)`
            : '';
        setFeedback({
          type: pushRes.skippedOversized.length > 0 ? 'warning' : 'success',
          text:
            pushedTotal === 0 && pulledTotal === 0 && localTombstoneDeletes === 0
              ? `Cloud backup is up to date (${mergedCounts.paperCount} papers, ${mergedCounts.attemptCount} attempts, ${mergedCounts.offlineAnalysisCount} offline tests)${skippedNote}.`
              : `Cloud backup synced: ${pushedTotal} updated, ${pulledTotal} pulled (${mergedCounts.paperCount} papers, ${mergedCounts.attemptCount} attempts total)${skippedNote}.`,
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
          text: `Cloud sync failed: ${friendlyAuthError(err)}`,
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
      await syncWithFirebase(user, {
        displayName: params.displayName,
        username: params.username,
        storageMode: 'cloud',
      });
    },
    [syncWithFirebase, updatePrefs]
  );

  const handleEmailSignIn = useCallback(
    async (params: { email: string; password: string }) => {
      const user = await signInWithEmailPassword(params);
      await syncWithFirebase(user, { storageMode: 'cloud' });
    },
    [syncWithFirebase]
  );

  const handleGoogleSignIn = useCallback(async () => {
    const user = await signInWithGoogleForBackup();
    await syncWithFirebase(user, { storageMode: 'cloud' });
  }, [syncWithFirebase]);

  const handleCloudSignOut = useCallback(async () => {
    try {
      const prevUid = authUserRef.current?.uid ?? null;
      await signOutFromBackup();
      deletedTombstonesRef.current = createEmptyTombstones();
      deletedDuringSyncRef.current = {
        papers: new Set(),
        attempts: new Set(),
        analyses: new Set(),
        offlineAnalyses: new Set(),
      };
      oversizedWarnedKeysRef.current.clear();
      clearDeletedTombstones(prevUid);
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

  const handleSyncCloudNow = useCallback(async () => {
    if (!authUser) {
      setFeedback({ type: 'warning', text: 'Sign in on Profile to back up your data.' });
      return;
    }
    await syncWithFirebase(authUser, { storageMode: 'cloud' });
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
      const parsed = JSON.parse(text);
      const paper = validateAndNormalizePaper(parsed);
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
      const parsed = JSON.parse(text);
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

  const handleExamSubmitted = async (attempt: ExamAttempt) => {
    setBugReportContext(null);
    const stampedAttempt: ExamAttempt = { ...attempt, updatedAt: Date.now() };
    await saveAttempt(stampedAttempt);
    await clearInProgressExam();
    await refreshAllFromDB();
    syncHistory('replace', 'review', stampedAttempt.attemptId);
    setView({ name: 'review', attemptId: stampedAttempt.attemptId });
    const shouldSyncBeforeReload =
      Boolean(authUserRef.current) &&
      userPrefsRef.current.storageMode === 'cloud' &&
      (typeof navigator === 'undefined' || navigator.onLine !== false);
    if (shouldSyncBeforeReload) {
      await Promise.race([
        runSilentBackgroundSync({ immediate: true }),
        new Promise<void>((resolve) => window.setTimeout(resolve, 4000)),
      ]);
    } else {
      scheduleBackgroundSync(1000);
    }
    void pwaUpdateController.applyDeferredUpdateAfterExam();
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
    downloadJsonFile(filename, buildResultExportPayload(attempt, options));
    setFeedback({
      type: 'success',
      text: options?.includeQuestionsAndSolutions
        ? `Exported ${filename} (with full question text & solutions).`
        : `Exported ${filename}.`,
    });
  };

  const handleImportAnalysis = async (attemptId: string, file: File): Promise<boolean> => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const analysis = normalizeImportedAnalysis(parsed, attemptId);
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
      downloadJsonFile(`JEE_Main_CBT_Backup_${ts}.json`, archive);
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
    downloadJsonFile(`BugReport_${report.reportId}.json`, report);
  };

  const handleDownloadAllBugReports = () => {
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `JEE_Main_CBT_BugReports_${ts}.json`;
    downloadJsonFile(filename, {
      exportedAt: new Date().toISOString(),
      count: bugReports.length,
      bugReports,
    });
    setFeedback({ type: 'success', text: `Exported ${bugReports.length} bug reports.` });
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

  // Wait for IndexedDB hydration (inProgress check) before rendering OpeningSplashDemo so active exams NEVER flash splash!
  if (loading) {
    return <div className="min-h-screen bg-[#F4F7FC]" />;
  }

  // Opening Animation + First-Time Interactive Entry Demo (STRICTLY skipped during active/in-progress exam!)
  const isExamActive = view.name === 'exam' || inProgress !== null;
  if (!splashDone && !isExamActive) {
    return (
      <OpeningSplashDemo
        showSplashFirst={true}
        showEntryDemo={!userPrefs.hasCompletedOnboarding}
        initialStorageMode={userPrefs.storageMode}
        onComplete={handleSplashComplete}
        onSkip={handleSkipDemo}
      />
    );
  }

  return (
    <>
      {view.name === 'dashboard' && (
        <Dashboard
          papers={papers}
          attempts={attempts}
          offlineAnalyses={offlineAnalyses}
          analyses={analyses}
          bugReports={bugReports}
          mistakeMeta={mistakeMeta}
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
          onStartPaper={handleStartPaperInstructions}
          onStartPublicPaper={(entry) => void handleStartPublicPaper(entry)}
          onStartPyqEntry={(entry) => void handleStartPyqEntry(entry)}
          onDownloadAll2026Pyqs={handleDownloadAll2026Pyqs}
          downloadingAllPyqs={downloadingAllPyqs}
          pyqDownloadProgress={pyqDownloadProgress}
          onLaunchReattempt={handleLaunchReattempt}
          onSaveMistakeMeta={handleSaveMistakeMeta}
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
          onDownloadSampleTest={() =>
            downloadJsonFile('Sample Test_01.json', SAMPLE_TEST_01_RAW)
          }
          onDownloadSampleAnalysis={() =>
            downloadJsonFile('Sample Analysis_01.json', SAMPLE_OFFLINE_ANALYSIS_TEMPLATE)
          }
          onBackupData={handleBackupData}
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
      )}

      {view.name === 'exam' && (
        <ExamInterface
          paper={view.paper}
          initialSession={view.session}
          mistakeMeta={mistakeMeta}
          onSaveMistakeMeta={handleSaveMistakeMeta}
          onExamSubmitted={(attempt) => void handleExamSubmitted(attempt)}
          onSaveAndExit={() => {
            void refreshAllFromDB();
            navigateBackToDashboard();
          }}
          backBlockedTick={examBackBlockedTick}
          onOpenBugReport={(ctx) => setBugReportContext({ view: 'exam', ...ctx })}
        />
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
          <AttemptReview
            key={activeAttempt.attemptId}
            attempt={activeAttempt}
            analyses={linkedAnalyses}
            mistakeMeta={mistakeMeta}
            onSaveMistakeMeta={handleSaveMistakeMeta}
            onUpdateReflection={handleUpdateAttemptReflection}
            onBackToDashboard={navigateBackToDashboard}
            onExportResult={handleExportAttemptResult}
            onImportAnalysis={handleImportAnalysis}
            onOpenBugReport={(ctx) => setBugReportContext({ view: 'review', ...ctx })}
            feedbackMessage={feedback}
            onDismissFeedback={() => setFeedback(null)}
          />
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
          <OfflineAttemptReview
            key={activeOffline.id}
            offline={activeOffline}
            mistakeMeta={mistakeMeta}
            onSaveMistakeMeta={handleSaveMistakeMeta}
            onBackToDashboard={navigateBackToDashboard}
          />
        );
      })()}

      {bugReportContext && (
        <BugReportModal
          context={bugReportContext}
          onClose={() => setBugReportContext(null)}
          onSubmitReport={handleSubmitBugReport}
          onDownloadReport={handleDownloadBugReport}
        />
      )}
    </>
  );
}
