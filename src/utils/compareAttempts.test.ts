import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExamAttempt, OfflineTestAnalysis } from '../types/exam';
import {
  buildAttemptComparison,
  buildUnifiedComparison,
  toComparableFromAttempt,
  toComparableFromOffline,
} from './compareAttempts';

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

test('buildUnifiedComparison compares CBT vs Offline with graceful null timing metrics and chapter insights', () => {
  const cbt = makeAttempt({
    attemptId: 'CBT-1',
    paperTitle: 'Online Mock',
    totalScore: 160,
    maxMarks: 300,
    accuracy: 78,
    totalCorrect: 42,
    totalWrong: 12,
    totalUnattempted: 21,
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
        activeTimeSeconds: 80,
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
        selectedAnswer: 'D',
        correctAnswer: 'D',
        status: 'correct',
        marks: 4,
        activeTimeSeconds: 60,
        visitCount: 1,
        markedForReview: false,
      },
    ],
  });

  const offline: OfflineTestAnalysis = {
    id: 'OFF-1',
    source: 'offline',
    title: 'Coaching GTM',
    testDate: 5000,
    importedAt: 5000,
    totalScore: 184,
    maxMarks: 300,
    accuracy: 85,
    totalCorrect: 48,
    totalWrong: 8,
    totalUnattempted: 19,
    percentile: '98.4%',
    subjects: [
      { subject: 'Physics', score: 68, maxMarks: 100, correct: 18, wrong: 4, unattempted: 3, accuracy: 81.8 },
      { subject: 'Maths', score: 56, maxMarks: 100, correct: 14, wrong: 0, unattempted: 11, accuracy: 100 },
      { subject: 'Chemistry', score: 60, maxMarks: 100, correct: 16, wrong: 4, unattempted: 5, accuracy: 80 },
    ],
    chapters: [
      { subject: 'Physics', chapter: 'Kinematics', accuracy: 50, correct: 1, wrong: 1, unattempted: 0 },
      { subject: 'Chemistry', chapter: 'Thermodynamics', accuracy: 40, correct: 2, wrong: 3, unattempted: 0 },
    ],
    topics: [],
    missedTopics: [],
  };

  const a = toComparableFromAttempt(cbt);
  const b = toComparableFromOffline(offline);
  assert.equal(a.id, 'cbt::CBT-1');
  assert.equal(b.id, 'offline::OFF-1');
  assert.equal(b.avgSecPerAttempted, null);
  assert.equal(b.focusExits, null);
  assert.equal(b.negativeLeak, null);
  assert.equal(b.percentile, 98.4);

  const cmp = buildUnifiedComparison(a, b);
  assert.equal(cmp.deltas.score, 24);
  assert.equal(cmp.deltas.accuracy, 7);
  assert.equal(cmp.deltas.attempted, 2);
  assert.equal(cmp.deltas.correct, 6);
  assert.equal(cmp.deltas.wrong, -4);
  assert.equal(cmp.deltas.unattempted, -2);
  assert.equal(cmp.deltas.avgSecPerAttempted, null);
  assert.equal(cmp.deltas.focusExits, null);
  assert.equal(cmp.deltas.rightToWrong, null);
  assert.equal(cmp.deltas.wrongToRight, null);

  // Normalized Maths -> Mathematics matches cleanly
  assert.deepEqual(cmp.subjects.map((s) => s.subject), ['Physics', 'Chemistry', 'Mathematics']);

  // Kinematics went 0% -> 50% (improved AND recurring weak since both < 70%)
  assert.equal(cmp.improvedChapters[0]?.chapter, 'Kinematics');
  assert.equal(cmp.improvedChapters[0]?.accuracyDelta, 50);
  assert.ok(cmp.recurringWeakChapters.some((c) => c.chapter === 'Kinematics'));
});

test('buildUnifiedComparison handles Offline vs Offline and derives totals from questions when omitted', () => {
  const offA: OfflineTestAnalysis = {
    id: 'OA',
    source: 'offline',
    title: 'Offline A',
    testDate: 1000,
    importedAt: 1000,
    totalScore: 120,
    maxMarks: 300,
    accuracy: 60,
    subjects: [{ subject: 'Physics', score: 40, maxMarks: 100, accuracy: 60 }],
    chapters: [],
    topics: [],
    missedTopics: [],
    questions: [
      { questionId: '1', subject: 'Physics', chapter: 'Optics', status: 'correct' },
      { questionId: '2', subject: 'Physics', chapter: 'Optics', status: 'wrong' },
    ],
  };
  const offB: OfflineTestAnalysis = {
    id: 'OB',
    source: 'offline',
    title: 'Offline B',
    testDate: 2000,
    importedAt: 2000,
    totalScore: 140,
    maxMarks: 300,
    accuracy: 70,
    subjects: [{ subject: 'Physics', score: 50, maxMarks: 100, accuracy: 70 }],
    chapters: [],
    topics: [],
    missedTopics: [],
    questions: [
      { questionId: '1', subject: 'Physics', chapter: 'Optics', status: 'correct' },
      { questionId: '2', subject: 'Physics', chapter: 'Optics', status: 'correct' },
    ],
  };

  const a = toComparableFromOffline(offA);
  const b = toComparableFromOffline(offB);
  assert.equal(a.attempted, 2);
  assert.equal(a.correct, 1);
  assert.equal(a.wrong, 1);
  const cmp = buildUnifiedComparison(a, b);
  assert.equal(cmp.improvedChapters[0]?.chapter, 'Optics');
  assert.equal(cmp.improvedChapters[0]?.accuracyDelta, 50);
  assert.equal(cmp.deltas.negativeLeak, null);
});
