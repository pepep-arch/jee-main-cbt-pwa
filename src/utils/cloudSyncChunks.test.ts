import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_USER_CHUNK_COUNT,
  USER_CHUNK_MAX_BYTES,
  USER_INLINE_LIMIT_BYTES,
  estimateUtf8Bytes,
  extractValidChunkCount,
  getRollbackChunkIndices,
  getStaleChunkIndices,
  isValidUserChunkDoc,
  parseChunkedRecord,
  prepareUserRecordChunks,
  reassembleJsonChunks,
  splitJsonIntoChunks,
  splitJsonIntoUtf8Chunks,
  stripUndefinedDeep,
  toChunkDocId,
  utf8ByteLength,
} from './cloudSyncChunks';

const encoder = new TextEncoder();

describe('utf8ByteLength & estimateUtf8Bytes', () => {
  it('matches TextEncoder for ASCII, 2-byte, 3-byte, emoji, math symbols, and lone surrogates', () => {
    const samples = [
      '',
      'hello world',
      'café résumé naïve',
      'αβγδεζηθλμπ∑∫√∞≠≤≥',
      'हिन्दी गणित भौतिकी रसायन',
      '🚀🔥📘🎯',
      '𝒜𝒷𝒸 𝕏𝕐ℤ',
      'lone high \ud800 next',
      'lone high end \ud83d',
      'lone low \udc00 next',
      'pair then lone \ud83d\ude80\ud800!',
    ];
    for (const s of samples) {
      assert.equal(utf8ByteLength(s), encoder.encode(s).length, `mismatch for ${JSON.stringify(s)}`);
    }
  });

  it('handles undefined and multi-byte JSON objects accurately', () => {
    assert.equal(estimateUtf8Bytes(undefined), 0);
    assert.equal(estimateUtf8Bytes(null), 4);
    const obj = { formula: '∫₀^∞ e^{-x²} dx = √π/2 🚀' };
    assert.equal(estimateUtf8Bytes(obj), encoder.encode(JSON.stringify(obj)).length);
    assert.ok(estimateUtf8Bytes(obj) > JSON.stringify(obj).length);
  });
});

describe('stripUndefinedDeep', () => {
  it('strips undefined, functions, symbols, empty keys, reserved __*__ keys, and normalizes NaN/Infinity/-0', () => {
    const nullProto = Object.create(null) as Record<string, unknown>;
    nullProto.keep = 'yes';
    nullProto.drop = undefined;
    nullProto.__reserved__ = 'no';
    nullProto.badNum = Number.NaN;

    const input = {
      ok: 'value',
      undef: undefined,
      fn: () => 42,
      sym: Symbol('x'),
      '': 'empty-key',
      __proto_like__: 'reserved',
      negZero: -0,
      inf: Number.POSITIVE_INFINITY,
      negInf: Number.NEGATIVE_INFINITY,
      nan: Number.NaN,
      arr: [1, undefined, () => {}, Symbol('y'), Number.NaN, [2, undefined, Number.POSITIVE_INFINITY]],
      nullProto,
      date: new Date('2026-01-01T00:00:00.000Z'),
    };

    const out = stripUndefinedDeep(input) as Record<string, unknown>;
    assert.equal(out.ok, 'value');
    assert.equal('undef' in out, false);
    assert.equal('fn' in out, false);
    assert.equal('sym' in out, false);
    assert.equal('' in out, false);
    assert.equal('__proto_like__' in out, false);
    assert.equal(Object.is(out.negZero, 0), true);
    assert.equal(out.inf, 0);
    assert.equal(out.negInf, 0);
    assert.equal(out.nan, 0);
    assert.deepEqual(out.arr, [1, null, null, null, 0, '[2,null,0]']);
    assert.deepEqual(out.nullProto, { keep: 'yes', badNum: 0 });
    assert.ok(out.date instanceof Date);
  });
});

