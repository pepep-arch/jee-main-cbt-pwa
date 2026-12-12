import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareBackupRestore } from './db';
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
        options: [
          { key: 'A', html: '1' },
          { key: 'B', html: '2' },
        ],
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
  assert.match(prepared.skippedPapers[0].reason, /Question 1.*4 options/i);
});

test('prepareBackupRestore rejects malformed backup structure before any DB clear can run', () => {
  assert.throws(() => prepareBackupRestore(null), /Invalid backup archive/);
  assert.throws(() => prepareBackupRestore({ papers: [] }), /papers.*attempts/);
  assert.throws(
    () => prepareBackupRestore({ papers: [], attempts: [], analyses: 'not-an-array' }),
    /analyses/
  );
});
