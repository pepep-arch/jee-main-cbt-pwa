import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildResultExportPayload,
  createInitialQuestionStates,
  evaluateExamAttempt,
  validateAndNormalizePaper,
} from './scoring';
import {
  classifyChangeOutcome,
  closeOpenVisit,
  createInitialTelemetrySession,
  reconcileRecoveredTelemetryOnMount,
  recordAnswerChange,
  recordCalculatorCloseTelemetry,
  recordCalculatorEvaluationTelemetry,
  recordCalculatorOpenTelemetry,
  recordReviewStateTransition,
  recordTabHiddenTelemetry,
  recordTabVisibleTelemetry,
  resolveAttemptBehaviorSummary,
  startVisit,
  switchSubjectBlock,
} from './telemetry';

const MULTI_TYPE_PAPER_RAW = {
  testId: 'TEL-TEST-01',
  title: 'Telemetry Verification Test',
  durationMinutes: 60,
  allowCalculator: true,
  questions: [
    {
      id: 'Q1',
      qNo: 1,
      subject: 'Physics',
      section: 'A',
      type: 'mcq',
      questionHtml: '<p>MCQ Question 1</p>',
      options: ['A1', 'B1', 'C1', 'D1'],
      correctAnswer: 'C',
    },
    {
      id: 'Q2',
      qNo: 2,
      subject: 'Physics',
      section: 'A',
      type: 'msq',
      questionHtml: '<p>MSQ Question 2</p>',
      options: ['A2', 'B2', 'C2', 'D2'],
      correctAnswer: ['A', 'C'],
    },
    {
      id: 'Q3',
      qNo: 3,
      subject: 'Chemistry',
      section: 'B',
      type: 'numerical',
      questionHtml: '<p>Numerical Question 3</p>',
      correctAnswer: '12.5',
    },
  ],
};

test('testParser defaults allowCalculator to omitted/false unless explicitly true', () => {
  const withoutCalc = validateAndNormalizePaper({
    title: 'No Calc',
    questions: [
      {
        questionHtml: 'Q1',
        options: ['1', '2'],
        correctAnswer: 'A',
      },
    ],
  });
  assert.equal(Boolean(withoutCalc.allowCalculator), false);

  const withCalc = validateAndNormalizePaper(MULTI_TYPE_PAPER_RAW);
  assert.equal(withCalc.allowCalculator, true);
});

