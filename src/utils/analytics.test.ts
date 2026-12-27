import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExamAttempt, OfflineTestAnalysis, TestPaper } from '../types/exam';
import {
  classifyMasteryBand,
  clearAnalyticsCache,
  computeCrossAttemptAnalytics,
  computeFocusRecommendations,
  filterByTimeWindow,
  filterCombinedByTimeWindow,
  filterRowsBySubject,
  normalizeChapterKey,
} from './analytics';

function dummyPaper(): TestPaper {
  return {
    testId: 'P1',
    title: 'Paper 1',
    durationMinutes: 60,
    subjects: ['Physics', 'Maths'],
    markingScheme: { mcq: { correct: 4, wrong: -1 }, numerical: { correct: 4, wrong: 0 } },
    questions: [],
    importedAt: 1,
    totalMarks: 16,
    mcqCount: 4,
    numericalCount: 0,
  };
}

function makeAttempt(id: string, ts: number, rows: ExamAttempt['questionTelemetry']): ExamAttempt {
  const paper = dummyPaper();
  return {
    attemptId: id,
    testId: paper.testId,
    paperTitle: `Mock ${id}`,
    startedAt: ts - 1000,
    submittedAt: ts,
    totalScore: rows.reduce((s, r) => s + r.marks, 0),
    maxMarks: 16,
    accuracy: 50,
    totalCorrect: rows.filter((r) => r.status === 'correct').length,
    totalWrong: rows.filter((r) => r.status === 'wrong').length,
    totalUnattempted: rows.filter((r) => r.status === 'unattempted').length,
    totalTimeSeconds: 300,
    strictMode: false,
    autoSubmitted: false,
    autoSubmitReason: null,
    focusExitCount: 0,
    focusExitEvents: [],
    subjectStats: [
      {
        subject: 'Physics',
        score: rows.filter((r) => r.subject === 'Physics').reduce((s, r) => s + r.marks, 0),
        maxMarks: 8,
        correct: rows.filter((r) => r.subject === 'Physics' && r.status === 'correct').length,
        wrong: rows.filter((r) => r.subject === 'Physics' && r.status === 'wrong').length,
        unattempted: rows.filter((r) => r.subject === 'Physics' && r.status === 'unattempted').length,
        accuracy: 50,
        activeTimeSeconds: 120,
      },
      {
        subject: 'Maths',
        score: rows.filter((r) => r.subject === 'Maths').reduce((s, r) => s + r.marks, 0),
        maxMarks: 8,
        correct: rows.filter((r) => r.subject === 'Maths' && r.status === 'correct').length,
        wrong: rows.filter((r) => r.subject === 'Maths' && r.status === 'wrong').length,
        unattempted: rows.filter((r) => r.subject === 'Maths' && r.status === 'unattempted').length,
        accuracy: 50,
        activeTimeSeconds: 180,
      },
    ],
    questionTelemetry: rows,
    paperSnapshot: paper,
  };
}

