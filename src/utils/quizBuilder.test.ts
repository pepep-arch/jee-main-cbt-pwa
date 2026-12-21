import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExamAttempt, TestPaper } from '../types/exam';
import {
  buildCustomPracticePaper,
  collectQuestionBank,
  filterQuestionBank,
} from './quizBuilder';

function makePaper(id: string, title: string): TestPaper {
  return {
    testId: id,
    title,
    durationMinutes: 60,
    subjects: ['Physics', 'Chemistry'],
    markingScheme: {
      mcq: { correct: 4, wrong: -1 },
      numerical: { correct: 4, wrong: 0 },
    },
    questions: [
      {
        id: 'p1',
        qNo: 1,
        subject: 'Physics',
        section: 'Sec A',
        type: 'MCQ',
        chapter: 'Kinematics',
        topic: 'Projectile Motion',
        questionHtml: 'Time of flight?',
        options: [
          { id: 'A', key: 'A', html: '1s' },
          { id: 'B', key: 'B', html: '2s' },
        ],
        correctAnswer: 'B',
        solutionHtml: '2s',
        sourceTag: 'Mock 1',
      },
      {
        id: 'c1',
        qNo: 2,
        subject: 'Chemistry',
        section: 'Sec A',
        type: 'NUMERICAL',
        chapter: 'General Organic Chemistry',
        topic: 'Resonance',
        questionHtml: 'Count resonance structures.',
        options: [],
        correctAnswer: '4',
        solutionHtml: '4',
        sourceTag: 'Mock 1',
      },
    ],
    importedAt: 1000,
    totalMarks: 8,
    maxMarks: 8,
    mcqCount: 1,
    numericalCount: 1,
  };
}

function makeAttempt(paper: TestPaper): ExamAttempt {
  return {
    attemptId: 'att-1',
    testId: paper.testId,
    paperTitle: paper.title,
    startedAt: 1000,
    submittedAt: 2000,
    totalScore: 3,
    maxMarks: 8,
    accuracy: 50,
    totalCorrect: 1,
    totalWrong: 1,
    totalUnattempted: 0,
    totalTimeSeconds: 120,
    strictMode: false,
    autoSubmitted: false,
    autoSubmitReason: null,
    focusExitCount: 0,
    focusExitEvents: [],
    subjectStats: [],
    questionTelemetry: [
      {
        questionId: 'p1',
        qNo: 1,
        subject: 'Physics',
        section: 'Sec A',
        type: 'MCQ',
        chapter: 'Kinematics',
        topic: 'Projectile Motion',
        selectedAnswer: 'A',
        correctAnswer: 'B',
        status: 'wrong',
        marks: -1,
        activeTimeSeconds: 60,
        visitCount: 1,
        markedForReview: false,
      },
      {
        questionId: 'c1',
        qNo: 2,
        subject: 'Chemistry',
        section: 'Sec A',
        type: 'NUMERICAL',
        chapter: 'GOC',
        topic: 'Resonance',
        selectedAnswer: '4',
        correctAnswer: '4',
        status: 'correct',
        marks: 4,
        activeTimeSeconds: 60,
        visitCount: 1,
        markedForReview: false,
      },
    ],
    paperSnapshot: paper,
  };
}

test('collectQuestionBank deduplicates questions and flags weak questions accurately', () => {
  const paper = makePaper('T1', 'Mock 1');
  const attempt = makeAttempt(paper);
  const bank = collectQuestionBank([paper], [attempt]);

  assert.equal(bank.length, 2);
  const phys = bank.find((q) => q.subject === 'Physics');
  const chem = bank.find((q) => q.subject === 'Chemistry');
  assert.ok(phys);
  assert.ok(chem);
  assert.equal(phys.isWeak, true);
  assert.equal(phys.timesMissed, 1);
  assert.equal(chem.isWeak, false);
});

test('filterQuestionBank and buildCustomPracticePaper filter by weak-only, subject, and type', () => {
  const paper = makePaper('T1', 'Mock 1');
  const attempt = makeAttempt(paper);
  const bank = collectQuestionBank([paper], [attempt]);

  const weakOnly = filterQuestionBank(bank, {
    mode: 'weak_only',
    subjects: [],
    chapterKeys: [],
    types: [],
  });
  assert.equal(weakOnly.length, 1);
  assert.equal(weakOnly[0].subject, 'Physics');

  const quiz = buildCustomPracticePaper(
    bank,
    {
      mode: 'all',
      subjects: ['Chemistry'],
      chapterKeys: [],
      types: ['NUMERICAL'],
      count: 10,
      durationMinutes: 15,
      shuffle: true,
      seed: 42,
    },
    9999
  );
  assert.equal(quiz.testId, 'CUSTOMQUIZ-9999');
  assert.equal(quiz.questions.length, 1);
  assert.equal(quiz.questions[0].subject, 'Chemistry');
  assert.equal(quiz.durationMinutes, 15);
  assert.equal(quiz.numericalCount, 1);
});

test('buildCustomPracticePaper throws friendly error when zero questions match', () => {
  const paper = makePaper('T1', 'Mock 1');
  const bank = collectQuestionBank([paper], []);
  assert.throws(() =>
    buildCustomPracticePaper(bank, {
      mode: 'weak_only',
      subjects: [],
      chapterKeys: [],
      types: [],
      count: 5,
      durationMinutes: null,
    })
  );
});
