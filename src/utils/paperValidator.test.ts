import assert from 'node:assert/strict';
import test from 'node:test';
import { TEST_IMPORT_FORMAT_TEMPLATE } from './jsonTemplates';
import { inspectOfflineAnalysisJson, inspectTestPaperJson } from './paperValidator';

test('inspectTestPaperJson returns rich preview and detects percentileData on valid paper', () => {
  const raw = JSON.stringify(TEST_IMPORT_FORMAT_TEMPLATE);
  const res = inspectTestPaperJson(raw, raw.length);

  assert.equal(res.ok, true);
  assert.equal(res.errors.length, 0);
  assert.ok(res.preview);
  assert.equal(res.preview.questionCount, 3);
  assert.equal(res.preview.hasPercentileData, true);
  assert.equal(res.preview.typeCounts.MCQ, 1);
  assert.equal(res.preview.typeCounts.MSQ, 1);
  assert.equal(res.preview.typeCounts.NUMERICAL, 1);
  assert.equal(res.preview.sampleQuestions.length, 2);
});

test('inspectTestPaperJson reports clear JSON syntax error and line/col location', () => {
  const badJson = '{\n  "title": "Oops",\n  "questions": [\n}';
  const res = inspectTestPaperJson(badJson);
  assert.equal(res.ok, false);
  assert.equal(res.preview, null);
  assert.equal(res.errors.length, 1);
  assert.ok(res.errors[0].location.length > 0);
});

test('inspectTestPaperJson warns when percentileData or solutions are omitted', () => {
  const raw = JSON.stringify({
    title: 'Minimal Drill',
    questions: [
      {
        id: 'Q1',
        qNo: 1,
        subject: 'Physics',
        type: 'MCQ',
        questionHtml: 'Simple question?',
        options: ['A', 'B', 'C', 'D'],
        correctAnswer: 'A',
      },
    ],
  });
  const res = inspectTestPaperJson(raw);
  assert.equal(res.ok, true);
  assert.equal(res.preview?.hasPercentileData, false);
  assert.ok(res.warnings.some((w) => /solution/i.test(w)));
  assert.ok(res.warnings.some((w) => /percentile/i.test(w)));
});

test('inspectOfflineAnalysisJson validates valid payload and rejects missing score', () => {
  const valid = inspectOfflineAnalysisJson(
    JSON.stringify({
      title: 'Allen Major 01',
      score: 185,
      maxMarks: 300,
      subjects: [{ subject: 'Physics', score: 70, maxMarks: 100, accuracy: 82 }],
    })
  );
  assert.equal(valid.ok, true);
  assert.equal(valid.preview?.totalScore, 185);
  assert.equal(valid.preview?.subjectCount, 1);

  const invalid = inspectOfflineAnalysisJson(JSON.stringify({ title: 'Broken' }));
  assert.equal(invalid.ok, false);
  assert.equal(invalid.errors.length, 1);
});
