import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExamAttempt, MistakeMeta, OfflineTestAnalysis } from '../types/exam';
import {
  buildCategoryTrendPoints,
  computeCategoryAnalytics,
  resolveOfflineCategory,
} from './categoryAnalytics';

function makeCbtAttempt(overrides: Partial<ExamAttempt> = {}): ExamAttempt {
  const base: ExamAttempt = {
    attemptId: 'CBT-1',
    testId: 'T-1',
    paperTitle: 'Allen GTM 01',
    startedAt: Date.parse('2026-11-10T09:00:00Z'),
    submittedAt: Date.parse('2026-11-10T12:00:00Z'),
    totalScore: 200,
    maxMarks: 300,
    accuracy: 80,
    totalCorrect: 52,
    totalWrong: 8,
    totalUnattempted: 15,
    totalTimeSeconds: 9800,
    strictMode: false,
    autoSubmitted: false,
    autoSubmitReason: null,
    focusExitCount: 2,
    focusExitEvents: [],
    totalAwayTimeSeconds: 45,
    subjectStats: [
      {
        subject: 'Physics',
        score: 72,
        maxMarks: 100,
        correct: 19,
        wrong: 4,
        unattempted: 2,
        accuracy: 82.6,
        activeTimeSeconds: 3200,
      },
      {
        subject: 'Chemistry',
        score: 74,
        maxMarks: 100,
        correct: 19,
        wrong: 2,
        unattempted: 4,
        accuracy: 90.5,
        activeTimeSeconds: 2600,
      },
      {
        subject: 'Mathematics',
        score: 54,
        maxMarks: 100,
        correct: 14,
        wrong: 2,
        unattempted: 9,
        accuracy: 87.5,
        activeTimeSeconds: 4000,
      },
    ],
    questionTelemetry: [
      {
        questionId: 'q1',
        qNo: 1,
        subject: 'Physics',
        section: 'Section A',
        chapter: 'Electrostatics',
        topic: 'Gauss Law',
        type: 'MCQ',
        status: 'correct',
        marks: 4,
        activeTimeSeconds: 90,
        visitCount: 1,
        selectedAnswer: 'A',
        correctAnswer: 'A',
        markedForReview: false,
        changeOutcome: 'WRONG_TO_RIGHT',
      },
      {
        questionId: 'q2',
        qNo: 2,
        subject: 'Physics',
        section: 'Section B',
        chapter: 'Rotational Motion',
        topic: 'Torque',
        type: 'NUMERICAL',
        status: 'wrong',
        marks: -1,
        activeTimeSeconds: 240,
        visitCount: 2,
        selectedAnswer: '5',
        correctAnswer: '6',
        markedForReview: false,
        changeOutcome: 'RIGHT_TO_WRONG',
      },
      {
        questionId: 'q3',
        qNo: 3,
        subject: 'Chemistry',
        section: 'Section A',
        chapter: 'Thermodynamics',
        topic: 'Entropy',
        type: 'MCQ',
        status: 'unattempted',
        marks: 0,
        activeTimeSeconds: 200,
        visitCount: 1,
        selectedAnswer: '',
        correctAnswer: 'C',
        markedForReview: false,
      },
    ],
    paperSnapshot: {
      testId: 'T-1',
      title: 'Allen GTM 01',
      durationMinutes: 180,
      subjects: ['Physics', 'Chemistry', 'Mathematics'],
      markingScheme: { mcq: { correct: 4, wrong: -1 }, numerical: { correct: 4, wrong: 0 } },
      questions: [
        {
          id: 'q2',
          qNo: 2,
          subject: 'Physics',
          section: 'Section B',
          chapter: 'Rotational Motion',
          topic: 'Torque',
          sourceTag: 'Allen GTM 01',
          type: 'NUMERICAL',
          questionHtml: 'Find torque about the pivot.',
          options: [],
          correctAnswer: '6',
          solutionHtml: 'τ = r × F',
        },
      ],
      importedAt: 0,
      totalMarks: 300,
      mcqCount: 60,
      numericalCount: 15,
    },
  };
  return { ...base, ...overrides };
}

