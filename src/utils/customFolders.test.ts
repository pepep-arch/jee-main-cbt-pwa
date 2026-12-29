import test from 'node:test';
import assert from 'node:assert/strict';
import type { CustomFolderItem } from '../types/exam';
import {
  buildCustomFolderPracticePaper,
  computeFolderMembershipUpdates,
  countDistinctChaptersInFolder,
  createCustomFolder,
  sanitizeCustomFolder,
} from './customFolders';

function makeItem(overrides: Partial<CustomFolderItem> = {}): CustomFolderItem {
  return {
    metaId: 'T1::q1',
    testId: 'T1',
    questionId: 'q1',
    questionNumber: 1,
    subject: 'Physics',
    chapter: 'Kinematics',
    sourceTitle: 'Mock Test 1',
    sourceKind: 'cbt',
    addedAt: 1000,
    questionSnapshot: {
      text: '<p>Find velocity</p>',
      options: [
        { id: 'A', label: 'A', text: '10 m/s' },
        { id: 'B', label: 'B', text: '20 m/s' },
      ],
      correctAnswer: 'A',
      type: 'MCQ',
    },
    ...overrides,
  };
}

test('createCustomFolder trims name, validates non-empty, and defaults color', () => {
  const folder = createCustomFolder({ name: '  Must Revise  ', nowMs: 5000 });
  assert.equal(folder.name, 'Must Revise');
  assert.equal(folder.color, 'indigo');
  assert.equal(folder.createdAt, 5000);
  assert.equal(folder.updatedAt, 5000);
  assert.deepEqual(folder.items, []);

  assert.throws(() => createCustomFolder({ name: '   ' }), /empty/i);
});

test('sanitizeCustomFolder deduplicates items and normalizes invalid colors', () => {
  const itemA = makeItem({ metaId: 'T1::q1' });
  const itemADup = makeItem({ metaId: 'T1::q1', questionNumber: 9 });
  const clean = sanitizeCustomFolder({
    folderId: 'FLD-1',
    name: 'Algebra',
    color: 'purple',
    items: [itemA, itemADup, { invalid: true }],
    createdAt: 100,
    updatedAt: 200,
  });
  assert.ok(clean);
  assert.equal(clean.color, 'indigo');
  assert.equal(clean.items.length, 1);
  assert.equal(clean.items[0].metaId, 'T1::q1');
  assert.equal(sanitizeCustomFolder({ folderId: '', name: 'Bad' }), null);
});

test('computeFolderMembershipUpdates returns only modified folders and accurate savedCount', () => {
  const f1 = createCustomFolder({ folderId: 'F1', name: 'One', nowMs: 100 });
  const f2 = createCustomFolder({ folderId: 'F2', name: 'Two', nowMs: 100 });
  const item = makeItem();

  const added = computeFolderMembershipUpdates([f1, f2], item, ['F1'], 500);
  assert.equal(added.savedCount, 1);
  assert.equal(added.changedFolders.length, 1);
  assert.equal(added.changedFolders[0].folderId, 'F1');
  assert.equal(added.changedFolders[0].updatedAt, 500);

  // Move from F1 to F2
  const moved = computeFolderMembershipUpdates(added.updatedFolders, item, ['F2'], 900);
  assert.equal(moved.savedCount, 1);
  assert.equal(moved.changedFolders.length, 2);
  assert.equal(moved.updatedFolders.find((f) => f.folderId === 'F1')?.items.length, 0);
  assert.equal(moved.updatedFolders.find((f) => f.folderId === 'F2')?.items.length, 1);
});

test('countDistinctChaptersInFolder ignores case and blanks', () => {
  const folder = createCustomFolder({ folderId: 'F1', name: 'Mixed', nowMs: 100 });
  folder.items = [
    makeItem({ metaId: 'T1::1', chapter: 'Kinematics' }),
    makeItem({ metaId: 'T1::2', chapter: 'kinematics' }),
    makeItem({ metaId: 'T1::3', chapter: 'Thermodynamics' }),
    makeItem({ metaId: 'T1::4', chapter: '   ' }),
  ];
  assert.equal(countDistinctChaptersInFolder(folder), 2);
});

