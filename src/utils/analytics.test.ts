import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExamAttempt, TestPaper } from '../types/exam';
import {
  classifyMasteryBand,
  computeCrossAttemptAnalytics,
  filterRowsBySubject,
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
