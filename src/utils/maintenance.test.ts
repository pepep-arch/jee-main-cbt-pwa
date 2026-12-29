import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  MAINTENANCE_ETA_MAX_LENGTH,
  MAINTENANCE_MESSAGE_MAX_LENGTH,
  MAINTENANCE_STORAGE_KEY,
  OFFLINE_MAINTENANCE_MESSAGE,
  buildMaintenanceWritePayload,
  compareAppVersions,
  evaluateMaintenanceGate,
  isEnvMaintenanceOverride,
  normalizeMaintenanceStatus,
  readCachedMaintenanceStatus,
  sanitizeMinSupportedVersion,
  writeCachedMaintenanceStatus,
  type MaintenanceStatus,
} from './maintenanceLogic';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    dump() {
      return store;
    },
  };
}

test('isEnvMaintenanceOverride strictly recognizes true values only', () => {
  assert.equal(isEnvMaintenanceOverride('true'), true);
  assert.equal(isEnvMaintenanceOverride(' TRUE '), true);
  assert.equal(isEnvMaintenanceOverride(true), true);
  assert.equal(isEnvMaintenanceOverride('false'), false);
  assert.equal(isEnvMaintenanceOverride('1'), false);
  assert.equal(isEnvMaintenanceOverride(''), false);
  assert.equal(isEnvMaintenanceOverride(undefined), false);
});

test('normalizeMaintenanceStatus and buildMaintenanceWritePayload enforce schema bounds', () => {
  const longMessage = 'x'.repeat(MAINTENANCE_MESSAGE_MAX_LENGTH + 40);
  const longEta = 'y'.repeat(MAINTENANCE_ETA_MAX_LENGTH + 20);

  const normalized = normalizeMaintenanceStatus(
    { maintenanceMode: true, message: longMessage, eta: longEta, verifiedAt: 12345 },
    999
  );
  assert.equal(normalized.maintenanceMode, true);
  assert.equal(normalized.message.length, MAINTENANCE_MESSAGE_MAX_LENGTH);
  assert.equal(normalized.eta?.length, MAINTENANCE_ETA_MAX_LENGTH);
  assert.equal(normalized.verifiedAt, 12345);

  const blankPayload = buildMaintenanceWritePayload({
    maintenanceMode: false,
    message: '   ',
    eta: '   ',
  });
  assert.equal(blankPayload.maintenanceMode, false);
  assert.equal(blankPayload.message, DEFAULT_MAINTENANCE_MESSAGE);
  assert.equal('eta' in blankPayload, false);
});

test('localStorage cache round-trips status under jee_cbt_maintenance_status', () => {
  const storage = createMemoryStorage();
  assert.equal(readCachedMaintenanceStatus(storage), null);

  const sample: MaintenanceStatus = {
    maintenanceMode: true,
    message: 'Database upgrade in progress.',
    eta: '10:00 PM IST',
    verifiedAt: 1700000000000,
  };
  writeCachedMaintenanceStatus(sample, storage);

  const raw = storage.getItem(MAINTENANCE_STORAGE_KEY);
  assert.ok(raw);
  const restored = readCachedMaintenanceStatus(storage);
  assert.deepEqual(restored, sample);

  // Corrupt JSON fails closed as null
  storage.setItem(MAINTENANCE_STORAGE_KEY, '{not-json');
  assert.equal(readCachedMaintenanceStatus(storage), null);
});

test('evaluateMaintenanceGate always allows verified Developer Admin online and offline', () => {
  const onStatus: MaintenanceStatus = {
    maintenanceMode: true,
    message: 'Custom down message',
    eta: 'Back in 30 mins',
    verifiedAt: 100,
  };

  const onlineBypass = evaluateMaintenanceGate({
    isAdminSignedIn: true,
    envOverride: true,
    checkingInitial: false,
    isOnline: true,
    liveVerifiedThisSession: true,
    liveStatus: onStatus,
    cachedStatus: onStatus,
  });
  assert.equal(onlineBypass.access, 'allow');
  assert.equal(onlineBypass.isMaintenanceOn, true);
  assert.equal(onlineBypass.reason, 'admin_bypass');

  const offlineBypass = evaluateMaintenanceGate({
    isAdminSignedIn: true,
    envOverride: false,
    checkingInitial: false,
    isOnline: false,
    liveVerifiedThisSession: false,
    liveStatus: null,
    cachedStatus: onStatus,
  });
  assert.equal(offlineBypass.access, 'allow');
  assert.equal(offlineBypass.isMaintenanceOn, true);
  assert.equal(offlineBypass.reason, 'admin_bypass');
});

