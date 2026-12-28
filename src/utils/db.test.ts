import test from 'node:test';
import assert from 'node:assert/strict';
import {
  commitExamSubmissionWithAdapter,
  deriveSubmissionAttemptId,
  prepareBackupRestore,
  resolveAccountDataIsolation,
} from './db';
import type { ExamAttempt } from '../types/exam';
import { SAMPLE_TEST_01_RAW } from '../data/sampleTest';
import { validateAndNormalizePaper } from './scoring';

test('prepareBackupRestore skips an invalid legacy paper, keeps its attempts, and reports a warning', () => {
  const validPaper = validateAndNormalizePaper(SAMPLE_TEST_01_RAW);
  const legacyInvalidPaper = {
    testId: 'OLD-LEGACY-PAPER',
    title: 'Old Mock With Bad Key',
    durationMinutes: 180,
    questions: [
      {
        id: 'OLD-Q1',
        qNo: 1,
        subject: 'Physics',
        section: 'A',
        type: 'MCQ',
        chapter: 'Kinematics',
        topic: 'Motion',
        questionHtml: 'Broken question',
        options: [],
        correctAnswer: 'A',
        solutionHtml: 'Sol',
      },
    ],
  };

  const backup = {
    schemaVersion: 1,
    app: 'JEE Main CBT',
    exportedAt: '2026-12-12T00:00:00.000Z',
    papers: [validPaper, legacyInvalidPaper],
    attempts: [
      {
        attemptId: 'ATT-VALID-1',
        testId: validPaper.testId,
        paperTitle: validPaper.title,
      },
      {
        attemptId: 'ATT-OLD-LEGACY-1',
        testId: 'OLD-LEGACY-PAPER',
        paperTitle: 'Old Mock With Bad Key',
      },
    ],
    analyses: [{ analysisId: 'ANL-1', attemptId: 'ATT-OLD-LEGACY-1', title: 'Review' }],
    bugReports: [{ reportId: 'BUG-1', category: 'Other', description: 'Note' }],
    inProgress: null,
  };

  const prepared = prepareBackupRestore(backup);

  assert.equal(prepared.papers.length, 1);
  assert.equal(prepared.papers[0].testId, validPaper.testId);
  assert.equal(prepared.attempts.length, 2);
  assert.deepEqual(
    prepared.attempts.map((a) => a.attemptId),
    ['ATT-VALID-1', 'ATT-OLD-LEGACY-1']
  );
  assert.equal(prepared.analyses.length, 1);
  assert.equal(prepared.bugReports.length, 1);

  assert.equal(prepared.skippedPapers.length, 1);
  assert.equal(prepared.skippedPapers[0].testId, 'OLD-LEGACY-PAPER');
  assert.equal(prepared.skippedPapers[0].title, 'Old Mock With Bad Key');
  assert.match(prepared.skippedPapers[0].reason, /Question 1.*at least 2 options/i);
});

test('prepareBackupRestore rejects malformed backup structure before any DB clear can run', () => {
  assert.throws(() => prepareBackupRestore(null), /Invalid backup archive/);
  assert.throws(() => prepareBackupRestore({ papers: [] }), /papers.*attempts/);
  assert.throws(
    () => prepareBackupRestore({ papers: [], attempts: [], analyses: 'not-an-array' }),
    /analyses/
  );
});

test('deriveSubmissionAttemptId creates a stable idempotency key from sessionId', () => {
  assert.equal(deriveSubmissionAttemptId('SES-MOCK-12345', 'ATT-FALLBACK'), 'ATT-MOCK-12345');
  assert.equal(deriveSubmissionAttemptId('custom-session', 'ATT-FALLBACK'), 'ATT-custom-session');
  assert.equal(deriveSubmissionAttemptId(undefined, 'ATT-FALLBACK'), 'ATT-FALLBACK');
});

test('commitExamSubmissionWithAdapter writes once and deduplicates raced submits', async () => {
  const store = new Map<string, ExamAttempt>();
  let activeDeleted = 0;
  let putCalls = 0;

  const adapter = {
    getAttempt: async (id: string) => store.get(id),
    putAttempt: async (attempt: ExamAttempt) => {
      putCalls += 1;
      store.set(attempt.attemptId, attempt);
    },
    deleteActiveSession: async () => {
      activeDeleted += 1;
    },
  };

  const baseAttempt = {
    attemptId: 'ATT-TEMP-1',
    sessionId: 'SES-RACE-42',
    testId: 'MOCK-1',
    paperTitle: 'Race Test',
    totalScore: 180,
  } as ExamAttempt;

  const first = await commitExamSubmissionWithAdapter(baseAttempt, adapter);
  const second = await commitExamSubmissionWithAdapter(
    { ...baseAttempt, attemptId: 'ATT-TEMP-2', totalScore: 120 },
    adapter
  );

  assert.equal(first.attemptId, 'ATT-RACE-42');
  assert.equal(second.attemptId, 'ATT-RACE-42');
  assert.equal(second.totalScore, 180);
  assert.equal(store.size, 1);
  assert.equal(putCalls, 1);
  assert.equal(activeDeleted, 2);
});

test('resolveAccountDataIsolation flags mismatching owners and allows matching or empty owners', () => {
  assert.equal(resolveAccountDataIsolation(null, 'uid-b'), 'ok');
  assert.equal(resolveAccountDataIsolation('uid-a', 'uid-a'), 'ok');
  assert.equal(resolveAccountDataIsolation('uid-a', 'uid-b'), 'conflict');
});
