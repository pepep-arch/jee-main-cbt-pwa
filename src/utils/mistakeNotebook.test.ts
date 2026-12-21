import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExamAttempt, MistakeMeta, TestPaper } from '../types/exam';
import {
  buildMistakeMetaId,
  buildMistakeNotebook,
  buildReattemptPaper,
  computeDailyDrillQueue,
  computeMistakeSummary,
  filterMistakeItems,
} from './mistakeNotebook';

function makePaper(): TestPaper {
  return {
    testId: 'T-01',
    title: 'Sample Mock',
    durationMinutes: 60,
    subjects: ['Physics', 'Chemistry'],
    markingScheme: {
      mcq: { correct: 4, wrong: -1 },
      numerical: { correct: 4, wrong: 0 },
    },
    questions: [
      {
        id: 'q1',
        qNo: 1,
        subject: 'Physics',
        section: 'A',
        type: 'MCQ',
        chapter: 'Kinematics',
        topic: 'Projectile',
        sourceTag: 'Sample',
        questionHtml: '<p>Range formula?</p>',
        options: [
          { id: 'A', key: 'A', html: 'u^2/g' },
          { id: 'B', key: 'B', html: '2u/g' },
        ],
        correctAnswer: 'A',
        solutionHtml: '<p>Max range at 45 deg</p>',
      },
      {
        id: 'q2',
        qNo: 2,
        subject: 'Chemistry',
        section: 'A',
        type: 'MCQ',
        chapter: 'Thermodynamics',
        topic: 'Enthalpy',
        sourceTag: 'Sample',
        questionHtml: '<p>Exothermic delta H?</p>',
        options: [
          { id: 'A', key: 'A', html: 'Positive' },
          { id: 'B', key: 'B', html: 'Negative' },
        ],
        correctAnswer: 'B',
        solutionHtml: '<p>Negative</p>',
      },
      {
        id: 'q3',
        qNo: 3,
        subject: 'Physics',
        section: 'A',
        type: 'NUMERICAL',
        chapter: 'Optics',
        topic: 'Mirrors',
        sourceTag: 'Sample',
        questionHtml: '<p>Focal length?</p>',
        options: [],
        correctAnswer: '10',
        solutionHtml: '<p>10 cm</p>',
      },
    ],
    importedAt: 1000,
    totalMarks: 12,
    mcqCount: 2,
    numericalCount: 1,
  };
}

function makeAttempt(id: string, submittedAt: number, statuses: Array<'correct' | 'wrong' | 'unattempted'>): ExamAttempt {
  const paper = makePaper();
  return {
    attemptId: id,
    testId: paper.testId,
    paperTitle: paper.title,
    startedAt: submittedAt - 600_000,
    submittedAt,
    totalScore: 0,
    maxMarks: 12,
    accuracy: 0,
    totalCorrect: statuses.filter((s) => s === 'correct').length,
    totalWrong: statuses.filter((s) => s === 'wrong').length,
    totalUnattempted: statuses.filter((s) => s === 'unattempted').length,
    totalTimeSeconds: 600,
    strictMode: false,
    autoSubmitted: false,
    autoSubmitReason: null,
    focusExitCount: 0,
    focusExitEvents: [],
    subjectStats: [],
    questionTelemetry: paper.questions.map((q, i) => ({
      questionId: q.id,
      qNo: q.qNo,
      subject: q.subject,
      section: q.section,
      type: q.type,
      chapter: q.chapter,
      topic: q.topic,
      selectedAnswer: statuses[i] === 'unattempted' ? '' : statuses[i] === 'correct' ? q.correctAnswer : 'B',
      correctAnswer: q.correctAnswer,
      status: statuses[i],
      marks: statuses[i] === 'correct' ? 4 : statuses[i] === 'wrong' ? -1 : 0,
      activeTimeSeconds: 60 + i * 30,
      visitCount: 1,
      markedForReview: false,
    })),
    paperSnapshot: paper,
  };
}

