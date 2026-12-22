import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeStudyStreak,
  getAvatarInitial,
  getTimeGreeting,
  sanitizeUsername,
} from './appPrefs';

test('getTimeGreeting returns accurate time-of-day greeting', () => {
  assert.equal(getTimeGreeting(7), 'Good morning');
  assert.equal(getTimeGreeting(14), 'Good afternoon');
  assert.equal(getTimeGreeting(20), 'Good evening');
});

test('sanitizeUsername and getAvatarInitial normalize edge cases', () => {
  assert.equal(sanitizeUsername(' @Suveash JEE! '), 'suveash_jee');
  assert.equal(sanitizeUsername('   '), 'jee_aspirant');
  assert.equal(getAvatarInitial('Suveash'), 'S');
  assert.equal(getAvatarInitial(''), 'J');
});

test('computeStudyStreak counts consecutive active days and tolerates yesterday', () => {
  const day = 24 * 60 * 60 * 1000;
  const now = new Date('2026-12-20T14:00:00').getTime();
  assert.equal(computeStudyStreak([], now), 0);
  assert.equal(computeStudyStreak([now, now - day, now - 2 * day], now), 3);
  assert.equal(computeStudyStreak([now - day, now - 2 * day], now), 2);
  assert.equal(computeStudyStreak([now - 3 * day], now), 0);
});

test('loadUserPreferences defaults mistakeSrsEnabled to false without browser storage', async () => {
  const { loadUserPreferences } = await import('./appPrefs');
  const prefs = loadUserPreferences();
  assert.equal(prefs.mistakeSrsEnabled, false);
  assert.equal(prefs.srsDailyLimit, 20);
  assert.equal(prefs.srsIntroDismissed, false);
  assert.equal(prefs.targetExamDate, '');
  assert.equal(prefs.themeMode, 'light');
  assert.equal(prefs.targetScore, 180);
});

