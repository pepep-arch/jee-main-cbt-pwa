import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestPaper } from '../types/exam';
import { deriveBulkPaperMetadata, formatFileSizeCompact } from './bulkPaperMeta';

function makePaper(overrides: Partial<TestPaper> = {}): TestPaper {
  return {
    testId: 't1',
    title: 'JEE Main 2025 — 22 Jan Shift 1',
    examType: 'JEE Main',
    tags: ['2025', 'January', 'Shift 1'],
    durationMinutes: 180,
    subjects: ['Physics', 'Chemistry', 'Mathematics'],
    markingScheme: {
      mcq: { correct: 4, wrong: -1, unattempted: 0 },
      numerical: { correct: 4, wrong: -1, unattempted: 0 },
    },
    questions: [],
    importedAt: 0,
    totalMarks: 300,
    mcqCount: 0,
    numericalCount: 0,
    ...overrides,
  };
}

test('deriveBulkPaperMetadata extracts year, January session, and Shift from tags', () => {
  const meta = deriveBulkPaperMetadata({
    paper: makePaper({
      title: '22 Jan Morning Paper',
      tags: ['PYQ', '2025', 'Jan', 'Shift 2'],
    }),
    filename: 'jee_2025_paper.json',
    fallbackYear: 2026,
    fallbackShiftLabel: 'Apr Shift 1',
    category: 'pyq',
  });

  assert.equal(meta.title, '22 Jan Morning Paper');
  assert.equal(meta.year, 2025);
  assert.equal(meta.session, 'January (Session 1)');
  assert.equal(meta.shift, 'Shift 2');
  assert.equal(meta.shiftLabel, 'Jan Shift 2');
});

test('deriveBulkPaperMetadata extracts April session and falls back to filename for shift', () => {
  const meta = deriveBulkPaperMetadata({
    paper: makePaper({
      title: 'JEE Main 2024 Session 2 Mock',
      tags: [],
      examType: 'JEE Main 2024',
    }),
    filename: '04_April_Morning.json',
    fallbackYear: 2026,
    fallbackShiftLabel: 'Jan Shift 1',
    category: 'pyq',
  });

  assert.equal(meta.year, 2024);
  assert.equal(meta.session, 'April (Session 2)');
  assert.equal(meta.shift, '04 April Morning');
  assert.equal(meta.shiftLabel, '04 April Morning');
});

test('deriveBulkPaperMetadata falls back to selected year and shiftLabel when JSON omits them', () => {
  const meta = deriveBulkPaperMetadata({
    paper: makePaper({
      title: '',
      tags: [],
      examType: '',
    }),
    filename: 'full_mock_03.json',
    fallbackYear: 2026,
    fallbackShiftLabel: 'Jan Shift 1',
    category: 'public_mock',
  });

  assert.equal(meta.year, 2026);
  assert.equal(meta.session, 'January (Session 1)');
  assert.equal(meta.shift, 'full mock 03');
  assert.equal(meta.shiftLabel, 'Jan Shift 1');
  assert.equal(meta.title, 'full mock 03');
});

test('deriveBulkPaperMetadata recognizes short shift code s1/s2 in filename', () => {
  const meta = deriveBulkPaperMetadata({
    paper: makePaper({
      title: 'JEE Main Paper',
      tags: ['2026', 'April'],
      examType: 'JEE Main',
    }),
    filename: 'jee-2026-apr-s2.json',
    fallbackYear: 2025,
    fallbackShiftLabel: 'Jan Shift 1',
    category: 'pyq',
  });

  assert.equal(meta.year, 2026);
  assert.equal(meta.session, 'April (Session 2)');
  assert.equal(meta.shift, 'Shift 2');
  assert.equal(meta.shiftLabel, 'Apr Shift 2');
});

test('formatFileSizeCompact formats KB and MB cleanly', () => {
  assert.equal(formatFileSizeCompact(512), '1 KB');
  assert.equal(formatFileSizeCompact(450 * 1024), '450 KB');
  assert.equal(formatFileSizeCompact(1.5 * 1024 * 1024), '1.50 MB');
});
