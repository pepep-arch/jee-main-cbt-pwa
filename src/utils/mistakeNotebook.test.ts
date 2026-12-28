import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExamAttempt, MistakeMeta, OfflineTestAnalysis, TestPaper } from '../types/exam';
import {
  buildDailyRetryQueue,
  buildMistakeMetaId,
  buildMistakeNotebook,
  buildReattemptPaper,
  clampDueAtToExamDate,
  computeDailyDrillQueue,
  computeMistakeSummary,
  computeNextSrsState,
  computeReasonBreakdown,
  computeReasonMarksCost,
  computeWeeklyMistakeReasonTrend,
  createInitialSrsState,
  filterItemsBySrsScope,
  filterMistakeItems,
  getExamCountdown,
  getSrsProfileForStarRating,
  groupMistakesBySubjectChapter,
  isDueForSrs,
  matchesStarRatingFilter,
  mergeImportedMetaEntries,
  normalizeMistakeChapterName,
  normalizeMistakeReasonTag,
  normalizeStarRating,
  requeueItemOnAgain,
  resolveQuestionMetaTarget,
  resolveStarRating,
  resolveSyllabusPending,
  shouldAutoMasterSrs,
  sortAndCapDueQueue,
  SYLLABUS_PENDING_PREFIX,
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

test('createInitialSrsState and computeNextSrsState implement exam-optimized SM-2 with 30d cap and ease bounds', () => {
  const DAY = 86_400_000;
  const now = Date.UTC(2026, 0, 1);

  const initial = createInitialSrsState(now);
  assert.equal(initial.intervalDays, 1);
  assert.equal(initial.easeFactor, 2.2);
  assert.equal(initial.reps, 0);
  assert.equal(initial.dueAt, now + 1 * DAY);

  // Good progression: 3 -> 7 -> round(7*2.2)=15 -> min(30, round(15*2.2))=30
  const g1 = computeNextSrsState(undefined, 'good', now);
  assert.equal(g1.reps, 1);
  assert.equal(g1.intervalDays, 3);
  assert.equal(g1.easeFactor, 2.2);
  assert.equal(shouldAutoMasterSrs('good', g1), false);

  const g2 = computeNextSrsState(g1, 'good', now);
  assert.equal(g2.reps, 2);
  assert.equal(g2.intervalDays, 7);
  assert.equal(shouldAutoMasterSrs('good', g2), false);

  const g3 = computeNextSrsState(g2, 'good', now);
  assert.equal(g3.reps, 3);
  assert.equal(g3.intervalDays, 15);
  assert.equal(shouldAutoMasterSrs('good', g3), true);

  const g4 = computeNextSrsState(g3, 'good', now);
  assert.equal(g4.reps, 4);
  assert.equal(g4.intervalDays, 30);

  // Again resets reps to 0, intervalDays to 1, lowers easeFactor by 0.2 with 1.3 floor
  const a1 = computeNextSrsState(undefined, 'again', now);
  const again = computeNextSrsState(g4, 'again', now);
  assert.equal(again.reps, 0);
  assert.equal(again.intervalDays, 1);
  assert.equal(again.easeFactor, 2.0);
  assert.equal(shouldAutoMasterSrs('again', again), false);

  const floored = computeNextSrsState(
    { enabled: true, intervalDays: 5, easeFactor: 1.35, reps: 2, dueAt: now, lastReviewedAt: now },
    'again',
    now
  );
  assert.equal(floored.easeFactor, 1.3);

  // Hard rating: resets consecutive Good/Easy mastery streak (reps=0),
  // keeps interval 1d on first/short cards, gently grows existing intervals (*1.2, cap 30d), easeFactor - 0.15 (floor 1.3)
  const h1 = computeNextSrsState(undefined, 'hard', now);
  assert.equal(h1.reps, 0);
  assert.equal(h1.intervalDays, 1);
  assert.equal(h1.easeFactor, 2.05);
  assert.equal(shouldAutoMasterSrs('hard', h1), false);

  const h2 = computeNextSrsState({ ...h1, intervalDays: 10 }, 'hard', now);
  assert.equal(h2.reps, 0);
  assert.equal(h2.intervalDays, 12);
  assert.equal(h2.easeFactor, 1.9);
  assert.equal(shouldAutoMasterSrs('hard', h2), false);

  // Proof: Hard -> Hard -> Good does NOT auto-master (streak is only 1, not 3)
  const hhg = computeNextSrsState(h2, 'good', now);
  assert.equal(hhg.reps, 1);
  assert.equal(shouldAutoMasterSrs('good', hhg), false);

  // Proof: Good -> Good -> Hard -> Good does NOT auto-master (Hard resets streak)
  const ggh = computeNextSrsState(g2, 'hard', now);
  assert.equal(ggh.reps, 0);
  assert.equal(shouldAutoMasterSrs('hard', ggh), false);
  const gghg = computeNextSrsState(ggh, 'good', now);
  assert.equal(gghg.reps, 1);
  assert.equal(shouldAutoMasterSrs('good', gghg), false);

  const hFloor = computeNextSrsState(
    { enabled: true, intervalDays: 28, easeFactor: 1.32, reps: 3, dueAt: now, lastReviewedAt: now },
    'hard',
    now
  );
  assert.equal(hFloor.reps, 0);
  assert.equal(hFloor.intervalDays, 30);
  assert.equal(hFloor.easeFactor, 1.3);

  // Easy rating: reps=1 -> 5d, reps>1 -> min(30, round(interval * ease * 1.3)), easeFactor + 0.15 (ceiling 2.8)
  const e1 = computeNextSrsState(undefined, 'easy', now);
  assert.equal(e1.reps, 1);
  assert.equal(e1.intervalDays, 5);
  assert.equal(e1.easeFactor, 2.35);

  // First-review monotonicity: Again <= Hard < Good < Easy (1 <= 1 < 3 < 5)
  assert.ok(a1.intervalDays <= h1.intervalDays);
  assert.ok(h1.intervalDays < g1.intervalDays);
  assert.ok(g1.intervalDays < e1.intervalDays);

  const e2 = computeNextSrsState(e1, 'easy', now);
  assert.equal(e2.reps, 2);
  assert.equal(e2.intervalDays, Math.min(30, Math.round(5 * 2.35 * 1.3)));
  assert.equal(e2.easeFactor, 2.5);

  const eCeil = computeNextSrsState(
    { enabled: true, intervalDays: 20, easeFactor: 2.75, reps: 2, dueAt: now, lastReviewedAt: now },
    'easy',
    now
  );
  assert.equal(eCeil.intervalDays, 30);
  assert.equal(eCeil.easeFactor, 2.8);
  assert.equal(shouldAutoMasterSrs('easy', eCeil), true);

  assert.equal(
    isDueForSrs({ mastered: false, latestStatus: 'wrong', srs: e1, lastAttemptAt: now }, now),
    false
  );
  assert.equal(
    isDueForSrs(
      { mastered: false, latestStatus: 'wrong', srs: e1, lastAttemptAt: now },
      e1.dueAt + 1
    ),
    true
  );
});

test('clampDueAtToExamDate caps due dates to examDate - 3 days or schedules tomorrow when within 3 days', () => {
  const DAY = 86_400_000;
  const now = new Date(2026, 0, 1).getTime(); // 2026-01-01 local midnight

  // Exam is 10 days away -> cap at 2026-01-08 local midnight (7 days from now)
  const expectedCap = new Date(2026, 0, 8).getTime();
  const farCap = clampDueAtToExamDate(now + 20 * DAY, '2026-01-11', now);
  assert.equal(farCap, expectedCap);

  // Shorter interval before the cap stays untouched
  const uncapped = clampDueAtToExamDate(now + 3 * DAY, '2026-01-11', now);
  assert.equal(uncapped, now + 3 * DAY);

  // Within 3 days of exam (2 days away) -> schedule for tomorrow
  const nearExam = clampDueAtToExamDate(now + 14 * DAY, '2026-01-03', now);
  assert.equal(nearExam, now + 1 * DAY);

  // Applied inside computeNextSrsState as well
  const srs = computeNextSrsState(
    { enabled: true, intervalDays: 10, easeFactor: 2.2, reps: 3, dueAt: now, lastReviewedAt: now },
    'good',
    now,
    '2026-01-11'
  );
  assert.equal(srs.dueAt, expectedCap);
});

test('sortAndCapDueQueue prioritizes overdue and Concept Gap / Wrong items and enforces daily limit', () => {
  const DAY = 86_400_000;
  const now = 50 * DAY;
  const att = makeAttempt('a1', 10 * DAY, ['wrong', 'unattempted', 'wrong']);
  const meta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('T-01', 'q1'),
      testId: 'T-01',
      questionId: 'q1',
      bookmarked: false,
      mastered: false,
      note: '',
      reasonTag: 'Silly Mistake',
      updatedAt: 10 * DAY,
    },
    {
      metaId: buildMistakeMetaId('T-01', 'q2'),
      testId: 'T-01',
      questionId: 'q2',
      bookmarked: false,
      mastered: false,
      note: '',
      reasonTag: 'Concept Gap',
      srs: {
        enabled: true,
        intervalDays: 1,
        easeFactor: 2.2,
        reps: 0,
        dueAt: now - 2 * DAY,
        lastReviewedAt: now - 3 * DAY,
      },
      updatedAt: 47 * DAY,
    },
    {
      metaId: buildMistakeMetaId('T-01', 'q3'),
      testId: 'T-01',
      questionId: 'q3',
      bookmarked: false,
      mastered: false,
      note: '',
      reasonTag: 'Concept Gap',
      updatedAt: 10 * DAY,
    },
  ];

  const items = buildMistakeNotebook([att], meta);
  const all = sortAndCapDueQueue(items, 'all', now);
  assert.equal(all.length, 3);
  assert.equal(all[0].questionId, 'q2'); // Overdue + Concept Gap first
  assert.equal(all[1].questionId, 'q3'); // Concept Gap + Wrong next
  assert.equal(all[2].questionId, 'q1'); // Silly Mistake + Wrong last

  const capped = sortAndCapDueQueue(items, 10, now);
  assert.equal(capped.length, 3);
});