test('evaluateMaintenanceGate blocks non-admins on env override, live ON, cached ON, and offline unverified', () => {
  const offStatus: MaintenanceStatus = {
    maintenanceMode: false,
    message: DEFAULT_MAINTENANCE_MESSAGE,
    verifiedAt: 200,
  };
  const onStatus: MaintenanceStatus = {
    maintenanceMode: true,
    message: 'Scheduled shift update',
    eta: '11:30 PM IST',
    verifiedAt: 300,
  };

  // Build-time env override blocks immediately even while checking initial
  const envBlocked = evaluateMaintenanceGate({
    isAdminSignedIn: false,
    envOverride: true,
    checkingInitial: true,
    isOnline: true,
    liveVerifiedThisSession: true,
    liveStatus: offStatus,
    cachedStatus: offStatus,
  });
  assert.equal(envBlocked.access, 'block');
  assert.equal(envBlocked.reason, 'maintenance');

  // Initial in-flight check holds loading screen so main app never flashes
  const initialLoading = evaluateMaintenanceGate({
    isAdminSignedIn: false,
    envOverride: false,
    checkingInitial: true,
    isOnline: true,
    liveVerifiedThisSession: false,
    liveStatus: null,
    cachedStatus: offStatus,
  });
  assert.equal(initialLoading.access, 'loading');

  // Live server ON blocks with custom message + ETA
  const liveBlocked = evaluateMaintenanceGate({
    isAdminSignedIn: false,
    envOverride: false,
    checkingInitial: false,
    isOnline: true,
    liveVerifiedThisSession: true,
    liveStatus: onStatus,
    cachedStatus: offStatus,
  });
  assert.equal(liveBlocked.access, 'block');
  assert.equal(liveBlocked.reason, 'maintenance');
  assert.equal(liveBlocked.displayMessage, 'Scheduled shift update');
  assert.equal(liveBlocked.displayEta, '11:30 PM IST');

  // Cached ON without live verification blocks
  const cachedOnBlocked = evaluateMaintenanceGate({
    isAdminSignedIn: false,
    envOverride: false,
    checkingInitial: false,
    isOnline: false,
    liveVerifiedThisSession: false,
    liveStatus: null,
    cachedStatus: onStatus,
  });
  assert.equal(cachedOnBlocked.access, 'block');
  assert.equal(cachedOnBlocked.reason, 'maintenance');

  // Offline / unverified even when cache says FALSE still blocks and never leaks stale ETA
  const offlineBlocked = evaluateMaintenanceGate({
    isAdminSignedIn: false,
    envOverride: false,
    checkingInitial: false,
    isOnline: false,
    liveVerifiedThisSession: false,
    liveStatus: null,
    cachedStatus: { ...offStatus, eta: 'Old stale ETA' },
  });
  assert.equal(offlineBlocked.access, 'block');
  assert.equal(offlineBlocked.reason, 'offline_unverified');
  assert.equal(offlineBlocked.displayMessage, OFFLINE_MAINTENANCE_MESSAGE);
  assert.equal(offlineBlocked.displayEta, undefined);

  // Live server confirmed FALSE allows normal online use
  const allowed = evaluateMaintenanceGate({
    isAdminSignedIn: false,
    envOverride: false,
    checkingInitial: false,
    isOnline: true,
    liveVerifiedThisSession: true,
    liveStatus: offStatus,
    cachedStatus: onStatus,
  });
  assert.equal(allowed.access, 'allow');
  assert.equal(allowed.isMaintenanceOn, false);
  assert.equal(allowed.reason, 'none');
});

test('maintenance message and ETA truncation respects UTF-8 byte limits', () => {
  const emojiMsg = '🚀'.repeat(200); // 800 UTF-8 bytes, 400 UTF-16 code units
  const normalized = normalizeMaintenanceStatus({ maintenanceMode: true, message: emojiMsg, eta: '⏰'.repeat(50) }, 1);
  assert.ok(new TextEncoder().encode(normalized.message).length <= MAINTENANCE_MESSAGE_MAX_LENGTH);
  assert.ok(new TextEncoder().encode(normalized.eta ?? '').length <= MAINTENANCE_ETA_MAX_LENGTH);
});

test('sanitizeMinSupportedVersion and compareAppVersions handle semver and invalid input', () => {
  assert.equal(sanitizeMinSupportedVersion(' 1.2.0 '), '1.2.0');
  assert.equal(sanitizeMinSupportedVersion('v2.10.0-beta.1'), 'v2.10.0-beta.1');
  assert.equal(sanitizeMinSupportedVersion(''), undefined);
  assert.equal(sanitizeMinSupportedVersion('invalid!'), undefined);
  assert.equal(sanitizeMinSupportedVersion('1.2.3.4.5'), undefined);

  assert.equal(compareAppVersions('1.2.0', '1.10.0'), -1);
  assert.equal(compareAppVersions('v1.10.0', '1.2.0'), 1);
  assert.equal(compareAppVersions('1.1.0', '1.1.0'), 0);
  assert.equal(compareAppVersions('2026.12.29', '2026.12.30'), -1);
});

test('evaluateMaintenanceGate blocks outdated non-admins with update_required and allows admins/current builds', () => {
  const liveWithMinVer: MaintenanceStatus = {
    maintenanceMode: false,
    message: DEFAULT_MAINTENANCE_MESSAGE,
    minSupportedVersion: '1.2.0',
    verifiedAt: 500,
  };

  const outdated = evaluateMaintenanceGate({
    isAdminSignedIn: false,
    envOverride: false,
    checkingInitial: false,
    isOnline: true,
    liveVerifiedThisSession: true,
    liveStatus: liveWithMinVer,
    cachedStatus: null,
    currentAppVersion: '1.1.0',
  });
  assert.equal(outdated.access, 'block');
  assert.equal(outdated.reason, 'update_required');
  assert.equal(outdated.requiredVersion, '1.2.0');

  const upToDate = evaluateMaintenanceGate({
    isAdminSignedIn: false,
    envOverride: false,
    checkingInitial: false,
    isOnline: true,
    liveVerifiedThisSession: true,
    liveStatus: liveWithMinVer,
    cachedStatus: null,
    currentAppVersion: '1.2.0',
  });
  assert.equal(upToDate.access, 'allow');
  assert.equal(upToDate.reason, 'none');

  const adminOutdated = evaluateMaintenanceGate({
    isAdminSignedIn: true,
    envOverride: false,
    checkingInitial: false,
    isOnline: true,
    liveVerifiedThisSession: true,
    liveStatus: liveWithMinVer,
    cachedStatus: null,
    currentAppVersion: '1.0.0',
  });
  assert.equal(adminOutdated.access, 'allow');
});

