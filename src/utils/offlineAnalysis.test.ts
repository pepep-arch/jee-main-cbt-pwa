import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAMPLE_OFFLINE_ANALYSIS_TEMPLATE,
  buildCombinedSubjectBreakdown,
  buildCombinedTrendPoints,
  computeCombinedDashboardMetrics,
  extractMetaPatchesFromAttemptAnalysis,
  extractMetaPatchesFromOfflineAnalysis,
  normalizeOfflineTestAnalysis,
} from './offlineAnalysis';
import type { ExamAttempt } from '../types/exam';

test('normalizeOfflineTestAnalysis validates and parses coaching test JSON cleanly', () => {
  const normalized = normalizeOfflineTestAnalysis(SAMPLE_OFFLINE_ANALYSIS_TEMPLATE, 1700000000000);
  assert.equal(normalized.source, 'offline');
  assert.equal(normalized.totalScore, 196);
  assert.equal(normalized.maxMarks, 300);
  assert.equal(normalized.accuracy, 73);
  assert.equal(normalized.subjects.length, 3);
  assert.equal(normalized.chapters.length, 6);
  assert.equal(normalized.missedTopics.length, 3);

  assert.throws(() => normalizeOfflineTestAnalysis({}), /requires a "title"/i);
  assert.throws(() => normalizeOfflineTestAnalysis({ title: 'Mock' }), /score/i);
});

test('combined trend points, KPIs, and subject breakdown merge CBT and offline tests', () => {
  const off = normalizeOfflineTestAnalysis(SAMPLE_OFFLINE_ANALYSIS_TEMPLATE, 1700000000000);
  const cbtStub = {
    attemptId: 'ATT-1',
    testId: 'T-1',
    paperTitle: 'CBT Mock 1',
    startedAt: Date.parse('2026-12-19T10:00:00Z'),
    submittedAt: Date.parse('2026-12-19T13:00:00Z'),
    totalScore: 220,
    maxMarks: 300,
    accuracy: 85,
    totalCorrect: 58,
    totalWrong: 10,
    totalUnattempted: 7,
    totalTimeSeconds: 9000,
    strictMode: false,
    autoSubmitted: false,
    autoSubmitReason: null,
    focusExitCount: 2,
    focusExitEvents: [],
    subjectStats: [
      {
        subject: 'Physics',
        score: 80,
        maxMarks: 100,
        correct: 21,
        wrong: 4,
        unattempted: 0,
        accuracy: 84,
        activeTimeSeconds: 2000,
      },
    ],
    questionTelemetry: [],
    paperSnapshot: {
      testId: 'T-1',
      title: 'CBT Mock 1',
      durationMinutes: 180,
      subjects: ['Physics'],
      markingScheme: { mcq: { correct: 4, wrong: -1 }, numerical: { correct: 4, wrong: 0 } },
      questions: [],
      importedAt: 0,
      totalMarks: 300,
      mcqCount: 0,
      numericalCount: 0,
    },
  } as ExamAttempt;

  const trend = buildCombinedTrendPoints([cbtStub], [off], 'all');
  assert.equal(trend.length, 2);
  assert.equal(trend[0].source, 'offline');
  assert.equal(trend[1].source, 'cbt');

  const kpis = computeCombinedDashboardMetrics([cbtStub], [off], Date.parse('2026-12-20T12:00:00Z'));
  assert.equal(kpis.totalAttempts, 2);
  assert.equal(kpis.cbtAttempts, 1);
  assert.equal(kpis.offlineAttempts, 1);
  assert.equal(kpis.avgScore, 208);
  assert.equal(kpis.bestScore, 220);
  assert.equal(kpis.meanFocusExits, 2);

  const subjects = buildCombinedSubjectBreakdown([cbtStub], [off]);
  const phys = subjects.find((s) => s.subject === 'Physics');
  assert.ok(phys);
  assert.equal(phys.score, 154);
  assert.ok(phys.weakTopics.includes('Gauss Law'));
});