test('normalizeMistakeReasonTag, computeReasonBreakdown, and groupMistakesBySubjectChapter work end-to-end', () => {
  assert.equal(normalizeMistakeReasonTag('silly sign error'), 'Silly Mistake');
  assert.equal(normalizeMistakeReasonTag('forgot formula'), 'Forgot Formula');
  assert.equal(normalizeMistakeReasonTag('Concept Gap'), 'Concept Gap');

  const att = makeAttempt('a1', 5000, ['wrong', 'unattempted', 'wrong']);
  const meta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('T-01', 'q1'),
      testId: 'T-01',
      questionId: 'q1',
      bookmarked: true,
      mastered: false,
      note: 'Missed factor of 2',
      reasonTag: 'Silly Mistake',
      remark: 'Missed factor of 2',
      updatedAt: 5100,
    },
    {
      metaId: buildMistakeMetaId('T-01', 'q3'),
      testId: 'T-01',
      questionId: 'q3',
      bookmarked: false,
      mastered: false,
      note: 'Forgot mirror formula',
      reasonTag: 'Silly Mistake',
      remark: 'Forgot mirror formula',
      updatedAt: 5200,
    },
  ];
  const items = buildMistakeNotebook([att], meta);
  const breakdown = computeReasonBreakdown(items);
  assert.equal(breakdown[0].tag, 'Silly Mistake');
  assert.equal(breakdown[0].count, 2);

  const grouped = groupMistakesBySubjectChapter(items, 6000);
  const phys = grouped.find((g) => g.subject === 'Physics');
  assert.ok(phys);
  assert.equal(phys.wrongCount, 2);
  assert.equal(phys.bookmarkedCount, 1);
  assert.equal(phys.chapters.length, 2);
});

