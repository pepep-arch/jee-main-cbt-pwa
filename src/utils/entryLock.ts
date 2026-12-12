export const ENTRY_LOCK_STORAGE_KEY = 'jee_cbt_entry_unlocked_v1';
export const ENTRY_LOCK_USER_STORAGE_KEY = 'jee_cbt_entry_user_v1';
export const ENTRY_CUSTOM_PASSWORDS_STORAGE_KEY = 'jee_cbt_custom_passwords_v2';
export const ENTRY_RETURNING_USER_STORAGE_KEY = 'jee_cbt_returning_user';

export type AuthorizedUsername = 'Suveash' | 'Ponnvetrivel' | 'Naresh';

// Three distinct authorized users: "Suveash", "Ponnvetrivel", and "Naresh"
const AUTHORIZED_USERS: ReadonlyArray<{
  canonical: AuthorizedUsername;
  codes: readonly number[];
}> = [
  {
    canonical: 'Suveash',
    codes: [83, 117, 118, 101, 97, 115, 104],
  },
  {
    canonical: 'Ponnvetrivel',
    codes: [80, 111, 110, 110, 118, 101, 116, 114, 105, 118, 101, 108],
  },
  {
    canonical: 'Naresh',
    codes: [78, 97, 114, 101, 115, 104],
  },
];

export const MIN_CUSTOM_PASSWORD_LENGTH = 4;

interface StoredPasswordRecord {
  salt: string;
  hash: string;
  updatedAt: number;
}

type StoredPasswordMap = Partial<Record<AuthorizedUsername, StoredPasswordRecord>>;

function normalizeUsername(raw: string): string {
  return raw.trim();
}

function matchesConstantTime(candidate: string, codes: readonly number[]): boolean {
  if (candidate.length !== codes.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < codes.length; i += 1) {
    diff |= candidate.charCodeAt(i) ^ codes[i];
  }
  return diff === 0;
}

