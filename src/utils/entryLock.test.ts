import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENTRY_CUSTOM_PASSWORDS_STORAGE_KEY,
  ENTRY_LOCK_STORAGE_KEY,
  ENTRY_LOCK_USER_STORAGE_KEY,
  ENTRY_RETURNING_USER_STORAGE_KEY,
  changeCustomPassword,
  hasAnyPasswordConfigured,
  hasPasswordForUser,
  isReturningDeviceUser,
  markReturningDeviceUser,
  persistSessionUnlocked,
  readSessionUnlocked,
  readSessionUser,
  resolveAuthorizedUsername,
  setupCustomPassword,
  sha256Hex,
  verifyEntryCredentials,
  verifyEntryUsername,
  verifyUserPassword,
} from './entryLock';

function createMockStorage() {
  const backing = new Map<string, string>();
  return {
    backing,
    getItem: (key: string) => backing.get(key) ?? null,
    setItem: (key: string, value: string) => {
      backing.set(key, value);
    },
    removeItem: (key: string) => {
      backing.delete(key);
    },
  };
}

test('sha256Hex computes standard NIST SHA-256 digest', () => {
  assert.equal(
    sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
});

test('verifyEntryUsername authorizes exactly Suveash, Ponnvetrivel, and Naresh as separate usernames', () => {
  assert.equal(verifyEntryUsername('Suveash'), true);
  assert.equal(verifyEntryUsername('  Suveash  '), true);
  assert.equal(verifyEntryUsername('Ponnvetrivel'), true);
  assert.equal(verifyEntryUsername('  Ponnvetrivel  '), true);
  assert.equal(verifyEntryUsername('Naresh'), true);
  assert.equal(verifyEntryUsername('  Naresh  '), true);
  assert.equal(resolveAuthorizedUsername('Suveash'), 'Suveash');
  assert.equal(resolveAuthorizedUsername('Ponnvetrivel'), 'Ponnvetrivel');
  assert.equal(resolveAuthorizedUsername('Naresh'), 'Naresh');

  // Reject combined strings, partial names, wrong casing, and unauthorized names
  assert.equal(verifyEntryUsername('Suveash Ponnvetrivel'), false);
  assert.equal(verifyEntryUsername('Ponnvet'), false);
  assert.equal(verifyEntryUsername('suveash'), false);
  assert.equal(verifyEntryUsername('ponnvetrivel'), false);
  assert.equal(verifyEntryUsername('naresh'), false);
  assert.equal(verifyEntryUsername('admin'), false);
  assert.equal(verifyEntryUsername(''), false);
});

test('Suveash, Ponnvetrivel, and Naresh each set and manage their own independent offline passwords', () => {
  const store = createMockStorage();
  assert.equal(hasAnyPasswordConfigured(store), false);
  assert.equal(hasPasswordForUser('Suveash', store), false);
  assert.equal(hasPasswordForUser('Ponnvetrivel', store), false);
  assert.equal(hasPasswordForUser('Naresh', store), false);

  // Reject unauthorized username during setup
  assert.deepEqual(
    setupCustomPassword('Other Person', 'MySecret123', 'MySecret123', store),
    { valid: false, error: 'Unauthorized username' }
  );

  // Suveash sets their own password
  assert.deepEqual(
    setupCustomPassword('Suveash', 'SuvPass!1', 'SuvPass!1', store),
    { valid: true, error: null, username: 'Suveash' }
  );
  assert.equal(hasAnyPasswordConfigured(store), true);
  assert.equal(hasPasswordForUser('Suveash', store), true);
  assert.equal(hasPasswordForUser('Ponnvetrivel', store), false);
  assert.equal(hasPasswordForUser('Naresh', store), false);

  // Cannot overwrite Suveash's already-configured password from setup
  assert.equal(setupCustomPassword('Suveash', 'OtherPass', 'OtherPass', store).valid, false);

  // Ponnvetrivel and Naresh independently set their own separate passwords
  assert.deepEqual(
    setupCustomPassword('Ponnvetrivel', 'PonPass!2', 'PonPass!2', store),
    { valid: true, error: null, username: 'Ponnvetrivel' }
  );
  assert.deepEqual(
    setupCustomPassword('Naresh', 'NarPass!3', 'NarPass!3', store),
    { valid: true, error: null, username: 'Naresh' }
  );
  assert.equal(hasPasswordForUser('Ponnvetrivel', store), true);
  assert.equal(hasPasswordForUser('Naresh', store), true);

  // Stored JSON must never contain plaintext passwords
  const storedRaw = store.backing.get(ENTRY_CUSTOM_PASSWORDS_STORAGE_KEY) ?? '';
  assert.equal(storedRaw.includes('SuvPass!1'), false);
  assert.equal(storedRaw.includes('PonPass!2'), false);
  assert.equal(storedRaw.includes('NarPass!3'), false);

  // Each user can ONLY sign in with their own password (no cross-user acceptance)
  assert.deepEqual(verifyEntryCredentials('Suveash', 'SuvPass!1', store), {
    valid: true,
    error: null,
    username: 'Suveash',
  });
  assert.deepEqual(verifyEntryCredentials('Ponnvetrivel', 'PonPass!2', store), {
    valid: true,
    error: null,
    username: 'Ponnvetrivel',
  });
  assert.deepEqual(verifyEntryCredentials('Naresh', 'NarPass!3', store), {
    valid: true,
    error: null,
    username: 'Naresh',
  });
  assert.equal(verifyEntryCredentials('Suveash', 'PonPass!2', store).valid, false);
  assert.equal(verifyEntryCredentials('Ponnvetrivel', 'NarPass!3', store).valid, false);
  assert.equal(verifyEntryCredentials('Naresh', 'SuvPass!1', store).valid, false);

  // Changing Suveash's password leaves Ponnvetrivel's and Naresh's passwords untouched
  assert.deepEqual(changeCustomPassword('Suveash', 'WrongOld', 'NewSuv99', 'NewSuv99', store), {
    valid: false,
    error: 'Current password is incorrect',
  });
  assert.deepEqual(changeCustomPassword('Suveash', 'SuvPass!1', 'NewSuv99', 'NewSuv99', store), {
    valid: true,
    error: null,
    username: 'Suveash',
  });
  assert.equal(verifyUserPassword('Suveash', 'SuvPass!1', store), false);
  assert.equal(verifyUserPassword('Suveash', 'NewSuv99', store), true);
  assert.equal(verifyUserPassword('Ponnvetrivel', 'PonPass!2', store), true);
  assert.equal(verifyUserPassword('Naresh', 'NarPass!3', store), true);
});

test('persistSessionUnlocked, readSessionUnlocked, and readSessionUser round-trip cleanly', () => {
  const mockStorage = createMockStorage();

  assert.equal(readSessionUnlocked(mockStorage), false);
  assert.equal(readSessionUser(mockStorage), null);

  persistSessionUnlocked(true, mockStorage, 'Ponnvetrivel');
  assert.equal(mockStorage.backing.get(ENTRY_LOCK_STORAGE_KEY), '1');
  assert.equal(mockStorage.backing.get(ENTRY_LOCK_USER_STORAGE_KEY), 'Ponnvetrivel');
  assert.equal(readSessionUnlocked(mockStorage), true);
  assert.equal(readSessionUser(mockStorage), 'Ponnvetrivel');

  persistSessionUnlocked(true, mockStorage, 'Naresh');
  assert.equal(readSessionUser(mockStorage), 'Naresh');

  persistSessionUnlocked(false, mockStorage);
  assert.equal(mockStorage.backing.has(ENTRY_LOCK_STORAGE_KEY), false);
  assert.equal(mockStorage.backing.has(ENTRY_LOCK_USER_STORAGE_KEY), false);
  assert.equal(readSessionUnlocked(mockStorage), false);
  assert.equal(readSessionUser(mockStorage), null);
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
  assert.equal(readSessionUser(brokenStorage), null);
  assert.doesNotThrow(() => persistSessionUnlocked(true, brokenStorage, 'Suveash'));
  assert.doesNotThrow(() => persistSessionUnlocked(false, brokenStorage));
});

test('isReturningDeviceUser detects returning devices via jee_cbt_returning_user flag or stored credentials', () => {
  const freshStore = createMockStorage();
  assert.equal(isReturningDeviceUser(freshStore), false);

  markReturningDeviceUser(freshStore);
  assert.equal(freshStore.backing.get(ENTRY_RETURNING_USER_STORAGE_KEY), 'true');
  assert.equal(isReturningDeviceUser(freshStore), true);

  // Also detects returning user automatically after setupCustomPassword even without pre-existing flag
  const setupStore = createMockStorage();
  assert.equal(isReturningDeviceUser(setupStore), false);
  setupCustomPassword('Naresh', 'Pass1234', 'Pass1234', setupStore);
  assert.equal(setupStore.backing.get(ENTRY_RETURNING_USER_STORAGE_KEY), 'true');
  assert.equal(isReturningDeviceUser(setupStore), true);

  // Still detects returning user if only password records exist (legacy device without flag)
  setupStore.backing.delete(ENTRY_RETURNING_USER_STORAGE_KEY);
  assert.equal(isReturningDeviceUser(setupStore), true);
});
