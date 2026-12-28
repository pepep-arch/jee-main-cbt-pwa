import assert from 'node:assert/strict';
import test from 'node:test';
import { isOfflineProbePassing, verifyDeviceCompletelyOffline } from './usePWA';

test('verifyDeviceCompletelyOffline always runs the live fetch even when navigator.onLine is false', async () => {
  let fetchCalled = false;
  const result = await verifyDeviceCompletelyOffline(500, {
    getBrowserOnline: () => false,
    fetchImpl: async () => {
      fetchCalled = true;
      return new Response(null, { status: 204 });
    },
  });

  assert.equal(fetchCalled, true);
  assert.deepEqual(result, {
    browserOnline: false,
    probeSucceeded: true,
    probeTimedOut: false,
  });
  // Must NOT pass Offline-Only gate if live probe succeeded despite navigator.onLine === false
  assert.equal(isOfflineProbePassing(result), false);
});

test('verifyDeviceCompletelyOffline passes only when browserOnline is false and live probe fails', async () => {
  const result = await verifyDeviceCompletelyOffline(500, {
    getBrowserOnline: () => false,
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
  });

  assert.deepEqual(result, {
    browserOnline: false,
    probeSucceeded: false,
    probeTimedOut: false,
  });
  assert.equal(isOfflineProbePassing(result), true);
});

test('verifyDeviceCompletelyOffline fails gate if browserOnline is true even when probe fails', async () => {
  const result = await verifyDeviceCompletelyOffline(500, {
    getBrowserOnline: () => true,
    fetchImpl: async () => {
      throw new TypeError('Network unreachable');
    },
  });

  assert.equal(result.browserOnline, true);
  assert.equal(result.probeSucceeded, false);
  assert.equal(isOfflineProbePassing(result), false);
});

test('verifyDeviceCompletelyOffline reports probeTimedOut when abort timer fires', async () => {
  const result = await verifyDeviceCompletelyOffline(30, {
    getBrowserOnline: () => false,
    fetchImpl: async (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.');
          err.name = 'AbortError';
          reject(err);
        });
      }),
  });

  assert.deepEqual(result, {
    browserOnline: false,
    probeSucceeded: false,
    probeTimedOut: true,
  });
  assert.equal(isOfflineProbePassing(result), true);
});
