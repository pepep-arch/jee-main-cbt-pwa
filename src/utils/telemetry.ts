import type {
  BehaviorSummary,
  CalculatorTelemetry,
  ChangeOutcome,
  EntryMethod,
  ExamAttempt,
  ExitAction,
  InProgressAnswerRuntime,
  InProgressExam,
  InProgressReviewRuntime,
  InProgressTelemetrySession,
  PaletteStatus,
  Question,
  QuestionAnswerTelemetry,
  QuestionResultStatus,
  QuestionReviewTelemetry,
  QuestionRuntimeState,
  QuestionTelemetry,
  QuestionVisitTelemetry,
  TestPaper,
} from '../types/exam';
import { resolveQuestionMarkingScheme } from './testParser';
import { evaluateQuestionResponse, sanitizeSavedAnswer } from './questionEvaluation';

function toNullableAnswer(val: string | undefined | null): string | null {
  const trimmed = String(val ?? '').trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function createEmptyAnswerRuntime(): InProgressAnswerRuntime {
  return {
    selectionSequence: [],
    selectionEvents: [],
    firstSelected: null,
    optionChangeCount: 0,
    clearCount: 0,
    timeToFirstClickSec: null,
    lastClickActiveSec: null,
    lastRecordedValue: null,
  };
}

export function createEmptyReviewRuntime(initialMarked = false): InProgressReviewRuntime {
  return {
    markedForReviewCount: initialMarked ? 1 : 0,
    wasEverMarkedForReview: initialMarked,
    lastMarkedState: initialMarked,
  };
}

export function computeElapsedSecFromStart(startedAtMs: number, nowMs: number = Date.now()): number {
  return Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
}

export function createInitialTelemetrySession(params: {
  questions: Question[];
  activeSubject: string;
  allowCalculator?: boolean;
  questionStates?: Record<string, QuestionRuntimeState>;
}): InProgressTelemetrySession {
  const { questions, activeSubject, allowCalculator = false, questionStates } = params;
  const visitsByQuestion: Record<string, QuestionVisitTelemetry> = {};
  const answersByQuestion: Record<string, InProgressAnswerRuntime> = {};
  const reviewByQuestion: Record<string, InProgressReviewRuntime> = {};

  for (const q of questions) {
    const rt = questionStates?.[q.id];
    const saved = rt ? toNullableAnswer(rt.selectedAnswer) : null;
    visitsByQuestion[q.id] = { visits: [], globalVisitSteps: [] };
    answersByQuestion[q.id] = {
      selectionSequence: saved ? [saved] : [],
      selectionEvents: [],
      firstSelected: saved,
      optionChangeCount: 0,
      clearCount: 0,
      timeToFirstClickSec: saved ? 0 : null,
      lastClickActiveSec: saved ? 0 : null,
      lastRecordedValue: saved,
    };
    reviewByQuestion[q.id] = createEmptyReviewRuntime(Boolean(rt?.markedForReview));
  }

  const firstQ = questions[0];
  const rawEventLog: InProgressTelemetrySession['rawEventLog'] = [[0, 'TEST_START', null, null]];
  let openVisit: InProgressTelemetrySession['openVisit'] = null;
  let globalVisitStep = 0;

  if (firstQ) {
    globalVisitStep = 1;
    const entryAns = toNullableAnswer(questionStates?.[firstQ.id]?.selectedAnswer);
    visitsByQuestion[firstQ.id].globalVisitSteps.push(1);
    openVisit = {
      questionId: firstQ.id,
      visitNo: 1,
      globalStep: 1,
      enteredAtSec: 0,
      entryMethod: 'TEST_START',
      optionAtEntry: entryAns,
    };
    rawEventLog.push([
      0,
      'VISIT_START',
      firstQ.id,
      { visitNo: 1, globalStep: 1, entryMethod: 'TEST_START' },
    ]);
  }

  return {
    globalVisitStep,
    openVisit,
    openSubject: {
      subject: activeSubject,
      enteredAtSec: 0,
    },
    visitsByQuestion,
    answersByQuestion,
    reviewByQuestion,
    subjectSequence: [],
    subjectSwitchCount: 0,
    tabSwitchCount: 0,
    totalAwaySec: 0,
    tabHiddenAtSec: null,
    rawEventLog,
    calculator: {
      enabled: Boolean(allowCalculator),
      openCount: 0,
      totalOpenTimeSec: 0,
      evaluationsCount: 0,
      usedOnQuestions: {},
      openSinceSec: null,
      openQuestionId: null,
    },
  };
}

export function ensureTelemetrySession(
  session: InProgressExam,
  paper: TestPaper,
  nowMs: number = Date.now()
): InProgressTelemetrySession {
  if (session.telemetrySession) {
    return session.telemetrySession;
  }
  const tel = createInitialTelemetrySession({
    questions: paper.questions,
    activeSubject: session.activeSubject,
    allowCalculator: Boolean(session.allowCalculator),
    questionStates: session.questionStates,
  });
  const currentQ = paper.questions[session.currentQuestionIndex] ?? paper.questions[0];
  if (currentQ && tel.openVisit && tel.openVisit.questionId !== currentQ.id) {
    const atSec = computeElapsedSecFromStart(session.startedAt, nowMs);
    const entryAns = toNullableAnswer(session.questionStates[currentQ.id]?.selectedAnswer);
    tel.visitsByQuestion[currentQ.id] ??= { visits: [], globalVisitSteps: [] };
    tel.visitsByQuestion[currentQ.id].globalVisitSteps.push(1);
    tel.visitsByQuestion[tel.openVisit.questionId] = { visits: [], globalVisitSteps: [] };
    tel.openVisit = {
      questionId: currentQ.id,
      visitNo: Math.max(1, session.questionStates[currentQ.id]?.visitCount ?? 1),
      globalStep: 1,
      enteredAtSec: atSec,
      entryMethod: 'TEST_START',
      optionAtEntry: entryAns,
    };
  }
  return tel;
}

export function reconcileRecoveredTelemetryOnMount(params: {
  tel: InProgressTelemetrySession;
  questions: Question[];
  questionStates: Record<string, QuestionRuntimeState>;
  nowSec: number;
  lastSavedSec: number;
  isVisible: boolean;
}): boolean {
  const { tel, questions, questionStates, nowSec, lastSavedSec, isVisible } = params;
  let changed = false;

  if (isVisible && tel.tabHiddenAtSec !== null) {
    recordTabVisibleTelemetry(tel, Math.max(tel.tabHiddenAtSec, nowSec));
    changed = true;
  }

  if (tel.calculator.openSinceSec !== null) {
    const closeSec = Math.max(tel.calculator.openSinceSec, Math.min(nowSec, lastSavedSec));
    recordCalculatorCloseTelemetry(tel, closeSec);
    changed = true;
  }

  for (const q of questions) {
    const ans = tel.answersByQuestion[q.id];
    const saved = toNullableAnswer(
      sanitizeSavedAnswer(questionStates[q.id]?.selectedAnswer, q.type)
    );
    if (ans && ans.lastRecordedValue !== saved) {
      if (
        recordAnswerChange(tel, {
          questionId: q.id,
          nextValue: saved,
          atSec: Math.max(0, Math.min(nowSec, lastSavedSec)),
          questionActiveSec: questionStates[q.id]?.activeTimeSeconds ?? 0,
        })
      ) {
        changed = true;
      }
    }
  }

  return changed;
}

export function closeOpenVisit(
  tel: InProgressTelemetrySession,
  exitAction: ExitAction,
  optionAtExit: string | null,
  atSec: number
): void {
  const open = tel.openVisit;
  if (!open) return;

  const bucket = (tel.visitsByQuestion[open.questionId] ??= {
    visits: [],
    globalVisitSteps: [],
  });
  const safeExitSec = Math.max(open.enteredAtSec, atSec);
  const durationSec = Math.max(0, safeExitSec - open.enteredAtSec);

  bucket.visits.push({
    visitNo: open.visitNo,
    enteredAtSec: open.enteredAtSec,
    exitedAtSec: safeExitSec,
    durationSec,
    entryMethod: open.entryMethod,
    exitAction,
    optionAtEntry: open.optionAtEntry,
    optionAtExit,
  });

  tel.rawEventLog.push([
    safeExitSec,
    'VISIT_END',
    open.questionId,
    {
      visitNo: open.visitNo,
      exitAction,
      durationSec,
      optionAtExit,
    },
  ]);

  tel.openVisit = null;
}

export function startVisit(
  tel: InProgressTelemetrySession,
  questionId: string,
  entryMethod: EntryMethod,
  optionAtEntry: string | null,
  atSec: number
): void {
  tel.globalVisitStep += 1;
  const globalStep = tel.globalVisitStep;
  const bucket = (tel.visitsByQuestion[questionId] ??= {
    visits: [],
    globalVisitSteps: [],
  });
  const visitNo = bucket.visits.length + 1;
  bucket.globalVisitSteps.push(globalStep);

  tel.openVisit = {
    questionId,
    visitNo,
    globalStep,
    enteredAtSec: atSec,
    entryMethod,
    optionAtEntry,
  };

  tel.rawEventLog.push([
    atSec,
    'VISIT_START',
    questionId,
    { visitNo, globalStep, entryMethod },
  ]);
}

export function switchSubjectBlock(
  tel: InProgressTelemetrySession,
  nextSubject: string,
  atSec: number
): void {
  if (!tel.openSubject) {
    tel.openSubject = { subject: nextSubject, enteredAtSec: atSec };
    return;
  }
  if (tel.openSubject.subject === nextSubject) return;

  const safeExit = Math.max(tel.openSubject.enteredAtSec, atSec);
  tel.subjectSequence.push({
    subject: tel.openSubject.subject,
    enteredAtSec: tel.openSubject.enteredAtSec,
    exitedAtSec: safeExit,
    durationSec: Math.max(0, safeExit - tel.openSubject.enteredAtSec),
  });
  tel.subjectSwitchCount += 1;
  tel.rawEventLog.push([
    safeExit,
    'SUBJECT_SWITCH',
    null,
    { from: tel.openSubject.subject, to: nextSubject },
  ]);
  tel.openSubject = { subject: nextSubject, enteredAtSec: safeExit };
}

export function closeSubjectBlock(tel: InProgressTelemetrySession, atSec: number): void {
  if (!tel.openSubject) return;
  const safeExit = Math.max(tel.openSubject.enteredAtSec, atSec);
  tel.subjectSequence.push({
    subject: tel.openSubject.subject,
    enteredAtSec: tel.openSubject.enteredAtSec,
    exitedAtSec: safeExit,
    durationSec: Math.max(0, safeExit - tel.openSubject.enteredAtSec),
  });
  tel.openSubject = null;
}

export function recordAnswerChange(
  tel: InProgressTelemetrySession,
  params: {
    questionId: string;
    nextValue: string | null;
    atSec: number;
    questionActiveSec: number;
  }
): boolean {
  const { questionId, nextValue, atSec, questionActiveSec } = params;
  const cleanNext = toNullableAnswer(nextValue);
  const ans = (tel.answersByQuestion[questionId] ??= createEmptyAnswerRuntime());

  if (ans.lastRecordedValue === cleanNext) {
    return false;
  }

  const prev = ans.lastRecordedValue;
  const step = ans.selectionEvents.length + 1;
  const visitNo =
    tel.openVisit?.questionId === questionId
      ? tel.openVisit.visitNo
      : Math.max(1, (tel.visitsByQuestion[questionId]?.visits.length ?? 0) + 1);

  let action: 'SELECT' | 'CHANGE' | 'CLEAR';
  let rawEvent: 'OPTION_SELECT' | 'OPTION_CHANGE' | 'OPTION_CLEAR';

  if (prev === null && cleanNext !== null) {
    action = 'SELECT';
    rawEvent = 'OPTION_SELECT';
    if (ans.firstSelected === null) {
      ans.firstSelected = cleanNext;
    }
    if (ans.timeToFirstClickSec === null) {
      ans.timeToFirstClickSec = Math.max(0, Math.round(questionActiveSec));
    }
  } else if (prev !== null && cleanNext !== null) {
    action = 'CHANGE';
    rawEvent = 'OPTION_CHANGE';
    ans.optionChangeCount += 1;
  } else {
    action = 'CLEAR';
    rawEvent = 'OPTION_CLEAR';
    ans.clearCount += 1;
  }

  ans.lastClickActiveSec = Math.max(0, Math.round(questionActiveSec));
  ans.selectionSequence.push(cleanNext);
  ans.selectionEvents.push({
    step,
    action,
    from: prev,
    to: cleanNext,
    atSec,
    visitNo,
  });
  ans.lastRecordedValue = cleanNext;

  tel.rawEventLog.push([
    atSec,
    rawEvent,
    questionId,
    { from: prev, to: cleanNext, visitNo, step },
  ]);

  return true;
}

export function recordReviewStateTransition(
  tel: InProgressTelemetrySession,
  questionId: string,
  nextMarked: boolean,
  atSec: number
): void {
  const rev = (tel.reviewByQuestion[questionId] ??= createEmptyReviewRuntime(false));
  if (rev.lastMarkedState === nextMarked) return;

  if (nextMarked) {
    rev.markedForReviewCount += 1;
    rev.wasEverMarkedForReview = true;
    tel.rawEventLog.push([atSec, 'MARK_REVIEW', questionId, null]);
  } else {
    tel.rawEventLog.push([atSec, 'UNMARK_REVIEW', questionId, null]);
  }
  rev.lastMarkedState = nextMarked;
}

export function recordTabHiddenTelemetry(
  tel: InProgressTelemetrySession,
  atSec: number
): void {
  if (tel.tabHiddenAtSec !== null) return;
  tel.tabHiddenAtSec = atSec;
  tel.tabSwitchCount += 1;
  tel.rawEventLog.push([atSec, 'TAB_HIDDEN', null, null]);
}

export function recordTabVisibleTelemetry(
  tel: InProgressTelemetrySession,
  atSec: number
): void {
  if (tel.tabHiddenAtSec === null) return;
  const awaySec = Math.max(0, atSec - tel.tabHiddenAtSec);
  tel.totalAwaySec += awaySec;
  tel.tabHiddenAtSec = null;
  tel.rawEventLog.push([atSec, 'TAB_VISIBLE', null, { awaySec }]);
}

export function recordCalculatorOpenTelemetry(
  tel: InProgressTelemetrySession,
  questionId: string | null,
  atSec: number
): void {
  tel.calculator.enabled = true;
  if (tel.calculator.openSinceSec !== null) return;

  tel.calculator.openCount += 1;
  tel.calculator.openSinceSec = atSec;
  tel.calculator.openQuestionId = questionId;

  if (questionId) {
    const qUsage = (tel.calculator.usedOnQuestions[questionId] ??= {
      openCount: 0,
      openTimeSec: 0,
      evaluationsCount: 0,
    });
    qUsage.openCount += 1;
  }

  tel.rawEventLog.push([atSec, 'CALC_OPEN', questionId, null]);
}

export function recordCalculatorCloseTelemetry(
  tel: InProgressTelemetrySession,
  atSec: number
): void {
  if (tel.calculator.openSinceSec === null) return;
  const openDuration = Math.max(0, atSec - tel.calculator.openSinceSec);
  const qId = tel.calculator.openQuestionId;

  tel.calculator.totalOpenTimeSec += openDuration;
  if (qId) {
    const qUsage = (tel.calculator.usedOnQuestions[qId] ??= {
      openCount: 0,
      openTimeSec: 0,
      evaluationsCount: 0,
    });
    qUsage.openTimeSec += openDuration;
  }

  tel.rawEventLog.push([atSec, 'CALC_CLOSE', qId, { durationSec: openDuration }]);
  tel.calculator.openSinceSec = null;
  tel.calculator.openQuestionId = null;
}

export function recordCalculatorEvaluationTelemetry(
  tel: InProgressTelemetrySession,
  questionId: string | null
): void {
  tel.calculator.enabled = true;
  tel.calculator.evaluationsCount += 1;
  if (questionId) {
    const qUsage = (tel.calculator.usedOnQuestions[questionId] ??= {
      openCount: 0,
      openTimeSec: 0,
      evaluationsCount: 0,
    });
    qUsage.evaluationsCount += 1;
  }
}

export function isSelectionRightForQuestion(
  question: Question,
  answer: string | null,
  paper?: TestPaper
): boolean {
  if (!answer) return false;
  const rule = paper
    ? resolveQuestionMarkingScheme(question, paper)
    : { correct: 4, wrong: -1, unattempted: 0 };
  const res = evaluateQuestionResponse(question, answer, rule);
  return res.status === 'correct';
}

export function classifyChangeOutcome(params: {
  question: Question;
  paper?: TestPaper;
  firstSelected: string | null;
  finalSelected: string | null;
  finalStatus: QuestionResultStatus;
  optionChangeCount: number;
  clearCount: number;
}): ChangeOutcome {
  const {
    question,
    paper,
    firstSelected,
    finalSelected,
    finalStatus,
    optionChangeCount,
    clearCount,
  } = params;

  if (!finalSelected) {
    if (!firstSelected) return 'UNATTEMPTED';
    return isSelectionRightForQuestion(question, firstSelected, paper)
      ? 'CLEARED_FROM_RIGHT'
      : 'CLEARED_FROM_WRONG';
  }

  const finalRight = finalStatus === 'correct';
  const hadSwitches = optionChangeCount > 0 || clearCount > 0;

  if (!firstSelected || (!hadSwitches && firstSelected === finalSelected)) {
    return finalRight ? 'UNCHANGED_RIGHT' : 'UNCHANGED_WRONG';
  }

  const firstRight = isSelectionRightForQuestion(question, firstSelected, paper);
  if (firstRight && finalRight) return 'RIGHT_TO_RIGHT';
  if (firstRight && !finalRight) return 'RIGHT_TO_WRONG';
  if (!firstRight && finalRight) return 'WRONG_TO_RIGHT';
  return 'WRONG_TO_WRONG';
}

export function finalizeTelemetryBeforeSubmit(params: {
  tel: InProgressTelemetrySession;
  paper: TestPaper;
  questionStates: Record<string, QuestionRuntimeState>;
  currentQuestionIndex: number;
  atSec: number;
  autoSubmitted: boolean;
}): {
  tel: InProgressTelemetrySession;
  calculatorTelemetry: CalculatorTelemetry;
} {
  const { tel, paper, questionStates, currentQuestionIndex, atSec, autoSubmitted } = params;
  const clonedVisits: InProgressTelemetrySession['visitsByQuestion'] = {};
  for (const [k, v] of Object.entries(tel.visitsByQuestion)) {
    clonedVisits[k] = {
      ...v,
      visits: v.visits.map((visit) => ({ ...visit })),
      globalVisitSteps: [...v.globalVisitSteps],
    };
  }
  const clonedCalcUsage: InProgressTelemetrySession['calculator']['usedOnQuestions'] = {};
  for (const [k, v] of Object.entries(tel.calculator.usedOnQuestions)) {
    clonedCalcUsage[k] = { ...v };
  }
  const cloned: InProgressTelemetrySession = {
    ...tel,
    visitsByQuestion: clonedVisits,
    answersByQuestion: { ...tel.answersByQuestion },
    reviewByQuestion: { ...tel.reviewByQuestion },
    subjectSequence: tel.subjectSequence.map((s) => ({ ...s })),
    rawEventLog: [...tel.rawEventLog],
    calculator: {
      ...tel.calculator,
      usedOnQuestions: clonedCalcUsage,
    },
  };

  if (cloned.tabHiddenAtSec !== null) {
    recordTabVisibleTelemetry(cloned, atSec);
  }
  if (cloned.calculator.openSinceSec !== null) {
    recordCalculatorCloseTelemetry(cloned, atSec);
  }

  const currentQ = paper.questions[currentQuestionIndex];
  const exitAns = currentQ
    ? toNullableAnswer(
        sanitizeSavedAnswer(questionStates[currentQ.id]?.selectedAnswer, currentQ.type)
      )
    : null;

  closeOpenVisit(cloned, 'SUBMIT', exitAns, atSec);
  closeSubjectBlock(cloned, atSec);
  cloned.rawEventLog.push([atSec, 'TEST_SUBMIT', null, { autoSubmitted }]);

  const calculatorTelemetry: CalculatorTelemetry = {
    enabled: cloned.calculator.enabled,
    openCount: cloned.calculator.openCount,
    totalOpenTimeSec: cloned.calculator.totalOpenTimeSec,
    evaluationsCount: cloned.calculator.evaluationsCount,
    usedOnQuestions: cloned.calculator.usedOnQuestions,
  };

  return { tel: cloned, calculatorTelemetry };
}

export function buildQuestionBehaviorSnapshot(params: {
  question: Question;
  paper: TestPaper;
  runtime: QuestionRuntimeState;
  resultStatus: QuestionResultStatus;
  finalSelected: string;
  tel?: InProgressTelemetrySession;
}): {
  firstSelected: string | null;
  finalSelected: string | null;
  finalStatus: PaletteStatus;
  changeOutcome: ChangeOutcome;
  visitTelemetry: QuestionVisitTelemetry;
  answerTelemetry: QuestionAnswerTelemetry;
  reviewTelemetry: QuestionReviewTelemetry;
} {
  const { question, paper, runtime, resultStatus, finalSelected, tel } = params;
  const cleanFinal = toNullableAnswer(finalSelected);
  const visitBucket = tel?.visitsByQuestion[question.id] ?? {
    visits: [],
    globalVisitSteps: [],
  };
  const ansRuntime = tel?.answersByQuestion[question.id] ?? createEmptyAnswerRuntime();
  const revRuntime =
    tel?.reviewByQuestion[question.id] ?? createEmptyReviewRuntime(runtime.markedForReview);

  const firstSelected = ansRuntime.firstSelected ?? (ansRuntime.selectionSequence.find(Boolean) ?? cleanFinal);
  const activeSec = Math.round(runtime.activeTimeSeconds);
  const timeAfterLastClickSec =
    ansRuntime.lastClickActiveSec !== null
      ? Math.max(0, activeSec - ansRuntime.lastClickActiveSec)
      : null;

  const skippedWithoutAttemptCount = visitBucket.visits.filter(
    (v) => v.optionAtExit === null
  ).length;

  const changeOutcome = classifyChangeOutcome({
    question,
    paper,
    firstSelected,
    finalSelected: cleanFinal,
    finalStatus: resultStatus,
    optionChangeCount: ansRuntime.optionChangeCount,
    clearCount: ansRuntime.clearCount,
  });

  const endedMarkedForReview = Boolean(runtime.markedForReview);

  return {
    firstSelected,
    finalSelected: cleanFinal,
    finalStatus: runtime.status,
    changeOutcome,
    visitTelemetry: {
      visits: visitBucket.visits,
      globalVisitSteps: visitBucket.globalVisitSteps,
    },
    answerTelemetry: {
      selectionSequence: ansRuntime.selectionSequence,
      selectionEvents: ansRuntime.selectionEvents,
      firstSelected,
      finalSelected: cleanFinal,
      optionChangeCount: ansRuntime.optionChangeCount,
      clearCount: ansRuntime.clearCount,
      timeToFirstClickSec: ansRuntime.timeToFirstClickSec,
      timeAfterLastClickSec,
    },
    reviewTelemetry: {
      markedForReviewCount: revRuntime.markedForReviewCount,
      wasEverMarkedForReview: revRuntime.wasEverMarkedForReview || endedMarkedForReview,
      endedMarkedForReview,
      skippedWithoutAttemptCount,
    },
  };
}

export function computeBehaviorSummary(params: {
  questionTelemetry: QuestionTelemetry[];
  tel?: InProgressTelemetrySession;
  focusExitCount?: number;
  totalAwayTimeSeconds?: number;
}): BehaviorSummary {
  const { questionTelemetry, tel, focusExitCount = 0, totalAwayTimeSeconds = 0 } = params;

  const totalQuestions = questionTelemetry.length;
  let visitedCount = 0;
  let totalVisits = 0;
  let totalOptionChanges = 0;
  let totalClears = 0;
  let rightToWrongSwitches = 0;
  let wrongToRightSwitches = 0;
  let wrongToWrongSwitches = 0;
  let clearedFromRight = 0;

  let correctSum = 0;
  let correctCount = 0;
  let incorrectSum = 0;
  let incorrectCount = 0;
  let skippedSum = 0;
  let skippedCount = 0;

  for (const row of questionTelemetry) {
    const visitsForQ = Math.max(
      row.visitCount ?? 0,
      row.visitTelemetry?.visits.length ?? 0
    );
    if (visitsForQ > 0 || (row.finalStatus && row.finalStatus !== 'not_visited')) {
      visitedCount += 1;
    }
    totalVisits += visitsForQ;
    totalOptionChanges += row.answerTelemetry?.optionChangeCount ?? 0;
    totalClears += row.answerTelemetry?.clearCount ?? 0;

    if (row.changeOutcome === 'RIGHT_TO_WRONG') rightToWrongSwitches += 1;
    else if (row.changeOutcome === 'WRONG_TO_RIGHT') wrongToRightSwitches += 1;
    else if (row.changeOutcome === 'WRONG_TO_WRONG') wrongToWrongSwitches += 1;
    else if (row.changeOutcome === 'CLEARED_FROM_RIGHT') clearedFromRight += 1;

    if (row.status === 'correct') {
      correctSum += row.activeTimeSeconds;
      correctCount += 1;
    } else if (row.status === 'wrong' || row.status === 'partial') {
      incorrectSum += row.activeTimeSeconds;
      incorrectCount += 1;
    } else {
      skippedSum += row.activeTimeSeconds;
      skippedCount += 1;
    }
  }

  return {
    totalQuestions,
    visitedCount,
    notVisitedCount: Math.max(0, totalQuestions - visitedCount),
    totalVisits,
    totalOptionChanges,
    totalClears,
    rightToWrongSwitches,
    wrongToRightSwitches,
    wrongToWrongSwitches,
    clearedFromRight,
    subjectSwitchCount: tel?.subjectSwitchCount ?? 0,
    subjectSequence: tel?.subjectSequence ?? [],
    avgTimeCorrectSec:
      correctCount > 0 ? Math.round(correctSum / correctCount) : null,
    avgTimeIncorrectSec:
      incorrectCount > 0 ? Math.round(incorrectSum / incorrectCount) : null,
    avgTimeSkippedSec:
      skippedCount > 0 ? Math.round(skippedSum / skippedCount) : null,
    wastedTimeSec: incorrectSum + skippedSum,
    tabSwitchCount: tel ? tel.tabSwitchCount : focusExitCount,
    totalAwaySec: tel ? tel.totalAwaySec : Math.round(totalAwayTimeSeconds),
  };
}

export function deriveLegacyQuestionChangeOutcome(row: QuestionTelemetry): ChangeOutcome {
  if (row.changeOutcome) return row.changeOutcome;
  if (row.status === 'unattempted') return 'UNATTEMPTED';
  return row.status === 'correct' ? 'UNCHANGED_RIGHT' : 'UNCHANGED_WRONG';
}

export function resolveAttemptBehaviorSummary(attempt: ExamAttempt): BehaviorSummary {
  if (attempt.behaviorSummary) return attempt.behaviorSummary;
  return computeBehaviorSummary({
    questionTelemetry: attempt.questionTelemetry,
    focusExitCount: attempt.focusExitCount,
    totalAwayTimeSeconds: attempt.totalAwayTimeSeconds ?? 0,
  });
}