function makeOfflineTest(overrides: Partial<OfflineTestAnalysis> = {}): OfflineTestAnalysis {
  const base: OfflineTestAnalysis = {
    id: 'OFF-1',
    source: 'offline',
    title: 'Allen IGTM 02',
    testDate: Date.parse('2026-11-20T09:00:00Z'),
    importedAt: Date.parse('2026-11-20T18:00:00Z'),
    totalScore: 224,
    maxMarks: 300,
    accuracy: 82.4,
    totalCorrect: 58,
    totalWrong: 8,
    totalUnattempted: 9,
    rank: '14',
    subjects: [
      {
        subject: 'Physics',
        score: 76,
        maxMarks: 100,
        accuracy: 80,
        correct: 20,
        wrong: 4,
        unattempted: 1,
      },
      {
        subject: 'Chemistry',
        score: 82,
        maxMarks: 100,
        accuracy: 88,
        correct: 21,
        wrong: 2,
        unattempted: 2,
      },
      {
        subject: 'Mathematics',
        score: 66,
        maxMarks: 100,
        accuracy: 78,
        correct: 17,
        wrong: 2,
        unattempted: 6,
      },
    ],
    chapters: [
      {
        subject: 'Physics',
        chapter: 'Electrostatics',
        accuracy: 75,
        correct: 3,
        wrong: 1,
        unattempted: 0,
      },
      {
        subject: 'Mathematics',
        chapter: 'Calculus',
        accuracy: 33.3,
        correct: 1,
        wrong: 2,
        unattempted: 1,
      },
    ],
    topics: [],
    missedTopics: [],
    rawData: {
      classRank: '14/250',
      classTopperScore: 268,
    },
  };
  return { ...base, ...overrides };
}

test('buildCategoryTrendPoints filters CBT and offline tests by category seamlessly', () => {
  const gtmOfficial = makeCbtAttempt({ attemptId: 'A1', paperTitle: 'Allen GTM 01' });
  const pyqCbt = makeCbtAttempt({
    attemptId: 'A2',
    paperTitle: 'JEE Main 2025 22 Jan Shift 1',
    submittedAt: Date.parse('2026-11-25T12:00:00Z'),
  });
  const miscCbt = makeCbtAttempt({
    attemptId: 'A3',
    paperTitle: 'Electrostatics Mini Quiz',
    maxMarks: 40,
    totalScore: 28,
    submittedAt: Date.parse('2026-11-28T12:00:00Z'),
  });
  const igtmOff = makeOfflineTest({ id: 'O1', title: 'Allen IGTM 02' });
  const pyqOff = makeOfflineTest({
    id: 'O2',
    title: 'JEE Main 2024 Shift 2 PYQ',
    testDate: Date.parse('2026-11-30T09:00:00Z'),
  });

  assert.equal(resolveOfflineCategory(igtmOff), 'gtm_igtm');
  assert.equal(resolveOfflineCategory(pyqOff), 'pyq');

  assert.equal(buildCategoryTrendPoints([gtmOfficial, pyqCbt, miscCbt], [igtmOff, pyqOff], 'all').length, 5);
  const officials = buildCategoryTrendPoints([gtmOfficial, pyqCbt, miscCbt], [igtmOff, pyqOff], 'gtm_official');
  assert.equal(officials.length, 1);
  assert.equal(officials[0].category, 'gtm_official');

  const igtms = buildCategoryTrendPoints([gtmOfficial, pyqCbt, miscCbt], [igtmOff, pyqOff], 'gtm_igtm');
  assert.equal(igtms.length, 1);
  assert.equal(igtms[0].source, 'offline');
  assert.equal(igtms[0].category, 'gtm_igtm');

  const pyqs = buildCategoryTrendPoints([gtmOfficial, pyqCbt, miscCbt], [igtmOff, pyqOff], 'pyq');
  assert.equal(pyqs.length, 2);
  assert.deepEqual(
    pyqs.map((p) => p.id),
    ['A2', 'O2']
  );
});

