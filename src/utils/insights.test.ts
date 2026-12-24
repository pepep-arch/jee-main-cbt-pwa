import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExamAttempt, QuestionTelemetry } from '../types/exam';
import {
  computeSubjectOrderInsights,
  computeTimeSinkTraps,
  deriveAttemptSubjectOrder,
  filterAttemptsForAnalysis,
  splitStringIntoChunks,
} from './insights';

function makeAttempt(overrides: Partial<ExamAttempt> = {}): ExamAttempt {
  return {
    attemptId: overrides.attemptId ?? 'att-1',
    testId: overrides.testId ?? 'test-1',
    paperTitle: overrides.paperTitle ?? 'Mock 1',
    startedAt: 0,
    submittedAt: overrides.submittedAt ?? 1000,
    totalScore: overrides.totalScore ?? 120,
    maxMarks: overrides.maxMarks ?? 300,
    accuracy: overrides.accuracy ?? 75,
    totalCorrect: 32,
    totalWrong: 8,
    totalUnattempted: 35,
    totalTimeSeconds: 7200,
    strictMode: false,
    includeInAnalysis: overrides.includeInAnalysis,
    autoSubmitted: false,
    autoSubmitReason: null,
    focusExitCount: 0,
    focusExitEvents: [],
    subjectStats: [],
    questionTelemetry: overrides.questionTelemetry ?? [],
    behaviorSummary: overrides.behaviorSummary,
    paperSnapshot: {
      testId: 'test-1',
      title: 'Mock 1',
      durationMinutes: 180,
      subjects: ['Physics', 'Chemistry', 'Mathematics'],
      markingScheme: {
        mcq: { correct: 4, wrong: -1 },
        numerical: { correct: 4, wrong: 0 },
      },
      questions: [],
      importedAt: 0,
      totalMarks: 300,
      mcqCount: 0,
      numericalCount: 0,
    },
  };
}

function makeQ(overrides: Partial<QuestionTelemetry>): QuestionTelemetry {
  return {
    questionId: overrides.questionId ?? 'q1',
    qNo: overrides.qNo ?? 1,
    subject: overrides.subject ?? 'Physics',
    section: 'A',
    type: 'MCQ',
    chapter: overrides.chapter ?? 'Kinematics',
    topic: overrides.topic ?? 'Projectile',
    selectedAnswer: overrides.selectedAnswer ?? '',
    correctAnswer: 'A',
    status: overrides.status ?? 'wrong',
    marks: overrides.marks ?? -1,
    maxMarks: overrides.maxMarks ?? 4,
    activeTimeSeconds: overrides.activeTimeSeconds ?? 180,
    visitCount: overrides.visitCount ?? 2,
    markedForReview: false,
    visitTelemetry: overrides.visitTelemetry,
  };
}

test('splitStringIntoChunks splits accurately and reassembles identically', () => {
  const payload = 'A'.repeat(550_000) + 'B'.repeat(550_000) + 'C'.repeat(12345);
  const chunks = splitStringIntoChunks(payload, 550_000);
  assert.equal(chunks.length, 3);
  assert.equal(chunks.join(''), payload);
  assert.equal(chunks[0].length, 550_000);
  assert.equal(chunks[2].length, 12345);
});

test('filterAttemptsForAnalysis defaults missing flag to included and excludes explicit false', () => {
  const a1 = makeAttempt({ attemptId: 'a1' });
  const a2 = makeAttempt({ attemptId: 'a2', includeInAnalysis: true });
  const a3 = makeAttempt({ attemptId: 'a3', includeInAnalysis: false });
  const result = filterAttemptsForAnalysis([a1, a2, a3]);
  assert.deepEqual(
    result.map((a) => a.attemptId),
    ['a1', 'a2']
  );
});

test('computeTimeSinkTraps flags >150s wrong/unattempted, excludes correct/excluded attempts, and computes marks', () => {
  const included = makeAttempt({
    attemptId: 'inc',
    questionTelemetry: [
      makeQ({ questionId: 'w1', qNo: 1, subject: 'Physics', status: 'wrong', activeTimeSeconds: 200, marks: -1, maxMarks: 4 }),
      makeQ({ questionId: 'u1', qNo: 2, subject: 'Mathematics', status: 'unattempted', activeTimeSeconds: 180, marks: 0, maxMarks: 4 }),
      makeQ({ questionId: 'c1', qNo: 3, subject: 'Chemistry', status: 'correct', activeTimeSeconds: 300, marks: 4, maxMarks: 4 }),
      makeQ({ questionId: 'fast', qNo: 4, subject: 'Physics', status: 'wrong', activeTimeSeconds: 150, marks: -1, maxMarks: 4 }),
    ],
  });
  const excluded = makeAttempt({
    attemptId: 'exc',
    includeInAnalysis: false,
    questionTelemetry: [
      makeQ({ questionId: 'ignored', qNo: 9, subject: 'Physics', status: 'wrong', activeTimeSeconds: 500 }),
    ],
  });

  const summary = computeTimeSinkTraps([included, excluded]);
  assert.equal(summary.trapCount, 2);
  assert.equal(summary.totalSecondsLost, 380);
  assert.equal(summary.estimatedRecoverableMarks, 9); // (4 - (-1)) + 4
  assert.equal(summary.items[0].questionId, 'w1');

  const phyOnly = computeTimeSinkTraps([included, excluded], { subject: 'Physics' });
  assert.equal(phyOnly.trapCount, 1);
  assert.equal(phyOnly.items[0].subject, 'Physics');
});