function matchesStringConstantTime(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Pure synchronous SHA-256 implementation for 100% offline password hashing
 * (works identically on HTTP, HTTPS, PWA offline, and Node tests).
 */
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

function generateSalt(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint8Array(12);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`;
}

function computePasswordHash(username: AuthorizedUsername, password: string, salt: string): string {
  return sha256Hex(`jee_cbt_v2:${username}:${salt}:${password}`);
}

function isValidRecord(val: unknown): val is StoredPasswordRecord {
  if (!val || typeof val !== 'object') return false;
  const rec = val as Partial<StoredPasswordRecord>;
  return typeof rec.salt === 'string' && typeof rec.hash === 'string' && rec.hash.length === 64;
}

function readStoredPasswordMap(
  storage?: Pick<Storage, 'getItem'> | null
): StoredPasswordMap {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    const raw = store?.getItem(ENTRY_CUSTOM_PASSWORDS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const map: StoredPasswordMap = {};
    for (const user of AUTHORIZED_USERS) {
      const candidate = parsed[user.canonical];
      if (isValidRecord(candidate)) {
        map[user.canonical] = {
          salt: candidate.salt,
          hash: candidate.hash,
          updatedAt: typeof candidate.updatedAt === 'number' ? candidate.updatedAt : Date.now(),
        };
      }
    }
    return map;
  } catch {
    return {};
  }
}

function writeStoredPasswordMap(
  map: StoredPasswordMap,
  storage?: Pick<Storage, 'setItem'> | null
): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return false;
    store.setItem(ENTRY_CUSTOM_PASSWORDS_STORAGE_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves a case-sensitive authorized username ("Suveash", "Ponnvetrivel", or "Naresh"), or null if unauthorized.
 */
export function resolveAuthorizedUsername(candidate: string): AuthorizedUsername | null {
  const normalized = normalizeUsername(candidate);
  let matched: AuthorizedUsername | null = null;
  for (const entry of AUTHORIZED_USERS) {
    if (matchesConstantTime(normalized, entry.codes)) {
      matched = entry.canonical;
    }
  }
  return matched;
}

export function verifyEntryUsername(candidate: string): boolean {
  return resolveAuthorizedUsername(candidate) !== null;
}

export function hasPasswordForUser(
  username: string,
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  const canonical = resolveAuthorizedUsername(username);
  if (!canonical) return false;
  const map = readStoredPasswordMap(storage);
  return Boolean(map[canonical]);
}

export function hasAnyPasswordConfigured(
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  const map = readStoredPasswordMap(storage);
  return AUTHORIZED_USERS.some((u) => Boolean(map[u.canonical]));
}

export function markReturningDeviceUser(
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    store?.setItem(ENTRY_RETURNING_USER_STORAGE_KEY, 'true');
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

export function isReturningDeviceUser(
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (store?.getItem(ENTRY_RETURNING_USER_STORAGE_KEY) === 'true') {
      return true;
    }
    return hasAnyPasswordConfigured(store);
  } catch {
    return false;
  }
}

/**
 * Verifies a password against the specified authorized user's stored salted SHA-256 hash.
 */
export function verifyUserPassword(
  username: string,
  candidatePassword: string,
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  const canonical = resolveAuthorizedUsername(username);
  if (!canonical || !candidatePassword) return false;
  const map = readStoredPasswordMap(storage);
  const record = map[canonical];
  if (!record) return false;
  const candidateHash = computePasswordHash(canonical, candidatePassword, record.salt);
  return matchesStringConstantTime(candidateHash, record.hash);
}

export interface CredentialCheckResult {
  valid: boolean;
  error: string | null;
  username?: AuthorizedUsername;
}

/**
 * First-time per-user setup: verifies authorized username and saves that user's own chosen password offline.
 */
export function setupCustomPassword(
  username: string,
  newPassword: string,
  confirmPassword: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): CredentialCheckResult {
  const trimmedUser = normalizeUsername(username);
  if (!trimmedUser) {
    return { valid: false, error: 'Please enter an authorized username' };
  }
  const canonical = resolveAuthorizedUsername(trimmedUser);
  if (!canonical) {
    return { valid: false, error: 'Unauthorized username' };
  }

  const map = readStoredPasswordMap(storage);
  if (map[canonical]) {
    return {
      valid: false,
      error: `A password is already set for ${canonical}. Please sign in with your password.`,
    };
  }

  if (newPassword.length < MIN_CUSTOM_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `Password must be at least ${MIN_CUSTOM_PASSWORD_LENGTH} characters`,
    };
  }
  if (newPassword !== confirmPassword) {
    return { valid: false, error: 'Passwords do not match' };
  }

  const salt = generateSalt();
  map[canonical] = {
    salt,
    hash: computePasswordHash(canonical, newPassword, salt),
    updatedAt: Date.now(),
  };

  if (!writeStoredPasswordMap(map, storage)) {
    return { valid: false, error: 'Unable to save password to local device storage' };
  }

  markReturningDeviceUser(storage);
  return { valid: true, error: null, username: canonical };
}

/**
 * Updates the active authorized user's own password after verifying their current password.
 */
export function changeCustomPassword(
  username: string,
  currentPassword: string,
  newPassword: string,
  confirmPassword: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): CredentialCheckResult {
  const canonical = resolveAuthorizedUsername(username);
  if (!canonical) {
    return { valid: false, error: 'Unauthorized user session' };
  }
  if (!currentPassword) {
    return { valid: false, error: 'Please enter your current password' };
  }
  if (!verifyUserPassword(canonical, currentPassword, storage)) {
    return { valid: false, error: 'Current password is incorrect' };
  }
  if (newPassword.length < MIN_CUSTOM_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `New password must be at least ${MIN_CUSTOM_PASSWORD_LENGTH} characters`,
    };
  }
  if (newPassword !== confirmPassword) {
    return { valid: false, error: 'New passwords do not match' };
  }

  const map = readStoredPasswordMap(storage);
  const salt = generateSalt();
  map[canonical] = {
    salt,
    hash: computePasswordHash(canonical, newPassword, salt),
    updatedAt: Date.now(),
  };

  if (!writeStoredPasswordMap(map, storage)) {
    return { valid: false, error: 'Unable to update password in local device storage' };
  }

  return { valid: true, error: null, username: canonical };
}

/**
 * Validates username + that user's own configured password offline without leaking which field failed.
 */
export function verifyEntryCredentials(
  username: string,
  password: string,
  storage?: Pick<Storage, 'getItem'> | null
): CredentialCheckResult {
  const trimmedUser = normalizeUsername(username);
  if (!trimmedUser && !password) {
    return { valid: false, error: 'Please enter your username and password' };
  }
  if (!trimmedUser) {
    return { valid: false, error: 'Please enter your username' };
  }
  if (!password) {
    return { valid: false, error: 'Please enter your password' };
  }

  const canonical = resolveAuthorizedUsername(trimmedUser);
  if (canonical && verifyUserPassword(canonical, password, storage)) {
    return { valid: true, error: null, username: canonical };
  }

  return { valid: false, error: 'Invalid username or password' };
}

export function readSessionUnlocked(
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.sessionStorage : null);
    return store?.getItem(ENTRY_LOCK_STORAGE_KEY) === '1' && readSessionUser(storage) !== null;
  } catch {
    return false;
  }
}

export function readSessionUser(
  storage?: Pick<Storage, 'getItem'> | null
): AuthorizedUsername | null {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.sessionStorage : null);
    const saved = store?.getItem(ENTRY_LOCK_USER_STORAGE_KEY);
    return saved ? resolveAuthorizedUsername(saved) : null;
  } catch {
    return null;
  }
}

export function persistSessionUnlocked(
  unlocked: boolean,
  storage?: Pick<Storage, 'setItem' | 'removeItem'> | null,
  username?: AuthorizedUsername
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.sessionStorage : null);
    if (!store) return;
    if (unlocked && username) {
      store.setItem(ENTRY_LOCK_STORAGE_KEY, '1');
      store.setItem(ENTRY_LOCK_USER_STORAGE_KEY, username);
    } else {
      store.removeItem(ENTRY_LOCK_STORAGE_KEY);
      store.removeItem(ENTRY_LOCK_USER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted contexts; in-memory state still works.
  }
}