test('mergeImportedMetaEntries preserves non-empty local remarks when imported remark is blank', () => {
  const existing: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('T-01', 'q1'),
      testId: 'T-01',
      questionId: 'q1',
      bookmarked: false,
      mastered: false,
      note: 'Keep my local remark',
      remark: 'Keep my local remark',
      reasonTag: 'Concept Gap',
      updatedAt: 1000,
    },
  ];

  const merged = mergeImportedMetaEntries(
    existing,
    [
      { testId: 'T-01', questionId: 'q1', remark: '   ', bookmarked: true },
      { testId: 'T-01', questionId: 'q2', remark: 'Imported note', reasonTag: 'Time Shortage' },
    ],
    2000
  );

  assert.equal(merged.length, 2);
  assert.equal(merged[0].remark, 'Keep my local remark');
  assert.equal(merged[0].reasonTag, 'Concept Gap');
  assert.equal(merged[0].bookmarked, true);
  assert.equal(merged[1].remark, 'Imported note');
  assert.equal(merged[1].reasonTag, 'Time Shortage');
});

test('buildMistakeNotebook includes offline analysis errors and live-exam paper bookmarks', () => {
  const paper = makePaper();
  const offline: OfflineTestAnalysis = {
    id: 'OFF-1',
    source: 'offline',
    title: 'Coaching Mock',
    testDate: 5000,
    totalScore: 100,
    maxMarks: 300,
    accuracy: 60,
    subjects: [],
    chapters: [],
    topics: [],
    missedTopics: [],
    questions: [
      {
        questionId: 'oq1',
        qNo: 1,
        subject: 'Mathematics',
        chapter: 'Matrices',
        status: 'wrong',
        correctAnswer: 'C',
        reasonTag: 'Calculation Error',
        remark: 'Determinant sign flip',
        bookmarked: true,
      },
    ],
    importedAt: 5000,
  };
  const liveBookmark: MistakeMeta = {
    metaId: buildMistakeMetaId(paper.testId, 'q2'),
    testId: paper.testId,
    questionId: 'q2',
    bookmarked: true,
    mastered: false,
    note: '',
    updatedAt: 6000,
  };

  const items = buildMistakeNotebook([], [liveBookmark], [offline], [paper]);
  assert.equal(items.length, 2);
  const offItem = items.find((i) => i.source === 'offline');
  assert.equal(offItem?.subject, 'Mathematics');
  assert.equal(offItem?.chapter, 'Matrices');
  assert.equal(offItem?.bookmarked, true);
  const paperItem = items.find((i) => i.source === 'paper');
  assert.equal(paperItem?.questionId, 'q2');
  assert.equal(paperItem?.bookmarked, true);
});

test('buildMistakeNotebook auto un-masters a question missed again in a newer attempt', () => {
  const att1 = makeAttempt('a1', 1000, ['wrong', 'correct', 'correct']);
  const att2 = makeAttempt('a2', 5000, ['wrong', 'correct', 'correct']);
  const meta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('T-01', 'q1'),
      testId: 'T-01',
      questionId: 'q1',
      bookmarked: false,
      mastered: true,
      note: '',
      updatedAt: 2000,
    },
  ];
  const items = buildMistakeNotebook([att1, att2], meta);
  const q1 = items.find((i) => i.questionId === 'q1');
  assert.ok(q1);
  assert.equal(q1.mastered, false);
});

test('clampDueAtToExamDate stops clamping passed dates and keeps again rating due soon near exam', () => {
  const DAY = 86_400_000;
  const now = Date.UTC(2026, 5, 10);
  const raw = now + 7 * DAY;
  assert.equal(clampDueAtToExamDate(raw, '2026-01-10', now), raw);
  const nearNow = Date.UTC(2026, 0, 1);
  const nearAgain = clampDueAtToExamDate(nearNow + DAY, '2026-01-03', nearNow, 'again');
  assert.equal(nearAgain, nearNow + 3_600_000);
});

