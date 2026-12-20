import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveExamShortcut, stepExamFontScale } from './examPrefs';

test('stepExamFontScale clamps cleanly across sm -> md -> lg -> xl', () => {
  assert.equal(stepExamFontScale('sm', -1), 'sm');
  assert.equal(stepExamFontScale('sm', 1), 'md');
  assert.equal(stepExamFontScale('md', 1), 'lg');
  assert.equal(stepExamFontScale('lg', 1), 'xl');
  assert.equal(stepExamFontScale('xl', 1), 'xl');
});

test('resolveExamShortcut maps options, navigation, and ignores typing inputs/modifiers', () => {
  assert.deepEqual(
    resolveExamShortcut({ key: 'b', questionType: 'MCQ', optionCount: 4 }),
    { action: 'SELECT_OPTION_INDEX', index: 1 }
  );
  assert.deepEqual(
    resolveExamShortcut({ key: '3', questionType: 'MSQ', optionCount: 4 }),
    { action: 'SELECT_OPTION_INDEX', index: 2 }
  );
  assert.deepEqual(resolveExamShortcut({ key: 'n' }), { action: 'SAVE_AND_NEXT' });
  assert.deepEqual(resolveExamShortcut({ key: 'ArrowLeft' }), { action: 'PREVIOUS' });
  assert.deepEqual(resolveExamShortcut({ key: 'm' }), { action: 'MARK_AND_NEXT' });
  assert.deepEqual(resolveExamShortcut({ key: 'c' }), { action: 'CLEAR' });
  assert.deepEqual(
    resolveExamShortcut({ key: 'k', calculatorEnabled: true }),
    { action: 'TOGGLE_CALCULATOR' }
  );
  assert.equal(resolveExamShortcut({ key: 'k', calculatorEnabled: false }), null);
  assert.equal(resolveExamShortcut({ key: 'n', targetTag: 'INPUT' }), null);
  assert.equal(resolveExamShortcut({ key: 'c', ctrlKey: true }), null);
  assert.deepEqual(resolveExamShortcut({ key: '?' }), { action: 'TOGGLE_HELP' });
  assert.equal(resolveExamShortcut({ key: '?', targetTag: 'TEXTAREA' }), null);
});