test('computeCrossAttemptAnalytics aggregates overall and subject-wise chapter/topic stats', () => {
  const att1 = makeAttempt('a1', 1000, [
    {
      questionId: 'q1', qNo: 1, subject: 'Physics', section: 'A', type: 'MCQ',
      chapter: 'Electrostatics', topic: 'Gauss Law',
      selectedAnswer: 'A', correctAnswer: 'A', status: 'correct', marks: 4, maxMarks: 4,
      activeTimeSeconds: 40, visitCount: 1, markedForReview: false,
    },
    {
      questionId: 'q2', qNo: 2, subject: 'Maths', section: 'A', type: 'MCQ',
      chapter: 'Calculus', topic: 'Limits',
      selectedAnswer: 'B', correctAnswer: 'A', status: 'wrong', marks: -1, maxMarks: 4,
      activeTimeSeconds: 100, visitCount: 2, markedForReview: false,
    },
  ]);

  const att2 = makeAttempt('a2', 2000, [
    {
      questionId: 'q1', qNo: 1, subject: 'Physics', section: 'A', type: 'MCQ',
      chapter: 'Electrostatics', topic: 'Gauss Law',
      selectedAnswer: 'A', correctAnswer: 'A', status: 'correct', marks: 4, maxMarks: 4,
      activeTimeSeconds: 60, visitCount: 1, markedForReview: false,
    },
    {
      questionId: 'q2', qNo: 2, subject: 'Maths', section: 'A', type: 'MCQ',
      chapter: 'Calculus', topic: 'Limits',
      selectedAnswer: 'B', correctAnswer: 'A', status: 'wrong', marks: -1, maxMarks: 4,
      activeTimeSeconds: 80, visitCount: 1, markedForReview: false,
    },
  ]);

  const res = computeCrossAttemptAnalytics([att1, att2]);
  assert.equal(res.attemptCount, 2);
  assert.equal(res.totalQuestionsPracticed, 4);
  assert.deepEqual(res.subjects, ['Physics', 'Maths']);
  assert.equal(res.weakestChapter?.chapter, 'Calculus');
  assert.equal(res.weakestChapter?.accuracy, 0);
  assert.equal(res.weakestTopic?.topic, 'Limits');

  const physicsChapters = filterRowsBySubject(res.chapterRows, 'Physics');
  assert.equal(physicsChapters.length, 1);
  assert.equal(physicsChapters[0].accuracy, 100);
  assert.equal(physicsChapters[0].band, 'strong');
  assert.equal(classifyMasteryBand(0, 0), 'unattempted');
  assert.equal(classifyMasteryBand(49, 2), 'weak');
  assert.equal(classifyMasteryBand(60, 2), 'developing');
  assert.equal(classifyMasteryBand(80, 2), 'strong');
});

test('normalizeChapterKey merges common JEE chapter aliases and merges analytics rows', () => {
  assert.equal(normalizeChapterKey('3D Geometry'), normalizeChapterKey('Three Dimensional Geometry'));
  assert.equal(normalizeChapterKey('  P&C  '), normalizeChapterKey('Permutations & Combinations'));
  assert.equal(normalizeChapterKey('Permutations & Combinations'), normalizeChapterKey('permutations and combinations'));
  assert.equal(normalizeChapterKey('EM Waves'), normalizeChapterKey('Electromagnetic Waves'));
  assert.equal(normalizeChapterKey('GOC'), normalizeChapterKey('General Organic Chemistry'));
  assert.equal(normalizeChapterKey('AOD'), normalizeChapterKey('Applications of Derivatives'));

  const att1 = makeAttempt('norm1', 1000, [
    {
      questionId: 'q1', qNo: 1, subject: 'Maths', section: 'A', type: 'MCQ',
      chapter: '3D Geometry', topic: 'Lines',
      selectedAnswer: 'A', correctAnswer: 'B', status: 'wrong', marks: -1, maxMarks: 4,
      activeTimeSeconds: 90, visitCount: 1, markedForReview: false,
    },
    {
      questionId: 'q2', qNo: 2, subject: 'Maths', section: 'A', type: 'MCQ',
      chapter: 'P&C', topic: 'Arrangements',
      selectedAnswer: 'A', correctAnswer: 'A', status: 'correct', marks: 4, maxMarks: 4,
      activeTimeSeconds: 60, visitCount: 1, markedForReview: false,
    },
  ]);

  const att2 = makeAttempt('norm2', 2000, [
    {
      questionId: 'q3', qNo: 1, subject: 'Maths', section: 'A', type: 'MCQ',
      chapter: 'Three Dimensional Geometry', topic: 'Planes',
      selectedAnswer: 'B', correctAnswer: 'B', status: 'correct', marks: 4, maxMarks: 4,
      activeTimeSeconds: 110, visitCount: 1, markedForReview: false,
    },
    {
      questionId: 'q4', qNo: 2, subject: 'Maths', section: 'A', type: 'MCQ',
      chapter: 'Permutations & Combinations', topic: 'Combinations',
      selectedAnswer: 'C', correctAnswer: 'C', status: 'correct', marks: 4, maxMarks: 4,
      activeTimeSeconds: 80, visitCount: 1, markedForReview: false,
    },
  ]);

  const res = computeCrossAttemptAnalytics([att1, att2]);
  const mathChapters = filterRowsBySubject(res.chapterRows, 'Maths');
  assert.equal(mathChapters.length, 2);

  const merged3d = mathChapters.find((c) => c.normalizedKey === 'three dimensional geometry');
  assert.ok(merged3d);
  assert.equal(merged3d.questionsCount, 2);
  assert.equal(merged3d.accuracy, 50);
  // Early attempt 0% -> recent attempt 100% => +100 delta
  assert.equal(merged3d.accuracyDelta, 100);

  const mergedPnc = mathChapters.find((c) => c.normalizedKey === 'permutations and combinations');
  assert.ok(mergedPnc);
  assert.equal(mergedPnc.questionsCount, 2);
  assert.equal(mergedPnc.chapter, 'Permutations & Combinations');
});

