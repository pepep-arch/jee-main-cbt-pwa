import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BugReport,
  BugReportContext,
  ExamAttempt,
  ImportedAnalysis,
  InProgressExam,
  StorageSummary,
  TestPaper,
} from './types/exam';
import {
  clearAllBugReports,
  clearInProgressExam,
  deleteAttempt,
  deleteBugReport,
  deletePaper,
  exportFullBackup,
  getAllAnalyses,
  getAllAttempts,
  getAllBugReports,
  getAllPapers,
  getInProgressExam,
  getStorageSummary,
  normalizeImportedAnalysis,
  restoreFullBackup,
  saveAnalysis,
  saveAttempt,
  saveBugReport,
  saveInProgressExam,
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
import {
  SAMPLE_ANALYSIS_01,
  SAMPLE_TEST_01_RAW,
  createSeedData,
} from './data/sampleTest';
import { Dashboard } from './components/Dashboard';
import { InstructionsScreen, type LaunchTimerConfig } from './components/InstructionsScreen';
import { ExamInterface } from './components/ExamInterface';
import { AttemptReview } from './components/AttemptReview';
import { BugReportModal } from './components/BugReportModal';
import { LandingPage } from './components/LandingPage';
import { consumeOverlayPopstate } from './utils/historyNav';
import { pwaUpdateController } from './utils/pwaUpdate';

const ENTERED_APP_STORAGE_KEY = 'jee_cbt_entered_app';

function hasEnteredAppBefore(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.localStorage.getItem(ENTERED_APP_STORAGE_KEY) === '1' ||
      window.localStorage.getItem('jee_cbt_seeded_v1') === '1' ||
      window.localStorage.getItem('jee_cbt_returning_user') === 'true'
    );
  } catch {
    return false;
  }
}

