export const ENTRY_LOCK_STORAGE_KEY = 'jee_cbt_entry_unlocked_v1';

const ENTRY_PASSWORD_CODES = [113, 119, 101, 114, 84, 121] as const;

/**
 * Exact case-sensitive offline entry password verification.
 * Does not trim whitespace or alter letter casing.
 */
export function verifyEntryPassword(candidate: string): boolean {
  if (candidate.length !== ENTRY_PASSWORD_CODES.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < ENTRY_PASSWORD_CODES.length; i += 1) {
    diff |= candidate.charCodeAt(i) ^ ENTRY_PASSWORD_CODES[i];
  }
  return diff === 0;
}

export function readSessionUnlocked(
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.sessionStorage : null);
    return store?.getItem(ENTRY_LOCK_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function persistSessionUnlocked(
  unlocked: boolean,
  storage?: Pick<Storage, 'setItem' | 'removeItem'> | null
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.sessionStorage : null);
    if (!store) return;
    if (unlocked) {
      store.setItem(ENTRY_LOCK_STORAGE_KEY, '1');
    } else {
      store.removeItem(ENTRY_LOCK_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted contexts; in-memory state still works.
  }
}