test('buildMistakeNotebook aggregates misses, bookmarks, and tracks correct-after-miss', () => {
  const att1 = makeAttempt('a1', 1000, ['wrong', 'unattempted', 'correct']);
  const att2 = makeAttempt('a2', 2000, ['correct', 'wrong', 'correct']);
  const meta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('T-01', 'q3'),
      testId: 'T-01',
      questionId: 'q3',
      bookmarked: true,
      mastered: false,
      note: 'Review sign convention',
      updatedAt: 2500,
    },
  ];

  const items = buildMistakeNotebook([att2, att1], meta);
  assert.equal(items.length, 3); // q1 missed in att1, q2 missed both, q3 bookmarked
  const q1 = items.find((i) => i.questionId === 'q1');
  const q2 = items.find((i) => i.questionId === 'q2');
  const q3 = items.find((i) => i.questionId === 'q3');
  assert.equal(q1?.latestStatus, 'correct');
  assert.equal(q1?.timesCorrectAfterMiss, 1);
  assert.equal(q2?.timesMissed, 2);
  assert.equal(q2?.timesWrong, 1);
  assert.equal(q2?.timesSkipped, 1);
  assert.equal(q3?.bookmarked, true);
  assert.equal(q3?.note, 'Review sign convention');
});

test('filterMistakeItems and computeMistakeSummary handle mastered and subject filters', () => {
  const att = makeAttempt('a1', 1000, ['wrong', 'unattempted', 'wrong']);
  const meta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('T-01', 'q1'),
      testId: 'T-01',
      questionId: 'q1',
      bookmarked: false,
      mastered: true,
      note: '',
      updatedAt: 1200,
    },
  ];

  const items = buildMistakeNotebook([att], meta);
  const summary = computeMistakeSummary(items);
  assert.equal(summary.masteredCount, 1);
  assert.equal(summary.wrongCount, 1);
  assert.equal(summary.skippedCount, 1);

  const physicsWrong = filterMistakeItems(items, {
    subject: 'Physics',
    status: 'wrong',
    hideMastered: true,
  });
  assert.equal(physicsWrong.length, 1);
  assert.equal(physicsWrong[0].questionId, 'q3');
});

test('buildReattemptPaper builds a valid runnable TestPaper preserving counts and subjects', () => {
  const att = makeAttempt('a1', 1000, ['wrong', 'unattempted', 'wrong']);
  const items = buildMistakeNotebook([att], []);
  const drill = buildReattemptPaper({
    items: items.slice(0, 2),
    title: 'Drill Set',
    durationMinutes: 10,
    nowMs: 9999,
  });

  assert.equal(drill.testId, 'REATTEMPT-9999');
  assert.equal(drill.questions.length, 2);
  assert.equal(drill.questions[0].qNo, 1);
  assert.equal(drill.questions[1].qNo, 2);
  assert.equal(drill.durationMinutes, 10);
  assert.equal(drill.examType, 'Re-attempt');
  assert.ok(drill.totalMarks > 0);
});

test('computeDailyDrillQueue prioritizes repeat misses, starred, and overdue unmastered questions', () => {
  const DAY = 86_400_000;
  const now = 10 * DAY;
  const attOld = makeAttempt('a1', 1 * DAY, ['wrong', 'unattempted', 'wrong']);
  const attNew = makeAttempt('a2', 9 * DAY, ['wrong', 'correct', 'correct']);
  const meta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('T-01', 'q3'),
      testId: 'T-01',
      questionId: 'q3',
      bookmarked: false,
      mastered: true,
      note: '',
      updatedAt: 9 * DAY,
    },
    {
      metaId: buildMistakeMetaId('T-01', 'q2'),
      testId: 'T-01',
      questionId: 'q2',
      bookmarked: true,
      mastered: false,
      note: '',
      updatedAt: 9 * DAY,
    },
  ];
  const items = buildMistakeNotebook([attOld, attNew], meta);
  const queue = computeDailyDrillQueue(items, { maxItems: 5, nowMs: now });

  assert.equal(queue.totalUnmastered, 2); // q3 is mastered -> excluded
  assert.equal(queue.repeatMissCount, 1); // q1 missed twice
  assert.equal(queue.starredDueCount, 1); // q2 starred
  assert.equal(queue.dueItems[0].item.questionId, 'q1');
  assert.equal(queue.dueItems[0].reason, 'Repeat miss');
  assert.equal(queue.dueItems[1].item.questionId, 'q2');
  assert.equal(queue.dueItems[1].reason, 'Starred');
});

