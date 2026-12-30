/**
 * Pure, zero-Firebase helper utilities for UTF-8-safe chunking and sanitization
 * of large Firestore documents (both user backup records and public papers).
 */

export const MAX_DOC_BYTES = 900_000; // Legacy single-doc limit (headroom under Firestore 1 MiB cap)
export const USER_INLINE_LIMIT_BYTES = 700_000; // Chunk user backup docs above this UTF-8 JSON size
export const USER_CHUNK_MAX_BYTES = 550_000; // Max UTF-8 bytes per user backup chunk doc
export const MAX_USER_CHUNK_COUNT = 50; // ~27.5 MB per single record at 550 KB/chunk (rules cap: 100)

export const PUBLIC_PAPER_INLINE_LIMIT_BYTES = 700_000;
export const PUBLIC_PAPER_CHUNK_CHARS = 550_000;
export const PUBLIC_PAPER_CHUNK_MAX_BYTES = 550_000;

export const USER_CHUNKABLE_COLLECTIONS = [
  'papers',
  'attempts',
  'analyses',
  'offlineAnalyses',
  'customFolders',
] as const;

export type UserChunkableCollection = (typeof USER_CHUNKABLE_COLLECTIONS)[number];

export interface ChunkRecord {
  index: number;
  data: string;
}

export type PreparedUserChunks =
  | { mode: 'inline'; byteLength: number }
  | { mode: 'chunked'; byteLength: number; chunks: string[] }
  | { mode: 'oversized'; byteLength: number; chunkCount: number };

/**
 * Returns the exact UTF-8 byte length of a JS string matching
 * `new TextEncoder().encode(str).length`, with zero intermediate allocations.
 * Properly handles surrogate pairs (4 bytes) and unpaired surrogates (3 bytes as U+FFFD).
 */
export function utf8ByteLength(str: string): number {
  let bytes = 0;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        // Unpaired high surrogate encodes as U+FFFD (3 bytes in UTF-8)
        bytes += 3;
      }
    } else {
      // BMP code points (0x800..0xd7ff, 0xe000..0xffff) and unpaired low surrogates (U+FFFD)
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * Estimates the exact UTF-8 byte size of a JSON-serializable value.
 * Returns 0 for top-level `undefined`.
 */
export function estimateUtf8Bytes(value: unknown): number {
  const json = JSON.stringify(value);
  if (json === undefined) return 0;
  return utf8ByteLength(json);
}

/**
 * Recursively sanitizes values for Firestore:
 * - Drops `undefined`, function, and symbol object values
 * - Drops empty keys and reserved `__*__` keys
 * - Handles both `Object.prototype` and null-prototype (`Object.create(null)`) plain objects
 * - Converts `undefined`, function, and symbol array entries to `null`
 * - Converts nested arrays (unsupported by Firestore) to JSON strings
 * - Replaces non-finite numbers (`NaN`, `Infinity`, `-Infinity`) with `0` and normalizes `-0` to `0`
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Object.is(value, -0)) return 0 as unknown as T;
    return value;
  }
  if (typeof value === 'function' || typeof value === 'symbol') {
    return null as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => {
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') {
        return null;
      }
      if (Array.isArray(item)) {
        try {
          return JSON.stringify(stripUndefinedDeep(item));
        } catch {
          return '[]';
        }
      }
      return stripUndefinedDeep(item);
    }) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
        if (!k || (k.startsWith('__') && k.endsWith('__'))) continue;
        out[k] = stripUndefinedDeep(v);
      }
      return out as T;
    }
  }
  return value;
}

export function splitJsonIntoChunks(
  jsonStr: string,
  chunkChars: number = PUBLIC_PAPER_CHUNK_CHARS
): string[] {
  const size = Math.max(1, Math.floor(chunkChars));
  const chunks: string[] = [];
  for (let i = 0; i < jsonStr.length; i += size) {
    chunks.push(jsonStr.slice(i, i + size));
  }
  return chunks;
}

/**
 * Splits a JSON string into chunks guaranteed to stay within `maxBytes` UTF-8 bytes
 * without splitting valid UTF-16 surrogate pairs.
 */
export function splitJsonIntoUtf8Chunks(
  jsonStr: string,
  maxBytes: number = PUBLIC_PAPER_CHUNK_MAX_BYTES
): string[] {
  const limitBytes = Math.max(4, Math.floor(maxBytes));
  const chunks: string[] = [];
  let start = 0;
  let bytes = 0;

  for (let i = 0; i < jsonStr.length; i += 1) {
    const code = jsonStr.charCodeAt(i);
    let charBytes: number;
    let isSurrogatePair = false;

    if (code <= 0x7f) {
      charBytes = 1;
    } else if (code <= 0x7ff) {
      charBytes = 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < jsonStr.length ? jsonStr.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        charBytes = 4;
        isSurrogatePair = true;
      } else {
        // Unpaired high surrogate encodes as U+FFFD (3 bytes)
        charBytes = 3;
      }
    } else {
      charBytes = 3;
    }

    if (bytes + charBytes > limitBytes && i > start) {
      chunks.push(jsonStr.slice(start, i));
      start = i;
      bytes = 0;
    }
    bytes += charBytes;
    if (isSurrogatePair) {
      i += 1;
    }
  }
  if (start < jsonStr.length) {
    chunks.push(jsonStr.slice(start));
  }
  return chunks;
}

