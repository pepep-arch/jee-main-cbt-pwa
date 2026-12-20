import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAMPLE_OFFLINE_ANALYSIS_TEMPLATE,
  buildCombinedSubjectBreakdown,
  buildCombinedTrendPoints,
  computeCombinedDashboardMetrics,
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
