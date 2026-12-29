import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  friendlyFirestoreError,
  getFirestoreErrorCode,
  isPermissionDeniedOrNotFound,
} from './firestoreErrors.ts';

describe('firestoreErrors', () => {
  it('extracts code from error.code or bracket prefix', () => {
    assert.equal(getFirestoreErrorCode({ code: 'permission-denied', message: 'nope' }), 'permission-denied');
    assert.equal(getFirestoreErrorCode(new Error('[deadline-exceeded] Write timed out')), 'deadline-exceeded');
    assert.equal(getFirestoreErrorCode(new Error('plain message')), undefined);
  });

  it('detects permission-denied and not-found accurately', () => {
    assert.equal(isPermissionDeniedOrNotFound({ code: 'permission-denied' }), true);
    assert.equal(isPermissionDeniedOrNotFound({ code: 'not-found' }), true);
    assert.equal(
      isPermissionDeniedOrNotFound(new Error('Missing or insufficient permissions.')),
      true
    );
    assert.equal(isPermissionDeniedOrNotFound({ code: 'unavailable' }), false);
  });

  it('formats raw Firestore errors into clear user-facing messages', () => {
    assert.match(
      friendlyFirestoreError({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }),
      /data is safe on this device/i
    );
    assert.match(
      friendlyFirestoreError(new Error('Failed to get document because the client is offline.')),
      /offline or unreachable/i
    );
    assert.match(
      friendlyFirestoreError({ code: 'deadline-exceeded', message: 'Timeout' }),
      /timed out/i
    );
    assert.match(
      friendlyFirestoreError({ code: 'resource-exhausted', message: 'Quota exceeded' }),
      /quota/i
    );
    assert.match(
      friendlyFirestoreError({ code: 'unauthenticated', message: 'Missing auth' }),
      /session expired/i
    );
  });
});