test('extractMetaPatchesFromOfflineAnalysis and extractMetaPatchesFromAttemptAnalysis read remarks, tags, and bookmarks', () => {
  const normalized = normalizeOfflineTestAnalysis(SAMPLE_OFFLINE_ANALYSIS_TEMPLATE, 1700000000000);
  const patches = extractMetaPatchesFromOfflineAnalysis(normalized);
  assert.ok(patches.length >= 2);
  assert.ok(patches.some((p) => Boolean(p.remark)));
  assert.ok(patches.some((p) => Boolean(p.reasonTag)));

  const attemptPatches = extractMetaPatchesFromAttemptAnalysis(
    {
      testId: 'T-09',
      questions: [
        {
          questionId: 'Q12',
          remark: 'Forgot chain rule term',
          errorReason: 'Forgot Formula',
          bookmarked: true,
        },
        {
          questionId: 'Q13',
          remark: '   ',
        },
      ],
    },
    'FALLBACK'
  );
  assert.equal(attemptPatches.length, 1);
  assert.equal(attemptPatches[0].testId, 'T-09');
  assert.equal(attemptPatches[0].questionId, 'Q12');
  assert.equal(attemptPatches[0].reasonTag, 'Forgot Formula');
  assert.equal(attemptPatches[0].bookmarked, true);
});

test('buildCombinedSubjectBreakdown splits a Physics + Chemistry partial attempt cleanly without creating a combined bucket or Mathematics entry', () => {
  const partialAttempt = {
    attemptId: 'ATT-PC-1',
    testId: 'T-PC',
    paperTitle: 'Full Mock (Partial PC)',
    startedAt: Date.parse('2026-12-20T10:00:00Z'),
    submittedAt: Date.parse('2026-12-20T12:00:00Z'),
    totalScore: 140,
    maxMarks: 200,
    accuracy: 80,
    totalCorrect: 36,
    totalWrong: 4,
    totalUnattempted: 10,
    totalTimeSeconds: 7000,
    strictMode: false,
    isPartialSubjectAttempt: true,
    attemptedSubjects: ['Physics', 'Chemistry'],
    includeInOverallAnalysis: false,
    includeInSubjectAnalysis: true,
    autoSubmitted: false,
    autoSubmitReason: null,
    focusExitCount: 0,
    focusExitEvents: [],
    subjectStats: [
      {
        subject: 'phy',
        score: 72,
        maxMarks: 100,
        correct: 19,
        wrong: 4,
        unattempted: 2,
        accuracy: 82.6,
        activeTimeSeconds: 3600,
      },
      {
        subject: 'chem',
        score: 68,
        maxMarks: 100,
        correct: 17,
        wrong: 0,
        unattempted: 8,
        accuracy: 100,
        activeTimeSeconds: 3400,
      },
    ],
    questionTelemetry: [],
    paperSnapshot: {
      testId: 'T-PC',
      title: 'Full Mock (Partial PC)',
      durationMinutes: 120,
      subjects: ['Physics', 'Chemistry'],
      markingScheme: { mcq: { correct: 4, wrong: -1 }, numerical: { correct: 4, wrong: 0 } },
      questions: [],
      importedAt: 0,
      totalMarks: 200,
      mcqCount: 0,
      numericalCount: 0,
    },
  } as ExamAttempt;

  const breakdown = buildCombinedSubjectBreakdown([partialAttempt], []);
  assert.deepEqual(
    breakdown.map((b) => b.subject).sort(),
    ['Chemistry', 'Physics']
  );
  const phys = breakdown.find((b) => b.subject === 'Physics');
  const chem = breakdown.find((b) => b.subject === 'Chemistry');
  assert.equal(phys?.score, 72);
  assert.equal(chem?.score, 68);
  assert.equal(breakdown.find((b) => b.subject === 'Mathematics'), undefined);
});


