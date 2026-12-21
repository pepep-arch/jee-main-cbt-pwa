import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExamAttempt } from '../types/exam';
import { buildAttemptComparison } from './compareAttempts';

function makeAttempt(overrides: Partial<ExamAttempt> = {}): ExamAttempt {
  return {
    attemptId: 'ATT-1',
    testId: 'T1',
    paperTitle: 'Mock 1',
    startedAt: 1000,
    submittedAt: 2000,
    totalScore: 150,
    maxMarks: 300,
    accuracy: 75,
    totalCorrect: 40,
    totalWrong: 10,
    totalUnattempted: 25,
    totalTimeSeconds: 9000,
    totalActiveQuestionTimeSeconds: 7500,
    strictMode: false,
    autoSubmitted: false,
    autoSubmitReason: null,
    focusExitCount: 2,
    focusExitEvents: [],
    subjectStats: [
      { subject: 'Physics', score: 60, maxMarks: 100, correct: 16, wrong: 4, unattempted: 5, accuracy: 80, activeTimeSeconds: 2500 },
      { subject: 'Chemistry', score: 50, maxMarks: 100, correct: 14, wrong: 6, unattempted: 5, accuracy: 70, activeTimeSeconds: 2200 },
      { subject: 'Mathematics', score: 40, maxMarks: 100, correct: 10, wrong: 0, unattempted: 15, accuracy: 100, activeTimeSeconds: 2800 },
    ],
    questionTelemetry: [
      {
        questionId: 'q1',
        qNo: 1,
        subject: 'Physics',
        section: 'A',
        type: 'MCQ',
        chapter: 'Kinematics',
        topic: 'Motion',
        selectedAnswer: 'B',
        correctAnswer: 'A',
        status: 'wrong',
        marks: -1,
        activeTimeSeconds: 100,
        visitCount: 1,
        markedForReview: false,
      },
      {
        questionId: 'q2',
        qNo: 2,
        subject: 'Chemistry',
        section: 'A',
        type: 'MCQ',
        chapter: 'Thermodynamics',
        topic: 'Entropy',
        selectedAnswer: 'C',
        correctAnswer: 'D',
        status: 'wrong',
        marks: -1,
        activeTimeSeconds: 90,
        visitCount: 1,
        markedForReview: false,
      },
    ],
    paperSnapshot: {
      testId: 'T1',
      title: 'Mock 1',
      durationMinutes: 180,
      subjects: ['Physics', 'Chemistry', 'Mathematics'],
      markingScheme: { mcq: { correct: 4, wrong: -1 }, numerical: { correct: 4, wrong: -1 } },
      questions: [],
      importedAt: 1000,
      totalMarks: 300,
      mcqCount: 60,
      numericalCount: 15,
    },
    ...overrides,
  };
}

test('buildAttemptComparison calculates overall, subject, and leak deltas accurately', () => {
  const a = makeAttempt({ attemptId: 'A', paperTitle: 'Mock A', totalScore: 150, accuracy: 75, focusExitCount: 2 });
  const b = makeAttempt({
    attemptId: 'B',
    paperTitle: 'Mock B',
    totalScore: 182,
    accuracy: 84,
    totalCorrect: 47,
    totalWrong: 5,
    focusExitCount: 0,
    subjectStats: [
      { subject: 'Physics', score: 72, maxMarks: 100, correct: 19, wrong: 4, unattempted: 2, accuracy: 82.6, activeTimeSeconds: 2400 },
      { subject: 'Chemistry', score: 62, maxMarks: 100, correct: 16, wrong: 2, unattempted: 7, accuracy: 88.9, activeTimeSeconds: 2100 },
      { subject: 'Mathematics', score: 48, maxMarks: 100, correct: 12, wrong: 0, unattempted: 13, accuracy: 100, activeTimeSeconds: 2700 },
    ],
    questionTelemetry: [a.questionTelemetry[0]], // only -1 leak instead of -2
  });

  const cmp = buildAttemptComparison(a, b);
  assert.equal(cmp.deltas.score, 32);
  assert.equal(cmp.deltas.accuracy, 9);
  assert.equal(cmp.deltas.focusExits, -2);
  assert.equal(cmp.a.negativeLeak, 2);
  assert.equal(cmp.b.negativeLeak, 1);
  assert.equal(cmp.deltas.negativeLeak, -1);
  assert.equal(cmp.a.percentile, null);
  assert.equal(cmp.b.percentile, null);
  assert.equal(cmp.deltas.percentile, null);
  assert.deepEqual(cmp.subjects.map((s) => s.subject), ['Physics', 'Chemistry', 'Mathematics']);
  assert.equal(cmp.subjects[0].scoreDelta, 12);
  assert.ok(cmp.takeaways.some((t) => t.includes('+32')));
  assert.ok(cmp.takeaways.some((t) => t.includes('saving 1 marks')));

  // With embedded paper JSON percentileData on both attempts
  const pctData = {
    label: 'Test Shift',
    points: [
      { marks: 200, percentile: 99.2 },
      { marks: 100, percentile: 91.2 },
    ],
  };
  const aWithPct = makeAttempt({
    attemptId: 'AP',
    totalScore: 150,
    paperSnapshot: { ...a.paperSnapshot, percentileData: pctData },
  });
  const bWithPct = makeAttempt({
    attemptId: 'BP',
    totalScore: 200,
    paperSnapshot: { ...b.paperSnapshot, percentileData: pctData },
  });
  const cmpPct = buildAttemptComparison(aWithPct, bWithPct);
  assert.equal(cmpPct.a.percentile, 95.2);
  assert.equal(cmpPct.b.percentile, 99.2);
  assert.equal(cmpPct.deltas.percentile, 4);
});