test('buildCustomFolderPracticePaper builds runnable paper and skips un-keyed items', () => {
  const folder = createCustomFolder({ folderId: 'F1', name: 'TopQs', nowMs: 100 });
  folder.items = [
    makeItem({ metaId: 'T1::q1', questionId: 'q1' }),
    makeItem({
      metaId: 'T1::q2',
      questionId: 'q2',
      subject: 'Chemistry',
      questionSnapshot: { text: 'No key here' },
    }),
    makeItem({
      metaId: 'T1::q3',
      questionId: 'q3',
      subject: 'Mathematics',
      questionSnapshot: {
        text: 'Evaluate 2+2',
        correctAnswer: '4',
        type: 'NUMERICAL',
      },
    }),
  ];

  const paper = buildCustomFolderPracticePaper(folder, 12345);
  assert.equal(paper.questions.length, 2);
  assert.equal(paper.mcqCount, 1);
  assert.equal(paper.numericalCount, 1);
  assert.deepEqual(paper.subjects, ['Physics', 'Mathematics']);
  assert.equal(paper.durationMinutes, null);

  const emptyFolder = createCustomFolder({ folderId: 'F2', name: 'Empty', nowMs: 100 });
  assert.throws(() => buildCustomFolderPracticePaper(emptyFolder), /no practiceable/i);
});

test('custom folder practice preserves range numerical, multi-value numerical, text, and MSQ grading fields', () => {
  const folder = createCustomFolder({ folderId: 'my folder:1', name: 'Special Keys', nowMs: 100 });
  assert.equal(folder.folderId, 'my_folder_1');

  folder.items = [
    makeItem({
      metaId: 'T1::num1',
      questionId: 'num1',
      questionSnapshot: {
        text: 'Range Q',
        correctAnswer: '2.5–3.5',
        numericalRange: { min: 2.5, max: 3.5 },
        type: 'NUMERICAL',
      },
    }),
    makeItem({
      metaId: 'T1::num2',
      questionId: 'num2',
      questionSnapshot: {
        text: 'Multi Num Q',
        correctAnswer: '1 or 2',
        acceptedNumericalValues: [1, 2],
        type: 'NUMERICAL',
      },
    }),
    makeItem({
      metaId: 'T1::txt1',
      questionId: 'txt1',
      questionSnapshot: {
        text: 'Text Q',
        correctAnswer: 'foo / bar',
        acceptedTextAnswers: ['foo', 'bar'],
        type: 'TEXT',
      },
    }),
    makeItem({
      metaId: 'T1::msq1',
      questionId: 'msq1',
      questionSnapshot: {
        text: 'MSQ Q',
        options: [
          { id: 'A', label: 'A', text: 'Opt A' },
          { id: 'B', label: 'B', text: 'Opt B' },
          { id: 'C', label: 'C', text: 'Opt C' },
        ],
        correctAnswer: 'A,C',
        correctAnswers: ['A', 'C'],
        type: 'MSQ',
      },
    }),
  ];

  const sanitized = sanitizeCustomFolder(folder);
  assert.ok(sanitized);
  const paper = buildCustomFolderPracticePaper(sanitized, 999);
  assert.deepEqual(paper.questions[0].numericalRange, { min: 2.5, max: 3.5 });
  assert.deepEqual(paper.questions[1].acceptedNumericalValues, [1, 2]);
  assert.deepEqual(paper.questions[2].acceptedTextAnswers, ['foo', 'bar']);
  assert.deepEqual(paper.questions[3].correctAnswers, ['A', 'C']);
});

test('computeFolderMembershipUpdates enforces 500-item folder cap', () => {
  const full = createCustomFolder({ folderId: 'FULL', name: 'Full', nowMs: 100 });
  full.items = Array.from({ length: 500 }, (_, i) =>
    makeItem({ metaId: `T1::q${i}`, questionId: `q${i}`, questionNumber: i + 1 })
  );
  assert.throws(
    () => computeFolderMembershipUpdates([full], makeItem({ metaId: 'T1::q501' }), ['FULL']),
    /500/
  );
});
