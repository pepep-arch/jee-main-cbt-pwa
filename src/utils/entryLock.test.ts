import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENTRY_LOCK_STORAGE_KEY,
  persistSessionUnlocked,
  readSessionUnlocked,
  verifyEntryPassword,
} from './entryLock';

test('verifyEntryPassword enforces exact case-sensitive match for qwerTy', () => {
  assert.equal(verifyEntryPassword('qwerTy'), true);
  assert.equal(verifyEntryPassword('qwerty'), false);
  assert.equal(verifyEntryPassword('QWERTY'), false);
  assert.equal(verifyEntryPassword('QwerTy'), false);
  assert.equal(verifyEntryPassword('qwerTY'), false);
  assert.equal(verifyEntryPassword(' qwerTy'), false);
  assert.equal(verifyEntryPassword('qwerTy '), false);
  assert.equal(verifyEntryPassword(''), false);
  assert.equal(verifyEntryPassword('qwerT'), false);
  assert.equal(verifyEntryPassword('qwerTyy'), false);
});

test('persistSessionUnlocked and readSessionUnlocked round-trip cleanly', () => {
  const backing = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => backing.get(key) ?? null,
    setItem: (key: string, value: string) => {
      backing.set(key, value);
    },
    removeItem: (key: string) => {
      backing.delete(key);
    },
  };

  assert.equal(readSessionUnlocked(mockStorage), false);

  persistSessionUnlocked(true, mockStorage);
  assert.equal(backing.get(ENTRY_LOCK_STORAGE_KEY), '1');
  assert.equal(readSessionUnlocked(mockStorage), true);

  persistSessionUnlocked(false, mockStorage);
  assert.equal(backing.has(ENTRY_LOCK_STORAGE_KEY), false);
  assert.equal(readSessionUnlocked(mockStorage), false);
});

test('session storage helpers handle throwing storage gracefully', () => {
  const brokenStorage = {
    getItem: () => {
      throw new Error('Blocked');
    },
    setItem: () => {
      throw new Error('Blocked');
    },
    removeItem: () => {
      throw new Error('Blocked');
    },
  };

  assert.equal(readSessionUnlocked(brokenStorage), false);
  assert.doesNotThrow(() => persistSessionUnlocked(true, brokenStorage));
  assert.doesNotThrow(() => persistSessionUnlocked(false, brokenStorage));
});