test('buildReattemptPaper links questions via originMetaId and buildMistakeNotebook updates original without duplicating', () => {
  const att1 = makeAttempt('a1', 1000, ['wrong', 'correct', 'correct']);
  const items1 = buildMistakeNotebook([att1], []);
  const drillPaper = buildReattemptPaper({
    items: [items1[0]],
    title: 'Reattempt Drill',
    durationMinutes: 5,
    nowMs: 3000,
  });
  assert.equal(drillPaper.questions[0].originMetaId, items1[0].metaId);
  const drillAttempt: ExamAttempt = {
    ...makeAttempt('a-drill', 4000, ['correct', 'correct', 'correct']),
    testId: drillPaper.testId,
    paperTitle: drillPaper.title,
    paperSnapshot: drillPaper,
    questionTelemetry: [
      {
        ...att1.questionTelemetry[0],
        questionId: drillPaper.questions[0].id,
        qNo: 1,
        status: 'correct',
        marks: 4,
      },
    ],
  };
  const items2 = buildMistakeNotebook([att1, drillAttempt], []);
  assert.equal(items2.length, 1);
  assert.equal(items2[0].metaId, items1[0].metaId);
  assert.equal(items2[0].latestStatus, 'correct');
  assert.equal(items2[0].timesCorrectAfterMiss, 1);
  assert.equal(items2[0].paperTitle, att1.paperTitle);
});

test('buildDailyRetryQueue subtracts reviewedToday and skips mastered bookmarks', () => {
  const now = new Date(2026, 2, 10, 12, 0, 0).getTime();
  const att = makeAttempt('a1', now - 86_400_000, ['wrong', 'wrong', 'correct']);
  const meta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('T-01', 'q1'),
      testId: 'T-01',
      questionId: 'q1',
      bookmarked: false,
      mastered: false,
      note: '',
      srs: {
        enabled: true,
        intervalDays: 3,
        easeFactor: 2.2,
        reps: 1,
        dueAt: now + 3 * 86_400_000,
        lastReviewedAt: now - 3_600_000,
      },
      updatedAt: now - 3_600_000,
    },
    {
      metaId: buildMistakeMetaId('T-01', 'q3'),
      testId: 'T-01',
      questionId: 'q3',
      bookmarked: true,
      mastered: true,
      note: '',
      updatedAt: now - 7_200_000,
    },
  ];
  const items = buildMistakeNotebook([att], meta);
  // limit=2, 1 already reviewed today -> remaining=1 (only q2, never mastered q3)
  const res = buildDailyRetryQueue(items, now, 2);
  assert.equal(res.queue.length, 1);
  assert.equal(res.queue[0].questionId, 'q2');
  // limit=1, 1 already reviewed today -> queue empty
  assert.equal(buildDailyRetryQueue(items, now, 1).queue.length, 0);
});

test('buildMistakeMetaId hashes long IDs deterministically and resolveQuestionMetaTarget prefers origin links', () => {
  const longPrefix = 'VERY_LONG_TEST_ID_'.repeat(8);
  const idA = buildMistakeMetaId(`${longPrefix}A`, 'q1');
  const idB = buildMistakeMetaId(`${longPrefix}B`, 'q1');
  assert.ok(idA.length <= 120);
  assert.ok(idB.length <= 120);
  assert.notEqual(idA, idB);
  assert.equal(idA, buildMistakeMetaId(`${longPrefix}A`, 'q1'));

  const resolved = resolveQuestionMetaTarget('REATTEMPT-123', 'drill_q1', {
    originMetaId: 'ORIG__Q5',
    originTestId: 'ORIG',
    originQuestionId: 'Q5',
  });
  assert.deepEqual(resolved, { metaId: 'ORIG__Q5', testId: 'ORIG', questionId: 'Q5' });
});

test('future-dated offline testDate does not undo manual mastery', () => {
  const now = Date.now();
  const offline: OfflineTestAnalysis = {
    id: 'OFF-FUTURE',
    source: 'offline',
    title: 'Future Offline Mock',
    testDate: now + 6 * 3_600_000, // e.g. end-of-day timestamp
    importedAt: now - 60_000,
    totalScore: 100,
    maxMarks: 300,
    accuracy: 50,
    subjects: [],
    chapters: [],
    topics: [],
    missedTopics: [],
    questions: [
      {
        questionId: 'oq1',
        qNo: 1,
        subject: 'Physics',
        chapter: 'Optics',
        status: 'wrong',
        correctAnswer: 'A',
      },
    ],
  };
  const meta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('OFF-FUTURE', 'oq1'),
      testId: 'OFF-FUTURE',
      questionId: 'oq1',
      bookmarked: false,
      mastered: true,
      note: '',
      updatedAt: now - 10_000,
    },
  ];
  const items = buildMistakeNotebook([], meta, [offline]);
  assert.equal(items[0].mastered, true);
});