test('filterByTimeWindow and filterCombinedByTimeWindow support Last 5 Tests and Last 30 Days', () => {
  const day = 86_400_000;
  const now = 1_800_000_000_000;
  const items = [1, 2, 3, 4, 5, 6, 7].map((i) => ({ id: i, ts: now - i * 10 * day }));

  assert.equal(filterByTimeWindow(items, 'all', (x) => x.ts, now).length, 7);

  const last5 = filterByTimeWindow(items, 'last_5', (x) => x.ts, now);
  assert.deepEqual(
    last5.map((x) => x.id),
    [1, 2, 3, 4, 5]
  );

  const last30 = filterByTimeWindow(items, 'last_30_days', (x) => x.ts, now);
  assert.deepEqual(
    last30.map((x) => x.id),
    [1, 2, 3]
  );

  const cbtAttempts = [
    makeAttempt('c1', now - 1 * day, []),
    makeAttempt('c2', now - 3 * day, []),
    makeAttempt('c3', now - 5 * day, []),
    makeAttempt('c4', now - 40 * day, []),
  ];
  const offStub = (id: string, ts: number) =>
    ({ id, testDate: ts } as OfflineTestAnalysis);
  const offline = [
    offStub('o1', now - 2 * day),
    offStub('o2', now - 4 * day),
    offStub('o3', now - 6 * day),
  ];

  // Top 5 combined across CBT + Offline = days 1,2,3,4,5 => c1,c2,c3 and o1,o2
  const combined5 = filterCombinedByTimeWindow(cbtAttempts, offline, 'last_5', now);
  assert.equal(combined5.attempts.length, 3);
  assert.equal(combined5.offlineAnalyses.length, 2);
  assert.deepEqual(
    combined5.attempts.map((a) => a.attemptId).sort(),
    ['c1', 'c2', 'c3']
  );
  assert.deepEqual(
    combined5.offlineAnalyses.map((o) => o.id).sort(),
    ['o1', 'o2']
  );

  const combined30 = filterCombinedByTimeWindow(cbtAttempts, offline, 'last_30_days', now);
  assert.equal(combined30.attempts.length, 3);
  assert.equal(combined30.offlineAnalyses.length, 3);
});

