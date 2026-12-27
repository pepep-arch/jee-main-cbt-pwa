import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExamAttempt, OfflineTestAnalysis, QuestionTelemetry } from '../types/exam';
import { computeCrossAttemptAnalytics } from './analytics';
import { computeTimeSinkTraps } from './insights';
import { computeCombinedDashboardMetrics, buildCombinedSubjectBreakdown } from './offlineAnalysis';
import {
  formatTimeWindowLabel,
  generateAnalyticsSummaryPdfDocument,
  generateAttemptPdfDocument,
  generateMistakesPdfDocument,
  pdfSafeText,
  slugifyPdfFilename,
} from './pdfReport';

function makeQuestion(overrides: Partial<QuestionTelemetry>): QuestionTelemetry {
  return {
    questionId: overrides.questionId ?? 'q1',
    qNo: overrides.qNo ?? 1,
    subject: overrides.subject ?? 'Physics',
    section: overrides.section ?? 'A',
    type: overrides.type ?? 'MCQ',
    chapter: overrides.chapter ?? 'Kinematics',
    topic: overrides.topic ?? 'Projectile Motion',
    selectedAnswer: overrides.selectedAnswer ?? 'A',
    correctAnswer: overrides.correctAnswer ?? 'A',
    status: overrides.status ?? 'correct',
    marks: overrides.marks ?? 4,
    maxMarks: overrides.maxMarks ?? 4,
    activeTimeSeconds: overrides.activeTimeSeconds ?? 95,
    visitCount: overrides.visitCount ?? 1,
    markedForReview: overrides.markedForReview ?? false,
    visitTelemetry: overrides.visitTelemetry,
  };
}

function makeAttempt(overrides: Partial<ExamAttempt> = {}): ExamAttempt {
  const questionTelemetry = overrides.questionTelemetry ?? [
    makeQuestion({ questionId: 'p1', qNo: 1, subject: 'Physics', chapter: 'Kinematics', status: 'correct', marks: 4, activeTimeSeconds: 70 }),
    makeQuestion({ questionId: 'p2', qNo: 2, subject: 'Physics', chapter: 'Electrostatics', status: 'wrong', marks: -1, selectedAnswer: 'B', correctAnswer: 'C', activeTimeSeconds: 210 }),
    makeQuestion({ questionId: 'c1', qNo: 3, subject: 'Chemistry', chapter: 'GOC', status: 'correct', marks: 4, activeTimeSeconds: 55 }),
    makeQuestion({ questionId: 'm1', qNo: 4, subject: 'Mathematics', chapter: '3D Geometry', status: 'unattempted', marks: 0, selectedAnswer: '', activeTimeSeconds: 180 }),
  ];

  return {
    attemptId: overrides.attemptId ?? 'att-pdf-1',
    testId: overrides.testId ?? 'gtm-34',
    paperTitle: overrides.paperTitle ?? 'JEE Main GTM-34 (Morning Shift)',
    startedAt: Date.UTC(2026, 10, 15, 3, 30),
    submittedAt: overrides.submittedAt ?? Date.UTC(2026, 10, 15, 6, 30),
    totalScore: overrides.totalScore ?? 168,
    maxMarks: overrides.maxMarks ?? 300,
    accuracy: overrides.accuracy ?? 78.4,
    totalCorrect: overrides.totalCorrect ?? 44,
    totalWrong: overrides.totalWrong ?? 8,
    totalUnattempted: overrides.totalUnattempted ?? 23,
    totalTimeSeconds: overrides.totalTimeSeconds ?? 9600,
    strictMode: false,
    includeInAnalysis: true,
    autoSubmitted: false,
    autoSubmitReason: null,
    focusExitCount: 0,
    focusExitEvents: [],
    subjectStats: overrides.subjectStats ?? [
      { subject: 'Physics', score: 62, maxMarks: 100, correct: 16, wrong: 2, unattempted: 7, accuracy: 88.9, activeTimeSeconds: 3100 },
      { subject: 'Chemistry', score: 68, maxMarks: 100, correct: 18, wrong: 4, unattempted: 3, accuracy: 81.8, activeTimeSeconds: 2400 },
      { subject: 'Mathematics', score: 38, maxMarks: 100, correct: 10, wrong: 2, unattempted: 13, accuracy: 83.3, activeTimeSeconds: 4100 },
    ],
    questionTelemetry,
    paperSnapshot: {
      testId: 'gtm-34',
      title: 'JEE Main GTM-34 (Morning Shift)',
      durationMinutes: 180,
      subjects: ['Physics', 'Chemistry', 'Mathematics'],
      markingScheme: {
        mcq: { correct: 4, wrong: -1 },
        numerical: { correct: 4, wrong: 0 },
      },
      questions: [],
      importedAt: Date.UTC(2026, 10, 10),
      totalMarks: 300,
      mcqCount: 60,
      numericalCount: 15,
    },
  };
}