describe('splitJsonIntoUtf8Chunks & splitJsonIntoChunks', () => {
  it('keeps every chunk within maxBytes UTF-8 and never splits surrogate pairs', () => {
    const text = 'x'.repeat(3) + '🚀' + '∑∫αβ' + '𝒜' + 'हिन्दी' + 'z'.repeat(10);
    for (const limit of [4, 5, 7, 10, 16]) {
      const chunks = splitJsonIntoUtf8Chunks(text, limit);
      assert.equal(chunks.join(''), text);
      for (const c of chunks) {
        assert.ok(utf8ByteLength(c) <= limit, `chunk exceeded ${limit} bytes: ${utf8ByteLength(c)}`);
        assert.equal(utf8ByteLength(c), encoder.encode(c).length);
        // Ensure no chunk starts with a low surrogate or ends with a high surrogate from a real pair
        const last = c.charCodeAt(c.length - 1);
        assert.ok(!(last >= 0xd800 && last <= 0xdbff), `split high surrogate at end of ${JSON.stringify(c)}`);
      }
    }
  });

  it('handles unpaired high surrogate followed by a normal character without merging them', () => {
    const str = 'ab\ud800cd🚀ef';
    const chunks = splitJsonIntoUtf8Chunks(str, 4);
    assert.equal(chunks.join(''), str);
    for (const c of chunks) {
      assert.ok(utf8ByteLength(c) <= 4);
    }
  });

  it('splits plain char chunks cleanly', () => {
    assert.deepEqual(splitJsonIntoChunks('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
    assert.deepEqual(splitJsonIntoChunks('', 4), []);
  });
});

describe('prepareUserRecordChunks', () => {
  it('returns inline when at or below inline limit', () => {
    const small = JSON.stringify({ title: 'Mock 1', data: 'a'.repeat(100) });
    const res = prepareUserRecordChunks(small);
    assert.equal(res.mode, 'inline');
    assert.equal(res.byteLength, utf8ByteLength(small));

    const exact = 'a'.repeat(USER_INLINE_LIMIT_BYTES);
    assert.equal(prepareUserRecordChunks(exact).mode, 'inline');
  });

  it('returns chunked when above inline limit and within MAX_USER_CHUNK_COUNT', () => {
    const large = JSON.stringify({ blob: 'A'.repeat(USER_INLINE_LIMIT_BYTES + 100_000) });
    const res = prepareUserRecordChunks(large);
    assert.equal(res.mode, 'chunked');
    if (res.mode === 'chunked') {
      assert.equal(res.chunks.length, 2);
      assert.ok(res.chunks.every((c) => utf8ByteLength(c) <= USER_CHUNK_MAX_BYTES));
      assert.equal(res.chunks.join(''), large);
    }
  });

  it('returns oversized when chunk count exceeds maxChunkCount', () => {
    const res = prepareUserRecordChunks('a'.repeat(500), {
      inlineLimitBytes: 100,
      chunkMaxBytes: 10,
      maxChunkCount: 40,
    });
    assert.equal(res.mode, 'oversized');
    if (res.mode === 'oversized') {
      assert.equal(res.chunkCount, 50);
    }
    assert.equal(MAX_USER_CHUNK_COUNT, 50);
  });
});

describe('reassembleJsonChunks & parseChunkedRecord', () => {
  it('reassembles out-of-order chunks and round-trips complex JSON with math/emoji', () => {
    const original = {
      testId: 't-1',
      title: 'JEE Adv ∫₀^∞ Paper 🚀',
      questions: [{ id: 'q1', text: 'हिन्दी αβγ ' + 'x'.repeat(200) }],
    };
    const serialized = JSON.stringify(original);
    const parts = splitJsonIntoUtf8Chunks(serialized, 50);
    const shuffled = parts
      .map((data, index) => ({ index, data }))
      .reverse();

    const parsed = parseChunkedRecord<typeof original>(shuffled, parts.length);
    assert.deepEqual(parsed, original);
  });

  it('rejects empty, incomplete, duplicate, or non-contiguous chunks', () => {
    assert.throws(() => reassembleJsonChunks([], 1), /No chunks found/);
    assert.throws(() => reassembleJsonChunks([{ index: 0, data: '{}' }], 2), /incomplete \(1\/2/i);
    assert.throws(
      () =>
        reassembleJsonChunks(
          [
            { index: 0, data: '{' },
            { index: 0, data: '}' },
          ],
          2
        ),
      /non-contiguous/i
    );
    assert.throws(
      () =>
        reassembleJsonChunks(
          [
            { index: 0, data: '{' },
            { index: 2, data: '}' },
          ],
          2
        ),
      /non-contiguous/i
    );
  });
});

describe('chunk lifecycle helpers', () => {
  it('computes stale trailing chunk indices on shrink and chunked->inline transition', () => {
    assert.deepEqual(getStaleChunkIndices(5, 2), [2, 3, 4]);
    assert.deepEqual(getStaleChunkIndices(3, 0), [0, 1, 2]);
    assert.deepEqual(getStaleChunkIndices(2, 5), []);
    assert.deepEqual(getStaleChunkIndices(3, 3), []);
    assert.deepEqual(getStaleChunkIndices(0, 0), []);
  });

  it('returns only newly added chunk indices for safe rollback', () => {
    assert.deepEqual(getRollbackChunkIndices([0, 1, 2], 0), [0, 1, 2]);
    assert.deepEqual(getRollbackChunkIndices([0, 1, 2, 3], 2), [2, 3]);
    assert.deepEqual(getRollbackChunkIndices([0, 1], 3), []);
  });

  it('extracts valid chunk counts and validates chunk docs', () => {
    assert.equal(extractValidChunkCount({ isChunked: true, chunkCount: 4 }), 4);
    assert.equal(extractValidChunkCount({ isChunked: true, chunkCount: 0 }), 0);
    assert.equal(extractValidChunkCount({ isChunked: false, chunkCount: 4 }), 0);
    assert.equal(extractValidChunkCount({}), 0);

    assert.equal(isValidUserChunkDoc({ index: 0, data: 'abc' }, '0'), true);
    assert.equal(isValidUserChunkDoc({ index: 1, data: 'abc' }, '0'), false);
    assert.equal(isValidUserChunkDoc({ index: -1, data: 'abc' }, '-1'), false);
    assert.equal(isValidUserChunkDoc({ index: 0, data: 123 }, '0'), false);
    assert.equal(toChunkDocId(7), '7');
  });
});
