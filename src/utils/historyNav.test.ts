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

test('direct overlay handoff replaces dismissed overlay entry without racing history.back()', () => {
  resetOverlayBackStackForTest();
  const env = installMockWindowHistory();
  try {
    let drawerClosed = false;
    let modalClosed = false;

    const unregisterDrawer = registerOverlayBackHandler('mobile-palette-drawer', () => {
      drawerClosed = true;
    });
    assert.equal(env.stack.length, 2);

    // Transition directly from drawer -> modal without triggering async history.back()
    assert.equal(dismissOverlaySilently('mobile-palette-drawer'), true);
    const unregisterModal = registerOverlayBackHandler('submit-exam-modal', () => {
      modalClosed = true;
    });
    unregisterDrawer();

    assert.equal(env.getBackCalls(), 0);
    assert.equal(env.stack.length, 2);
    assert.deepEqual(env.stack[1], { jeeCbtView: 'dashboard', jeeCbtOverlay: 'submit-exam-modal' });
    assert.equal(drawerClosed, false);

    // Single Back press closes submit-exam-modal and returns directly to base view
    assert.equal(consumeOverlayPopstate(), 'overlay_closed');
    assert.equal(modalClosed, true);
    unregisterModal();
    assert.equal(consumeOverlayPopstate(), 'none');
  } finally {
    env.cleanup();
    resetOverlayBackStackForTest();
  }
});