test('computeWeeklyMistakeReasonTrend buckets by lastMissedAt even after a later correct retry', () => {
  const week1 = new Date(2026, 0, 5, 10, 0, 0).getTime(); // Mon Jan 5
  const week4 = new Date(2026, 0, 26, 10, 0, 0).getTime(); // Mon Jan 26
  const att1 = makeAttempt('a1', week1, ['wrong', 'correct', 'correct']);
  const att2 = makeAttempt('a2', week4, ['correct', 'wrong', 'correct']);
  const items = buildMistakeNotebook([att1, att2], []);
  const trend = computeWeeklyMistakeReasonTrend(items, 6);
  assert.equal(trend.length, 2);
  assert.equal(trend[0].weekKey, '2026-01-05');
  assert.equal(trend[0].total, 1);
  assert.equal(trend[1].weekKey, '2026-01-26');
  assert.equal(trend[1].total, 1);
});

test('getExamCountdown rejects impossible calendar dates and computeReasonMarksCost uses awarded partial marks', () => {
  const now = new Date(2026, 0, 10).getTime();
  assert.equal(getExamCountdown('2026-02-31', 'JEE Main', now), null);
  assert.equal(getExamCountdown('2026-04-31', 'JEE Main', now), null);
  assert.equal(getExamCountdown('2026-01-20', 'JEE Main', now)?.daysLeft, 10);

  const paper = makePaper();
  const baseRows = makeAttempt('a-msq', 1000, ['wrong', 'correct', 'correct']).questionTelemetry;
  const attempt: ExamAttempt = {
    ...makeAttempt('a-msq', 1000, ['wrong', 'correct', 'correct']),
    paperSnapshot: paper,
    questionTelemetry: [
      {
        ...baseRows[0],
        status: 'partial',
        marks: 3, // out of +4 -> lost only 1 mark, not hardcoded 2
      },
      {
        ...baseRows[1],
        status: 'correct',
        marks: 4,
      },
    ],
  };
  const meta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('T-01', 'q1'),
      testId: 'T-01',
      questionId: 'q1',
      bookmarked: false,
      mastered: false,
      note: '',
      reasonTag: 'Concept Gap',
      updatedAt: 2000,
    },
    {
      metaId: buildMistakeMetaId('T-01', 'q2'),
      testId: 'T-01',
      questionId: 'q2',
      bookmarked: true,
      mastered: false,
      note: '',
      reasonTag: 'Concept Gap',
      updatedAt: 2000,
    },
  ];
  const items = buildMistakeNotebook([attempt], meta);
  const cost = computeReasonMarksCost(items);
  assert.equal(cost.length, 1);
  assert.equal(cost[0].tag, 'Concept Gap');
  assert.equal(cost[0].count, 1);
  assert.equal(cost[0].marksLost, 1);
});

test('buildMistakeNotebook excludes unbookmarked correct offline questions even with remarks or saved unstar', () => {
  const offline: OfflineTestAnalysis = {
    id: 'off-full-1',
    source: 'offline',
    title: 'Coaching Full Test',
    testDate: 1_700_000_000_000,
    importedAt: 1_700_000_000_000,
    totalScore: 12,
    maxMarks: 16,
    accuracy: 75,
    subjects: [],
    chapters: [],
    topics: [],
    missedTopics: [],
    questions: [
      {
        questionId: 'oq1',
        qNo: 1,
        subject: 'Physics',
        chapter: 'Kinematics',
        status: 'correct',
        selectedAnswer: 'A',
        correctAnswer: 'A',
        remark: 'Good shortcut',
        reasonTag: 'Other',
      },
      {
        questionId: 'oq2',
        qNo: 2,
        subject: 'Physics',
        chapter: 'Kinematics',
        status: 'correct',
        selectedAnswer: 'B',
        correctAnswer: 'B',
        bookmarked: true,
      },
      {
        questionId: 'oq3',
        qNo: 3,
        subject: 'Chemistry',
        chapter: 'Thermodynamics',
        status: 'wrong',
        selectedAnswer: 'C',
        correctAnswer: 'D',
      },
      {
        questionId: 'oq4',
        qNo: 4,
        subject: 'Mathematics',
        chapter: 'Matrices',
        status: 'correct',
        selectedAnswer: 'A',
        correctAnswer: 'A',
        bookmarked: true,
      },
    ],
  };

  // User explicitly unstarred oq4 after import
  const meta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('off-full-1', 'oq4'),
      testId: 'off-full-1',
      questionId: 'oq4',
      bookmarked: false,
      mastered: false,
      note: 'Previously starred',
      updatedAt: 1_700_000_100_000,
    },
  ];

  const items = buildMistakeNotebook([], meta, [offline]);
  const ids = items.map((i) => i.questionId).sort();
  assert.deepEqual(ids, ['oq2', 'oq3']);
});

test('filterItemsBySrsScope and filterMistakeItems strictly scope Smart Retry due items to starred questions', () => {
  const attempt = makeAttempt('a-scope', 1000, ['wrong', 'unattempted', 'wrong']);
  const meta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('T-01', 'q2'),
      testId: 'T-01',
      questionId: 'q2',
      bookmarked: true,
      mastered: false,
      note: '',
      updatedAt: 2000,
    },
  ];

  const items = buildMistakeNotebook([attempt], meta);
  assert.equal(items.length, 3);

  const starredPool = filterItemsBySrsScope(items, 'starred');
  assert.deepEqual(
    starredPool.map((i) => i.questionId),
    ['q2']
  );

  const allPool = filterItemsBySrsScope(items, 'all');
  assert.equal(allPool.length, 3);

  const starredDueQueue = sortAndCapDueQueue(starredPool, 20, 5000);
  assert.deepEqual(
    starredDueQueue.map((i) => i.questionId),
    ['q2']
  );

  const filteredDueStarred = filterMistakeItems(items, {
    dueOnly: true,
    srsScope: 'starred',
    nowMs: 5000,
  });
  assert.deepEqual(
    filteredDueStarred.map((i) => i.questionId),
    ['q2']
  );

  const filteredDueAll = filterMistakeItems(items, {
    dueOnly: true,
    srsScope: 'all',
    nowMs: 5000,
  });
  assert.equal(filteredDueAll.length, 3);
});

