import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  Bug,
  Calculator,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Keyboard,
  LayoutGrid,
  Lock,
  LogOut,
  Pause,
  PenTool,
  Play,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  AutoSubmitReason,
  EntryMethod,
  ExamAttempt,
  ExamFontScale,
  ExitAction,
  FocusExitEvent,
  InProgressExam,
  InProgressTelemetrySession,
  MistakeMeta,
  Question,
  SubjectName,
  TestPaper,
} from '../types/exam';
import { buildMistakeMetaId, resolveStarRating } from '../utils/mistakeNotebook';
import {
  FONT_SCALE_META,
  loadExamFontScale,
  loadKeyboardShortcutsEnabled,
  resolveExamShortcut,
  saveExamFontScale,
  stepExamFontScale,
} from '../utils/examPrefs';
import {
  STRICT_EXIT_LIMIT_SECONDS,
  advanceSectionTimersByElapsed,
  applyActiveTimeSnapshot,
  computeNextPaletteStatus,
  computeRemainingSeconds,
  evaluateExamAttempt,
  evaluateStrictExitTimeout,
  formatCountdown,
  formatSectionLabel,
  getPaperSubjects,
  getSectionRule,
  resolveQuestionCommit,
  resolveQuestionMarkingScheme,
  resolveQuestionSectionTimerKey,
  sanitizeSavedAnswer,
  shouldRecordFocusExit,
} from '../utils/scoring';
import { getSubjectTimeSinkThresholdSec } from '../utils/insights';
import {
  closeOpenVisit,
  computeElapsedSecFromStart,
  ensureTelemetrySession,
  reconcileRecoveredTelemetryOnMount,
  recordAnswerChange,
  recordCalculatorCloseTelemetry,
  recordCalculatorEvaluationTelemetry,
  recordCalculatorOpenTelemetry,
  recordReviewStateTransition,
  recordTabHiddenTelemetry,
  recordTabVisibleTelemetry,
  startVisit,
  switchSubjectBlock,
} from '../utils/telemetry';
import {
  getStrictExitTimestamp,
  saveInProgressExam,
  setStrictExitTimestamp,
} from '../utils/db';
import { dismissOverlaySilently, registerOverlayBackHandler } from '../utils/historyNav';
import { verifyActiveInternetConnectivity } from '../hooks/usePWA';
import { BasicCalculator } from './BasicCalculator';
import { ExamTimer } from './ExamTimer';
import { MathContent } from './MathContent';
import { NumericKeypad, sanitizeNumericInput } from './NumericKeypad';
import { OfflineHeaderBadge } from './PWAInstallButton';
import { PaletteSymbol } from './PaletteSymbol';
import { ScratchpadOverlay } from './ScratchpadOverlay';
import { SubmitExamModal } from './SubmitExamModal';

interface ExamInterfaceProps {
  paper: TestPaper;
  initialSession: InProgressExam;
  mistakeMeta?: MistakeMeta[];
  onSaveMistakeMeta?: (meta: MistakeMeta) => Promise<void>;
  onExamSubmitted: (attempt: ExamAttempt) => Promise<void>;
  onSaveAndExit?: () => void;
  backBlockedTick?: number;
  onOpenBugReport?: (ctx: {
    testId: string;
    paperTitle: string;
    qNo: number;
    questionId: string;
  }) => void;
}

// Keep in sync with src/index.css and BasicCalculator.tsx DOCKED_PALETTE_QUERY
const DOCKED_PALETTE_MEDIA_QUERY =
  '(min-width: 960px), (min-width: 768px) and (orientation: landscape)';