test('computeCategoryAnalytics returns real KPIs, PCM deep stats, telemetry, chapters, reasons, and zero percentile fields', () => {
  const gtmOfficial = makeCbtAttempt({ attemptId: 'CBT-1', paperTitle: 'Allen GTM 01', totalScore: 200 });
  const igtmOff = makeOfflineTest({ id: 'OFF-1', title: 'Allen IGTM 02', totalScore: 224 });
  const miscCbt = makeCbtAttempt({
    attemptId: 'MISC-1',
    paperTitle: 'Unit Drill',
    maxMarks: 60,
    totalScore: 44,
  });

  const meta: MistakeMeta[] = [
    {
      metaId: 'T-1__q2',
      testId: 'T-1',
      questionId: 'q2',
      note: '',
      reasonTag: 'Silly Mistake',
      remark: 'Missed minus sign',
      bookmarked: true,
      mastered: false,
      updatedAt: Date.now(),
    },
  ];

  const result = computeCategoryAnalytics([gtmOfficial, miscCbt], [igtmOff], meta, 'all');

  assert.equal(result.records.length, 2);
  assert.equal(result.kpis.testCount, 2);
  assert.equal(result.kpis.cbtCount, 1);
  assert.equal(result.kpis.offlineCount, 1);
  assert.equal(result.kpis.avgScore, 212);
  assert.equal(result.kpis.bestScore, 224);
  assert.equal(result.kpis.latestScore, 224);
  assert.equal(result.kpis.scoreDeltaVsPrev, 24);
  assert.equal(result.kpis.avgNegCost, 4.5);
  assert.equal(result.kpis.avgSwingCost, 22.5);
  assert.equal(result.kpis.latestClassRank, '14');
  assert.equal(result.kpis.latestClassTopperScore, 268);
  assert.equal(result.kpis.avgGapToTopper, 44);
  assert.equal('percentile' in result.kpis, false);
  assert.equal('estimatedPercentile' in result.kpis, false);

  const phys = result.subjects.find((s) => s.subject === 'Physics');
  assert.ok(phys);
  assert.equal(phys.avgScore, 74);
  assert.equal(phys.bestScore, 76);
  assert.equal(phys.lowestScore, 72);
  assert.equal(phys.hasSectionSplit, true);
  assert.equal(phys.sec1ScoreAvg, 4);
  assert.equal(phys.sec2ScoreAvg, -1);

  assert.equal(result.telemetry.hasTelemetry, true);
  assert.equal(result.telemetry.avgTimeCorrectSec, 90);
  assert.equal(result.telemetry.avgTimeWrongSec, 240);
  assert.equal(result.telemetry.avgTimeSkippedSec, 200);
  assert.equal(result.telemetry.rightToWrongCount, 1);
  assert.equal(result.telemetry.wrongToRightCount, 1);
  assert.equal(result.telemetry.avgFocusExits, 2);
  assert.equal(result.telemetry.timeSinkCount, 2);
  assert.equal(result.telemetry.wastedTimeSec, 440);

  assert.equal(result.weakestChapters[0].chapter, 'Rotational Motion');
  assert.equal(result.strongestChapters[0].chapter, 'Electrostatics');

  assert.equal(result.mistakeReasons.length, 9);
  const silly = result.mistakeReasons.find((r) => r.tag === 'Silly Mistake');
  assert.ok(silly);
  assert.equal(silly.count, 1);
  assert.equal(silly.marksLost, 4);
});

test('computeCategoryAnalytics handles offline-only category with no fabricated telemetry', () => {
  const igtmOff = makeOfflineTest({
    id: 'OFF-ONLY',
    title: 'Allen IGTM 05',
    rank: undefined,
    rawData: undefined,
  });

  const result = computeCategoryAnalytics([], [igtmOff], [], 'gtm_igtm');
  assert.equal(result.kpis.testCount, 1);
  assert.equal(result.kpis.cbtCount, 0);
  assert.equal(result.kpis.offlineCount, 1);
  assert.equal(result.kpis.scoreDeltaVsPrev, null);
  assert.equal(result.kpis.benchmarkTestCount, 0);
  assert.equal(result.telemetry.hasTelemetry, false);
  assert.equal(result.telemetry.avgTimeCorrectSec, null);
  assert.equal(result.telemetry.avgTimeWrongSec, null);
  assert.equal(result.telemetry.avgFocusExits, null);
});