test('legacy Guess / Unsure reason tag normalizes to Frightening Questions everywhere', () => {
  assert.equal(normalizeMistakeReasonTag('Guess / Unsure'), 'Frightening Questions');
  assert.equal(normalizeMistakeReasonTag('guess/unsure'), 'Frightening Questions');
  assert.equal(normalizeMistakeReasonTag('Frightening Questions'), 'Frightening Questions');
  assert.equal(normalizeMistakeReasonTag('fluke attempt'), 'Frightening Questions');

  const paper = makePaper();
  const attempt = makeAttempt('ATT-LEGACY', 1000, ['wrong']);
  const legacyMeta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId(paper.testId, 'q1'),
      testId: paper.testId,
      questionId: 'q1',
      bookmarked: false,
      mastered: false,
      note: '',
      reasonTag: 'Guess / Unsure' as unknown as MistakeMeta['reasonTag'],
      updatedAt: 1000,
    },
  ];
  const notebook = buildMistakeNotebook([attempt], legacyMeta);
  const q1 = notebook.find((i) => i.questionId === 'q1');
  assert.ok(q1);
  assert.equal(q1.reasonTag, 'Frightening Questions');
});

test('1-5 star rating helpers preserve backward compatibility with bookmarked boolean', () => {
  assert.equal(normalizeStarRating(undefined), undefined);
  assert.equal(normalizeStarRating(0), 0);
  assert.equal(normalizeStarRating(5), 5);
  assert.equal(normalizeStarRating(9), 5);
  assert.equal(normalizeStarRating(-2), 0);
  assert.equal(normalizeStarRating('4'), 4);

  assert.equal(resolveStarRating(undefined), 0);
  assert.equal(resolveStarRating({ bookmarked: false }), 0);
  assert.equal(resolveStarRating({ bookmarked: true }), 3);
  assert.equal(resolveStarRating({ bookmarked: true, starRating: 5 }), 5);
  assert.equal(resolveStarRating({ bookmarked: true, starRating: 0 }), 0);

  assert.equal(matchesStarRatingFilter(0, 'all'), false);
  assert.equal(matchesStarRatingFilter(1, 'all'), true);
  assert.equal(matchesStarRatingFilter(5, '5'), true);
  assert.equal(matchesStarRatingFilter(4, '5'), false);
  assert.equal(matchesStarRatingFilter(4, '4plus'), true);
  assert.equal(matchesStarRatingFilter(3, '4plus'), false);
  assert.equal(matchesStarRatingFilter(3, '3plus'), true);
  assert.equal(matchesStarRatingFilter(2, '3plus'), false);
});

test('buildMistakeNotebook, filterMistakeItems, mergeImportedMetaEntries, and sortAndCapDueQueue respect 1-5 star priority', () => {
  const attempt = makeAttempt('ATT-STAR', 1000, ['wrong', 'wrong', 'wrong']);
  const meta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('T-01', 'q1'),
      testId: 'T-01',
      questionId: 'q1',
      bookmarked: true, // legacy bookmarked -> 3★
      mastered: false,
      note: '',
      updatedAt: 1000,
    },
    {
      metaId: buildMistakeMetaId('T-01', 'q2'),
      testId: 'T-01',
      questionId: 'q2',
      bookmarked: true,
      starRating: 5,
      mastered: false,
      note: '',
      updatedAt: 1000,
    },
    {
      metaId: buildMistakeMetaId('T-01', 'q3'),
      testId: 'T-01',
      questionId: 'q3',
      bookmarked: false,
      starRating: 4, // starRating > 0 implies bookmarked: true in notebook items
      mastered: false,
      note: '',
      updatedAt: 1000,
    },
  ];

  const items = buildMistakeNotebook([attempt], meta);
  // Higher star rating sorts first: q2 (5★), q3 (4★), q1 (legacy 3★)
  assert.deepEqual(
    items.map((i) => [i.questionId, i.starRating, i.bookmarked]),
    [
      ['q2', 5, true],
      ['q3', 4, true],
      ['q1', 3, true],
    ]
  );

  // filterMistakeItems starFilter
  assert.deepEqual(
    filterMistakeItems(items, { status: 'bookmarked', starFilter: '5' }).map((i) => i.questionId),
    ['q2']
  );
  assert.deepEqual(
    filterMistakeItems(items, { status: 'bookmarked', starFilter: '4plus' }).map((i) => i.questionId),
    ['q2', 'q3']
  );
  assert.deepEqual(
    filterMistakeItems(items, { status: 'bookmarked', starFilter: '3plus' }).map((i) => i.questionId),
    ['q2', 'q3', 'q1']
  );

  // sortAndCapDueQueue puts 5★ then 4★ then 3★ first
  const queue = sortAndCapDueQueue(items, 20, 5000);
  assert.deepEqual(
    queue.map((i) => i.questionId),
    ['q2', 'q3', 'q1']
  );

  // mergeImportedMetaEntries upgrades starRating and keeps bookmarked in sync
  const merged = mergeImportedMetaEntries(
    meta,
    [{ testId: 'T-01', questionId: 'q1', starRating: 5 }],
    9999
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].starRating, 5);
  assert.equal(merged[0].bookmarked, true);
});

