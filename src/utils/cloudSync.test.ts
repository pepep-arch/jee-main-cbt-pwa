import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sanitizeDeletedTombstones } from './appPrefs';
import {
  clampUtf8String,
  friendlyAuthError,
  isNativeCapacitorPlatform,
  withTimeout,
} from './cloudSync';

const encoder = new TextEncoder();

describe('clampUtf8String', () => {
  it('returns empty string for empty input or non-positive maxBytes', () => {
    assert.equal(clampUtf8String('', 10), '');
    assert.equal(clampUtf8String('abc', 0), '');
    assert.equal(clampUtf8String('abc', -5), '');
  });

  it('clamps ASCII, 2-byte, 3-byte, and 4-byte characters without exceeding maxBytes or splitting surrogates', () => {
    assert.equal(clampUtf8String('hello world', 5), 'hello');
    assert.equal(clampUtf8String('hello', 5), 'hello');

    // 25 emoji = 50 UTF-16 code units, 100 UTF-8 bytes -> clamped to 80 bytes (20 emoji)
    const emojis = '🚀'.repeat(25);
    const clampedEmoji = clampUtf8String(emojis, 80);
    assert.equal(encoder.encode(clampedEmoji).length, 80);
    assert.equal(clampedEmoji, '🚀'.repeat(20));

    // Odd byte budget must not include a partial 4-byte emoji
    const clampedEmojiOdd = clampUtf8String('🚀🚀', 7);
    assert.equal(clampedEmojiOdd, '🚀');
    assert.equal(encoder.encode(clampedEmojiOdd).length, 4);

    // 2000 Devanagari characters = 2000 UTF-16 code units, 6000 UTF-8 bytes -> <= 4000 bytes
    const devanagari = 'क'.repeat(2000);
    const clampedDev = clampUtf8String(devanagari, 4000);
    assert.ok(encoder.encode(clampedDev).length <= 4000);
    assert.equal(encoder.encode(clampedDev).length, 3999);

    // Mixed math + accented + emoji + lone surrogate
    const mixed = 'αβγ∑∫√ café \ud800 🚀 end';
    for (const budget of [1, 2, 3, 4, 7, 11, 15, 25, 100]) {
      const out = clampUtf8String(mixed, budget);
      assert.ok(encoder.encode(out).length <= budget, `exceeded budget ${budget}`);
    }
  });
});

describe('withTimeout', () => {
  it('resolves when inner promise completes before timeout', async () => {
    const val = await withTimeout(Promise.resolve('ok'), 200, 'test doc', 'read');
    assert.equal(val, 'ok');
  });

  it('propagates inner promise rejection before timeout', async () => {
    const boom = new Error('boom');
    await assert.rejects(
      () => withTimeout(Promise.reject(boom), 200, 'test doc', 'write'),
      (err: unknown) => err === boom
    );
  });

  it('rejects with deadline-exceeded error for stalled read and write promises', async () => {
    const never = new Promise<string>(() => {});
    await assert.rejects(
      () => withTimeout(never, 20, 'users/u1/papers', 'read'),
      (err: unknown) => {
        const e = err as Error & { code?: string };
        return e.code === 'deadline-exceeded' && /Read timed out/.test(e.message);
      }
    );
    await assert.rejects(
      () => withTimeout(never, 20, 'paper 1', 'write'),
      (err: unknown) => {
        const e = err as Error & { code?: string };
        return e.code === 'deadline-exceeded' && /Write timed out/.test(e.message);
      }
    );
  });
});

describe('isNativeCapacitorPlatform & friendlyAuthError', () => {
  it('detects native Capacitor platform safely', () => {
    const originalWindow = (globalThis as { window?: unknown }).window;
    try {
      delete (globalThis as { window?: unknown }).window;
      assert.equal(isNativeCapacitorPlatform(), false);

      (globalThis as { window?: unknown }).window = {};
      assert.equal(isNativeCapacitorPlatform(), false);

      (globalThis as { window?: unknown }).window = {
        Capacitor: { isNativePlatform: () => false },
      };
      assert.equal(isNativeCapacitorPlatform(), false);

      (globalThis as { window?: unknown }).window = {
        Capacitor: { isNativePlatform: () => true },
      };
      assert.equal(isNativeCapacitorPlatform(), true);

      (globalThis as { window?: unknown }).window = {
        Capacitor: {
          isNativePlatform: () => {
            throw new Error('bridge error');
          },
        },
      };
      assert.equal(isNativeCapacitorPlatform(), false);
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
  });

  it('maps WebView Google Sign-In errors to Email/Password guidance', () => {
    assert.match(
      friendlyAuthError(new Error('403 disallowed_useragent')),
      /Email & Password/i
    );
    assert.match(
      friendlyAuthError(new Error('auth/operation-not-supported-in-this-environment')),
      /Email & Password/i
    );
  });
});

describe('appPrefs tombstone safety cap', () => {
  it('caps each tombstone bucket at 400 newest entries', () => {
    const now = Date.now();
    const papers: Record<string, number> = {};
    for (let i = 0; i < 600; i += 1) {
      papers[`paper_${i}`] = now - (600 - i) * 1000;
    }
    const sanitized = sanitizeDeletedTombstones({ papers }, now);
    const keys = Object.keys(sanitized.papers);
    assert.equal(keys.length, 400);
    assert.equal('paper_599' in sanitized.papers, true);
    assert.equal('paper_0' in sanitized.papers, false);
  });
});
