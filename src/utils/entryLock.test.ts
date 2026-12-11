import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENTRY_CUSTOM_PASSWORD_STORAGE_KEY,
  ENTRY_LOCK_STORAGE_KEY,
  ENTRY_LOCK_USER_STORAGE_KEY,
  changeCustomPassword,
  hasCustomPasswordConfigured,
  persistSessionUnlocked,
  readSessionUnlocked,
  setupCustomPassword,
  sha256Hex,
  verifyEntryCredentials,
  verifyEntryPassword,
  verifyEntryUsername,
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

test('verifyEntryUsername enforces exact authorized name Suveash Ponnvetrivel', () => {
  assert.equal(verifyEntryUsername('Suveash Ponnvetrivel'), true);
  assert.equal(verifyEntryUsername('  Suveash   Ponnvetrivel  '), true);
  assert.equal(verifyEntryUsername('suveash ponnvetrivel'), false);
  assert.equal(verifyEntryUsername('admin'), false);
  assert.equal(verifyEntryUsername('Suveash'), false);
  assert.equal(verifyEntryUsername(''), false);
});

test('setupCustomPassword, verifyEntryCredentials, and changeCustomPassword work offline', () => {
  const store = createMockStorage();
  assert.equal(hasCustomPasswordConfigured(store), false);

  // Reject unauthorized username during setup
  assert.deepEqual(
    setupCustomPassword('Other Person', 'MySecret123', 'MySecret123', store),
    { valid: false, error: 'Unauthorized username' }
  );

  // Reject too-short password
  assert.deepEqual(
    setupCustomPassword('Suveash Ponnvetrivel', '123', '123', store),
    { valid: false, error: 'Password must be at least 4 characters' }
  );

  // Reject mismatching confirmation
  assert.deepEqual(
    setupCustomPassword('Suveash Ponnvetrivel', 'MySecret123', 'MySecret456', store),
    { valid: false, error: 'Passwords do not match' }
  );

  // Valid first-time setup
  assert.deepEqual(
    setupCustomPassword('Suveash Ponnvetrivel', 'MySecret123', 'MySecret123', store),
    { valid: true, error: null }
  );
  assert.equal(hasCustomPasswordConfigured(store), true);
  // Stored value must not contain plaintext password
  const storedRaw = store.backing.get(ENTRY_CUSTOM_PASSWORD_STORAGE_KEY) ?? '';
  assert.equal(storedRaw.includes('MySecret123'), false);

  // Sign-in verification
  assert.equal(verifyEntryPassword('MySecret123', store), true);
  assert.equal(verifyEntryPassword('mysecret123', store), false);
  assert.deepEqual(verifyEntryCredentials('Suveash Ponnvetrivel', 'MySecret123', store), {
    valid: true,
    error: null,
  });
  assert.deepEqual(verifyEntryCredentials('Other Person', 'MySecret123', store), {
    valid: false,
    error: 'Invalid username or password',
  });
  assert.deepEqual(verifyEntryCredentials('Suveash Ponnvetrivel', 'WrongPass', store), {
    valid: false,
    error: 'Invalid username or password',
  });

  // Change password
  assert.deepEqual(changeCustomPassword('WrongOld', 'NewPass99', 'NewPass99', store), {
    valid: false,
    error: 'Current password is incorrect',
  });
  assert.deepEqual(changeCustomPassword('MySecret123', 'NewPass99', 'NewPass99', store), {
    valid: true,
    error: null,
  });
  assert.equal(verifyEntryPassword('MySecret123', store), false);
  assert.equal(verifyEntryPassword('NewPass99', store), true);
});

test('persistSessionUnlocked and readSessionUnlocked round-trip cleanly', () => {
  const mockStorage = createMockStorage();

  assert.equal(readSessionUnlocked(mockStorage), false);

  persistSessionUnlocked(true, mockStorage, 'Suveash Ponnvetrivel');
  assert.equal(mockStorage.backing.get(ENTRY_LOCK_STORAGE_KEY), '1');
  assert.equal(mockStorage.backing.get(ENTRY_LOCK_USER_STORAGE_KEY), 'Suveash Ponnvetrivel');
  assert.equal(readSessionUnlocked(mockStorage), true);

  persistSessionUnlocked(false, mockStorage);
  assert.equal(mockStorage.backing.has(ENTRY_LOCK_STORAGE_KEY), false);
  assert.equal(mockStorage.backing.has(ENTRY_LOCK_USER_STORAGE_KEY), false);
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
  assert.doesNotThrow(() => persistSessionUnlocked(true, brokenStorage, 'Suveash Ponnvetrivel'));
  assert.doesNotThrow(() => persistSessionUnlocked(false, brokenStorage));
});