test('1-5 star Smart Retry SM-2 profiles enforce interval caps, ease factors, priority boosts, and exam-date clamp', () => {
  const DAY = 86_400_000;
  const now = new Date(2026, 0, 1).getTime();

  assert.deepEqual(getSrsProfileForStarRating(5), {
    maxIntervalDays: 7,
    initialEaseFactor: 1.8,
    priorityBoost: 60,
  });
  assert.deepEqual(getSrsProfileForStarRating(4), {
    maxIntervalDays: 14,
    initialEaseFactor: 2.0,
    priorityBoost: 40,
  });
  assert.deepEqual(getSrsProfileForStarRating(3), {
    maxIntervalDays: 21,
    initialEaseFactor: 2.2,
    priorityBoost: 20,
  });
  assert.deepEqual(getSrsProfileForStarRating(2), {
    maxIntervalDays: 30,
    initialEaseFactor: 2.4,
    priorityBoost: 10,
  });
  assert.deepEqual(getSrsProfileForStarRating(1), {
    maxIntervalDays: 30,
    initialEaseFactor: 2.4,
    priorityBoost: 5,
  });
  assert.deepEqual(getSrsProfileForStarRating(0), {
    maxIntervalDays: 30,
    initialEaseFactor: 2.4,
    priorityBoost: 0,
  });

  // 5★ initial ease 1.8, capped at 7d even after 3 consecutive Good reviews
  const s5g1 = computeNextSrsState(undefined, 'good', now, undefined, 5);
  assert.equal(s5g1.easeFactor, 1.8);
  assert.equal(s5g1.intervalDays, 3);
  const s5g2 = computeNextSrsState(s5g1, 'good', now, undefined, 5);
  assert.equal(s5g2.intervalDays, 7);
  const s5g3 = computeNextSrsState(s5g2, 'good', now, undefined, 5);
  assert.equal(s5g3.intervalDays, 7);
  const s5e2 = computeNextSrsState(s5g1, 'easy', now, undefined, 5);
  assert.equal(s5e2.intervalDays, 7);

  // 4★ initial ease 2.0, capped at 14d
  const s4 = computeNextSrsState(
    { enabled: true, intervalDays: 12, easeFactor: 2.0, reps: 2, dueAt: now, lastReviewedAt: now },
    'good',
    now,
    undefined,
    4
  );
  assert.equal(s4.intervalDays, 14);
  assert.equal(createInitialSrsState(now, undefined, 4).easeFactor, 2.0);

  // 3★ initial ease 2.2, capped at 21d
  const s3 = computeNextSrsState(
    { enabled: true, intervalDays: 15, easeFactor: 2.2, reps: 2, dueAt: now, lastReviewedAt: now },
    'good',
    now,
    undefined,
    3
  );
  assert.equal(s3.intervalDays, 21);

  // 2★ and 1★ initial ease 2.4, capped at 30d
  const s2Init = createInitialSrsState(now, undefined, 2);
  assert.equal(s2Init.easeFactor, 2.4);
  const s2 = computeNextSrsState(
    { enabled: true, intervalDays: 20, easeFactor: 2.4, reps: 2, dueAt: now, lastReviewedAt: now },
    'good',
    now,
    undefined,
    2
  );
  assert.equal(s2.intervalDays, 30);

  // targetExamDate - 3d clamping still applies for 5★
  const expectedClamp = new Date(2026, 0, 5).getTime(); // 2026-01-08 minus 3d
  const clamped5 = computeNextSrsState(s5g1, 'good', now, '2026-01-08', 5);
  assert.equal(clamped5.dueAt, expectedClamp);

  // computeDailyDrillQueue adds +60/+40/+20/+10/+5 boosts
  const att = makeAttempt('ATT-BOOST', now - DAY, ['wrong', 'wrong', 'wrong']);
  const meta: MistakeMeta[] = [
    { metaId: buildMistakeMetaId('T-01', 'q1'), testId: 'T-01', questionId: 'q1', bookmarked: true, starRating: 5, mastered: false, note: '', updatedAt: now },
    { metaId: buildMistakeMetaId('T-01', 'q2'), testId: 'T-01', questionId: 'q2', bookmarked: true, starRating: 2, mastered: false, note: '', updatedAt: now },
    { metaId: buildMistakeMetaId('T-01', 'q3'), testId: 'T-01', questionId: 'q3', bookmarked: true, starRating: 1, mastered: false, note: '', updatedAt: now },
  ];
  const items = buildMistakeNotebook([att], meta);
  const dq = computeDailyDrillQueue(items, { maxItems: 5, nowMs: now });
  assert.deepEqual(
    dq.dueItems.map((d) => d.item.questionId),
    ['q1', 'q2', 'q3']
  );
  assert.equal(dq.dueItems[0].priorityScore - dq.dueItems[1].priorityScore, 50); // +60 vs +10
  assert.equal(dq.dueItems[1].priorityScore - dq.dueItems[2].priorityScore, 5); // +10 vs +5
});

