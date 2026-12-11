import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  LayoutGrid,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  AutoSubmitReason,
  ExamAttempt,
  FocusExitEvent,
  InProgressExam,
  SubjectName,
  TestPaper,
} from '../types/exam';
import {
  STRICT_EXIT_LIMIT_SECONDS,
  SUBJECTS,
  computeNextPaletteStatus,
  computeRemainingSeconds,
  evaluateExamAttempt,
  evaluateStrictExitTimeout,
  formatCountdown,
  resolveQuestionCommit,
  shouldRecordFocusExit,
} from '../utils/scoring';
import {
  getStrictExitTimestamp,
  saveInProgressExam,
  setStrictExitTimestamp,
} from '../utils/db';
import { verifyActiveInternetConnectivity } from '../hooks/usePWA';
import { MathContent } from './MathContent';
import { NumericKeypad } from './NumericKeypad';
import { OfflineHeaderBadge } from './PWAInstallButton';
import { PaletteSymbol } from './PaletteSymbol';
import { SubmitExamModal } from './SubmitExamModal';

interface ExamInterfaceProps {
  paper: TestPaper;
  initialSession: InProgressExam;
  onExamSubmitted: (attempt: ExamAttempt) => void;
}

const DOCKED_PALETTE_MEDIA_QUERY =
  '(min-width: 768px), (min-width: 640px) and (orientation: landscape)';