test('deriveAttemptSubjectOrder prefers behaviorSummary.subjectSequence and falls back to visitTelemetry', () => {
  const withSeq = makeAttempt({
    behaviorSummary: {
      totalQuestions: 3,
      visitedCount: 3,
      notVisitedCount: 0,
      totalVisits: 3,
      totalOptionChanges: 0,
      totalClears: 0,
      rightToWrongSwitches: 0,
      wrongToRightSwitches: 0,
      wrongToWrongSwitches: 0,
      clearedFromRight: 0,
      subjectSwitchCount: 2,
      subjectSequence: [
        { subject: 'Chemistry', enteredAtSec: 0, exitedAtSec: 1200, durationSec: 1200 },
        { subject: 'Physics', enteredAtSec: 1200, exitedAtSec: 3600, durationSec: 2400 },
        { subject: 'Mathematics', enteredAtSec: 3600, exitedAtSec: 7200, durationSec: 3600 },
      ],
      avgTimeCorrectSec: null,
      avgTimeIncorrectSec: null,
      avgTimeSkippedSec: null,
      wastedTimeSec: 0,
      tabSwitchCount: 0,
      totalAwaySec: 0,
    },
  });
  assert.deepEqual(deriveAttemptSubjectOrder(withSeq), ['Chemistry', 'Physics', 'Mathematics']);

  const withVisits = makeAttempt({
    questionTelemetry: [
      makeQ({
        questionId: 'm1',
        subject: 'Mathematics',
        visitTelemetry: {
          visits: [
            {
              visitNo: 1,
              enteredAtSec: 400,
              exitedAtSec: 500,
              durationSec: 100,
              entryMethod: 'SUBJECT_TAB',
              exitAction: 'SAVE_AND_NEXT',
              optionAtEntry: null,
              optionAtExit: 'A',
            },
          ],
          globalVisitSteps: [2],
        },
      }),
      makeQ({
        questionId: 'c1',
        subject: 'Chemistry',
        visitTelemetry: {
          visits: [
            {
              visitNo: 1,
              enteredAtSec: 0,
              exitedAtSec: 100,
              durationSec: 100,
              entryMethod: 'TEST_START',
              exitAction: 'SUBJECT_SWITCH',
              optionAtEntry: null,
              optionAtExit: 'B',
            },
          ],
          globalVisitSteps: [1],
        },
      }),
    ],
  });
  assert.deepEqual(deriveAttemptSubjectOrder(withVisits), ['Chemistry', 'Mathematics']);
});

test('computeSubjectOrderInsights groups sequences and respects includeInAnalysis', () => {
  const mkSeq = (id: string, seq: string[], totalScore: number, accuracy: number, inc = true) =>
    makeAttempt({
      attemptId: id,
      includeInAnalysis: inc,
      totalScore,
      maxMarks: 300,
      accuracy,
      behaviorSummary: {
        totalQuestions: 75,
        visitedCount: 75,
        notVisitedCount: 0,
        totalVisits: 75,
        totalOptionChanges: 0,
        totalClears: 0,
        rightToWrongSwitches: 0,
        wrongToRightSwitches: 0,
        wrongToWrongSwitches: 0,
        clearedFromRight: 0,
        subjectSwitchCount: 2,
        subjectSequence: seq.map((subject, i) => ({
          subject,
          enteredAtSec: i * 1000,
          exitedAtSec: (i + 1) * 1000,
          durationSec: 1000,
        })),
        avgTimeCorrectSec: null,
        avgTimeIncorrectSec: null,
        avgTimeSkippedSec: null,
        wastedTimeSec: 0,
        tabSwitchCount: 0,
        totalAwaySec: 0,
      },
    });

  const single = computeSubjectOrderInsights([mkSeq('1', ['Chemistry', 'Physics', 'Mathematics'], 180, 80)]);
  assert.equal(single.hasEnoughData, false);

  const insights = computeSubjectOrderInsights([
    mkSeq('1', ['Chemistry', 'Physics', 'Mathematics'], 200, 84),
    mkSeq('2', ['Chemistry', 'Physics', 'Mathematics'], 180, 80),
    mkSeq('3', ['Physics', 'Chemistry', 'Mathematics'], 140, 70),
    mkSeq('4', ['Mathematics', 'Physics', 'Chemistry'], 290, 99, false),
  ]);
  assert.equal(insights.hasEnoughData, true);
  assert.equal(insights.rows.length, 2);
  assert.equal(insights.bestRow?.label, 'Chem → Phy → Math');
  assert.equal(insights.bestRow?.avgScore, 190);
  assert.equal(insights.bestRow?.attemptCount, 2);
});

test('computeTimeSinkTraps supports subject-aware thresholds and case/alias-insensitive filtering', () => {
  const att = makeAttempt({
    attemptId: 'sa-1',
    questionTelemetry: [
      makeQ({ questionId: 'chem-trap', subject: 'Chemistry', status: 'wrong', activeTimeSeconds: 110 }),
      makeQ({ questionId: 'math-ok', subject: 'Mathematics', status: 'wrong', activeTimeSeconds: 185 }),
      makeQ({ questionId: 'math-trap', subject: 'Maths', status: 'wrong', activeTimeSeconds: 225 }),
    ],
  });
  const res = computeTimeSinkTraps([att], { subjectAware: true });
  assert.deepEqual(
    res.items.map((i) => i.questionId).sort(),
    ['chem-trap', 'math-trap']
  );
  const mathOnly = computeTimeSinkTraps([att], { subject: 'Mathematics', subjectAware: true });
  assert.equal(mathOnly.trapCount, 1);
  assert.equal(mathOnly.items[0].questionId, 'math-trap');
});