export const ExamInterface: React.FC<ExamInterfaceProps> = ({
  paper,
  initialSession,
  mistakeMeta = [],
  onSaveMistakeMeta,
  onExamSubmitted,
  onSaveAndExit,
  backBlockedTick = 0,
  onOpenBugReport,
}) => {
  const isUntimed =
    initialSession.timerMode === 'untimed' || initialSession.durationSeconds <= 0;

  const paperSubjects = useMemo(() => getPaperSubjects(paper), [paper]);
  const hasSubjects = paperSubjects.length > 0;
  const mistakeMetaMap = useMemo(() => {
    const map = new Map<string, MistakeMeta>();
    for (const m of mistakeMeta) {
      map.set(m.metaId, m);
    }
    return map;
  }, [mistakeMeta]);

  const [session, setSession] = useState<InProgressExam>(() => {
    const firstQ = paper.questions[initialSession.currentQuestionIndex] ?? paper.questions[0];
    const hasAnyAnswer = Object.values(initialSession.questionStates).some(
      (st) => Boolean(st.selectedAnswer) || st.activeTimeSeconds > 0
    );
    const resolvedActiveSubject =
      initialSession.currentQuestionIndex === 0 && !hasAnyAnswer && firstQ?.subject
        ? firstQ.subject
        : initialSession.activeSubject;
    return {
      ...initialSession,
      activeSubject: resolvedActiveSubject,
      remainingSeconds: isUntimed
        ? 0
        : computeRemainingSeconds(
            initialSession.startedAt + (initialSession.totalPausedMs ?? 0),
            initialSession.durationSeconds,
            initialSession.pausedAt ?? Date.now()
          ),
    };
  });
  const [draftAnswer, setDraftAnswer] = useState<string>(() => {
    const q = paper.questions[initialSession.currentQuestionIndex] ?? paper.questions[0];
    return q ? sanitizeSavedAnswer(initialSession.questionStates[q.id]?.selectedAnswer, q.type) : '';
  });

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [autoSaveError, setAutoSaveError] = useState<string | null>(null);
  const [strictWarningSeconds, setStrictWarningSeconds] = useState<number | null>(null);
  const [isCurrentlyAway, setIsCurrentlyAway] = useState(false);
  const [showBackBlockedBanner, setShowBackBlockedBanner] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [mobilePassageOpen, setMobilePassageOpen] = useState(true);
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcMinimized, setCalcMinimized] = useState(false);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [scratchpadDocked, setScratchpadDocked] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : false
  );
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : false
  );
  const [isWideDesktop, setIsWideDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1400 : false
  );
  const [, setPacingTick] = useState(0);
  const [fontScale, setFontScale] = useState<ExamFontScale>(() => loadExamFontScale());
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const isPaused = Boolean(session.pausedAt);
  const strictPauseUsed = Boolean(session.strictPauseUsed);
  const allowScratchpad = Boolean(session.allowScratchpad);
  const softPacingEnabled = Boolean(session.softPacingAlert && !session.strictMode);
  const effectiveScratchpadDocked =
    allowScratchpad && scratchpadOpen && scratchpadDocked && isDesktopViewport;
  const compactActionBar = effectiveScratchpadDocked && !isWideDesktop;
  const fontMeta = FONT_SCALE_META[fontScale];

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const mqWide = window.matchMedia('(min-width: 1400px)');
    const sync = () => setIsDesktopViewport(mq.matches);
    const syncWide = () => setIsWideDesktop(mqWide.matches);
    sync();
    syncWide();
    mq.addEventListener('change', sync);
    mqWide.addEventListener('change', syncWide);
    return () => {
      mq.removeEventListener('change', sync);
      mqWide.removeEventListener('change', syncWide);
    };
  }, []);

  const handleStepFont = useCallback((delta: -1 | 1) => {
    setFontScale((prev) => {
      const next = stepExamFontScale(prev, delta);
      saveExamFontScale(next);
      return next;
    });
  }, []);

  const sessionRef = useRef<InProgressExam>(session);
  sessionRef.current = session;
  const draftAnswerRef = useRef<string>(draftAnswer);
  draftAnswerRef.current = draftAnswer;
  const calcOpenRef = useRef<boolean>(calcOpen);
  calcOpenRef.current = calcOpen;
  const telemetryRef = useRef<InProgressTelemetrySession>(
    ensureTelemetrySession(initialSession, paper)
  );
  const activeTimeMapRef = useRef<Record<string, number>>(
    Object.fromEntries(
      Object.entries(initialSession.questionStates).map(([qId, st]) => [
        qId,
        st.activeTimeSeconds,
      ])
    )
  );
  const sectionRemainingRef = useRef<Record<string, number>>({
    ...(initialSession.sectionRemainingSeconds ?? {}),
  });
  const lockedSectionsRef = useRef<Record<string, boolean>>({
    ...(initialSession.lockedSections ?? {}),
  });

  const [lockedSectionsState, setLockedSectionsState] = useState<Record<string, boolean>>(
    () => ({ ...(initialSession.lockedSections ?? {}) })
  );
  const [activeSectionRemaining, setActiveSectionRemaining] = useState<number | null>(null);

  const mainScrollRef = useRef<HTMLElement | null>(null);
  const backBannerTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const strictWarningTimerRef = useRef<number | null>(null);
  const submittedRef = useRef<boolean>(false);
  const isAppFocusedRef = useRef<boolean>(
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );
  const exitActiveSinceRef = useRef<number | null>(null);
  const exitWasDocumentHiddenRef = useRef<boolean>(false);
  const strictTimerRef = useRef<number | null>(null);
  const strictOnlineTimerRef = useRef<number | null>(null);
  const lastTickMsRef = useRef<number>(Date.now());

  const currentQuestion = paper.questions[session.currentQuestionIndex] ?? paper.questions[0];

  const currentWarnSec = getSubjectTimeSinkThresholdSec(currentQuestion?.subject || '');
  const currentCritSec = currentWarnSec + 60;
  const currentActiveSec = currentQuestion ? (activeTimeMapRef.current[currentQuestion.id] ?? 0) : 0;
  const pacingLevel: 0 | 1 | 2 =
    !softPacingEnabled || !currentQuestion
      ? 0
      : currentActiveSec >= currentCritSec
        ? 2
        : currentActiveSec >= currentWarnSec
          ? 1
          : 0;

  const resolveTimerKeyForQuestion = useCallback(
    (q: Question | undefined): string | null => {
      if (!q || isUntimed) return null;
      return resolveQuestionSectionTimerKey(q, sectionRemainingRef.current, hasSubjects);
    },
    [hasSubjects, isUntimed]
  );

  const isQuestionLocked = useCallback(
    (q: Question | undefined): boolean => {
      const key = resolveTimerKeyForQuestion(q);
      return key ? Boolean(lockedSectionsRef.current[key]) : false;
    },
    [resolveTimerKeyForQuestion]
  );

  const showTransientNotice = useCallback((msg: string) => {
    setActionNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setActionNotice(null);
      noticeTimerRef.current = null;
    }, 5000);
  }, []);

  const dismissStrictWarning = useCallback(() => {
    setStrictWarningSeconds(null);
    if (strictWarningTimerRef.current !== null) {
      window.clearTimeout(strictWarningTimerRef.current);
      strictWarningTimerRef.current = null;
    }
  }, []);

  const showStrictWarning = useCallback((seconds: number) => {
    setStrictWarningSeconds(seconds);
    if (strictWarningTimerRef.current !== null) {
      window.clearTimeout(strictWarningTimerRef.current);
    }
    strictWarningTimerRef.current = window.setTimeout(() => {
      setStrictWarningSeconds(null);
      strictWarningTimerRef.current = null;
    }, 7000);
  }, []);

  const getElapsedSec = useCallback((nowMs: number = Date.now()) => {
    const snap = sessionRef.current;
    const totalPaused = snap.totalPausedMs ?? 0;
    const effectiveNow = snap.pausedAt ?? nowMs;
    return Math.max(0, Math.floor((effectiveNow - snap.startedAt - totalPaused) / 1000));
  }, []);

  const updateDraftAnswer = useCallback((nextDraft: string) => {
    draftAnswerRef.current = nextDraft;
    setDraftAnswer(nextDraft);
  }, []);

  const buildMergedSessionSnapshot = useCallback(
    (base: InProgressExam, nowMs: number = Date.now()): InProgressExam => {
      const merged = applyActiveTimeSnapshot(
        base,
        activeTimeMapRef.current,
        nowMs,
        Object.keys(sectionRemainingRef.current).length > 0
          ? sectionRemainingRef.current
          : undefined
      );
      if (!isUntimed) {
        merged.remainingSeconds = computeRemainingSeconds(
          base.startedAt + (base.totalPausedMs ?? 0),
          base.durationSeconds,
          base.pausedAt ?? nowMs
        );
      }
      if (Object.keys(lockedSectionsRef.current).length > 0) {
        merged.lockedSections = { ...lockedSectionsRef.current };
      }
      merged.telemetrySession = telemetryRef.current;
      return merged;
    },
    [isUntimed]
  );

  const autoSaveRetryTimerRef = useRef<number | null>(null);

  const persistInProgressSafely = useCallback(
    async (snapshot: InProgressExam): Promise<void> => {
      try {
        await saveInProgressExam(snapshot);
        if (autoSaveRetryTimerRef.current !== null) {
          window.clearTimeout(autoSaveRetryTimerRef.current);
          autoSaveRetryTimerRef.current = null;
        }
        setAutoSaveError(null);
      } catch {
        setAutoSaveError('Auto-save failed — retrying');
        if (!submittedRef.current && autoSaveRetryTimerRef.current === null) {
          autoSaveRetryTimerRef.current = window.setTimeout(() => {
            autoSaveRetryTimerRef.current = null;
            if (!submittedRef.current) {
              void persistInProgressSafely({
                ...sessionRef.current,
                lastSavedAt: Date.now(),
              });
            }
          }, 3000);
        }
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (autoSaveRetryTimerRef.current !== null) {
        window.clearTimeout(autoSaveRetryTimerRef.current);
        autoSaveRetryTimerRef.current = null;
      }
    };
  }, []);

  const persistNow = useCallback(
    (next: InProgressExam) => {
      void persistInProgressSafely({ ...next, lastSavedAt: Date.now() });
    },
    [persistInProgressSafely]
  );

  const applySessionUpdate = useCallback(
    (updater: (prev: InProgressExam) => InProgressExam, persist = false): InProgressExam => {
      const next = updater(sessionRef.current);
      sessionRef.current = next;
      setSession(next);
      if (persist) {
        persistNow(next);
      }
      return next;
    },
    [persistNow]
  );

  const applyDraftCommitForPreview = useCallback(
    (base: InProgressExam, rawDraft: string): InProgressExam => {
      const currentQ = paper.questions[base.currentQuestionIndex];
      if (!currentQ || isQuestionLocked(currentQ)) return base;
      const draftClean = sanitizeSavedAnswer(rawDraft, currentQ.type);
      const existingState = base.questionStates[currentQ.id];
      if (
        !draftClean ||
        !existingState ||
        sanitizeSavedAnswer(existingState.selectedAnswer, currentQ.type) === draftClean
      ) {
        return base;
      }
      const secRule = getSectionRule(paper.sections, currentQ.subject, currentQ.section);
      const alreadyAnswered =
        existingState.status === 'answered' || existingState.status === 'answered_and_marked';
      if (secRule?.maxAttempt && !alreadyAnswered) {
        const secSubjLower = currentQ.subject.trim().toLowerCase();
        const secNameLower = currentQ.section.trim().toLowerCase();
        const count = paper.questions.reduce((acc, q) => {
          if (
            q.id === currentQ.id ||
            q.subject.trim().toLowerCase() !== secSubjLower ||
            q.section.trim().toLowerCase() !== secNameLower
          ) {
            return acc;
          }
          const st = base.questionStates[q.id];
          return st && (st.status === 'answered' || st.status === 'answered_and_marked')
            ? acc + 1
            : acc;
        }, 0);
        if (count >= secRule.maxAttempt) {
          return base;
        }
      }
      const keepMarked =
        existingState.status === 'marked_for_review' ||
        existingState.status === 'answered_and_marked' ||
        Boolean(existingState.markedForReview);
      const nextMeta = computeNextPaletteStatus('save', true, existingState.status);
      return {
        ...base,
        questionStates: {
          ...base.questionStates,
          [currentQ.id]: {
            ...existingState,
            selectedAnswer: draftClean,
            status: keepMarked ? 'answered_and_marked' : nextMeta.status,
            markedForReview: keepMarked ? true : nextMeta.markedForReview,
          },
        },
      };
    },
    [isQuestionLocked, paper.questions, paper.sections]
  );

  const finalizeSubmit = useCallback(
    async (
      autoSubmitted: boolean,
      autoSubmitReason: AutoSubmitReason,
      extraExitEvents?: FocusExitEvent[]
    ) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setIsSubmitting(true);

      if (autoSaveRetryTimerRef.current !== null) {
        window.clearTimeout(autoSaveRetryTimerRef.current);
        autoSaveRetryTimerRef.current = null;
      }

      dismissOverlaySilently('mobile-palette-drawer');
      dismissOverlaySilently('bug-report-modal');
      dismissOverlaySilently('diagram-lightbox');
      dismissOverlaySilently('exam-shortcuts-modal');
      dismissOverlaySilently('scratchpad-overlay');
      calcOpenRef.current = false;
      setMobileDrawerOpen(false);
      setCalcOpen(false);
      setShortcutsOpen(false);
      setScratchpadOpen(false);

      const now = Date.now();
      const atSec = getElapsedSec(now);
      const currentQ = paper.questions[sessionRef.current.currentQuestionIndex];
      const baseSnap = buildMergedSessionSnapshot(sessionRef.current, now);
      const snap = autoSubmitted
        ? applyDraftCommitForPreview(baseSnap, draftAnswerRef.current)
        : baseSnap;
      if (currentQ) {
        const committedVal =
          sanitizeSavedAnswer(
            snap.questionStates[currentQ.id]?.selectedAnswer,
            currentQ.type
          ) || null;
        recordAnswerChange(telemetryRef.current, {
          questionId: currentQ.id,
          nextValue: committedVal,
          atSec,
          questionActiveSec: activeTimeMapRef.current[currentQ.id] ?? 0,
        });
      }

      const attempt = evaluateExamAttempt({
        paper,
        session: snap,
        submittedAt: now,
        autoSubmitted,
        autoSubmitReason,
        extraExitEvents,
      });

      try {
        await onExamSubmitted(attempt);
        if (strictTimerRef.current !== null) {
          window.clearInterval(strictTimerRef.current);
          strictTimerRef.current = null;
        }
        if (strictOnlineTimerRef.current !== null) {
          window.clearInterval(strictOnlineTimerRef.current);
          strictOnlineTimerRef.current = null;
        }
        sessionRef.current = snap;
        setStrictExitTimestamp(snap.sessionId, null);
        dismissOverlaySilently('submit-exam-modal');
        setShowSubmitModal(false);
      } catch (err) {
        submittedRef.current = false;
        showTransientNotice(
          err instanceof Error
            ? err.message
            : 'Could not save your exam attempt. Please retry submitting.'
        );
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      applyDraftCommitForPreview,
      buildMergedSessionSnapshot,
      getElapsedSec,
      onExamSubmitted,
      paper,
      showTransientNotice,
    ]
  );

  const handleTimerExpire = useCallback(() => {
    if (isUntimed) return;
    finalizeSubmit(true, 'time_expired');
  }, [finalizeSubmit, isUntimed]);

  const syncWallClockDeadline = useCallback(() => {
    if (submittedRef.current || isUntimed) return;
    const snap = sessionRef.current;
    if (snap.pausedAt) return;
    const remaining = computeRemainingSeconds(
      snap.startedAt + (snap.totalPausedMs ?? 0),
      snap.durationSeconds,
      Date.now()
    );
    if (remaining <= 0) {
      finalizeSubmit(true, 'time_expired');
    }
  }, [finalizeSubmit, isUntimed]);

  const openSubmitModal = useCallback(() => {
    // Only merge timing snapshot — unsaved draft is previewed inside SubmitExamModal without mutating state on Cancel
    applySessionUpdate((prev) => buildMergedSessionSnapshot(prev, Date.now()), true);
    setShowSubmitModal(true);
  }, [applySessionUpdate, buildMergedSessionSnapshot]);

  useEffect(() => {
    mainScrollRef.current?.scrollTo({
      top: 0,
      behavior: 'instant' as ScrollBehavior,
    });
    const timerKey = resolveTimerKeyForQuestion(currentQuestion);
    setActiveSectionRemaining(
      timerKey ? (sectionRemainingRef.current[timerKey] ?? null) : null
    );
  }, [currentQuestion, resolveTimerKeyForQuestion, session.currentQuestionIndex]);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const mq =
      typeof window !== 'undefined' ? window.matchMedia(DOCKED_PALETTE_MEDIA_QUERY) : null;
    const onMqChange = () => {
      if (mq?.matches) setMobileDrawerOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMobileDrawerOpen(false);
      }
    };
    if (mq?.matches) setMobileDrawerOpen(false);
    mq?.addEventListener('change', onMqChange);
    window.addEventListener('keydown', onKeyDown);
    const unregister = registerOverlayBackHandler('mobile-palette-drawer', () => {
      setMobileDrawerOpen(false);
    });
    return () => {
      mq?.removeEventListener('change', onMqChange);
      window.removeEventListener('keydown', onKeyDown);
      unregister();
    };
  }, [mobileDrawerOpen]);

  useEffect(() => {
    if (!showSubmitModal) return;
    return registerOverlayBackHandler('submit-exam-modal', () => {
      setShowSubmitModal(false);
    });
  }, [showSubmitModal]);

  useEffect(() => {
    if (!backBlockedTick || sessionRef.current.pausedAt) return;
    setShowBackBlockedBanner(true);
    if (backBannerTimerRef.current !== null) {
      window.clearTimeout(backBannerTimerRef.current);
    }
    backBannerTimerRef.current = window.setTimeout(() => {
      setShowBackBlockedBanner(false);
      backBannerTimerRef.current = null;
    }, 4000);
  }, [backBlockedTick]);

  useEffect(() => {
    return () => {
      if (backBannerTimerRef.current !== null) {
        window.clearTimeout(backBannerTimerRef.current);
      }
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      if (strictWarningTimerRef.current !== null) {
        window.clearTimeout(strictWarningTimerRef.current);
      }
    };
  }, []);

  const applySectionTimerSync = useCallback(
    (elapsedSec: number, nowMs: number): boolean => {
      if (isUntimed || submittedRef.current) return false;
      if (Object.keys(sectionRemainingRef.current).length === 0) return false;

      const currentIdx = sessionRef.current.currentQuestionIndex;
      const prevQ = paper.questions[currentIdx];
      const res = advanceSectionTimersByElapsed({
        questions: paper.questions,
        hasSubjects,
        currentQuestionIndex: currentIdx,
        sectionRemaining: sectionRemainingRef.current,
        lockedSections: lockedSectionsRef.current,
        elapsedSeconds: elapsedSec,
      });

      if (!res.changed && !res.allSectionsExpired) return false;

      setLockedSectionsState({ ...lockedSectionsRef.current });

      if (res.allSectionsExpired) {
        setActiveSectionRemaining(0);
        finalizeSubmit(true, 'time_expired');
        return true;
      }

      if (res.switchedToIndex !== null && res.switchedToIndex !== currentIdx) {
        const targetQ = paper.questions[res.switchedToIndex];
        if (targetQ) {
          const atSec = getElapsedSec(nowMs);
          if (prevQ) {
            const prevSaved = sanitizeSavedAnswer(
              sessionRef.current.questionStates[prevQ.id]?.selectedAnswer,
              prevQ.type
            );
            recordAnswerChange(telemetryRef.current, {
              questionId: prevQ.id,
              nextValue: prevSaved || null,
              atSec,
              questionActiveSec: activeTimeMapRef.current[prevQ.id] ?? 0,
            });
            closeOpenVisit(telemetryRef.current, 'PALETTE_JUMP', prevSaved || null, atSec);
          }
          switchSubjectBlock(telemetryRef.current, targetQ.subject, atSec);
          const targetSaved = sanitizeSavedAnswer(
            sessionRef.current.questionStates[targetQ.id]?.selectedAnswer,
            targetQ.type
          );
          startVisit(
            telemetryRef.current,
            targetQ.id,
            'PALETTE_CLICK',
            targetSaved || null,
            atSec
          );

          applySessionUpdate((prev) => {
            const flushed = buildMergedSessionSnapshot(prev, nowMs);
            const existing = flushed.questionStates[targetQ.id] ?? {
              selectedAnswer: '',
              status: 'not_visited' as const,
              activeTimeSeconds: activeTimeMapRef.current[targetQ.id] ?? 0,
              visitCount: 0,
              markedForReview: false,
            };
            const nextMeta = computeNextPaletteStatus(
              'visit',
              sanitizeSavedAnswer(existing.selectedAnswer, targetQ.type).length > 0,
              existing.status
            );
            return {
              ...flushed,
              currentQuestionIndex: res.switchedToIndex!,
              activeSubject: targetQ.subject,
              questionStates: {
                ...flushed.questionStates,
                [targetQ.id]: {
                  ...existing,
                  status: nextMeta.status,
                  markedForReview: nextMeta.markedForReview,
                  visitCount: existing.visitCount + 1,
                },
              },
              telemetrySession: telemetryRef.current,
              lastSavedAt: nowMs,
            };
          }, true);

          updateDraftAnswer(targetSaved);
          if (res.expiredSectionNames.length > 0) {
            showTransientNotice(
              `Section ${res.expiredSectionNames[0]} timer expired. Switched to the next available section.`
            );
          }
        }
      } else {
        const activeQ = paper.questions[sessionRef.current.currentQuestionIndex];
        const activeKey = resolveTimerKeyForQuestion(activeQ);
        setActiveSectionRemaining(
          activeKey ? (sectionRemainingRef.current[activeKey] ?? null) : null
        );
      }

      return false;
    },
    [
      applySessionUpdate,
      buildMergedSessionSnapshot,
      finalizeSubmit,
      getElapsedSec,
      hasSubjects,
      isUntimed,
      paper.questions,
      resolveTimerKeyForQuestion,
      showTransientNotice,
      updateDraftAnswer,
    ]
  );

  const syncTimersTick = useCallback(
    (countActiveTime = true) => {
      if (submittedRef.current) return;
      const now = Date.now();
      const deltaSec = Math.floor((now - lastTickMsRef.current) / 1000);
      if (deltaSec < 1) return;
      lastTickMsRef.current += deltaSec * 1000;

      const snap = sessionRef.current;
      if (snap.pausedAt) {
        return;
      }

      const q = paper.questions[snap.currentQuestionIndex];
      if (
        countActiveTime &&
        q &&
        isAppFocusedRef.current === true &&
        exitActiveSinceRef.current === null &&
        document.visibilityState === 'visible'
      ) {
        const prevActive = activeTimeMapRef.current[q.id] ?? 0;
        const nextActive = prevActive + deltaSec;
        activeTimeMapRef.current[q.id] = nextActive;

        if (snap.softPacingAlert && !snap.strictMode) {
          const warnSec = getSubjectTimeSinkThresholdSec(q.subject || '');
          const critSec = warnSec + 60;
          const prevLevel: 0 | 1 | 2 = prevActive >= critSec ? 2 : prevActive >= warnSec ? 1 : 0;
          const nextLevel: 0 | 1 | 2 = nextActive >= critSec ? 2 : nextActive >= warnSec ? 1 : 0;
          if (nextLevel !== prevLevel) {
            setPacingTick((t) => t + 1);
          }
        }
      }

      applySectionTimerSync(deltaSec, now);
    },
    [applySectionTimerSync, paper.questions]
  );

  const toggleExamPause = useCallback(() => {
    if (submittedRef.current) return;
    const now = Date.now();
    const snapBefore = sessionRef.current;

    if (!snapBefore.pausedAt) {
      if (snapBefore.strictMode && snapBefore.strictPauseUsed) {
        return;
      }
      if (!isUntimed) {
        const remainingNow = computeRemainingSeconds(
          snapBefore.startedAt,
          snapBefore.durationSeconds,
          now,
          snapBefore.totalPausedMs ?? 0,
          null
        );
        if (remainingNow <= 0) {
          return;
        }
      }

      const activeQ = paper.questions[snapBefore.currentQuestionIndex];
      if (
        activeQ &&
        isAppFocusedRef.current === true &&
        exitActiveSinceRef.current === null &&
        document.visibilityState === 'visible'
      ) {
        const pendingSec = Math.max(0, (now - lastTickMsRef.current) / 1000);
        if (pendingSec > 0) {
          activeTimeMapRef.current[activeQ.id] =
            (activeTimeMapRef.current[activeQ.id] ?? 0) + pendingSec;
        }
      }
    }

    lastTickMsRef.current = now;

    // Flush any active focus-exit event before clearing strict timers so pausing never erases an ongoing exit
    let pendingExitEvent: FocusExitEvent | null = null;
    if (!snapBefore.pausedAt && exitActiveSinceRef.current !== null) {
      const startedAt = exitActiveSinceRef.current;
      const durationSeconds = Number(((now - startedAt) / 1000).toFixed(1));
      if (shouldRecordFocusExit(durationSeconds, exitWasDocumentHiddenRef.current, false)) {
        pendingExitEvent = {
          exitedAt: startedAt,
          returnedAt: now,
          durationSeconds,
        };
      }
    }

    if (strictTimerRef.current !== null) {
      window.clearInterval(strictTimerRef.current);
      strictTimerRef.current = null;
    }
    exitActiveSinceRef.current = null;
    exitWasDocumentHiddenRef.current = false;
    setIsCurrentlyAway(false);

    if (!snapBefore.pausedAt) {
      dismissOverlaySilently('submit-exam-modal');
      dismissOverlaySilently('mobile-palette-drawer');
      dismissOverlaySilently('exam-shortcuts-modal');
      dismissOverlaySilently('scratchpad-overlay');
      setShowSubmitModal(false);
      setMobileDrawerOpen(false);
      setShortcutsOpen(false);
      setScratchpadOpen(false);
      if (calcOpenRef.current) {
        calcOpenRef.current = false;
        setCalcOpen(false);
        setCalcMinimized(false);
        recordCalculatorCloseTelemetry(telemetryRef.current, getElapsedSec(now));
      }
      setShowBackBlockedBanner(false);
    }

    applySessionUpdate((prev) => {
      if (prev.pausedAt) {
        const addedPause = Math.max(0, now - prev.pausedAt);
        const nextTotalPausedMs = (prev.totalPausedMs ?? 0) + addedPause;
        isAppFocusedRef.current =
          typeof document === 'undefined' ? true : document.visibilityState === 'visible';
        setStrictExitTimestamp(prev.sessionId, null);
        const merged = buildMergedSessionSnapshot(
          { ...prev, pausedAt: null, totalPausedMs: nextTotalPausedMs },
          now
        );
        return {
          ...merged,
          pausedAt: null,
          totalPausedMs: nextTotalPausedMs,
          strictExitStartedAt: null,
          remainingSeconds: isUntimed
            ? 0
            : computeRemainingSeconds(
                prev.startedAt,
                prev.durationSeconds,
                now,
                nextTotalPausedMs,
                null
              ),
          lastSavedAt: now,
        };
      }

      if (prev.strictMode && prev.strictPauseUsed) {
        return prev;
      }

      setStrictExitTimestamp(prev.sessionId, null);
      const merged = buildMergedSessionSnapshot(prev, now);
      const nextExitEvents = pendingExitEvent
        ? [...prev.focusExitEvents, pendingExitEvent]
        : prev.focusExitEvents;
      return {
        ...merged,
        pausedAt: now,
        pauseCount: (prev.pauseCount ?? 0) + 1,
        strictPauseUsed: prev.strictMode ? true : prev.strictPauseUsed,
        strictExitStartedAt: null,
        focusExitEvents: nextExitEvents,
        focusExitCount: Math.max(prev.focusExitCount, nextExitEvents.length),
        remainingSeconds: isUntimed
          ? 0
          : computeRemainingSeconds(
              prev.startedAt,
              prev.durationSeconds,
              now,
              prev.totalPausedMs ?? 0,
              null
            ),
        lastSavedAt: now,
      };
    }, true);
  }, [applySessionUpdate, buildMergedSessionSnapshot, getElapsedSec, isUntimed]);

  // Strict Mode 30s exit, telemetry reconciliation & wall-clock deadline check on mount
  useEffect(() => {
    const snap = sessionRef.current;
    const mountNow = Date.now();
    lastTickMsRef.current = mountNow;

    const activePauseMs =
      snap.pausedAt && mountNow > snap.pausedAt ? mountNow - snap.pausedAt : 0;
    const pausedMs = (snap.totalPausedMs ?? 0) + activePauseMs;
    const rawMountSec = computeElapsedSecFromStart(snap.startedAt, Math.max(snap.startedAt, mountNow - pausedMs));
    const clampedMountSec = isUntimed
      ? rawMountSec
      : Math.min(snap.durationSeconds, rawMountSec);
    const rawLastSavedSec = computeElapsedSecFromStart(
      snap.startedAt,
      Math.max(snap.startedAt, snap.lastSavedAt - (snap.totalPausedMs ?? 0))
    );
    const clampedLastSavedSec = isUntimed
      ? rawLastSavedSec
      : Math.min(snap.durationSeconds, rawLastSavedSec);

    const telemetryChanged = reconcileRecoveredTelemetryOnMount({
      tel: telemetryRef.current,
      questions: paper.questions,
      questionStates: snap.questionStates,
      nowSec: clampedMountSec,
      lastSavedSec: clampedLastSavedSec,
      isVisible: typeof document === 'undefined' ? true : document.visibilityState === 'visible',
    });

    if (snap.pausedAt) {
      // Clear any lingering exit timestamp without penalizing or draining timers while paused
      setStrictExitTimestamp(snap.sessionId, null);
      if (!submittedRef.current && telemetryChanged) {
        applySessionUpdate((prev) => buildMergedSessionSnapshot(prev, mountNow), true);
      }
      return;
    }

    const storedExit = getStrictExitTimestamp(snap.sessionId) ?? snap.strictExitStartedAt;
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

      applySessionUpdate(
        (prev) => ({
          ...prev,
          strictExitStartedAt: null,
          focusExitEvents: [...prev.focusExitEvents, exitEvent],
          focusExitCount: Math.max(prev.focusExitCount, prev.focusExitEvents.length + 1),
        }),
        true
      );

      if (snap.strictMode && elapsedSeconds > 0) {
        showStrictWarning(elapsedSeconds);
      }
    }

    syncWallClockDeadline();
    if (!submittedRef.current && !isUntimed && Object.keys(sectionRemainingRef.current).length > 0) {
      const elapsedSinceSave = Math.max(0, Math.floor((mountNow - snap.lastSavedAt) / 1000));
      applySectionTimerSync(elapsedSinceSave, mountNow);
    }
    if (!submittedRef.current && telemetryChanged) {
      applySessionUpdate((prev) => buildMergedSessionSnapshot(prev, mountNow), true);
    }
  }, [
    applySectionTimerSync,
    applySessionUpdate,
    buildMergedSessionSnapshot,
    finalizeSubmit,
    isUntimed,
    paper.questions,
    showStrictWarning,
    syncWallClockDeadline,
  ]);

  // Navigate to a question index while marking visited, recording telemetry, and flushing active time
  const navigateToQuestion = useCallback(
    (
      targetIdx: number,
      entryMethod: EntryMethod = 'PALETTE_CLICK',
      exitAction: ExitAction = 'PALETTE_JUMP'
    ) => {
      const safeIdx = Math.max(0, Math.min(paper.questions.length - 1, targetIdx));
      const targetQ = paper.questions[safeIdx];
      if (!targetQ) return;

      const currentIdx = sessionRef.current.currentQuestionIndex;
      const prevQ = paper.questions[currentIdx];
      if (prevQ && prevQ.id === targetQ.id) return;

      if (isQuestionLocked(targetQ)) {
        showTransientNotice(`Section ${targetQ.section} timer has expired and is locked.`);
        return;
      }

      const now = Date.now();
      const atSec = getElapsedSec(now);

      if (prevQ) {
        const prevSaved = sanitizeSavedAnswer(
          sessionRef.current.questionStates[prevQ.id]?.selectedAnswer,
          prevQ.type
        );
        recordAnswerChange(telemetryRef.current, {
          questionId: prevQ.id,
          nextValue: prevSaved || null,
          atSec,
          questionActiveSec: activeTimeMapRef.current[prevQ.id] ?? 0,
        });
        closeOpenVisit(telemetryRef.current, exitAction, prevSaved || null, atSec);
      }

      switchSubjectBlock(telemetryRef.current, targetQ.subject, atSec);
      const targetSavedAtEntry = sanitizeSavedAnswer(
        sessionRef.current.questionStates[targetQ.id]?.selectedAnswer,
        targetQ.type
      );
      startVisit(
        telemetryRef.current,
        targetQ.id,
        entryMethod,
        targetSavedAtEntry || null,
        atSec
      );

      applySessionUpdate((prev) => {
        const flushed = buildMergedSessionSnapshot(prev, now);
        const existing = flushed.questionStates[targetQ.id] ?? {
          selectedAnswer: '',
          status: 'not_visited' as const,
          activeTimeSeconds: activeTimeMapRef.current[targetQ.id] ?? 0,
          visitCount: 0,
          markedForReview: false,
        };
        const nextMeta = computeNextPaletteStatus(
          'visit',
          sanitizeSavedAnswer(existing.selectedAnswer, targetQ.type).length > 0,
          existing.status
        );

        return {
          ...flushed,
          currentQuestionIndex: safeIdx,
          activeSubject: targetQ.subject,
          questionStates: {
            ...flushed.questionStates,
            [targetQ.id]: {
              ...existing,
              status: nextMeta.status,
              markedForReview: nextMeta.markedForReview,
              visitCount: existing.visitCount + 1,
            },
          },
          telemetrySession: telemetryRef.current,
          lastSavedAt: now,
        };
      }, true);

      const savedTarget = sanitizeSavedAnswer(
        sessionRef.current.questionStates[targetQ.id]?.selectedAnswer,
        targetQ.type
      );
      updateDraftAnswer(savedTarget);
    },
    [
      applySessionUpdate,
      buildMergedSessionSnapshot,
      getElapsedSec,
      isQuestionLocked,
      paper.questions,
      showTransientNotice,
      updateDraftAnswer,
    ]
  );

  const handlePaletteSelect = useCallback(
    (index: number) => {
      navigateToQuestion(index, 'PALETTE_CLICK', 'PALETTE_JUMP');
      setMobileDrawerOpen(false);
    },
    [navigateToQuestion]
  );

  // Ref-based per-question active time + sectional countdown + silent 10s IndexedDB flush
  useEffect(() => {
    let tickCount = 0;
    const interval = window.setInterval(() => {
      if (submittedRef.current) return;
      tickCount += 1;
      syncTimersTick(true);

      if (!submittedRef.current && !sessionRef.current.pausedAt && tickCount % 10 === 0) {
        void persistInProgressSafely(buildMergedSessionSnapshot(sessionRef.current, Date.now()));
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [buildMergedSessionSnapshot, persistInProgressSafely, syncTimersTick]);

  // Strict Mode & Standard Mode Focus Exit Monitor
  useEffect(() => {
    const startExit = (triggeredByHidden = false, skipSave = false) => {
      isAppFocusedRef.current = false;
      if (triggeredByHidden) {
        exitWasDocumentHiddenRef.current = true;
      }
      if (
        submittedRef.current ||
        exitActiveSinceRef.current !== null ||
        sessionRef.current.pausedAt
      ) {
        return;
      }
      const now = Date.now();
      exitActiveSinceRef.current = now;
      exitWasDocumentHiddenRef.current =
        triggeredByHidden || document.visibilityState === 'hidden';

      const snap = sessionRef.current;
      if (snap.strictMode) {
        setIsCurrentlyAway(true);
      }
      setStrictExitTimestamp(snap.sessionId, now);

      applySessionUpdate(
        (prev) => ({
          ...prev,
          strictExitStartedAt: now,
          lastSavedAt: now,
        }),
        !skipSave
      );

      if (snap.strictMode) {
        if (strictTimerRef.current !== null) {
          window.clearInterval(strictTimerRef.current);
        }
        strictTimerRef.current = window.setInterval(() => {
          if (
            submittedRef.current ||
            exitActiveSinceRef.current === null ||
            sessionRef.current.pausedAt
          ) {
            return;
          }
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
            setIsCurrentlyAway(false);
            finalizeSubmit(true, 'strict_mode_exit_timeout_30s', [ev]);
          }
        }, 1000);
      }
    };

    const endExit = () => {
      isAppFocusedRef.current = document.visibilityState === 'visible';
      setIsCurrentlyAway(false);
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
        applySessionUpdate(
          (prev) => ({
            ...prev,
            strictExitStartedAt: null,
            lastSavedAt: now,
          }),
          true
        );
        return;
      }

      applySessionUpdate(
        (prev) => ({
          ...prev,
          strictExitStartedAt: null,
          focusExitCount: prev.focusExitCount + 1,
          focusExitEvents: [...prev.focusExitEvents, exitEvent],
          lastSavedAt: now,
        }),
        true
      );

      if (snap.strictMode) {
        showStrictWarning(durationSeconds);
      }
    };

    const handleVisibilityChange = () => {
      const atSec = getElapsedSec(Date.now());
      if (document.visibilityState === 'hidden') {
        if (sessionRef.current.pausedAt) return;
        isAppFocusedRef.current = false;
        recordTabHiddenTelemetry(telemetryRef.current, atSec);
        startExit(true);
      } else if (document.visibilityState === 'visible') {
        isAppFocusedRef.current = true;
        if (!sessionRef.current.pausedAt) {
          recordTabVisibleTelemetry(telemetryRef.current, atSec);
          endExit();
          syncWallClockDeadline();
          syncTimersTick(false);
        }
      }
    };
    const handleBlur = () => {
      if (sessionRef.current.pausedAt) return;
      isAppFocusedRef.current = false;
      startExit(false);
    };
    const handleFocus = () => {
      isAppFocusedRef.current = true;
      if (!sessionRef.current.pausedAt) {
        endExit();
        syncWallClockDeadline();
        syncTimersTick(false);
      }
    };
    const handlePageHide = () => {
      if (!sessionRef.current.pausedAt) {
        isAppFocusedRef.current = false;
        recordTabHiddenTelemetry(telemetryRef.current, getElapsedSec(Date.now()));
        startExit(true, true);
      }
      void persistInProgressSafely(buildMergedSessionSnapshot(sessionRef.current, Date.now()));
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
  }, [
    applySessionUpdate,
    buildMergedSessionSnapshot,
    finalizeSubmit,
    getElapsedSec,
    persistInProgressSafely,
    showStrictWarning,
    syncTimersTick,
    syncWallClockDeadline,
  ]);

  // Strict Mode Offline-Only Guard
  useEffect(() => {
    if (!session.strictMode) return;
    let cancelled = false;
    let checkingOnline = false;
    let recheckPending = false;

    const stopOnlinePoll = () => {
      if (strictOnlineTimerRef.current !== null) {
        window.clearInterval(strictOnlineTimerRef.current);
        strictOnlineTimerRef.current = null;
      }
    };

    const runConnectivityCheck = async () => {
      if (cancelled || submittedRef.current) {
        stopOnlinePoll();
        return;
      }
      if (checkingOnline) {
        recheckPending = true;
        return;
      }
      checkingOnline = true;
      try {
        const hasInternet = await verifyActiveInternetConnectivity(3500);
        if (hasInternet && !cancelled && !submittedRef.current) {
          stopOnlinePoll();
          finalizeSubmit(true, 'strict_mode_internet_detected');
          return;
        }
      } finally {
        checkingOnline = false;
      }
      if (recheckPending && !cancelled && !submittedRef.current) {
        recheckPending = false;
        void runConnectivityCheck();
      }
    };

    const handleOnlineRestored = () => void runConnectivityCheck();
    const handleFocusReturn = () => void runConnectivityCheck();
    const handleVisibilityReturn = () => {
      if (document.visibilityState === 'visible') {
        void runConnectivityCheck();
      }
    };

    void runConnectivityCheck();

    stopOnlinePoll();
    strictOnlineTimerRef.current = window.setInterval(() => {
      if (cancelled || submittedRef.current) {
        stopOnlinePoll();
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        void runConnectivityCheck();
      }
    }, 5000);

    window.addEventListener('online', handleOnlineRestored);
    window.addEventListener('focus', handleFocusReturn);
    document.addEventListener('visibilitychange', handleVisibilityReturn);

    return () => {
      cancelled = true;
      stopOnlinePoll();
      window.removeEventListener('online', handleOnlineRestored);
      window.removeEventListener('focus', handleFocusReturn);
      document.removeEventListener('visibilitychange', handleVisibilityReturn);
    };
  }, [finalizeSubmit, session.sessionId, session.strictMode]);

  const findNextUnlockedIndex = useCallback(
    (fromIndex: number, direction: 1 | -1): number | null => {
      for (
        let i = fromIndex + direction;
        i >= 0 && i < paper.questions.length;
        i += direction
      ) {
        if (!isQuestionLocked(paper.questions[i])) {
          return i;
        }
      }
      return null;
    },
    [isQuestionLocked, paper.questions]
  );

  const commitQuestionAction = useCallback(
    (action: 'save' | 'save_and_mark' | 'mark_for_review' | 'clear', advance: boolean) => {
      const q = paper.questions[sessionRef.current.currentQuestionIndex];
      if (!q) return;

      if (isQuestionLocked(q)) {
        showTransientNotice(`Section ${q.section} is locked because its section timer expired.`);
        return;
      }

      const currentDraft = draftAnswerRef.current;

      // Enforce section maxAttempt cap when saving a new response
      if (action === 'save' || action === 'save_and_mark') {
        const cleanDraft = sanitizeSavedAnswer(currentDraft, q.type);
        const secRule = getSectionRule(paper.sections, q.subject, q.section);
        if (cleanDraft.length > 0 && secRule?.maxAttempt) {
          const prevStatus = sessionRef.current.questionStates[q.id]?.status;
          const alreadyAnswered =
            prevStatus === 'answered' || prevStatus === 'answered_and_marked';
          if (!alreadyAnswered) {
            const answeredInSec = paper.questions.filter((cand) => {
              if (cand.subject !== q.subject || cand.section !== q.section) return false;
              const st = sessionRef.current.questionStates[cand.id]?.status;
              return st === 'answered' || st === 'answered_and_marked';
            }).length;

            if (answeredInSec >= secRule.maxAttempt) {
              showTransientNotice(
                `Section ${q.section} limit reached (${answeredInSec}/${secRule.maxAttempt}). Clear an existing answer in this section before saving this question.`
              );
              return;
            }
          }
        }
      }

      if (action === 'clear') {
        updateDraftAnswer('');
      }

      const now = Date.now();
      const atSec = getElapsedSec(now);
      const currentIdx = sessionRef.current.currentQuestionIndex;
      const nextCandidate = advance ? findNextUnlockedIndex(currentIdx, 1) : null;
      const nextIdx = nextCandidate !== null ? nextCandidate : currentIdx;
      const nextQ = paper.questions[nextIdx];
      const committedPreview = resolveQuestionCommit(
        action,
        sessionRef.current.questionStates[q.id],
        currentDraft,
        q.type
      );

      recordAnswerChange(telemetryRef.current, {
        questionId: q.id,
        nextValue: committedPreview.selectedAnswer || null,
        atSec,
        questionActiveSec: activeTimeMapRef.current[q.id] ?? 0,
      });
      recordReviewStateTransition(
        telemetryRef.current,
        q.id,
        committedPreview.markedForReview,
        atSec
      );

      if (nextIdx !== currentIdx && nextQ) {
        const exitAction: ExitAction =
          action === 'mark_for_review'
            ? 'MARK_FOR_REVIEW_AND_NEXT'
            : 'SAVE_AND_NEXT';
        closeOpenVisit(
          telemetryRef.current,
          exitAction,
          committedPreview.selectedAnswer || null,
          atSec
        );
        switchSubjectBlock(telemetryRef.current, nextQ.subject, atSec);
        const nextSaved = sanitizeSavedAnswer(
          sessionRef.current.questionStates[nextQ.id]?.selectedAnswer,
          nextQ.type
        );
        startVisit(telemetryRef.current, nextQ.id, 'NEXT_BUTTON', nextSaved || null, atSec);
      }

      applySessionUpdate((prev) => {
        const flushed = buildMergedSessionSnapshot(prev, now);
        const prevState = flushed.questionStates[q.id];
        const committed = resolveQuestionCommit(action, prevState, currentDraft, q.type);

        const nextStates = {
          ...flushed.questionStates,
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
            sanitizeSavedAnswer(targetPrev.selectedAnswer, nextQ.type).length > 0,
            targetPrev.status
          );
          nextStates[nextQ.id] = {
            ...targetPrev,
            status: visitMeta.status,
            markedForReview: visitMeta.markedForReview,
            visitCount: targetPrev.visitCount + 1,
          };
        }

        return {
          ...flushed,
          currentQuestionIndex: nextIdx,
          activeSubject: nextQ ? nextQ.subject : flushed.activeSubject,
          questionStates: nextStates,
          telemetrySession: telemetryRef.current,
          lastSavedAt: now,
        };
      }, true);

      if (nextIdx !== currentIdx && nextQ) {
        const savedNext = sanitizeSavedAnswer(
          sessionRef.current.questionStates[nextQ.id]?.selectedAnswer,
          nextQ.type
        );
        updateDraftAnswer(savedNext);
      } else {
        updateDraftAnswer(committedPreview.selectedAnswer);
      }
    },
    [
      applySessionUpdate,
      buildMergedSessionSnapshot,
      findNextUnlockedIndex,
      getElapsedSec,
      isQuestionLocked,
      paper.questions,
      paper.sections,
      showTransientNotice,
      updateDraftAnswer,
    ]
  );

  const switchSubject = (subject: SubjectName) => {
    const firstUnlockedIdx = paper.questions.findIndex(
      (q) => q.subject === subject && !isQuestionLocked(q)
    );
    const firstIdx =
      firstUnlockedIdx >= 0
        ? firstUnlockedIdx
        : paper.questions.findIndex((q) => q.subject === subject);
    if (firstIdx >= 0) {
      navigateToQuestion(firstIdx, 'SUBJECT_TAB', 'SUBJECT_SWITCH');
    }
  };

  const selectMcqOption = (optId: string) => {
    updateDraftAnswer(optId);
    recordAnswerChange(telemetryRef.current, {
      questionId: currentQuestion.id,
      nextValue: optId || null,
      atSec: getElapsedSec(),
      questionActiveSec: activeTimeMapRef.current[currentQuestion.id] ?? 0,
    });
  };

  const toggleMsqOption = (optionId: string) => {
    const currentSelected = new Set(
      draftAnswerRef.current
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
    if (currentSelected.has(optionId)) {
      currentSelected.delete(optionId);
    } else {
      currentSelected.add(optionId);
    }
    const ordered = currentQuestion.options
      .map((o) => o.id)
      .filter((id) => currentSelected.has(id));
    const nextValue = ordered.join(',');
    updateDraftAnswer(nextValue);
    recordAnswerChange(telemetryRef.current, {
      questionId: currentQuestion.id,
      nextValue: nextValue || null,
      atSec: getElapsedSec(),
      questionActiveSec: activeTimeMapRef.current[currentQuestion.id] ?? 0,
    });
  };

  const toggleCalculatorOverlay = useCallback(() => {
    const atSec = getElapsedSec();
    const nextOpen = !calcOpenRef.current;
    calcOpenRef.current = nextOpen;
    setCalcOpen(nextOpen);
    setCalcMinimized(false);
    if (nextOpen) {
      recordCalculatorOpenTelemetry(
        telemetryRef.current,
        paper.questions[sessionRef.current.currentQuestionIndex]?.id ?? null,
        atSec
      );
    } else {
      recordCalculatorCloseTelemetry(telemetryRef.current, atSec);
    }
    persistNow(buildMergedSessionSnapshot(sessionRef.current));
  }, [buildMergedSessionSnapshot, getElapsedSec, paper.questions, persistNow]);

  useEffect(() => {
    if (!shortcutsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShortcutsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const unregister = registerOverlayBackHandler('exam-shortcuts-modal', () => {
      setShortcutsOpen(false);
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unregister();
    };
  }, [shortcutsOpen]);

  useEffect(() => {
    if (!scratchpadOpen) return;
    return registerOverlayBackHandler('scratchpad-overlay', () => {
      setScratchpadOpen(false);
    });
  }, [scratchpadOpen]);

  const shortcutCtxRef = useRef({
    currentQuestion,
    modalOpen: false,
    calculatorEnabled: false,
    selectMcqOption,
    toggleMsqOption,
    commitQuestionAction,
    navigateToPrev: () => {},
    toggleCalculatorOverlay,
  });
  shortcutCtxRef.current = {
    currentQuestion,
    modalOpen:
      showSubmitModal ||
      mobileDrawerOpen ||
      shortcutsOpen ||
      calcOpen && !calcMinimized ||
      scratchpadOpen ||
      isPaused,
    calculatorEnabled: Boolean(session.allowCalculator ?? paper.allowCalculator),
    selectMcqOption,
    toggleMsqOption,
    commitQuestionAction,
    navigateToPrev: () => {
      const prevIdx = findNextUnlockedIndex(sessionRef.current.currentQuestionIndex, -1);
      if (prevIdx !== null) {
        navigateToQuestion(prevIdx, 'PREV_BUTTON', 'PREVIOUS');
      }
    },
    toggleCalculatorOverlay,
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!loadKeyboardShortcutsEnabled()) return;
      const ctx = shortcutCtxRef.current;
      const target = e.target as HTMLElement | null;
      const resolved = resolveExamShortcut({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        targetTag: target?.tagName,
        isContentEditable: Boolean(target?.isContentEditable),
        modalOpen: ctx.modalOpen,
        questionType: ctx.currentQuestion?.type,
        optionCount: ctx.currentQuestion?.options.length ?? 0,
        calculatorEnabled: ctx.calculatorEnabled,
      });
      if (!resolved) return;

      e.preventDefault();
      switch (resolved.action) {
        case 'TOGGLE_HELP':
          setShortcutsOpen((v) => !v);
          break;
        case 'SELECT_OPTION_INDEX': {
          const opt = ctx.currentQuestion?.options[resolved.index];
          if (!opt) break;
          const optId = opt.id || opt.key;
          if (ctx.currentQuestion.type === 'MCQ') {
            ctx.selectMcqOption(optId);
          } else if (ctx.currentQuestion.type === 'MSQ') {
            ctx.toggleMsqOption(optId);
          }
          break;
        }
        case 'SAVE_AND_NEXT':
          ctx.commitQuestionAction('save', true);
          break;
        case 'PREVIOUS':
          ctx.navigateToPrev();
          break;
        case 'MARK_AND_NEXT':
          ctx.commitQuestionAction('mark_for_review', true);
          break;
        case 'CLEAR':
          ctx.commitQuestionAction('clear', false);
          break;
        case 'TOGGLE_CALCULATOR':
          ctx.toggleCalculatorOverlay();
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const subjectProgress = useMemo(() => {
    return paperSubjects.map((subj) => {
      const qs = paper.questions.filter((q) => q.subject === subj);
      const answeredCount = qs.filter((q) => {
        const st = session.questionStates[q.id]?.status;
        return st === 'answered' || st === 'answered_and_marked';
      }).length;
      return { subject: subj, answeredCount, total: qs.length };
    });
  }, [paper.questions, paperSubjects, session.questionStates]);

  const paletteSections = useMemo(() => {
    const filtered = paper.questions
      .map((q, index) => ({ q, index }))
      .filter((item) => (!hasSubjects ? true : item.q.subject === session.activeSubject));

    const groups = new Map<
      string,
      {
        sectionName: string;
        items: Array<{ q: Question; index: number }>;
        maxAttempt?: number;
        answeredCount: number;
        isLocked: boolean;
      }
    >();

    for (const item of filtered) {
      const secName = item.q.section || 'A';
      let entry = groups.get(secName);
      if (!entry) {
        const rule = getSectionRule(paper.sections, item.q.subject, secName);
        const timerKey = resolveTimerKeyForQuestion(item.q);
        entry = {
          sectionName: secName,
          items: [],
          maxAttempt: rule?.maxAttempt,
          answeredCount: 0,
          isLocked: timerKey ? Boolean(lockedSectionsState[timerKey]) : false,
        };
        groups.set(secName, entry);
      }
      entry.items.push(item);
      const st = session.questionStates[item.q.id]?.status;
      if (st === 'answered' || st === 'answered_and_marked') {
        entry.answeredCount += 1;
      }
    }

    return Array.from(groups.values());
  }, [
    hasSubjects,
    lockedSectionsState,
    paper.questions,
    paper.sections,
    resolveTimerKeyForQuestion,
    session.activeSubject,
    session.questionStates,
  ]);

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

  const markingRule = resolveQuestionMarkingScheme(currentQuestion, paper);
  const currentSectionRule = getSectionRule(
    paper.sections,
    currentQuestion.subject,
    currentQuestion.section
  );
  const currentSectionAnswered = useMemo(
    () =>
      paper.questions.filter((q) => {
        if (q.subject !== currentQuestion.subject || q.section !== currentQuestion.section) {
          return false;
        }
        const st = session.questionStates[q.id]?.status;
        return st === 'answered' || st === 'answered_and_marked';
      }).length,
    [currentQuestion.section, currentQuestion.subject, paper.questions, session.questionStates]
  );

  const activePassage = useMemo(() => {
    if (currentQuestion.passageHtml) {
      return { title: undefined, html: currentQuestion.passageHtml };
    }
    if (currentQuestion.passageId && paper.passages?.[currentQuestion.passageId]) {
      return paper.passages[currentQuestion.passageId];
    }
    return null;
  }, [currentQuestion.passageHtml, currentQuestion.passageId, paper.passages]);

  const prevUnlockedIdx = findNextUnlockedIndex(session.currentQuestionIndex, -1);
  const nextUnlockedIdx = findNextUnlockedIndex(session.currentQuestionIndex, 1);

  const selectedMsqSet = useMemo(() => {
    if (currentQuestion.type !== 'MSQ') return new Set<string>();
    return new Set(
      draftAnswer
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
  }, [currentQuestion.type, draftAnswer]);

  const questionTypeLabel =
    currentQuestion.type === 'MCQ'
      ? 'Single Choice'
      : currentQuestion.type === 'MSQ'
        ? 'Multiple Choice (MSQ)'
        : currentQuestion.type === 'TEXT'
          ? 'Short Answer'
          : 'Numerical Value';

  const renderPaletteBody = () => (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto">
        <div className="palette-legend-grid grid grid-cols-2 gap-1.5 border-b border-slate-200 bg-slate-50 p-2.5 text-xs sm:gap-1.5 lg:p-3">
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

        <div className="space-y-3 p-2.5 lg:space-y-3.5 lg:p-3.5">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 lg:text-[13px]">
            {hasSubjects ? `${session.activeSubject} Palette` : 'Question Palette'}
          </h3>

          {paletteSections.map((group) => (
            <div key={group.sectionName} className="space-y-1.5 lg:space-y-2">
              {(paletteSections.length > 1 || group.maxAttempt || group.isLocked) && (
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600">
                  <span>{formatSectionLabel(group.sectionName)}</span>
                  <div className="flex items-center gap-1.5 font-mono tabular-nums">
                    {group.maxAttempt && (
                      <span
                        className={
                          group.answeredCount >= group.maxAttempt
                            ? 'text-[#16A34A]'
                            : 'text-slate-600'
                        }
                      >
                        {group.answeredCount}/{group.maxAttempt}
                      </span>
                    )}
                    {group.isLocked && (
                      <span className="inline-flex items-center gap-0.5 text-[#DC2626]">
                        <Lock className="h-3 w-3" />
                        Locked
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="palette-tile-grid grid grid-cols-5 gap-2">
                {group.items.map(({ q, index }) => {
                  const st = session.questionStates[q.id]?.status ?? 'not_visited';
                  return (
                    <PaletteSymbol
                      key={q.id}
                      status={st}
                      label={q.qNo}
                      isCurrent={index === session.currentQuestionIndex}
                      ariaLabel={`Jump to Question ${q.qNo}, ${q.subject}, status ${st.replace(/_/g, ' ')}`}
                      selectIndex={index}
                      onSelectIndex={handlePaletteSelect}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="shrink-0 space-y-1.5 border-t border-slate-200 bg-slate-50 p-2.5 lg:space-y-2 lg:p-3">
        <button
          type="button"
          disabled={session.strictMode && strictPauseUsed && !isPaused}
          onClick={() => {
            if (mobileDrawerOpen) {
              dismissOverlaySilently('mobile-palette-drawer');
              setMobileDrawerOpen(false);
            }
            toggleExamPause();
          }}
          className={`inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors md:min-h-[36px] md:text-[13px] lg:py-2 ${
            session.strictMode && strictPauseUsed && !isPaused
              ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
              : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
          }`}
        >
          {session.strictMode && strictPauseUsed && !isPaused ? (
            <>
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Pause Used (Strict)
            </>
          ) : (
            <>
              <Pause className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {session.strictMode
                ? isUntimed
                  ? 'Pause Practice (1 left)'
                  : 'Pause Test (1 left)'
                : isUntimed
                  ? 'Pause Practice'
                  : 'Pause Test'}
            </>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            if (mobileDrawerOpen) {
              dismissOverlaySilently('mobile-palette-drawer');
              setMobileDrawerOpen(false);
            }
            openSubmitModal();
          }}
          className="min-h-[40px] w-full rounded-lg bg-[#1E3A8A] py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#172D6E] md:min-h-[36px] md:text-[13px] lg:py-2"
        >
          Submit Test
        </button>
      </div>
    </div>
  );

  const renderQuestionCard = () => (
    <div className="flex min-w-0 flex-1 flex-col">
      {/* Question Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-t-xl border border-b-0 border-slate-200 bg-slate-50 px-3 py-1.5 sm:gap-2 sm:px-3.5 sm:py-2 lg:px-4">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <span className="font-mono text-sm font-bold text-slate-900 tabular-nums sm:text-[15px]">
            Q.{currentQuestion.qNo}
          </span>
          <span className="rounded bg-[#1E3A8A]/10 px-2 py-0.5 text-xs font-semibold text-[#1E3A8A]">
            {formatSectionLabel(currentQuestion.section, true)}
          </span>
          <span className="text-xs text-slate-500">{questionTypeLabel}</span>
          {currentSectionRule?.maxAttempt && (
            <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
              · Attempted {currentSectionAnswered}/{currentSectionRule.maxAttempt}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-xs sm:gap-2">
          {currentQuestion.chapter && (
            <span className="hidden text-slate-500 md:inline">
              {currentQuestion.chapter}
            </span>
          )}
          <div
            className="inline-flex items-center rounded-md border border-slate-200 bg-white"
            role="group"
            aria-label="Question text size"
          >
            <button
              type="button"
              onClick={() => handleStepFont(-1)}
              disabled={fontScale === 'sm'}
              aria-label="Decrease text size"
              title="Smaller text"
              className="px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-35 rounded-l-md"
            >
              A−
            </button>
            <button
              type="button"
              onClick={() => {
                setFontScale('md');
                saveExamFontScale('md');
              }}
              aria-label={`Text size ${fontMeta.label}. Click to reset to 100%`}
              title="Reset text size to 100%"
              aria-live="polite"
              className="border-x border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 tabular-nums transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              {fontMeta.label}
            </button>
            <button
              type="button"
              onClick={() => handleStepFont(1)}
              disabled={fontScale === 'xl'}
              aria-label="Increase text size"
              title="Larger text"
              className="px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-35 rounded-r-md"
            >
              A+
            </button>
          </div>
          {softPacingEnabled && pacingLevel > 0 && (() => {
            const warnSec = getSubjectTimeSinkThresholdSec(currentQuestion?.subject || '');
            const critSec = warnSec + 60;
            const fmtMinSec = (s: number) => {
              const m = Math.floor(s / 60);
              const r = s % 60;
              return r > 0 ? `${m}m ${r}s` : `${m}m`;
            };
            const activeLabel = pacingLevel === 2 ? fmtMinSec(critSec) : fmtMinSec(warnSec);
            return (
              <span
                role="status"
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                  pacingLevel === 2
                    ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                    : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                }`}
                title={
                  pacingLevel === 2
                    ? `Over ${activeLabel} on this ${currentQuestion?.subject || ''} question — consider marking for review and moving on.`
                    : `Over ${activeLabel} on this ${currentQuestion?.subject || ''} question — keep an eye on your pace.`
                }
              >
                <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                {pacingLevel === 2 ? `${activeLabel}+ · Move on?` : `${activeLabel}+`}
              </span>
            );
          })()}
          <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono font-semibold text-[#16A34A] tabular-nums">
            +{markingRule.correct} / {markingRule.wrong}
            {markingRule.partial ? ' · Partial' : ''}
          </span>
          {onSaveMistakeMeta && (() => {
            const metaId = buildMistakeMetaId(paper.testId, currentQuestion.id);
            const existing = mistakeMetaMap.get(metaId);
            const currentStar = resolveStarRating(existing);
            const isBookmarked = currentStar > 0;
            const nextStar = isBookmarked ? 0 : 3;
            return (
              <button
                type="button"
                aria-pressed={isBookmarked}
                title="Bookmark for Revision (saved to Mistakes → Starred)"
                onClick={() => {
                  void onSaveMistakeMeta({
                    metaId,
                    testId: paper.testId,
                    questionId: currentQuestion.id,
                    bookmarked: !isBookmarked,
                    starRating: nextStar,
                    ...(typeof existing?.syllabusPending === 'boolean'
                      ? { syllabusPending: existing.syllabusPending }
                      : {}),
                    mastered: existing?.mastered ?? false,
                    note: existing?.note ?? '',
                    ...(existing?.reasonTag ? { reasonTag: existing.reasonTag } : {}),
                    ...(existing?.remark !== undefined ? { remark: existing.remark } : {}),
                    ...(existing?.srs ? { srs: existing.srs } : {}),
                    updatedAt: Date.now(),
                  });
                }}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  isBookmarked
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Bookmark
                  className={`h-3 w-3 ${isBookmarked ? 'fill-amber-400 text-amber-600' : ''}`}
                  aria-hidden="true"
                />
                <span className="hidden lg:inline">
                  {isBookmarked ? 'Starred' : 'Bookmark for Revision'}
                </span>
                <span className="lg:hidden">{isBookmarked ? 'Starred' : 'Star'}</span>
              </button>
            );
          })()}
        </div>
      </div>

      {/* Question Card Body */}
      <div className="min-w-0 flex-1 rounded-b-xl border border-slate-200 bg-white p-3.5 sm:p-4 lg:p-5">
        <MathContent
          html={currentQuestion.questionHtml}
          className={`min-w-0 ${fontMeta.stemClass}`}
        />

        {currentQuestion.type === 'MCQ' && (
          <div
            className="mt-3 space-y-2 sm:mt-4 min-w-0"
            role="radiogroup"
            aria-label={`Options for Question ${currentQuestion.qNo}`}
          >
            {currentQuestion.options.map((opt) => {
              const optId = opt.id || opt.key;
              const selected = draftAnswer === optId;
              return (
                <button
                  key={optId}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => selectMcqOption(optId)}
                  className={`flex min-h-[44px] w-full min-w-0 items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors sm:gap-3 sm:px-3.5 sm:py-2.5 ${
                    selected
                      ? 'border-[#1E3A8A] bg-blue-50/80 ring-1 ring-[#1E3A8A]'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-6 min-w-6 px-1 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold sm:text-xs ${
                      selected
                        ? 'bg-[#1E3A8A] text-white'
                        : 'border border-slate-300 bg-slate-100 text-slate-700'
                    }`}
                  >
                    {optId}
                  </span>
                  <MathContent html={opt.html} className={`min-w-0 flex-1 ${fontMeta.optionClass}`} />
                </button>
              );
            })}
          </div>
        )}

        {currentQuestion.type === 'MSQ' && (
          <div
            className="mt-3 space-y-2 sm:mt-4 min-w-0"
            role="group"
            aria-label={`Multi-select options for Question ${currentQuestion.qNo}`}
          >
            <p className="text-xs font-medium text-slate-500">
              Select all applicable options.
            </p>
            {currentQuestion.options.map((opt) => {
              const optId = opt.id || opt.key;
              const selected = selectedMsqSet.has(optId);
              return (
                <button
                  key={optId}
                  type="button"
                  role="checkbox"
                  aria-checked={selected}
                  onClick={() => toggleMsqOption(optId)}
                  className={`flex min-h-[44px] w-full min-w-0 items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors sm:gap-3 sm:px-3.5 sm:py-2.5 ${
                    selected
                      ? 'border-[#1E3A8A] bg-blue-50/80 ring-1 ring-[#1E3A8A]'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-6 min-w-6 px-1 shrink-0 items-center justify-center gap-0.5 rounded-md font-mono text-[11px] font-bold sm:text-xs ${
                      selected
                        ? 'bg-[#1E3A8A] text-white'
                        : 'border border-slate-300 bg-slate-100 text-slate-700'
                    }`}
                  >
                    {selected && <Check className="h-3 w-3 shrink-0" />}
                    <span>{optId}</span>
                  </span>
                  <MathContent html={opt.html} className={`min-w-0 flex-1 ${fontMeta.optionClass}`} />
                </button>
              );
            })}
          </div>
        )}

        {currentQuestion.type === 'NUMERICAL' && (
          <NumericKeypad value={draftAnswer} onChange={updateDraftAnswer} />
        )}

        {currentQuestion.type === 'TEXT' && (
          <div className="mt-6 max-w-md space-y-2">
            <label
              htmlFor="text-answer-input"
              className="block text-xs font-semibold text-slate-600"
            >
              Short Answer
            </label>
            <input
              id="text-answer-input"
              type="text"
              value={draftAnswer}
              onChange={(e) => updateDraftAnswer(e.target.value)}
              placeholder="Type your answer..."
              className="w-full rounded-lg border-2 border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none"
            />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="exam-workspace flex h-screen supports-[height:100dvh]:h-dvh flex-col overflow-hidden overscroll-y-none bg-[#F4F6F8]">
      {/* Top CBT Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[var(--bg-obsidian)] pt-[var(--safe-top)] text-white">
        <div className="exam-header-inner flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1.5 py-1.5 pl-[max(0.625rem,var(--safe-left))] pr-[max(0.625rem,var(--safe-right))] md:flex-nowrap md:gap-x-2 md:pl-[max(0.875rem,var(--safe-left))] md:pr-[max(0.875rem,var(--safe-right))] lg:pl-[max(1.25rem,var(--safe-left))] lg:pr-[max(1.25rem,var(--safe-right))]">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 lg:gap-2">
            <img
              src="/icon.svg"
              alt="CBT Engine logo"
              className="hidden h-6 w-6 rounded-md object-cover shrink-0 ring-1 ring-white/20 md:block lg:h-7 lg:w-7"
            />
            <h1 className="sr-only sm:not-sr-only sm:min-w-0 sm:truncate sm:text-sm sm:font-bold lg:text-[15px]">
              {paper.title}
            </h1>
            {session.strictMode && (
              <span className="inline-flex items-center gap-1 rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold text-white whitespace-nowrap shrink-0 lg:px-2 lg:text-[11px]">
                <ShieldAlert className="h-3 w-3 lg:h-3.5 lg:w-3.5" />
                <span className="lg:hidden">Strict</span>
                <span className="hidden lg:inline">Strict Mode</span>
              </span>
            )}
            <span className="hidden xl:inline-flex shrink-0">
              <OfflineHeaderBadge variant="dark" />
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1 sm:flex-nowrap sm:gap-1.5 lg:gap-2">
            {activeSectionRemaining !== null && !isUntimed && (
              <span
                className={`inline-flex items-center rounded-lg px-2 py-1 font-mono text-[11px] font-semibold tabular-nums lg:px-2.5 lg:text-xs ${
                  activeSectionRemaining <= 120
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-white/15 text-blue-100'
                }`}
                title={`${formatSectionLabel(currentQuestion.section)} remaining time`}
              >
                {formatSectionLabel(currentQuestion.section, true)}: {formatCountdown(activeSectionRemaining)}
              </span>
            )}

            <ExamTimer
              startedAt={session.startedAt}
              durationSeconds={session.durationSeconds}
              untimed={isUntimed}
              paused={isPaused}
              pausedAt={session.pausedAt ?? null}
              totalPausedMs={session.totalPausedMs ?? 0}
              onExpire={handleTimerExpire}
            />

            <button
              type="button"
              onClick={() => {
                if (window.matchMedia(DOCKED_PALETTE_MEDIA_QUERY).matches) {
                  if (effectiveScratchpadDocked && !isWideDesktop) {
                    setScratchpadOpen(false);
                    setSidebarOpen(true);
                  } else {
                    setSidebarOpen((v) => !v);
                  }
                } else {
                  setMobileDrawerOpen((v) => !v);
                }
              }}
              aria-label="Toggle Question Palette"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-white/25 whitespace-nowrap md:min-h-[32px] lg:min-h-[34px] lg:px-3"
            >
              <LayoutGrid className="h-4 w-4 shrink-0" />
              <span className="hidden md:inline">Palette</span>
            </button>

            {allowScratchpad && (
              <button
                type="button"
                onClick={() => setScratchpadOpen((v) => !v)}
                aria-label="Toggle Rough Scratchpad"
                aria-pressed={scratchpadOpen}
                title="Rough Scratchpad"
                className={`inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg p-1.5 transition-colors shrink-0 md:min-h-[32px] md:min-w-[32px] lg:min-h-[34px] lg:min-w-[34px] ${
                  scratchpadOpen
                    ? 'bg-white text-[#1E3A8A]'
                    : 'bg-white/15 text-white/90 hover:bg-white/25 hover:text-white'
                }`}
              >
                <PenTool className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            {Boolean(session.allowCalculator ?? paper.allowCalculator) && (
              <button
                type="button"
                onClick={toggleCalculatorOverlay}
                aria-label="Toggle Calculator"
                aria-pressed={calcOpen}
                title="Calculator"
                className={`inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg p-1.5 transition-colors shrink-0 md:min-h-[32px] md:min-w-[32px] lg:min-h-[34px] lg:min-w-[34px] ${
                  calcOpen
                    ? 'bg-white text-[#1E3A8A]'
                    : 'bg-white/15 text-white/90 hover:bg-white/25 hover:text-white'
                }`}
              >
                <Calculator className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="hidden lg:inline-flex lg:min-h-[34px] lg:min-w-[34px] items-center justify-center rounded-lg bg-white/15 p-1.5 text-white/90 transition-colors hover:bg-white/25 hover:text-white shrink-0"
            >
              <Keyboard className="h-4 w-4" aria-hidden="true" />
            </button>

            {onOpenBugReport && (
              <button
                type="button"
                onClick={() =>
                  onOpenBugReport({
                    testId: paper.testId,
                    paperTitle: paper.title,
                    qNo: currentQuestion.qNo,
                    questionId: currentQuestion.id,
                  })
                }
                aria-label="Report a bug"
                title="Report a bug"
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg bg-white/15 p-1.5 text-white/90 transition-colors hover:bg-white/25 hover:text-white shrink-0 md:min-h-[32px] md:min-w-[32px] lg:min-h-[34px] lg:min-w-[34px]"
              >
                <Bug className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={openSubmitModal}
              className="inline-flex min-h-[36px] items-center rounded-lg bg-[#16A34A] px-2.5 py-1 text-xs font-bold text-white transition-colors hover:bg-[#15803D] whitespace-nowrap md:min-h-[32px] md:px-3 lg:min-h-[34px] lg:px-3.5 lg:text-[13px]"
            >
              Submit
            </button>
          </div>
        </div>
      </header>

      {/* Strict Mode Live Away Banner (visible only while currently away/blurred) */}
      {session.strictMode && isCurrentlyAway && !isPaused && (
        <div
          role="alert"
          className="border-b border-red-300 bg-red-600 px-4 py-2 text-xs font-semibold text-white sm:text-sm"
        >
          <div className="mx-auto flex max-w-6xl items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Strict Mode Alert: Exam window lost focus. Return within{' '}
              {STRICT_EXIT_LIMIT_SECONDS} consecutive seconds or your test will auto-submit.
            </span>
          </div>
        </div>
      )}

      {/* Strict Mode Post-Return Warning Banner (temporary: auto-dismisses in 7s + X button) */}
      {session.strictMode && !isCurrentlyAway && strictWarningSeconds !== null && (
        <div
          role="alert"
          className="border-b border-red-300 bg-red-600 px-4 py-2 text-xs font-semibold text-white sm:text-sm"
        >
          <div className="mx-auto flex max-w-6xl items-start justify-between gap-2.5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Strict Mode Warning: You were away from the exam for{' '}
                <strong className="font-mono tabular-nums">{strictWarningSeconds.toFixed(1)}s</strong>{' '}
                (Total Focus Exits: <strong className="font-mono">{session.focusExitCount}</strong>).
                Remaining away for more than {STRICT_EXIT_LIMIT_SECONDS} consecutive seconds automatically ends and submits your test.
              </span>
            </div>
            <button
              type="button"
              onClick={dismissStrictWarning}
              aria-label="Dismiss warning"
              className="shrink-0 rounded-md p-1 text-white/90 transition-colors hover:bg-white/20 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Back Button Notice */}
      {showBackBlockedBanner && (
        <div
          role="status"
          className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 sm:text-sm"
        >
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>Back button is disabled during an active exam — tap Submit to finish</span>
            </div>
            <button
              type="button"
              onClick={() => setShowBackBlockedBanner(false)}
              aria-label="Dismiss notice"
              className="rounded p-0.5 text-amber-700 hover:bg-amber-200/60"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Section Limit / Timer Lock Notice */}
      {autoSaveError && (
        <div
          role="alert"
          className="fixed top-[calc(var(--safe-top)+0.5rem)] left-1/2 z-[92] -translate-x-1/2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 shadow-md"
        >
          {autoSaveError}
        </div>
      )}

      {actionNotice && (
        <div
          role="status"
          className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 sm:text-sm"
        >
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>{actionNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              aria-label="Dismiss alert"
              className="rounded p-0.5 text-amber-700 hover:bg-amber-200/60"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Adaptive Subject Navigation: tabs when 2+ subjects, single header strip when 1 subject, hidden when uncategorized */}
      {paperSubjects.length >= 2 ? (
        <nav
          aria-label="Test subjects"
          className="exam-subject-bar border-b border-slate-200 bg-white px-3 py-1.5 md:px-4 lg:px-5"
        >
          <div className="flex items-center gap-1.5 overflow-x-auto sm:gap-2">
            {subjectProgress.map(({ subject, answeredCount, total }) => {
              const isActive = session.activeSubject === subject;
              return (
                <button
                  key={subject}
                  type="button"
                  onClick={() => switchSubject(subject)}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors md:min-h-[30px] md:py-1 md:text-[13px] lg:px-3 whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-[#1E3A8A] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span>{subject}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums md:text-xs ${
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
      ) : paperSubjects.length === 1 ? (
        <div className="exam-subject-bar border-b border-slate-200 bg-white px-3 py-1.5 md:px-4 lg:px-5">
          <div className="flex items-center justify-between gap-2 text-xs md:text-[13px]">
            <span className="font-semibold text-[#1E3A8A]">
              {paperSubjects[0]}
              {currentQuestion.chapter ? (
                <span className="font-normal text-slate-500"> · {currentQuestion.chapter}</span>
              ) : null}
            </span>
            <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
              Answered {subjectProgress[0]?.answeredCount ?? 0}/{subjectProgress[0]?.total ?? 0}
            </span>
          </div>
        </div>
      ) : null}

      {/* Main Split Workspace */}
      <div className="flex flex-1 overflow-hidden">
        <main
          ref={mainScrollRef}
          className="exam-scroll-container flex min-w-0 flex-1 flex-col overflow-y-auto overscroll-y-none"
        >
          <div
            className={`exam-card-container mx-auto flex w-full min-w-0 flex-1 flex-col p-2.5 sm:p-3.5 lg:p-5 ${
              activePassage ? 'max-w-6xl' : 'max-w-5xl'
            }`}
          >
            {activePassage ? (
              <div className="flex min-w-0 flex-1 flex-col gap-3.5 lg:grid lg:grid-cols-12 lg:items-start lg:gap-4">
                {/* Mobile collapsible passage */}
                <div className="rounded-xl border border-slate-200 bg-white lg:hidden">
                  <button
                    type="button"
                    onClick={() => setMobilePassageOpen((v) => !v)}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-bold text-[#1E3A8A]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <BookOpen className="h-4 w-4" />
                      {activePassage.title || 'Reference Passage'}
                    </span>
                    {mobilePassageOpen ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                  {mobilePassageOpen && (
                    <div className="border-t border-slate-200 p-4">
                      <MathContent html={activePassage.html} className={fontMeta.passageClass} />
                    </div>
                  )}
                </div>

                {/* Desktop sticky split passage pane */}
                <aside className="hidden rounded-xl border border-slate-200 bg-white lg:col-span-5 lg:block lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto">
                  <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1E3A8A]">
                      <BookOpen className="h-4 w-4" />
                      {activePassage.title || 'Reference Passage'}
                    </span>
                  </div>
                  <div className="p-4">
                    <MathContent html={activePassage.html} className={fontMeta.passageClass} />
                  </div>
                </aside>

                <div className="flex min-w-0 flex-col lg:col-span-7">{renderQuestionCard()}</div>
              </div>
            ) : (
              renderQuestionCard()
            )}

            {/* Prev / Next Quick Nav */}
            <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500">
              <button
                type="button"
                disabled={prevUnlockedIdx === null}
                onClick={() => {
                  if (prevUnlockedIdx !== null) {
                    navigateToQuestion(prevUnlockedIdx, 'PREV_BUTTON', 'PREVIOUS');
                  }
                }}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-md px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-200/70 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </button>
              <span className="font-mono tabular-nums">
                Question {session.currentQuestionIndex + 1} of {paper.questions.length}
              </span>
              <button
                type="button"
                disabled={nextUnlockedIdx === null}
                onClick={() => {
                  if (nextUnlockedIdx !== null) {
                    navigateToQuestion(nextUnlockedIdx, 'NEXT_BUTTON', 'PALETTE_JUMP');
                  }
                }}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-md px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-200/70 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Sticky Bottom Action Bar */}
          <div
            className={`exam-action-bar sticky bottom-0 z-20 border-t border-slate-200 bg-white pb-[calc(0.45rem+var(--safe-bottom))] pl-[max(0.5rem,var(--safe-left))] pr-[max(0.5rem,var(--safe-right))] ${
              compactActionBar
                ? 'pt-1.5'
                : 'pt-1.5 md:pt-2 md:pb-[calc(0.5rem+var(--safe-bottom))] md:pl-[max(1rem,var(--safe-left))] md:pr-[max(1rem,var(--safe-right))] lg:pl-[max(1.25rem,var(--safe-left))] lg:pr-[max(1.25rem,var(--safe-right))]'
            }`}
          >
            <div
              className={`mx-auto max-w-5xl items-center gap-1.5 ${
                compactActionBar
                  ? 'grid grid-cols-[auto_auto_auto_minmax(0,1fr)]'
                  : 'grid grid-cols-[auto_auto_auto_minmax(0,1fr)] sm:flex sm:flex-wrap sm:justify-between sm:gap-2'
              }`}
            >
              <button
                type="button"
                onClick={() => commitQuestionAction('clear', false)}
                title="Clear Response"
                className={`rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap ${
                  compactActionBar ? 'min-h-[40px]' : 'min-h-[42px] md:min-h-[36px] md:px-3 md:py-1.5 md:text-[13px]'
                }`}
              >
                <span className={compactActionBar ? '' : 'sm:hidden'}>Clear</span>
                <span className={compactActionBar ? 'hidden' : 'hidden sm:inline'}>Clear Response</span>
              </button>

              <div className={compactActionBar ? 'contents' : 'contents sm:flex sm:flex-wrap sm:items-center sm:gap-2'}>
                <button
                  type="button"
                  onClick={() => commitQuestionAction('save_and_mark', true)}
                  title="Save & Mark for Review"
                  aria-label="Save and Mark for Review"
                  className={`inline-flex items-center justify-center gap-1 rounded-lg bg-[#D97706] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#B45309] whitespace-nowrap ${
                    compactActionBar ? 'min-h-[40px]' : 'min-h-[42px] md:min-h-[36px] md:px-3 md:py-1.5 md:text-[13px]'
                  }`}
                >
                  <span className={`inline-flex items-center gap-1 ${compactActionBar ? '' : 'sm:hidden'}`}>
                    Save
                    <Bookmark className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </span>
                  <span className={compactActionBar ? 'hidden' : 'hidden sm:inline'}>Save &amp; Mark</span>
                </button>
                <button
                  type="button"
                  onClick={() => commitQuestionAction('mark_for_review', true)}
                  title="Mark for Review & Next"
                  aria-label="Mark for Review and Next"
                  className={`rounded-lg bg-[#2563EB] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap ${
                    compactActionBar ? 'min-h-[40px]' : 'min-h-[42px] md:min-h-[36px] md:px-3 md:py-1.5 md:text-[13px]'
                  }`}
                >
                  <span className={compactActionBar ? '' : 'sm:hidden'}>Mark</span>
                  <span className={compactActionBar ? 'hidden' : 'hidden sm:inline'}>Mark &amp; Next</span>
                </button>
                <button
                  type="button"
                  onClick={() => commitQuestionAction('save', true)}
                  className={`rounded-lg bg-[#16A34A] px-2.5 py-1.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#15803D] truncate whitespace-nowrap ${
                    compactActionBar ? 'min-h-[40px]' : 'min-h-[42px] md:min-h-[36px] md:px-4 md:py-1.5 md:text-[13px]'
                  }`}
                >
                  Save &amp; Next
                </button>
              </div>
            </div>
          </div>
        </main>

        {allowScratchpad && (
          <ScratchpadOverlay
            isOpen={scratchpadOpen}
            questionKey={currentQuestion.id}
            questionLabel={`Q.${currentQuestion.qNo}`}
            docked={scratchpadDocked}
            onDockedChange={setScratchpadDocked}
            onClose={() => setScratchpadOpen(false)}
          />
        )}

        {sidebarOpen && (!effectiveScratchpadDocked || isWideDesktop) && (
          <aside
            aria-label="Question Palette"
            className="palette-docked-sidebar w-[256px] shrink-0 border-l border-slate-200 bg-white lg:w-[272px] xl:w-[296px]"
          >
            {renderPaletteBody()}
          </aside>
        )}
      </div>

      {mobileDrawerOpen && (
        <div
          className="palette-drawer-backdrop fixed inset-0 z-[80] justify-end bg-slate-900/50"
          role="dialog"
          aria-modal="true"
          aria-label="Question Palette Drawer"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="flex h-[100dvh] w-80 max-w-[88vw] flex-col bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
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

      {showSubmitModal && (() => {
        const savedCurrentAns = currentQuestion
          ? sanitizeSavedAnswer(
              session.questionStates[currentQuestion.id]?.selectedAnswer,
              currentQuestion.type
            )
          : '';
        const draftCurrentAns = currentQuestion
          ? sanitizeSavedAnswer(draftAnswer, currentQuestion.type)
          : '';
        const hasUnsavedSelection = Boolean(
          draftCurrentAns && draftCurrentAns !== savedCurrentAns
        );
        return (
          <SubmitExamModal
            paper={paper}
            questions={paper.questions}
            questionStates={session.questionStates}
            hasUnsavedSelection={hasUnsavedSelection}
            isSubmitting={isSubmitting}
            onReturn={() => setShowSubmitModal(false)}
            onConfirmSubmit={() => {
              void finalizeSubmit(false, null);
            }}
          />
        );
      })()}

      {Boolean(session.allowCalculator ?? paper.allowCalculator) && (
        <BasicCalculator
          isOpen={calcOpen}
          minimized={calcMinimized}
          canInsertNumerical={currentQuestion.type === 'NUMERICAL'}
          onMinimizeToggle={() => setCalcMinimized((v) => !v)}
          onClose={() => {
            calcOpenRef.current = false;
            setCalcOpen(false);
            setCalcMinimized(false);
            recordCalculatorCloseTelemetry(telemetryRef.current, getElapsedSec());
            persistNow(buildMergedSessionSnapshot(sessionRef.current));
          }}
          onInsertValue={(val) => {
            if (currentQuestion.type === 'NUMERICAL') {
              const cleaned = sanitizeNumericInput(val);
              if (cleaned) updateDraftAnswer(cleaned);
            }
          }}
          onEvaluation={() => {
            recordCalculatorEvaluationTelemetry(telemetryRef.current, currentQuestion.id);
          }}
        />
      )}
      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard Shortcuts"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="inline-flex items-center gap-2 text-base font-bold text-slate-900">
                <Keyboard className="h-4 w-4 text-[#1E3A8A]" aria-hidden="true" />
                Keyboard Shortcuts
              </h2>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                aria-label="Close shortcuts"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="mt-4 divide-y divide-slate-100 text-sm">
              {[
                { keys: 'A – F or 1 – 6', desc: 'Select or toggle MCQ/MSQ option' },
                { keys: 'N or →', desc: 'Save & Next question' },
                { keys: 'P or ←', desc: 'Previous question' },
                { keys: 'M', desc: 'Mark for Review & Next' },
                { keys: 'C', desc: 'Clear current response' },
                ...(Boolean(session.allowCalculator ?? paper.allowCalculator)
                  ? [{ keys: 'K', desc: 'Toggle on-screen calculator' }]
                  : []),
                { keys: '?', desc: 'Open or close this guide' },
              ].map((item) => (
                <div key={item.keys} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-slate-700">{item.desc}</dt>
                  <dd className="shrink-0 rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">
                    {item.keys}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[11px] text-slate-500">
              Shortcuts pause automatically while typing inside a numerical or short-answer field.
            </p>
          </div>
        </div>
      )}

      {isPaused && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/95 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={isUntimed ? 'Practice Paused' : 'Test Paused'}
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-2xl">
            <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
              <Pause className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 className="mt-3 text-lg font-bold text-slate-900">
              {isUntimed ? 'Practice Paused' : 'Test Paused'}
            </h2>
            {!isUntimed && (
              <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                <Clock className="h-3.5 w-3.5 text-[#1E3A8A]" aria-hidden="true" />
                {formatCountdown(session.remainingSeconds)} left
              </p>
            )}
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              {isUntimed
                ? 'Your stopwatch and active question timer are frozen. Progress is saved on this device.'
                : 'Your countdown, section timers, and active question timer are frozen. Progress is saved on this device.'}
            </p>
            {session.strictMode && (
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
                One-time Strict Mode pause active. Focus-exit tracking is paused until you resume. Keep offline mode on — turning internet on during pause auto-submits.
              </p>
            )}
            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={toggleExamPause}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#172D6E]"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                {isUntimed ? 'Resume Practice' : 'Resume Test'}
              </button>
              {onSaveAndExit && isUntimed && !session.strictMode && (
                <button
                  type="button"
                  onClick={() => {
                    const now = Date.now();
                    const snap = applyDraftCommitForPreview(
                      buildMergedSessionSnapshot(sessionRef.current, now),
                      draftAnswerRef.current
                    );
                    void persistInProgressSafely({
                      ...snap,
                      pausedAt: snap.pausedAt ?? now,
                      lastSavedAt: now,
                    }).finally(() => {
                      onSaveAndExit();
                    });
                  }}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Save &amp; Exit
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