test('syllabusPending auto-detects note prefix, excludes from Smart Retry, and supports explicit unlock', () => {
  assert.equal(resolveSyllabusPending(undefined), false);
  assert.equal(resolveSyllabusPending({ note: `${SYLLABUS_PENDING_PREFIX} finish rotational first` }), true);
  assert.equal(resolveSyllabusPending({ note: `${SYLLABUS_PENDING_PREFIX} done`, syllabusPending: false }), false);
  assert.equal(resolveSyllabusPending({ note: 'regular note', syllabusPending: true }), true);

  const attempt = makeAttempt('ATT-PEND', 1000, ['wrong', 'wrong', 'wrong']);
  const meta: MistakeMeta[] = [
    {
      metaId: buildMistakeMetaId('T-01', 'q1'),
      testId: 'T-01',
      questionId: 'q1',
      bookmarked: true,
      starRating: 5,
      mastered: false,
      note: `${SYLLABUS_PENDING_PREFIX} Rotational pending`,
      remark: `${SYLLABUS_PENDING_PREFIX} Rotational pending`,
      updatedAt: 2000,
    },
    {
      metaId: buildMistakeMetaId('T-01', 'q2'),
      testId: 'T-01',
      questionId: 'q2',
      bookmarked: false,
      syllabusPending: true,
      mastered: false,
      note: '',
      updatedAt: 2000,
    },
    {
      metaId: buildMistakeMetaId('T-01', 'q3'),
      testId: 'T-01',
      questionId: 'q3',
      bookmarked: false,
      syllabusPending: false,
      mastered: false,
      note: `${SYLLABUS_PENDING_PREFIX} unlocked manually`,
      updatedAt: 2000,
    },
  ];

  const items = buildMistakeNotebook([attempt], meta);
  const summary = computeMistakeSummary(items, 5000);
  assert.equal(summary.syllabusPendingCount, 2);
  assert.equal(summary.dueCount, 1);

  assert.deepEqual(
    sortAndCapDueQueue(items, 20, 5000).map((i) => i.questionId),
    ['q3']
  );
  assert.deepEqual(
    filterMistakeItems(items, { status: 'syllabus_pending' }).map((i) => i.questionId).sort(),
    ['q1', 'q2']
  );
  assert.deepEqual(
    computeDailyDrillQueue(items, { maxItems: 10, nowMs: 5000 }).dueItems.map((d) => d.item.questionId),
    ['q3']
  );
});

test('requeueItemOnAgain appends an Again card once to the end of the session queue', () => {
  const start = [{ metaId: 'm1' }, { metaId: 'm2' }];
  const first = requeueItemOnAgain(start, 0, []);
  assert.equal(first.requeued, true);
  assert.deepEqual(
    first.items.map((x) => x.metaId),
    ['m1', 'm2', 'm1']
  );
  assert.deepEqual(first.requeuedMetaIds, ['m1']);

  // Second Again on the same item in the same session does NOT re-append again
  const second = requeueItemOnAgain(first.items, 2, first.requeuedMetaIds);
  assert.equal(second.requeued, false);
  assert.deepEqual(
    second.items.map((x) => x.metaId),
    ['m1', 'm2', 'm1']
  );
});

test('normalizeMistakeChapterName and groupMistakesBySubjectChapter merge legacy chapter aliases', () => {
  assert.equal(
    normalizeMistakeChapterName('Alternating Current'),
    'Electromagnetic Induction and Alternating Currents'
  );
  assert.equal(
    normalizeMistakeChapterName('Electromagnetic Induction'),
    'Electromagnetic Induction and Alternating Currents'
  );
  assert.equal(normalizeMistakeChapterName('Semiconductors'), 'Electronic Devices');
  assert.equal(normalizeMistakeChapterName('Capacitors'), 'Electrostatics');
  assert.equal(normalizeMistakeChapterName('Ray Optics'), 'Ray Optics');

  const paper = makePaper();
  paper.questions[0].chapter = 'Alternating Current';
  paper.questions[1].subject = 'Physics';
  paper.questions[1].chapter = 'Electromagnetic Induction';
  paper.questions[2].chapter = 'Capacitors';
  const base = makeAttempt('ATT-ALIAS', 2000, ['wrong', 'wrong', 'wrong']);
  const attempt: ExamAttempt = {
    ...base,
    paperSnapshot: paper,
    questionTelemetry: base.questionTelemetry.map((row, idx) => ({
      ...row,
      subject: 'Physics',
      chapter: paper.questions[idx].chapter,
    })),
  };

  const items = buildMistakeNotebook([attempt], []);
  const groups = groupMistakesBySubjectChapter(items, 5000);
  const phys = groups.find((g) => g.subject === 'Physics');
  assert.ok(phys);
  assert.equal(phys.chapters.length, 2);
  const emiAc = phys.chapters.find(
    (c) => c.chapter === 'Electromagnetic Induction and Alternating Currents'
  );
  const electro = phys.chapters.find((c) => c.chapter === 'Electrostatics');
  assert.equal(emiAc?.items.length, 2);
  assert.equal(electro?.items.length, 1);
});