function makeOfflineAnalysis(): OfflineTestAnalysis {
  return {
    id: 'off-1',
    source: 'offline',
    title: 'PYQ 2025 Jan 24 S1',
    importedAt: Date.UTC(2026, 10, 18),
    testDate: Date.UTC(2026, 10, 18),
    totalScore: 192,
    maxMarks: 300,
    accuracy: 82.0,
    subjects: [
      { subject: 'Physics', score: 74, maxMarks: 100, accuracy: 86.0 },
      { subject: 'Chemistry', score: 68, maxMarks: 100, accuracy: 80.0 },
      { subject: 'Mathematics', score: 50, maxMarks: 100, accuracy: 78.0 },
    ],
    chapters: [
      { subject: 'Physics', chapter: 'EM Waves', accuracy: 50 },
    ],
    topics: [
      { subject: 'Physics', chapter: 'EM Waves', topic: 'Displacement Current', accuracy: 0, missed: true },
    ],
    missedTopics: [
      { subject: 'Physics', topic: 'Displacement Current' },
    ],
  };
}

function pdfHeader(doc: ReturnType<typeof generateAttemptPdfDocument>): string {
  const bytes = new Uint8Array(doc.output('arraybuffer'));
  return new TextDecoder('latin1').decode(bytes.slice(0, 5));
}

test('slugifyPdfFilename normalizes titles and falls back cleanly', () => {
  assert.equal(slugifyPdfFilename('JEE Main GTM-34 / Shift 1!', 'report'), 'jee-main-gtm-34-shift-1-report.pdf');
  assert.equal(slugifyPdfFilename('   ', 'summary'), 'jee-cbt-report-summary.pdf');
});

test('formatTimeWindowLabel returns expected labels', () => {
  assert.equal(formatTimeWindowLabel('all'), 'All Time');
  assert.equal(formatTimeWindowLabel('last_5'), 'Last 5 Tests');
  assert.equal(formatTimeWindowLabel('last_30_days'), 'Last 30 Days');
});

test('pdfSafeText sanitizes non-Latin-1 typography for built-in Helvetica', () => {
  const sanitized = pdfSafeText('Score ↑12 · Physics → 85% — “Good” ≥ 70% × 2');
  assert.equal(sanitized, 'Score +12 | Physics -> 85% - "Good" >= 70% x 2');
  assert.equal(pdfSafeText(null), '');
});

test('generateAttemptPdfDocument builds a valid PDF with attempt sections', () => {
  const attempt = makeAttempt();
  const doc = generateAttemptPdfDocument(attempt);
  assert.ok(doc.getNumberOfPages() >= 1);
  assert.equal(pdfHeader(doc), '%PDF-');
  assert.ok(doc.output('arraybuffer').byteLength > 2000);
});

test('generateAnalyticsSummaryPdfDocument builds a valid PDF across combined sources', () => {
  const attempts = [makeAttempt()];
  const offlineAnalyses = [makeOfflineAnalysis()];
  const metrics = computeCombinedDashboardMetrics(attempts, offlineAnalyses);
  const crossAnalytics = computeCrossAttemptAnalytics(attempts);
  const subjectViews = buildCombinedSubjectBreakdown(attempts, offlineAnalyses);
  const timeSinks = computeTimeSinkTraps(attempts);

  const doc = generateAnalyticsSummaryPdfDocument({
    displayName: 'Suveash',
    timeWindow: 'last_5',
    metrics,
    crossAnalytics,
    subjectViews,
    timeSinks,
    attempts,
    offlineAnalyses,
  });

  assert.ok(doc.getNumberOfPages() >= 1);
  assert.equal(pdfHeader(doc), '%PDF-');
  assert.ok(doc.output('arraybuffer').byteLength > 2500);
});

test('generateMistakesPdfDocument builds a valid PDF with chapter, status, key, reason tag, and remark', () => {
  const attempt = makeAttempt();
  const doc = generateMistakesPdfDocument({
    title: 'Physics - Electrostatics',
    filterSummary: 'Errors & Left · Physics · Electrostatics',
    studentName: 'Suveash',
    items: [
      {
        metaId: 'gtm-34__p2',
        testId: 'gtm-34',
        paperTitle: 'JEE Main GTM-34',
        source: 'cbt',
        questionId: 'p2',
        qNo: 2,
        subject: 'Physics',
        section: 'A',
        chapter: 'Electrostatics',
        topic: 'Gauss Law',
        type: 'MCQ',
        latestStatus: 'wrong',
        latestSelectedAnswer: 'B',
        correctAnswer: 'C',
        lastAttemptId: 'att-pdf-1',
        lastAttemptAt: attempt.submittedAt,
        timesMissed: 1,
        timesWrong: 1,
        timesSkipped: 0,
        timesPartial: 0,
        timesCorrectAfterMiss: 0,
        avgTimeSeconds: 210,
        bookmarked: true,
        starRating: 3,
        mastered: false,
        note: 'Forgot solid angle factor',
        reasonTag: 'Forgot Formula',
        remark: 'Forgot solid angle factor',
        question: {
          id: 'p2',
          qNo: 2,
          subject: 'Physics',
          section: 'A',
          type: 'MCQ',
          chapter: 'Electrostatics',
          topic: 'Gauss Law',
          sourceTag: 'GTM-34',
          questionHtml: '<p>Electric flux through a hemisphere enclosing charge q?</p>',
          options: [],
          correctAnswer: 'C',
          solutionHtml: '',
        },
        sourcePaper: attempt.paperSnapshot,
      },
    ],
  });

  assert.ok(doc.getNumberOfPages() >= 1);
  assert.equal(pdfHeader(doc), '%PDF-');
  assert.ok(doc.output('arraybuffer').byteLength > 2000);
});

