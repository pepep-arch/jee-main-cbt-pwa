import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consumeOverlayPopstate,
  dismissOverlaySilently,
  getOverlayStackLengthForTest,
  registerOverlayBackHandler,
  resetOverlayBackStackForTest,
} from './historyNav';

function installMockWindowHistory() {
  const stack: unknown[] = [{ jeeCbtView: 'dashboard' }];
  let backCalls = 0;

  const mockWindow = {
    history: {
      get state() {
        return stack[stack.length - 1];
      },
      pushState(state: unknown) {
        stack.push(state);
      },
      replaceState(state: unknown) {
        stack[stack.length - 1] = state;
      },
      back() {
        backCalls += 1;
        if (stack.length > 1) stack.pop();
      },
    },
  };

  (globalThis as unknown as { window?: unknown }).window = mockWindow;
  return {
    stack,
    getBackCalls: () => backCalls,
    cleanup: () => {
      delete (globalThis as unknown as { window?: unknown }).window;
    },
  };
}

test('dismissOverlaySilently removes overlay from stack without calling window.history.back()', () => {
  resetOverlayBackStackForTest();
  const env = installMockWindowHistory();
  try {
    let closed = false;
    const unregister = registerOverlayBackHandler('submit-exam-modal', () => {
      closed = true;
    });

    assert.equal(getOverlayStackLengthForTest(), 1);
    assert.equal(dismissOverlaySilently('submit-exam-modal'), true);
    assert.equal(getOverlayStackLengthForTest(), 0);

    // Calling React effect cleanup after silent dismiss must NOT call history.back()
    unregister();
    assert.equal(env.getBackCalls(), 0);
    assert.equal(closed, false);

    // Next popstate is NOT ignored or swallowed by a stale overlay
    assert.equal(consumeOverlayPopstate(), 'none');
  } finally {
    env.cleanup();
    resetOverlayBackStackForTest();
  }
});

test('normal programmatic close pops history and ignores its own popstate, while Back closes topmost overlay', () => {
  resetOverlayBackStackForTest();
  const env = installMockWindowHistory();
  try {
    let closedByBack = false;
    const unregisterA = registerOverlayBackHandler('modal-a', () => {
      closedByBack = true;
    });
    const unregisterB = registerOverlayBackHandler('modal-b', () => {});

    // Programmatic close of modal-b calls history.back() once and ignores its popstate
    unregisterB();
    assert.equal(env.getBackCalls(), 1);
    assert.equal(consumeOverlayPopstate(), 'ignored');

    // Real Back press closes modal-a
    assert.equal(consumeOverlayPopstate(), 'overlay_closed');
    assert.equal(closedByBack, true);
    unregisterA();
    assert.equal(env.getBackCalls(), 1);
  } finally {
    env.cleanup();
    resetOverlayBackStackForTest();
  }
});