/**
 * Decides whether a serialized user backup payload fits inline, should be chunked,
 * or exceeds the maximum supported chunk count.
 */
export function prepareUserRecordChunks(
  serialized: string,
  options?: {
    inlineLimitBytes?: number;
    chunkMaxBytes?: number;
    maxChunkCount?: number;
  }
): PreparedUserChunks {
  const inlineLimitBytes = options?.inlineLimitBytes ?? USER_INLINE_LIMIT_BYTES;
  const chunkMaxBytes = options?.chunkMaxBytes ?? USER_CHUNK_MAX_BYTES;
  const maxChunkCount = options?.maxChunkCount ?? MAX_USER_CHUNK_COUNT;

  const byteLength = utf8ByteLength(serialized);
  if (byteLength <= inlineLimitBytes) {
    return { mode: 'inline', byteLength };
  }
  const chunks = splitJsonIntoUtf8Chunks(serialized, chunkMaxBytes);
  if (chunks.length > maxChunkCount) {
    return { mode: 'oversized', byteLength, chunkCount: chunks.length };
  }
  return { mode: 'chunked', byteLength, chunks };
}

/**
 * Validates completeness and index contiguity (`0..n-1`) before concatenating JSON chunks.
 */
export function reassembleJsonChunks(chunks: ChunkRecord[], expectedCount?: number): string {
  if (chunks.length === 0) {
    throw new Error('No chunks found for chunked record.');
  }
  if (expectedCount !== undefined && expectedCount > 0 && chunks.length !== expectedCount) {
    throw new Error(
      `Chunked record is incomplete (${chunks.length}/${expectedCount} parts available).`
    );
  }
  const sorted = [...chunks].sort((a, b) => a.index - b.index);
  for (let i = 0; i < sorted.length; i += 1) {
    if (sorted[i].index !== i) {
      throw new Error(
        `Chunked record has non-contiguous index ${sorted[i].index} at position ${i}.`
      );
    }
    if (typeof sorted[i].data !== 'string') {
      throw new Error(`Chunk ${i} payload is missing or invalid.`);
    }
  }
  return sorted.map((c) => c.data).join('');
}

/**
 * Reassembles and JSON-parses chunked record parts.
 */
export function parseChunkedRecord<T = unknown>(
  chunks: ChunkRecord[],
  expectedCount?: number
): T {
  const assembled = reassembleJsonChunks(chunks, expectedCount);
  return JSON.parse(assembled) as T;
}

/**
 * Returns trailing stale chunk indices that should be deleted after a record shrinks
 * or transitions back from chunked to inline (`newChunkCount = 0`).
 */
export function getStaleChunkIndices(oldChunkCount: number, newChunkCount: number): number[] {
  const oldCount = Number.isFinite(oldChunkCount) ? Math.max(0, Math.floor(oldChunkCount)) : 0;
  const newCount = Number.isFinite(newChunkCount) ? Math.max(0, Math.floor(newChunkCount)) : 0;
  if (oldCount <= newCount) return [];
  const stale: number[] = [];
  for (let i = newCount; i < oldCount; i += 1) {
    stale.push(i);
  }
  return stale;
}

/**
 * Returns only newly created chunk indices (`>= oldChunkCount`) that are safe to delete
 * during rollback on upload failure without destroying previously committed chunks.
 */
export function getRollbackChunkIndices(
  uploadedIndices: number[],
  oldChunkCount: number
): number[] {
  const threshold = Number.isFinite(oldChunkCount) ? Math.max(0, Math.floor(oldChunkCount)) : 0;
  return uploadedIndices.filter((idx) => Number.isInteger(idx) && idx >= threshold);
}

/**
 * Extracts a validated positive chunk count from a parent Firestore document snapshot data.
 * Returns 0 for non-chunked or missing/invalid counts.
 */
export function extractValidChunkCount(data: {
  isChunked?: unknown;
  chunkCount?: unknown;
}): number {
  if (data.isChunked !== true) return 0;
  if (typeof data.chunkCount !== 'number' || !Number.isFinite(data.chunkCount)) return 0;
  const count = Math.floor(data.chunkCount);
  return count > 0 ? count : 0;
}

/**
 * Validates that a chunk sub-collection doc carries an integer index matching its doc ID
 * and a string `data` payload.
 */
export function isValidUserChunkDoc(
  data: { index?: unknown; data?: unknown },
  docId: string
): boolean {
  if (typeof data.index !== 'number' || !Number.isInteger(data.index) || data.index < 0) {
    return false;
  }
  if (String(data.index) !== docId) {
    return false;
  }
  return typeof data.data === 'string';
}

export function toChunkDocId(index: number): string {
  return String(Math.floor(index));
}
