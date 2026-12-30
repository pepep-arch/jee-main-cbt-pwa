import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getLocalDayKey,
  markDailyKeyNotified,
  readAutoBackupMeta,
  readNotifiedIdSet,
  shouldNotifyDailyKey,
  stableNotificationId,
  writeAutoBackupMeta,
  writeNotifiedIdSet,
} from './appNotifications.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('appNotifications helpers', () => {
  it('formats local day keys consistently', () => {
    const d = new Date(2026, 0, 5, 9, 30);
    assert.equal(getLocalDayKey(d), '2026-01-05');
  });

  it('deduplicates daily keys per calendar day', () => {
    const store = createMemoryStorage();
    const day1 = new Date(2026, 4, 10, 8, 0);
    const day2 = new Date(2026, 4, 11, 8, 0);

    assert.equal(shouldNotifyDailyKey('k', day1, store), true);
    markDailyKeyNotified('k', day1, store);
    assert.equal(shouldNotifyDailyKey('k', day1, store), false);
    assert.equal(shouldNotifyDailyKey('k', day2, store), true);
  });

  it('produces deterministic positive 31-bit notification IDs', () => {
    const a = stableNotificationId('notif-1');
    const b = stableNotificationId('notif-1');
    const c = stableNotificationId('notif-2');
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.ok(a > 0 && a <= 0x7fffffff);
  });

  it('stores and reads notified ID sets and backup metadata safely', () => {
    const store = createMemoryStorage();
    assert.equal(readNotifiedIdSet('ids', store), null);
    writeNotifiedIdSet('ids', ['a', 'b', 'a'], store);
    const set = readNotifiedIdSet('ids', store);
    assert.ok(set?.has('a') && set?.has('b') && set.size === 2);

    assert.equal(readAutoBackupMeta(store), null);
    writeAutoBackupMeta(
      {
        lastDate: '2026-12-30',
        lastAt: 1700000000000,
        status: 'ok',
        path: 'Internal storage/jee cbt/backup/jee-main-cbt-backup.json',
      },
      store
    );
    assert.deepEqual(readAutoBackupMeta(store), {
      lastDate: '2026-12-30',
      lastAt: 1700000000000,
      status: 'ok',
      path: 'Internal storage/jee cbt/backup/jee-main-cbt-backup.json',
    });
  });
});