test('negative-marking leak, speed quadrants, and LRU memoization cache work accurately', () => {
  clearAnalyticsCache();
  const att = makeAttempt('leak1', 5000, [
    // Fast & Correct
    {
      questionId: 'q1', qNo: 1, subject: 'Physics', section: 'A', type: 'MCQ',
      chapter: 'Kinematics', topic: 'Vectors',
      selectedAnswer: 'A', correctAnswer: 'A', status: 'correct', marks: 4, maxMarks: 4,
      activeTimeSeconds: 60, visitCount: 1, markedForReview: false,
    },
    // Slow & Correct (Physics threshold is 150s)
    {
      questionId: 'q2', qNo: 2, subject: 'Physics', section: 'A', type: 'MCQ',
      chapter: 'Rotation', topic: 'Torque',
      selectedAnswer: 'B', correctAnswer: 'B', status: 'correct', marks: 4, maxMarks: 4,
      activeTimeSeconds: 180, visitCount: 2, markedForReview: false,
    },
    // Fast & Wrong (penalized -1)
    {
      questionId: 'q3', qNo: 3, subject: 'Maths', section: 'A', type: 'MCQ',
      chapter: 'Matrices', topic: 'Determinants',
      selectedAnswer: 'A', correctAnswer: 'C', status: 'wrong', marks: -1, maxMarks: 4,
      activeTimeSeconds: 45, visitCount: 1, markedForReview: false,
    },
    // Slow & Wrong (penalized -1; Maths threshold is 210s)
    {
      questionId: 'q4', qNo: 4, subject: 'Maths', section: 'A', type: 'MCQ',
      chapter: 'Integration', topic: 'Definite',
      selectedAnswer: 'D', correctAnswer: 'B', status: 'wrong', marks: -1, maxMarks: 4,
      activeTimeSeconds: 240, visitCount: 2, markedForReview: false,
    },
    // Numerical Wrong (0 negative marking — should NOT inflate negative penalty count)
    {
      questionId: 'q5', qNo: 5, subject: 'Physics', section: 'B', type: 'NUMERICAL',
      chapter: 'Optics', topic: 'Lens',
      selectedAnswer: '5', correctAnswer: '6', status: 'wrong', marks: 0, maxMarks: 4,
      activeTimeSeconds: 180, visitCount: 1, markedForReview: false,
    },
  ]);

  const first = computeCrossAttemptAnalytics([att]);
  assert.equal(first.negativeLeak.totalMarksLost, 2);
  assert.equal(first.negativeLeak.wrongNegativeCount, 2);
  assert.equal(first.negativeLeak.wrongTotalCount, 3);
  assert.equal(first.negativeLeak.currentScore, 6);
  assert.equal(first.negativeLeak.potentialScoreWithoutNegatives, 8);
  assert.equal(first.negativeLeak.worstSubject?.subject, 'Maths');
  assert.equal(first.negativeLeak.worstSubject?.marksLost, 2);

  assert.equal(first.quadrants.fastCorrect, 1);
  assert.equal(first.quadrants.slowCorrect, 1);
  assert.equal(first.quadrants.fastWrong, 1);
  assert.equal(first.quadrants.slowWrong, 2);
  assert.equal(first.quadrants.totalClassified, 5);

  // Passing a brand-new array wrapping the same attempt object hits the LRU cache
  const second = computeCrossAttemptAnalytics([att]);
  assert.strictEqual(second, first);
});

test('computeFocusRecommendations ranks weak chapters and topics using accuracy and time spent', () => {
  const att = makeAttempt('focus1', 6000, [
    {
      questionId: 'q1', qNo: 1, subject: 'Physics', section: 'A', type: 'MCQ',
      chapter: 'Rotation', topic: 'Rolling Motion',
      selectedAnswer: 'A', correctAnswer: 'B', status: 'wrong', marks: -1, maxMarks: 4,
      activeTimeSeconds: 220, visitCount: 2, markedForReview: false,
    },
    {
      questionId: 'q2', qNo: 2, subject: 'Physics', section: 'A', type: 'MCQ',
      chapter: 'Kinematics', topic: 'Relative Velocity',
      selectedAnswer: 'A', correctAnswer: 'C', status: 'wrong', marks: -1, maxMarks: 4,
      activeTimeSeconds: 40, visitCount: 1, markedForReview: false,
    },
    {
      questionId: 'q3', qNo: 3, subject: 'Maths', section: 'A', type: 'MCQ',
      chapter: 'Vectors', topic: 'Scalar Triple Product',
      selectedAnswer: '', correctAnswer: 'D', status: 'unattempted', marks: 0, maxMarks: 4,
      activeTimeSeconds: 15, visitCount: 1, markedForReview: false,
    },
    {
      questionId: 'q4', qNo: 4, subject: 'Chemistry', section: 'A', type: 'MCQ',
      chapter: 'Mole Concept', topic: 'Molarity',
      selectedAnswer: 'A', correctAnswer: 'A', status: 'correct', marks: 4, maxMarks: 4,
      activeTimeSeconds: 30, visitCount: 1, markedForReview: false,
    },
  ]);

  const analytics = computeCrossAttemptAnalytics([att]);
  const summary = computeFocusRecommendations(analytics);

  assert.equal(summary.weakChapters.length, 3);
  assert.equal(summary.weakChapters[0].chapter, 'Rotation');
  assert.equal(summary.weakChapters[0].reason, 'time_sink');
  assert.equal(summary.focusTopics[0].topic, 'Rolling Motion');
  assert.ok(summary.weakChapters.some((c) => c.chapter === 'Kinematics' && c.reason === 'fast_errors'));
  assert.ok(summary.weakChapters.some((c) => c.chapter === 'Vectors' && c.reason === 'skipped_often'));
  assert.ok(!summary.weakChapters.some((c) => c.chapter === 'Mole Concept'));
  assert.equal(summary.totalTimeOnWeakChaptersSec, 275);
});