export const ExamInterface: React.FC<ExamInterfaceProps> = ({
  paper,
  initialSession,
  onExamSubmitted,
}) => {
  const [session, setSession] = useState<InProgressExam>(() => ({
    ...initialSession,
    remainingSeconds: computeRemainingSeconds(
      initialSession.startedAt,
      initialSession.durationSeconds
    ),
  }));
  const [draftAnswer, setDraftAnswer] = useState<string>(() => {
    const q = paper.questions[initialSession.currentQuestionIndex] ?? paper.questions[0];
    return q ? initialSession.questionStates[q.id]?.selectedAnswer ?? '' : '';
  });

  // Desktop collapsible sidebar vs Mobile slide-over drawer
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [strictWarningSeconds, setStrictWarningSeconds] = useState<number | null>(null);

  const sessionRef = useRef<InProgressExam>(session);
  sessionRef.current = session;
  const submittedRef = useRef<boolean>(false);
  const isAppFocusedRef = useRef<boolean>(
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );
  const exitActiveSinceRef = useRef<number | null>(null);
  const exitWasDocumentHiddenRef = useRef<boolean>(false);
  const strictTimerRef = useRef<number | null>(null);

  const currentQuestion = paper.questions[session.currentQuestionIndex] ?? paper.questions[0];

  const persistNow = useCallback((next: InProgressExam) => {
    void saveInProgressExam({ ...next, lastSavedAt: Date.now() });
  }, []);

  const finalizeSubmit = useCallback(
    (
      autoSubmitted: boolean,
      autoSubmitReason: AutoSubmitReason,
      extraExitEvents?: FocusExitEvent[]
    ) => {
      if (submittedRef.current) return;
      submittedRef.current = true;

      if (strictTimerRef.current !== null) {
        window.clearInterval(strictTimerRef.current);
        strictTimerRef.current = null;
      }

      const snap = sessionRef.current;
      setStrictExitTimestamp(snap.sessionId, null);

      const attempt = evaluateExamAttempt({
        paper,
        session: snap,
        submittedAt: Date.now(),
        autoSubmitted,
        autoSubmitReason,
        extraExitEvents,
      });

      onExamSubmitted(attempt);
    },
    [onExamSubmitted, paper]
  );

  const syncWallClockDeadline = useCallback(() => {
    if (submittedRef.current) return;
    const snap = sessionRef.current;
    const remaining = computeRemainingSeconds(snap.startedAt, snap.durationSeconds, Date.now());
    if (remaining <= 0) {
      sessionRef.current = { ...snap, remainingSeconds: 0 };
      setSession((prev) => ({ ...prev, remainingSeconds: 0 }));
      finalizeSubmit(true, 'time_expired');
      return;
    }
    if (remaining !== snap.remainingSeconds) {
      setSession((prev) => ({ ...prev, remainingSeconds: remaining }));
    }
  }, [finalizeSubmit]);

  // Immediately check on mount if a browser kill / PWA reopen exceeded Strict Mode 30s exit limit or wall-clock deadline
  useEffect(() => {
    const snap = sessionRef.current;
    const storedExit =
      getStrictExitTimestamp(snap.sessionId) ?? snap.strictExitStartedAt;
    if (storedExit) {
      const now = Date.now();
      const { shouldAutoSubmit, elapsedSeconds } = evaluateStrictExitTimeout(
        snap.strictMode,
        storedExit,
        now
      );

      const exitEvent: FocusExitEvent = {
        exitedAt: storedExit,
        returnedAt: now,
        durationSeconds: Number(((now - storedExit) / 1000).toFixed(1)),
      };

      setStrictExitTimestamp(snap.sessionId, null);

      if (shouldAutoSubmit) {
        finalizeSubmit(true, 'strict_mode_exit_timeout_30s', [exitEvent]);
        return;
      }

      setSession((prev) => {
        const updated: InProgressExam = {
          ...prev,
          strictExitStartedAt: null,
          focusExitEvents: [...prev.focusExitEvents, exitEvent],
          focusExitCount: Math.max(prev.focusExitCount, prev.focusExitEvents.length + 1),
        };
        persistNow(updated);
        return updated;
      });

      if (snap.strictMode && elapsedSeconds > 0) {
        setStrictWarningSeconds(elapsedSeconds);
      }
    }

    syncWallClockDeadline();
  }, [finalizeSubmit, persistNow, syncWallClockDeadline]);

  // Wall-clock exam countdown + active question time tracker + periodic crash-safe IndexedDB flush
  useEffect(() => {
    let tickCount = 0;
    const interval = window.setInterval(() => {
      if (submittedRef.current) return;
      tickCount += 1;
      const now = Date.now();

      setSession((prev) => {
        const remaining = computeRemainingSeconds(prev.startedAt, prev.durationSeconds, now);
        if (remaining <= 0) {
          const expired = { ...prev, remainingSeconds: 0, lastSavedAt: now };
          sessionRef.current = expired;
          window.setTimeout(() => finalizeSubmit(true, 'time_expired'), 0);
          return expired;
        }

        const q = paper.questions[prev.currentQuestionIndex];
        const nextStates = { ...prev.questionStates };
        // Strictly increment per-question active time ONLY while focused in-app and no focus exit is active
        if (
          q &&
          isAppFocusedRef.current === true &&
          exitActiveSinceRef.current === null &&
          document.visibilityState === 'visible'
        ) {
          const cur = nextStates[q.id];
          if (cur) {
            nextStates[q.id] = {
              ...cur,
              activeTimeSeconds: cur.activeTimeSeconds + 1,
            };
          }
        }

        const updated: InProgressExam = {
          ...prev,
          remainingSeconds: remaining,
          questionStates: nextStates,
          lastSavedAt: now,
        };

        // Persist to IndexedDB every 2 seconds
        if (tickCount % 2 === 0) {
          void saveInProgressExam(updated);
        }
        return updated;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [finalizeSubmit, paper.questions]);

  // Strict Mode & Standard Mode Focus Exit Monitor (visibilitychange, blur, pagehide)
  useEffect(() => {
    const startExit = (triggeredByHidden = false) => {
      isAppFocusedRef.current = false;
      if (triggeredByHidden) {
        exitWasDocumentHiddenRef.current = true;
      }
      if (submittedRef.current || exitActiveSinceRef.current !== null) return;
      const now = Date.now();
      exitActiveSinceRef.current = now;
      exitWasDocumentHiddenRef.current =
        triggeredByHidden || document.visibilityState === 'hidden';

      const snap = sessionRef.current;
      // Synchronously persist exit timestamp to localStorage + IndexedDB for crash/reopen recovery
      // without prematurely incrementing focusExitCount for transient < 1.0s mobile blur blips.
      setStrictExitTimestamp(snap.sessionId, now);

      setSession((prev) => {
        const updated: InProgressExam = {
          ...prev,
          strictExitStartedAt: now,
          lastSavedAt: now,
        };
        void saveInProgressExam(updated);
        return updated;
      });

      if (snap.strictMode) {
        if (strictTimerRef.current !== null) {
          window.clearInterval(strictTimerRef.current);
        }
        strictTimerRef.current = window.setInterval(() => {
          if (submittedRef.current || exitActiveSinceRef.current === null) return;
          const check = evaluateStrictExitTimeout(
            true,
            exitActiveSinceRef.current,
            Date.now()
          );
          if (check.shouldAutoSubmit) {
            const endedAt = Date.now();
            const ev: FocusExitEvent = {
              exitedAt: exitActiveSinceRef.current,
              returnedAt: endedAt,
              durationSeconds: check.elapsedSeconds,
            };
            exitActiveSinceRef.current = null;
            exitWasDocumentHiddenRef.current = false;
            finalizeSubmit(true, 'strict_mode_exit_timeout_30s', [ev]);
          }
        }, 1000);
      }
    };

    const endExit = () => {
      isAppFocusedRef.current = document.visibilityState === 'visible';
      if (submittedRef.current || exitActiveSinceRef.current === null) return;
      const startedAt = exitActiveSinceRef.current;
      const wasHidden = exitWasDocumentHiddenRef.current;
      exitActiveSinceRef.current = null;
      exitWasDocumentHiddenRef.current = false;

      if (strictTimerRef.current !== null) {
        window.clearInterval(strictTimerRef.current);
        strictTimerRef.current = null;
      }

      const now = Date.now();
      const durationSeconds = Number(((now - startedAt) / 1000).toFixed(1));
      const snap = sessionRef.current;
      setStrictExitTimestamp(snap.sessionId, null);

      const exitEvent: FocusExitEvent = {
        exitedAt: startedAt,
        returnedAt: now,
        durationSeconds,
      };

      const check = evaluateStrictExitTimeout(snap.strictMode, startedAt, now);
      if (check.shouldAutoSubmit) {
        finalizeSubmit(true, 'strict_mode_exit_timeout_30s', [exitEvent]);
        return;
      }

      if (!shouldRecordFocusExit(durationSeconds, wasHidden, false)) {
        // Ignore transient < 1.0s window.blur blips from mobile browser chrome/dialogs
        setSession((prev) => {
          const updated: InProgressExam = {
            ...prev,
            strictExitStartedAt: null,
            lastSavedAt: now,
          };
          void saveInProgressExam(updated);
          return updated;
        });
        return;
      }

      setSession((prev) => {
        const updated: InProgressExam = {
          ...prev,
          strictExitStartedAt: null,
          focusExitCount: prev.focusExitCount + 1,
          focusExitEvents: [...prev.focusExitEvents, exitEvent],
          lastSavedAt: now,
        };
        void saveInProgressExam(updated);
        return updated;
      });

      if (snap.strictMode) {
        setStrictWarningSeconds(durationSeconds);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        isAppFocusedRef.current = false;
        startExit(true);
      } else if (document.visibilityState === 'visible') {
        isAppFocusedRef.current = true;
        endExit();
        syncWallClockDeadline();
      }
    };
    const handleBlur = () => {
      isAppFocusedRef.current = false;
      startExit(false);
    };
    const handleFocus = () => {
      isAppFocusedRef.current = true;
      endExit();
      syncWallClockDeadline();
    };
    const handlePageHide = () => {
      isAppFocusedRef.current = false;
      startExit(true);
      void saveInProgressExam({ ...sessionRef.current, lastSavedAt: Date.now() });
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pagehide', handlePageHide);
      if (strictTimerRef.current !== null) {
        window.clearInterval(strictTimerRef.current);
      }
    };
  }, [finalizeSubmit, syncWallClockDeadline]);

  // Strict Mode Offline-Only Guard: if internet connectivity is restored mid-exam, auto-submit immediately
  useEffect(() => {
    if (!session.strictMode) return;
    let checkingOnline = false;

    const handleOnlineRestored = async () => {
      if (submittedRef.current || checkingOnline) return;
      checkingOnline = true;
      try {
        const hasInternet = await verifyActiveInternetConnectivity(3500);
        if (hasInternet && !submittedRef.current) {
          finalizeSubmit(true, 'strict_mode_internet_detected');
        }
      } finally {
        checkingOnline = false;
      }
    };

    window.addEventListener('online', handleOnlineRestored);
    return () => {
      window.removeEventListener('online', handleOnlineRestored);
    };
  }, [finalizeSubmit, session.strictMode]);

  // Navigate to a question index while marking visited
  const navigateToQuestion = useCallback(
    (targetIdx: number) => {
      const safeIdx = Math.max(0, Math.min(paper.questions.length - 1, targetIdx));
      const targetQ = paper.questions[safeIdx];
      if (!targetQ) return;

      setSession((prev) => {
        const existing = prev.questionStates[targetQ.id] ?? {
          selectedAnswer: '',
          status: 'not_visited' as const,
          activeTimeSeconds: 0,
          visitCount: 0,
          markedForReview: false,
        };
        const nextMeta = computeNextPaletteStatus(
          'visit',
          existing.selectedAnswer.trim().length > 0,
          existing.status
        );

        const updated: InProgressExam = {
          ...prev,
          currentQuestionIndex: safeIdx,
          activeSubject: targetQ.subject,
          questionStates: {
            ...prev.questionStates,
            [targetQ.id]: {
              ...existing,
              status: nextMeta.status,
              markedForReview: nextMeta.markedForReview,
              visitCount: existing.visitCount + 1,
            },
          },
          lastSavedAt: Date.now(),
        };
        persistNow(updated);
        return updated;
      });

      const savedTarget = sessionRef.current.questionStates[targetQ.id]?.selectedAnswer ?? '';
      setDraftAnswer(savedTarget);
    },
    [paper.questions, persistNow]
  );

  const commitQuestionAction = useCallback(
    (action: 'save' | 'save_and_mark' | 'mark_for_review' | 'clear', advance: boolean) => {
      const q = paper.questions[sessionRef.current.currentQuestionIndex];
      if (!q) return;

      if (action === 'clear') {
        setDraftAnswer('');
      }

      const currentIdx = sessionRef.current.currentQuestionIndex;
      const nextIdx =
        advance && currentIdx < paper.questions.length - 1 ? currentIdx + 1 : currentIdx;
      const nextQ = paper.questions[nextIdx];

      setSession((prev) => {
        const prevState = prev.questionStates[q.id];
        const committed = resolveQuestionCommit(action, prevState, draftAnswer);

        const nextStates = {
          ...prev.questionStates,
          [q.id]: {
            ...prevState,
            selectedAnswer: committed.selectedAnswer,
            status: committed.status,
            markedForReview: committed.markedForReview,
          },
        };

        if (nextIdx !== currentIdx && nextQ) {
          const targetPrev = nextStates[nextQ.id];
          const visitMeta = computeNextPaletteStatus(
            'visit',
            targetPrev.selectedAnswer.trim().length > 0,
            targetPrev.status
          );
          nextStates[nextQ.id] = {
            ...targetPrev,
            status: visitMeta.status,
            markedForReview: visitMeta.markedForReview,
            visitCount: targetPrev.visitCount + 1,
          };
        }

        const updated: InProgressExam = {
          ...prev,
          currentQuestionIndex: nextIdx,
          activeSubject: nextQ ? nextQ.subject : prev.activeSubject,
          questionStates: nextStates,
          lastSavedAt: Date.now(),
        };
        persistNow(updated);
        return updated;
      });

      if (nextIdx !== currentIdx && nextQ) {
        const savedNext = sessionRef.current.questionStates[nextQ.id]?.selectedAnswer ?? '';
        setDraftAnswer(savedNext);
      } else if (action === 'mark_for_review') {
        // Revert unconfirmed draft on last question back to previously saved answer
        const preserved = sessionRef.current.questionStates[q.id]?.selectedAnswer ?? '';
        setDraftAnswer(preserved);
      }
    },
    [draftAnswer, paper.questions, persistNow]
  );

  const switchSubject = (subject: SubjectName) => {
    const firstIdx = paper.questions.findIndex((q) => q.subject === subject);
    if (firstIdx >= 0) {
      navigateToQuestion(firstIdx);
    }
  };

  // Subject counts for header tabs
  const subjectProgress = useMemo(() => {
    return SUBJECTS.map((subj) => {
      const qs = paper.questions.filter((q) => q.subject === subj);
      const answeredCount = qs.filter((q) => {
        const st = session.questionStates[q.id]?.status;
        return st === 'answered' || st === 'answered_and_marked';
      }).length;
      return { subject: subj, answeredCount, total: qs.length };
    });
  }, [paper.questions, session.questionStates]);

  // Questions filtered to active subject for the Palette
  const subjectQuestionsWithIndex = useMemo(() => {
    return paper.questions
      .map((q, index) => ({ q, index }))
      .filter((item) => item.q.subject === session.activeSubject);
  }, [paper.questions, session.activeSubject]);

  // Overall palette counts for legend inside Palette sidebar
  const paletteCounts = useMemo(() => {
    const c = {
      answered: 0,
      not_answered: 0,
      not_visited: 0,
      marked_for_review: 0,
      answered_and_marked: 0,
    };
    for (const q of paper.questions) {
      const st = session.questionStates[q.id]?.status ?? 'not_visited';
      c[st] += 1;
    }
    return c;
  }, [paper.questions, session.questionStates]);

  const isLowTime = session.remainingSeconds <= 600;
  const markingRule =
    currentQuestion.type === 'MCQ'
      ? paper.markingScheme.mcq
      : paper.markingScheme.numerical;

  const renderPaletteBody = () => (
    <div className="flex h-full flex-col">
      {/* Scrollable Legend + Subject Question Grid so short landscape phones can see & scroll all questions */}
      <div className="flex-1 overflow-y-auto">
        {/* Status Summary Grid */}
        <div className="grid grid-cols-2 gap-1.5 border-b border-slate-200 bg-slate-50 p-3 text-xs sm:gap-2">
          <div className="flex items-center gap-1.5">
            <PaletteSymbol status="answered" label={paletteCounts.answered} size="sm" />
            <span className="text-slate-700 leading-tight">Answered</span>
          </div>
          <div className="flex items-center gap-1.5">
            <PaletteSymbol status="not_answered" label={paletteCounts.not_answered} size="sm" />
            <span className="text-slate-700 leading-tight">Not Answered</span>
          </div>
          <div className="flex items-center gap-1.5">
            <PaletteSymbol status="not_visited" label={paletteCounts.not_visited} size="sm" />
            <span className="text-slate-700 leading-tight">Not Visited</span>
          </div>
          <div className="flex items-center gap-1.5">
            <PaletteSymbol status="marked_for_review" label={paletteCounts.marked_for_review} size="sm" />
            <span className="text-slate-700 leading-tight">Marked</span>
          </div>
          <div className="col-span-2 flex items-center gap-1.5">
            <PaletteSymbol
              status="answered_and_marked"
              label={paletteCounts.answered_and_marked}
              size="sm"
            />
            <span className="text-slate-700 leading-tight">
              Answered &amp; Marked for Review (Evaluated)
            </span>
          </div>
        </div>

        {/* Subject Question Grid */}
        <div className="p-3 sm:p-4">
          <h3 className="mb-2.5 text-sm font-bold text-slate-800">
            {session.activeSubject} Palette
          </h3>
          <div className="grid grid-cols-5 gap-2">
            {subjectQuestionsWithIndex.map(({ q, index }) => {
              const st = session.questionStates[q.id]?.status ?? 'not_visited';
              return (
                <PaletteSymbol
                  key={q.id}
                  status={st}
                  label={q.qNo}
                  isCurrent={index === session.currentQuestionIndex}
                  ariaLabel={`Jump to Question ${q.qNo}, ${q.subject}, status ${st.replace(/_/g, ' ')}`}
                  onClick={() => navigateToQuestion(index)}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* Quick Submit inside Palette Footer */}
      <div className="shrink-0 border-t border-slate-200 bg-slate-50 p-2.5 sm:p-3.5">
        <button
          type="button"
          onClick={() => {
            setMobileDrawerOpen(false);
            setShowSubmitModal(true);
          }}
          className="w-full rounded-lg bg-[#1E3A8A] py-2 text-xs font-semibold text-white transition-colors hover:bg-[#172D6E] sm:py-2.5 sm:text-sm"
        >
          Submit Test
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen supports-[height:100dvh]:h-dvh flex-col overflow-hidden overscroll-y-none bg-[#F4F6F8]">
      {/* Top NTA CBT Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-[#1E3A8A] text-white">
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <img
              src="/assets/aistudio/1796991996817_b594f91a.png"
              alt="JEE Main CBT logo"
              className="hidden h-7 w-7 rounded-md object-cover shrink-0 ring-1 ring-white/20 sm:block"
            />
            <h1 className="truncate text-sm font-bold sm:text-base">{paper.title}</h1>
            {session.strictMode && (
              <span className="inline-flex items-center gap-1 rounded bg-white/15 px-2 py-0.5 text-[11px] font-semibold text-white whitespace-nowrap shrink-0">
                <ShieldAlert className="h-3.5 w-3.5" />
                <span className="sm:hidden">Strict</span>
                <span className="hidden sm:inline">Strict Mode</span>
              </span>
            )}
            <span className="hidden lg:inline-flex shrink-0">
              <OfflineHeaderBadge variant="dark" />
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Live Countdown Timer */}
            <div
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-sm font-bold tabular-nums sm:text-base ${
                isLowTime ? 'bg-[#DC2626] text-white' : 'bg-white/15 text-white'
              }`}
              aria-label={`Time remaining ${formatCountdown(session.remainingSeconds)}`}
            >
              <Clock className="h-4 w-4 shrink-0" />
              <span>{formatCountdown(session.remainingSeconds)}</span>
            </div>

            {/* Palette Drawer / Sidebar Toggle */}
            <button
              type="button"
              onClick={() => {
                if (window.matchMedia(DOCKED_PALETTE_MEDIA_QUERY).matches) {
                  setSidebarOpen((v) => !v);
                } else {
                  setMobileDrawerOpen((v) => !v);
                }
              }}
              aria-label="Toggle Question Palette"
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/25 whitespace-nowrap"
            >
              <LayoutGrid className="h-4 w-4" />
              <span className="hidden sm:inline">Palette</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSubmitModal(true)}
              className="rounded-lg bg-[#16A34A] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#15803D] sm:text-sm whitespace-nowrap"
            >
              Submit
            </button>
          </div>
        </div>
      </header>

      {/* Non-Dismissible Strict Mode Return Warning Banner */}
      {session.strictMode && strictWarningSeconds !== null && (
        <div
          role="alert"
          className="border-b border-red-300 bg-red-600 px-4 py-2.5 text-xs font-semibold text-white sm:text-sm"
        >
          <div className="mx-auto flex max-w-6xl items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Strict Mode Warning: You were away from the exam for{' '}
              <strong className="font-mono tabular-nums">{strictWarningSeconds.toFixed(1)}s</strong>{' '}
              (Total Focus Exits: <strong className="font-mono">{session.focusExitCount}</strong>).
              Remaining away for more than {STRICT_EXIT_LIMIT_SECONDS} consecutive seconds automatically ends and submits your test.
            </span>
          </div>
        </div>
      )}

      {/* Subject Navigation Bar */}
      <nav
        aria-label="Exam subjects"
        className="border-b border-slate-200 bg-white px-3 py-2 sm:px-5"
      >
        <div className="flex items-center gap-2 overflow-x-auto">
          {subjectProgress.map(({ subject, answeredCount, total }) => {
            const isActive = session.activeSubject === subject;
            return (
              <button
                key={subject}
                type="button"
                onClick={() => switchSubject(subject)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#1E3A8A] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <span>{subject}</span>
                <span
                  className={`font-mono text-xs tabular-nums ${
                    isActive ? 'text-blue-100' : 'text-slate-500'
                  }`}
                >
                  {answeredCount}/{total}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Split Workspace: Left Question Stage (~70%) + Right Collapsible Palette (~30%) */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Question Column */}
        <main className="flex min-w-0 flex-1 flex-col overflow-y-auto overscroll-y-none">
          <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-1 flex-col p-4 sm:p-6">
            {/* Question Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl border border-b-0 border-slate-200 bg-slate-50 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                  Q.{currentQuestion.qNo}
                </span>
                <span className="rounded bg-[#1E3A8A]/10 px-2 py-0.5 text-xs font-semibold text-[#1E3A8A]">
                  Sec {currentQuestion.section}
                </span>
                <span className="text-xs text-slate-500">
                  {currentQuestion.type === 'MCQ' ? 'Single Choice MCQ' : 'Numerical Value'}
                </span>
              </div>

              <div className="flex items-center gap-3 text-xs">
                <span className="hidden text-slate-500 sm:inline">
                  {currentQuestion.chapter}
                </span>
                <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono font-semibold text-[#16A34A] tabular-nums">
                  +{markingRule.correct} / {markingRule.wrong}
                </span>
              </div>
            </div>

            {/* Question Card Body */}
            <div className="min-w-0 flex-1 rounded-b-xl border border-slate-200 bg-white p-5 sm:p-6">
              <MathContent
                html={currentQuestion.questionHtml}
                className="min-w-0 text-base sm:text-[17px]"
              />

              {/* Section A: MCQ Options */}
              {currentQuestion.type === 'MCQ' ? (
                <div
                  className="mt-6 space-y-3 min-w-0"
                  role="radiogroup"
                  aria-label={`Options for Question ${currentQuestion.qNo}`}
                >
                  {currentQuestion.options.map((opt) => {
                    const selected = draftAnswer === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setDraftAnswer(opt.key)}
                        className={`flex w-full min-w-0 items-start gap-3.5 rounded-xl border p-4 text-left transition-colors ${
                          selected
                            ? 'border-[#1E3A8A] bg-blue-50/80 ring-1 ring-[#1E3A8A]'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${
                            selected
                              ? 'bg-[#1E3A8A] text-white'
                              : 'border border-slate-300 bg-slate-100 text-slate-700'
                          }`}
                        >
                          {opt.key}
                        </span>
                        <MathContent html={opt.html} className="min-w-0 flex-1 text-sm sm:text-base" />
                      </button>
                    );
                  })}
                </div>
              ) : (
                /* Section B: Numerical Input + Official NTA Virtual Numeric Keypad */
                <NumericKeypad value={draftAnswer} onChange={setDraftAnswer} />
              )}
            </div>

            {/* Prev / Next Quick Nav */}
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
              <button
                type="button"
                disabled={session.currentQuestionIndex === 0}
                onClick={() => navigateToQuestion(session.currentQuestionIndex - 1)}
                className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 font-semibold text-slate-600 hover:bg-slate-200/70 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </button>
              <span className="font-mono tabular-nums">
                Question {session.currentQuestionIndex + 1} of {paper.questions.length}
              </span>
              <button
                type="button"
                disabled={session.currentQuestionIndex === paper.questions.length - 1}
                onClick={() => navigateToQuestion(session.currentQuestionIndex + 1)}
                className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 font-semibold text-slate-600 hover:bg-slate-200/70 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Sticky NTA Bottom Action Bar */}
          <div className="sticky bottom-0 z-20 border-t border-slate-200 bg-white px-3 py-2 sm:px-5 sm:py-3">
            <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => commitQuestionAction('clear', false)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 sm:px-3.5 sm:py-2.5 sm:text-sm whitespace-nowrap"
              >
                Clear Response
              </button>

              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => commitQuestionAction('save_and_mark', true)}
                  className="rounded-lg bg-[#D97706] px-2.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#B45309] sm:px-3.5 sm:py-2.5 sm:text-sm whitespace-nowrap"
                >
                  Save &amp; Mark
                </button>
                <button
                  type="button"
                  onClick={() => commitQuestionAction('mark_for_review', true)}
                  className="rounded-lg bg-[#2563EB] px-2.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] sm:px-3.5 sm:py-2.5 sm:text-sm whitespace-nowrap"
                >
                  Mark &amp; Next
                </button>
                <button
                  type="button"
                  onClick={() => commitQuestionAction('save', true)}
                  className="rounded-lg bg-[#16A34A] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#15803D] sm:px-4 sm:py-2.5 sm:text-sm whitespace-nowrap"
                >
                  Save &amp; Next
                </button>
              </div>
            </div>
          </div>
        </main>

        {/* Docked Right Question Palette Sidebar (Tablets/Desktops >=768px & Landscape Phones >=640px) */}
        {sidebarOpen && (
          <aside
            aria-label="Question Palette"
            className="palette-docked-sidebar w-64 shrink-0 border-l border-slate-200 bg-white md:w-72 xl:w-80"
          >
            {renderPaletteBody()}
          </aside>
        )}
      </div>

      {/* Mobile Portrait Slide-Over Palette Drawer */}
      {mobileDrawerOpen && (
        <div
          className="palette-drawer-backdrop fixed inset-0 z-50 justify-end bg-slate-900/50"
          role="dialog"
          aria-modal="true"
          aria-label="Question Palette Drawer"
        >
          <div className="flex h-full w-80 max-w-[88vw] flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#1E3A8A] px-4 py-3 text-white">
              <span className="text-sm font-bold">Question Palette</span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close Question Palette"
                className="rounded p-1 hover:bg-white/15"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{renderPaletteBody()}</div>
          </div>
        </div>
      )}

      {/* Confirm Submission Modal */}
      {showSubmitModal && (
        <SubmitExamModal
          paperTitle={paper.title}
          questions={paper.questions}
          questionStates={session.questionStates}
          onReturn={() => setShowSubmitModal(false)}
          onConfirmSubmit={() => {
            setShowSubmitModal(false);
            finalizeSubmit(false, null);
          }}
        />
      )}
    </div>
  );
};
