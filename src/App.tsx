import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BugReport,
  BugReportContext,
  ExamAttempt,
  ImportedAnalysis,
  InProgressExam,
  MistakeMeta,
  OfflineTestAnalysis,
  StorageMode,
  StorageSummary,
  TestPaper,
  UserPreferences,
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
  getStorageSummary,
  normalizeImportedAnalysis,
  restoreFullBackup,
  saveAnalysis,
  saveAttempt,
  saveBugReport,
  saveInProgressExam,
  saveMistakeMeta,
  saveOfflineAnalysis,
  savePaper,
} from './utils/db';
import {
  type ResultExportOptions,
  buildResultExportPayload,
  createInitialQuestionStates,
  getPaperSubjects,
  getSectionKey,
  isUntimedDuration,
  validateAndNormalizePaper,
} from './utils/scoring';
import { createInitialTelemetrySession } from './utils/telemetry';
import { loadUserPreferences, saveUserPreferences } from './utils/appPrefs';
import {
  SAMPLE_OFFLINE_ANALYSIS_TEMPLATE,
  normalizeOfflineTestAnalysis,
} from './utils/offlineAnalysis';
import {
  DEFAULT_DEVELOPER_NOTIFICATIONS,
  PYQ_YEARS,
  getLocalPyqCatalog,
} from './data/phase1Catalog';
import { SAMPLE_TEST_01_RAW, createSeedData } from './data/sampleTest';
import { Dashboard } from './components/Dashboard';
import { InstructionsScreen, type LaunchTimerConfig } from './components/InstructionsScreen';
import { ExamInterface } from './components/ExamInterface';
import { AttemptReview } from './components/AttemptReview';
import { BugReportModal } from './components/BugReportModal';
import { OpeningSplashDemo } from './components/OpeningSplashDemo';
import { consumeOverlayPopstate } from './utils/historyNav';
import { pwaUpdateController } from './utils/pwaUpdate';

type AppView =
  | { name: 'dashboard' }
  | { name: 'instructions'; paper: TestPaper }
  | { name: 'exam'; paper: TestPaper; session: InProgressExam }
  | { name: 'review'; attemptId: string };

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