test('telemetry tracks sequential visits, option changes, clears, review toggles, tab exits, calculator, and 2.0-telemetry export', () => {
  const paper = validateAndNormalizePaper(MULTI_TYPE_PAPER_RAW);
  const states = createInitialQuestionStates(paper.questions);
  const tel = createInitialTelemetrySession({
    questions: paper.questions,
    activeSubject: 'Physics',
    allowCalculator: true,
    questionStates: states,
  });

  // Q1: select C (right), then change to B (wrong) -> RIGHT_TO_WRONG
  recordAnswerChange(tel, {
    questionId: 'Q1',
    nextValue: 'C',
    atSec: 10,
    questionActiveSec: 10,
  });
  recordAnswerChange(tel, {
    questionId: 'Q1',
    nextValue: 'B',
    atSec: 22,
    questionActiveSec: 22,
  });
  // Clicking B again does not add duplicate event
  const dup = recordAnswerChange(tel, {
    questionId: 'Q1',
    nextValue: 'B',
    atSec: 24,
    questionActiveSec: 24,
  });
  assert.equal(dup, false);

  states.Q1.selectedAnswer = 'B';
  states.Q1.status = 'answered';
  states.Q1.activeTimeSeconds = 30;

  // Move Q1 -> Q2
  closeOpenVisit(tel, 'SAVE_AND_NEXT', 'B', 30);
  startVisit(tel, 'Q2', 'NEXT_BUTTON', null, 30);
  states.Q2.visitCount = 1;
  states.Q2.status = 'not_answered';

  // Q2 (MSQ): select A, add C, clear by unselecting all, re-select A,C -> WRONG_TO_RIGHT / RIGHT_TO_RIGHT check
  recordAnswerChange(tel, { questionId: 'Q2', nextValue: 'A', atSec: 35, questionActiveSec: 5 });
  recordAnswerChange(tel, { questionId: 'Q2', nextValue: 'A,C', atSec: 40, questionActiveSec: 10 });
  recordAnswerChange(tel, { questionId: 'Q2', nextValue: null, atSec: 45, questionActiveSec: 15 });
  recordAnswerChange(tel, { questionId: 'Q2', nextValue: 'A,C', atSec: 50, questionActiveSec: 20 });
  recordReviewStateTransition(tel, 'Q2', true, 52);

  states.Q2.selectedAnswer = 'A,C';
  states.Q2.status = 'answered_and_marked';
  states.Q2.markedForReview = true;
  states.Q2.activeTimeSeconds = 25;

  // Switch subject to Chemistry Q3 and use calculator + tab switch
  closeOpenVisit(tel, 'MARK_FOR_REVIEW_AND_NEXT', 'A,C', 55);
  switchSubjectBlock(tel, 'Chemistry', 55);
  startVisit(tel, 'Q3', 'SUBJECT_TAB', null, 55);
  states.Q3.visitCount = 1;
  states.Q3.status = 'not_answered';

  recordCalculatorOpenTelemetry(tel, 'Q3', 60);
  recordCalculatorEvaluationTelemetry(tel, 'Q3');
  recordCalculatorCloseTelemetry(tel, 72);

  recordTabHiddenTelemetry(tel, 75);
  recordTabVisibleTelemetry(tel, 82);

  // Q3 numerical committed once on Save
  recordAnswerChange(tel, { questionId: 'Q3', nextValue: '12.5', atSec: 90, questionActiveSec: 28 });
  states.Q3.selectedAnswer = '12.5';
  states.Q3.status = 'answered';
  states.Q3.activeTimeSeconds = 35;

  const startedAt = 1_700_000_000_000;
  const submittedAt = startedAt + 95_000;
  const attempt = evaluateExamAttempt({
    paper,
    session: {
      id: 'active',
      sessionId: 'SES-TEL-1',
      testId: paper.testId,
      paperTitle: paper.title,
      startedAt,
      lastSavedAt: submittedAt,
      remainingSeconds: 3505,
      durationSeconds: 3600,
      allowCalculator: true,
      currentQuestionIndex: 2,
      activeSubject: 'Chemistry',
      strictMode: false,
      strictExitStartedAt: null,
      focusExitCount: 1,
      focusExitEvents: [],
      questionStates: states,
      telemetrySession: tel,
    },
    submittedAt,
    autoSubmitted: false,
    autoSubmitReason: null,
  });

  assert.equal(attempt.questionTelemetry[0].changeOutcome, 'RIGHT_TO_WRONG');
  assert.equal(attempt.questionTelemetry[0].answerTelemetry?.optionChangeCount, 1);
  assert.equal(attempt.questionTelemetry[0].answerTelemetry?.timeToFirstClickSec, 10);
  assert.equal(attempt.questionTelemetry[0].answerTelemetry?.timeAfterLastClickSec, 8);

  assert.equal(attempt.questionTelemetry[1].answerTelemetry?.clearCount, 1);
  assert.equal(attempt.questionTelemetry[1].reviewTelemetry?.markedForReviewCount, 1);
  assert.equal(attempt.questionTelemetry[1].reviewTelemetry?.endedMarkedForReview, true);

  assert.equal(attempt.behaviorSummary?.rightToWrongSwitches, 1);
  assert.equal(attempt.behaviorSummary?.subjectSwitchCount, 1);
  assert.equal(attempt.behaviorSummary?.tabSwitchCount, 1);
  assert.equal(attempt.behaviorSummary?.totalAwaySec, 7);

  assert.equal(attempt.calculatorTelemetry?.enabled, true);
  assert.equal(attempt.calculatorTelemetry?.openCount, 1);
  assert.equal(attempt.calculatorTelemetry?.totalOpenTimeSec, 12);
  assert.equal(attempt.calculatorTelemetry?.evaluationsCount, 1);
  assert.equal(attempt.calculatorTelemetry?.usedOnQuestions.Q3.evaluationsCount, 1);

  const exported = buildResultExportPayload(attempt);
  assert.equal(exported.schemaVersion, '2.0-telemetry');
  assert.equal(exported.testMeta.testId, 'TEL-TEST-01');
  assert.equal(exported.testMeta.timeUsedSec, 95);
  assert.equal(exported.questions.length, 3);
  assert.ok(Array.isArray(exported.rawEventLog) && exported.rawEventLog.length >= 10);
  assert.equal(exported.behaviorSummary.subjectSequence.length, 2);
});