function markEnteredApp(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ENTERED_APP_STORAGE_KEY, '1');
  } catch {
    // Ignore storage quota / private mode errors
  }
}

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
  const [showLanding, setShowLanding] = useState<boolean>(() => !hasEnteredAppBefore());
  const [loading, setLoading] = useState(true);
  const [papers, setPapers] = useState<TestPaper[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [analyses, setAnalyses] = useState<ImportedAnalysis[]>([]);
  const [bugReports, setBugReports] = useState<BugReport[]>([]);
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

  const viewRef = useRef<AppView>(view);
  viewRef.current = view;
  const showLandingRef = useRef<boolean>(showLanding);
  showLandingRef.current = showLanding;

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

  // Stamp root history entry on initial load
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const cur = window.history.state as { jeeCbtView?: string; jeeCbtOverlay?: string } | null;
    if (!cur?.jeeCbtView && !cur?.jeeCbtOverlay) {
      if (showLandingRef.current) {
        try {
          window.history.replaceState({ jeeCbtView: 'landing' }, '');
        } catch {
          // Ignore history restrictions
        }
      } else {
        syncHistory('replace', 'dashboard');
      }
    }
  }, [syncHistory]);

  // Android / Browser Back-Button navigation handler
  useEffect(() => {
    const handlePopState = () => {
      const overlayOutcome = consumeOverlayPopstate();
      if (overlayOutcome === 'ignored' || overlayOutcome === 'overlay_closed') {
        return;
      }

      const histState = window.history.state as { jeeCbtView?: string } | null;
      if (showLandingRef.current) {
        if (histState?.jeeCbtView === 'dashboard') {
          setShowLanding(false);
          window.scrollTo(0, 0);
        }
        return;
      }

      if (histState?.jeeCbtView === 'landing' && viewRef.current.name === 'dashboard') {
        setShowLanding(true);
        window.scrollTo(0, 0);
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
        // Never allow accidental back-button exit during an active exam
        try {
          window.history.pushState({ jeeCbtView: 'exam' }, '');
        } catch {
          // Ignore history restrictions
        }
        setExamBackBlockedTick((n) => n + 1);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  // Reset window scroll position when transitioning between top-level views
  const activeReviewId = view.name === 'review' ? view.attemptId : '';
  useEffect(() => {
    if (view.name === 'dashboard' || view.name === 'instructions' || view.name === 'review') {
      window.scrollTo(0, 0);
    }
  }, [view.name, activeReviewId]);

  // Keep PWA SW update controller synchronized with exam lifecycle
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
    const [p, a, an, br, active, summary] = await Promise.all([
      getAllPapers(),
      getAllAttempts(),
      getAllAnalyses(),
      getAllBugReports(),
      getInProgressExam(),
      getStorageSummary(),
    ]);
    setPapers(p);
    setAttempts(a);
    setAnalyses(an);
    setBugReports(br);
    setInProgress(active);
    setStorageSummary(summary);
    return { papers: p, attempts: a, analyses: an, bugReports: br, active };
  }, []);

  // Boot & seed sample paper + demo attempt once if device storage is empty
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
              setShowLanding(false);
              syncHistory('replace', 'dashboard');
              syncHistory('push', 'exam');
              setView({ name: 'exam', paper: matchedPaper, session: afterSeed.active });
            }
          }
        } else if (mounted && initial.active) {
          // Crash-safe auto-recovery: if user refreshes or reopens PWA mid-exam, restore directly into ExamInterface
          const matchedPaper = initial.papers.find((x) => x.testId === initial.active?.testId);
          if (matchedPaper) {
            setShowLanding(false);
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
  }, [refreshAllFromDB, syncHistory]);

  const handleImportTestJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const paper = validateAndNormalizePaper(parsed);
      await savePaper(paper);
      await refreshAllFromDB();
      setFeedback({
        type: 'success',
        text: `Imported "${paper.title}" (${paper.questions.length} questions, ${paper.totalMarks} marks) to local device storage.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: `Import failed: ${err instanceof Error ? err.message : 'Invalid JSON file.'}`,
      });
    }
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
    pwaUpdateController.setExamState('exam');
    syncHistory('replace', 'exam');
    setView({ name: 'exam', paper, session: newSession });
  };

  const handleResumeExam = () => {
    if (!inProgress) return;
    const paper = papers.find((p) => p.testId === inProgress.testId);
    if (!paper) {
      setFeedback({
        type: 'error',
        text: 'Original paper for the saved session was deleted. Discarding session.',
      });
      void clearInProgressExam().then(() => refreshAllFromDB());
      return;
    }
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
        ? `Exported ${filename} (with full question text & solutions for AI review).`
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
        text: `Exported full device backup (${archive.papers.length} papers, ${archive.attempts.length} attempts, ${archive.analyses.length} analyses, ${archive.bugReports?.length ?? 0} bug reports).`,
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
      if (summary.skippedPapers.length > 0) {
        const skippedDetails = summary.skippedPapers
          .map((sp) => `${sp.title || sp.testId || 'Untitled paper'} (${sp.reason})`)
          .join('; ');
        setFeedback({
          type: 'warning',
          text: `Restored backup with warnings: ${summary.paperCount} papers, ${summary.attemptCount} attempts, ${summary.analysisCount} analyses, ${summary.bugReportCount} bug reports. Skipped ${summary.skippedPapers.length} invalid paper(s) while keeping all attempts: ${skippedDetails}`,
        });
      } else {
        setFeedback({
          type: 'success',
          text: `Restored backup: ${summary.paperCount} papers, ${summary.attemptCount} attempts, ${summary.analysisCount} analyses, ${summary.bugReportCount} bug reports.`,
        });
      }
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
    setFeedback({ type: 'success', text: `Exported ${bugReports.length} bug reports to ${filename}.` });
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

  const handleEnterApp = useCallback(() => {
    markEnteredApp();
    setShowLanding(false);
    syncHistory('push', 'dashboard');
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
  }, [syncHistory]);

  if (showLanding) {
    return <LandingPage onStartPractising={handleEnterApp} />;
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F8]">
        <div className="text-center">
          <p className="font-display text-lg font-bold text-[#1E3A8A]">JEE Main CBT</p>
          <p className="mt-1 text-xs text-slate-500">Opening local device storage...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {view.name === 'dashboard' && (
        <Dashboard
          papers={papers}
          attempts={attempts}
          analyses={analyses}
          bugReports={bugReports}
          inProgress={inProgress}
          storageSummary={storageSummary}
          onImportTestJson={handleImportTestJson}
          onStartPaper={handleStartPaperInstructions}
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
            downloadJsonFile('Sample Analysis_01.json', SAMPLE_ANALYSIS_01)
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
            <div className="flex min-h-screen flex-col items-center justify-center bg-[#F4F6F8] p-6">
              <p className="text-sm font-semibold text-slate-700">Attempt record not found.</p>
              <button
                type="button"
                onClick={navigateBackToDashboard}
                className="mt-3 rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white"
              >
                Return to Dashboard
              </button>
            </div>
          );
        }
        const linkedAnalyses = analyses.filter((an) => an.attemptId === activeAttempt.attemptId);
        return (
          <AttemptReview
            attempt={activeAttempt}
            analyses={linkedAnalyses}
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