export default function App() {
  const [userPrefs, setUserPrefs] = useState<UserPreferences>(() => loadUserPreferences());
  const [loading, setLoading] = useState(true);
  const [splashDone, setSplashDone] = useState(false);
  const [replayDemoOpen, setReplayDemoOpen] = useState(false);

  const [papers, setPapers] = useState<TestPaper[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [offlineAnalyses, setOfflineAnalyses] = useState<OfflineTestAnalysis[]>([]);
  const [analyses, setAnalyses] = useState<ImportedAnalysis[]>([]);
  const [bugReports, setBugReports] = useState<BugReport[]>([]);
  const [mistakeMeta, setMistakeMeta] = useState<MistakeMeta[]>([]);
  const [inProgress, setInProgress] = useState<InProgressExam | null>(null);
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

  const pyqCatalog = useMemo(() => getLocalPyqCatalog(), []);

  const viewRef = useRef<AppView>(view);
  viewRef.current = view;

  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setUserPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveUserPreferences(next);
      return next;
    });
  }, []);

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
    if (cur?.jeeCbtView === 'instructions' || cur?.jeeCbtView === 'review') {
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
    const handlePopState = () => {
      const overlayOutcome = consumeOverlayPopstate();
      if (overlayOutcome === 'ignored' || overlayOutcome === 'overlay_closed') {
        return;
      }
      const currentView = viewRef.current;
      if (currentView.name === 'instructions' || currentView.name === 'review') {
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
        return;
      }
      if (currentView.name === 'exam') {
        try {
          window.history.pushState({ jeeCbtView: 'exam' }, '');
        } catch {
          // Ignore history restrictions
        }
        setExamBackBlockedTick((n) => n + 1);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const activeReviewId = view.name === 'review' ? view.attemptId : '';
  useEffect(() => {
    if (view.name === 'dashboard' || view.name === 'instructions' || view.name === 'review') {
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
            initial.papers.find((x) => x.testId === initial.active?.testId) ??
            pyqCatalog.find((entry) => entry.paper.testId === initial.active?.testId)?.paper;
          setSplashDone(true);
          if (matchedPaper) {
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
            text: err instanceof Error ? err.message : 'Failed to initialize IndexedDB storage.',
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
  }, [refreshAllFromDB, syncHistory, pyqCatalog]);

  const handleImportTestJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const paper = validateAndNormalizePaper(parsed);
      await savePaper(paper);
      await refreshAllFromDB();
      setFeedback({
        type: 'success',
        text: `Imported "${paper.title}" (${paper.questions.length} questions, ${paper.totalMarks} marks).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: `Import failed: ${err instanceof Error ? err.message : 'Invalid JSON file.'}`,
      });
    }
  };

  const handleImportOfflineAnalysis = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const normalized = normalizeOfflineTestAnalysis(parsed);
      await saveOfflineAnalysis(normalized);
      await refreshAllFromDB();
      setFeedback({
        type: 'success',
        text: `Imported offline test "${normalized.title}" (${normalized.totalScore}/${normalized.maxMarks}, ${normalized.accuracy.toFixed(1)}% accuracy).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: `Offline analysis import failed: ${err instanceof Error ? err.message : 'Invalid JSON file.'}`,
      });
    }
  };

  const handleDeleteOfflineAnalysis = async (id: string) => {
    await deleteOfflineAnalysis(id);
    await refreshAllFromDB();
    setFeedback({ type: 'success', text: 'Offline test analysis removed.' });
  };

  const handleStartPaperInstructions = (paper: TestPaper) => {
    setFeedback(null);
    syncHistory('push', 'instructions');
    setView({ name: 'instructions', paper });
  };

  const handleLaunchExam = async (
    paper: TestPaper,
    strictMode: boolean,
    timerConfig?: LaunchTimerConfig
  ) => {
    const now = Date.now();
    const resolvedTimerMode =
      timerConfig?.timerMode ??
      (isUntimedDuration(paper.durationMinutes) ? 'untimed' : 'default');
    const resolvedMinutes =
      resolvedTimerMode === 'untimed'
        ? 0
        : resolvedTimerMode === 'custom'
          ? Math.max(1, Math.round(timerConfig?.durationMinutes ?? 60))
          : paper.durationMinutes && paper.durationMinutes > 0
            ? paper.durationMinutes
            : 0;
    const durationSeconds = Math.round(resolvedMinutes * 60);

    const paperSubjects = getPaperSubjects(paper);
    const hasSubjects = paperSubjects.length > 0;

    let sectionRemainingSeconds: Record<string, number> | undefined;
    if (
      resolvedTimerMode === 'default' &&
      paper.sections?.some((s) => typeof s.durationMinutes === 'number' && s.durationMinutes > 0)
    ) {
      sectionRemainingSeconds = {};
      for (const sec of paper.sections) {
        if (typeof sec.durationMinutes === 'number' && sec.durationMinutes > 0) {
          const key = sec.subject
            ? getSectionKey(sec.subject, sec.name, hasSubjects)
            : sec.name.trim();
          sectionRemainingSeconds[key] = Math.round(sec.durationMinutes * 60);
        }
      }
    }

    const activeSubject = paperSubjects[0] ?? paper.questions[0]?.subject ?? 'General';
    const allowCalculator = Boolean(
      timerConfig?.allowCalculator ?? paper.allowCalculator ?? false
    );
    const questionStates = createInitialQuestionStates(paper.questions);
    const telemetrySession = createInitialTelemetrySession({
      questions: paper.questions,
      activeSubject,
      allowCalculator,
      questionStates,
    });

    const newSession: InProgressExam = {
      id: 'active',
      sessionId: `SES-${paper.testId}-${now}`,
      testId: paper.testId,
      paperTitle: paper.title,
      startedAt: now,
      lastSavedAt: now,
      remainingSeconds: durationSeconds,
      durationSeconds,
      timerMode: resolvedTimerMode,
      allowCalculator,
      ...(sectionRemainingSeconds ? { sectionRemainingSeconds, lockedSections: {} } : {}),
      currentQuestionIndex: 0,
      activeSubject,
      strictMode,
      strictExitStartedAt: null,
      focusExitCount: 0,
      focusExitEvents: [],
      questionStates,
      telemetrySession,
    };
    await saveInProgressExam(newSession);
    await refreshAllFromDB();
    setSplashDone(true);
    pwaUpdateController.setExamState('exam');
    syncHistory('replace', 'exam');
    setView({ name: 'exam', paper, session: newSession });
  };

  const handleResumeExam = () => {
    if (!inProgress) return;
    const paper =
      papers.find((p) => p.testId === inProgress.testId) ??
      pyqCatalog.find((e) => e.paper.testId === inProgress.testId)?.paper;
    if (!paper) {
      setFeedback({
        type: 'error',
        text: 'Original paper for the saved session was deleted. Discarding session.',
      });
      void clearInProgressExam().then(() => refreshAllFromDB());
      return;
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
    await saveAttempt(attempt);
    await clearInProgressExam();
    await refreshAllFromDB();
    syncHistory('replace', 'review', attempt.attemptId);
    setView({ name: 'review', attemptId: attempt.attemptId });
    void pwaUpdateController.applyDeferredUpdateAfterExam();
  };

  const handleDeletePaper = async (testId: string) => {
    await deletePaper(testId);
    await refreshAllFromDB();
    setFeedback({ type: 'success', text: 'Paper deleted from local device storage.' });
  };

  const handleDeleteAttempt = async (attemptId: string) => {
    await deleteAttempt(attemptId);
    await refreshAllFromDB();
    setFeedback({ type: 'success', text: 'Attempt and linked analyses deleted.' });
  };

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

  const handleImportAnalysis = async (attemptId: string, file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const analysis = normalizeImportedAnalysis(parsed, attemptId);
      await saveAnalysis(analysis);
      await refreshAllFromDB();
      setFeedback({
        type: 'success',
        text: `Attached analysis "${analysis.title}" to attempt.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: `Analysis import failed: ${err instanceof Error ? err.message : 'Invalid JSON.'}`,
      });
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
      await refreshAllFromDB();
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
    },
    [refreshAllFromDB]
  );

  const handleLaunchReattempt = useCallback(
    (drillPaper: TestPaper) => {
      setFeedback(null);
      void handleLaunchExam(drillPaper, false, {
        timerMode:
          drillPaper.durationMinutes && drillPaper.durationMinutes > 0 ? 'custom' : 'untimed',
        durationMinutes: drillPaper.durationMinutes ?? null,
        allowCalculator: Boolean(drillPaper.allowCalculator),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const handleSplashComplete = useCallback(
    (chosenMode: StorageMode) => {
      updatePrefs({ hasCompletedOnboarding: true, storageMode: chosenMode });
      setSplashDone(true);
      setReplayDemoOpen(false);
    },
    [updatePrefs]
  );

  const handleSkipDemo = useCallback(() => {
    updatePrefs({ hasCompletedOnboarding: true });
    setSplashDone(true);
    setReplayDemoOpen(false);
  }, [updatePrefs]);

  // Wait briefly for IndexedDB check before deciding whether to show splash (so active exam NEVER sees splash!)
  if (loading) {
    return <div className="min-h-screen bg-[#F4F7FC]" />;
  }

  // Opening Animation + First-Time Interactive Entry Demo (STRICTLY skipped during active/in-progress exam!)
  const isExamActive = view.name === 'exam' || inProgress !== null;
  if ((!splashDone && !isExamActive) || (replayDemoOpen && view.name !== 'exam')) {
    return (
      <OpeningSplashDemo
        showSplashFirst={!replayDemoOpen}
        showEntryDemo={replayDemoOpen || !userPrefs.hasCompletedOnboarding}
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
          notifications={DEFAULT_DEVELOPER_NOTIFICATIONS}
          pyqCatalog={pyqCatalog}
          pyqYears={PYQ_YEARS}
          onUpdatePrefs={updatePrefs}
          onReplayEntryDemo={() => setReplayDemoOpen(true)}
          onImportTestJson={handleImportTestJson}
          onImportOfflineAnalysis={handleImportOfflineAnalysis}
          onDeleteOfflineAnalysis={handleDeleteOfflineAnalysis}
          onStartPaper={handleStartPaperInstructions}
          onLaunchReattempt={handleLaunchReattempt}
          onSaveMistakeMeta={handleSaveMistakeMeta}
          onResumeExam={handleResumeExam}
          onDiscardInProgress={handleDiscardInProgress}
          onDeletePaper={handleDeletePaper}
          onReviewAttempt={(att) => {
            syncHistory('push', 'review', att.attemptId);
            setView({ name: 'review', attemptId: att.attemptId });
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
          onExamSubmitted={(attempt) => void handleExamSubmitted(attempt)}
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
            attempt={activeAttempt}
            analyses={linkedAnalyses}
            mistakeMeta={mistakeMeta}
            onSaveMistakeMeta={handleSaveMistakeMeta}
            onBackToDashboard={navigateBackToDashboard}
            onExportResult={handleExportAttemptResult}
            onImportAnalysis={handleImportAnalysis}
            onOpenBugReport={(ctx) => setBugReportContext({ view: 'review', ...ctx })}
            feedbackMessage={feedback}
            onDismissFeedback={() => setFeedback(null)}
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
