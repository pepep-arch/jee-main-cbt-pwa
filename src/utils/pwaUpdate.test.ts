import test from 'node:test';
import assert from 'node:assert/strict';
import { createPwaUpdateController } from './pwaUpdate';

test('pwaUpdateController never reloads or activates update while an exam is in progress, and applies after submission', async () => {
  let updateCalls = 0;
  let reloadCalls = 0;
  let lastReloadAt: number | null = null;
  let clock = 100_000;

  const ctrl = createPwaUpdateController({
    reload: () => {
      reloadCalls += 1;
    },
    now: () => clock,
    getLastReloadAt: () => lastReloadAt,
    setLastReloadAt: (ts) => {
      lastReloadAt = ts;
    },
  });

  ctrl.setUpdateServiceWorker(async () => {
    updateCalls += 1;
    ctrl.notifyNeedReload();
  });

  // Boot directly into an active exam
  ctrl.setExamState('exam');

  // New deployment arrives mid-exam
  ctrl.notifyNeedRefresh();
  assert.equal(updateCalls, 0);
  assert.equal(reloadCalls, 0);
  assert.equal(ctrl.hasPendingUpdate(), true);

  // Even an external controllerchange reload notification must be deferred during exam
  ctrl.notifyNeedReload();
  assert.equal(reloadCalls, 0);

  // Exam finishes and submits -> deferred reload applies cleanly
  const applied = await ctrl.applyDeferredUpdateAfterExam();
  assert.equal(applied, true);
  assert.equal(reloadCalls, 1);
  assert.equal(ctrl.hasPendingUpdate(), false);

  // Second exam session: update arrives as waiting refresh only, applied via updateSW on submit
  clock += 30_000;
  ctrl.setExamState('exam');
  ctrl.notifyNeedRefresh();
  assert.equal(updateCalls, 0);
  assert.equal(reloadCalls, 1);

  const appliedSecond = await ctrl.applyDeferredUpdateAfterExam();
  assert.equal(appliedSecond, true);
  assert.equal(updateCalls, 1);
  assert.equal(reloadCalls, 2);
});

test('pwaUpdateController applies waiting update on next launch when idle and guards against reload loops', async () => {
  let updateCalls = 0;
  let reloadCalls = 0;
  let lastReloadAt: number | null = null;
  const clock = 200_000;

  const ctrl = createPwaUpdateController({
    reload: () => {
      reloadCalls += 1;
    },
    now: () => clock,
    getLastReloadAt: () => lastReloadAt,
    setLastReloadAt: (ts) => {
      lastReloadAt = ts;
    },
  });

  ctrl.setUpdateServiceWorker(async () => {
    updateCalls += 1;
    ctrl.notifyNeedReload();
  });

  // Waiting SW detected during boot (before IndexedDB check finishes)
  ctrl.notifyWaitingOnLaunch();
  assert.equal(updateCalls, 0);
  assert.equal(reloadCalls, 0);

  // Boot completes with no active exam -> transitions to idle and applies waiting SW
  ctrl.setExamState('idle');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(updateCalls, 1);
  assert.equal(reloadCalls, 1);

  // Immediate duplicate reload within guard window is suppressed
  ctrl.notifyNeedReload();
  assert.equal(reloadCalls, 1);
});