test('classifyChangeOutcome covers cleared, wrong-to-right, and legacy fallback safely', () => {
  const paper = validateAndNormalizePaper(MULTI_TYPE_PAPER_RAW);
  const q1 = paper.questions[0]; // correct: C

  assert.equal(
    classifyChangeOutcome({
      question: q1,
      paper,
      firstSelected: 'C',
      finalSelected: null,
      finalStatus: 'unattempted',
      optionChangeCount: 0,
      clearCount: 1,
    }),
    'CLEARED_FROM_RIGHT'
  );

  assert.equal(
    classifyChangeOutcome({
      question: q1,
      paper,
      firstSelected: 'A',
      finalSelected: null,
      finalStatus: 'unattempted',
      optionChangeCount: 0,
      clearCount: 1,
    }),
    'CLEARED_FROM_WRONG'
  );

  assert.equal(
    classifyChangeOutcome({
      question: q1,
      paper,
      firstSelected: 'A',
      finalSelected: 'C',
      finalStatus: 'correct',
      optionChangeCount: 1,
      clearCount: 0,
    }),
    'WRONG_TO_RIGHT'
  );

  assert.equal(
    classifyChangeOutcome({
      question: q1,
      paper,
      firstSelected: 'C',
      finalSelected: 'C',
      finalStatus: 'correct',
      optionChangeCount: 2,
      clearCount: 0,
    }),
    'RIGHT_TO_RIGHT'
  );

  // Legacy attempt without behaviorSummary resolves cleanly
  const legacyAttempt = evaluateExamAttempt({
    paper,
    session: {
      id: 'active',
      sessionId: 'SES-LEGACY',
      testId: paper.testId,
      paperTitle: paper.title,
      startedAt: 1_700_000_000_000,
      lastSavedAt: 1_700_000_030_000,
      remainingSeconds: 3570,
      durationSeconds: 3600,
      currentQuestionIndex: 0,
      activeSubject: 'Physics',
      strictMode: false,
      strictExitStartedAt: null,
      focusExitCount: 0,
      focusExitEvents: [],
      questionStates: createInitialQuestionStates(paper.questions),
    },
    submittedAt: 1_700_000_030_000,
    autoSubmitted: false,
    autoSubmitReason: null,
  });
  delete legacyAttempt.behaviorSummary;
  const fallbackSummary = resolveAttemptBehaviorSummary(legacyAttempt);
  assert.equal(fallbackSummary.totalQuestions, 3);
  assert.equal(fallbackSummary.visitedCount, 1);
  assert.equal(fallbackSummary.notVisitedCount, 2);
});

test('reconcileRecoveredTelemetryOnMount closes stale tabHiddenAtSec, open calculator, and unsaved drafts on recovery', () => {
  const paper = validateAndNormalizePaper(MULTI_TYPE_PAPER_RAW);
  const states = createInitialQuestionStates(paper.questions);
  const tel = createInitialTelemetrySession({
    questions: paper.questions,
    activeSubject: 'Physics',
    allowCalculator: true,
    questionStates: states,
  });

  // Simulate user clicking MCQ option without saving, opening calculator, and leaving tab before reload
  recordAnswerChange(tel, {
    questionId: 'Q1',
    nextValue: 'B',
    atSec: 20,
    questionActiveSec: 20,
  });
  recordCalculatorOpenTelemetry(tel, 'Q1', 30);
  recordTabHiddenTelemetry(tel, 50);

  const changed = reconcileRecoveredTelemetryOnMount({
    tel,
    questions: paper.questions,
    questionStates: states,
    nowSec: 120,
    lastSavedSec: 50,
    isVisible: true,
  });

  assert.equal(changed, true);
  assert.equal(tel.tabHiddenAtSec, null);
  assert.equal(tel.totalAwaySec, 70);
  assert.equal(tel.calculator.openSinceSec, null);
  assert.equal(tel.calculator.totalOpenTimeSec, 20);
  assert.equal(tel.answersByQuestion.Q1.lastRecordedValue, null);

  // Subsequent tab switch and calculator open after recovery must record normally
  recordTabHiddenTelemetry(tel, 130);
  assert.equal(tel.tabSwitchCount, 2);
  recordCalculatorOpenTelemetry(tel, 'Q1', 135);
  assert.equal(tel.calculator.openCount, 2);
});
