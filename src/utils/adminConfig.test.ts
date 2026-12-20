import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_EMAIL, formatRelativeTime, isAdminEmail, normalizeEmail } from './adminConfig';

test('isAdminEmail matches configured admin email case-insensitively and rejects empty/mismatch', () => {
  assert.equal(isAdminEmail('Admin@Example.com', 'admin@example.com'), true);
  assert.equal(isAdminEmail('  admin@example.com  ', 'ADMIN@EXAMPLE.COM'), true);
  assert.equal(isAdminEmail('student@example.com', 'admin@example.com'), false);
  assert.equal(isAdminEmail('admin@example.com', ''), false);
  assert.equal(isAdminEmail(null, 'admin@example.com'), false);
  assert.equal(normalizeEmail(' Test@Mail.COM '), 'test@mail.com');
  assert.equal(ADMIN_EMAIL.length > 0, true);
  assert.equal(isAdminEmail(ADMIN_EMAIL), true);
});

test('formatRelativeTime produces crisp human-readable labels', () => {
  const now = Date.UTC(2026, 11, 20, 12, 0, 0);
  assert.equal(formatRelativeTime(now - 20_000, now), 'Just now');
  assert.equal(formatRelativeTime(now - 5 * 60_000, now), '5 min ago');
  assert.equal(formatRelativeTime(now - 2 * 3600_000, now), '2 hours ago');
  assert.equal(formatRelativeTime(now - 26 * 3600_000, now), 'Yesterday');
  assert.equal(formatRelativeTime(now - 4 * 86400_000, now), '4 days ago');
});
