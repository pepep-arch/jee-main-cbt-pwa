/**
 * Developer Admin configuration.
 *
 * Where to set your admin email:
 * 1. Add `VITE_ADMIN_EMAIL="you@example.com"` to your environment / AI Studio Secrets / `.env.local`.
 * 2. Keep the matching email inside `isAdmin()` in `firestore.rules` and redeploy rules.
 */
const FALLBACK_ADMIN_EMAIL = 'suv.22012010@gmail.com';

export const ADMIN_EMAIL: string = (() => {
  try {
    const envVal = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_ADMIN_EMAIL;
    const cleaned = typeof envVal === 'string' ? envVal.trim().toLowerCase() : '';
    return cleaned || FALLBACK_ADMIN_EMAIL;
  } catch {
    return FALLBACK_ADMIN_EMAIL;
  }
})();

export function normalizeEmail(email: string | null | undefined): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/**
 * Returns true strictly when `email` matches the configured `VITE_ADMIN_EMAIL`
 * (or an explicit override passed for testing).
 */
export function isAdminEmail(
  email: string | null | undefined,
  configuredAdminEmail: string = ADMIN_EMAIL
): boolean {
  const target = normalizeEmail(configuredAdminEmail);
  const candidate = normalizeEmail(email);
  if (!target || !candidate) return false;
  return candidate === target;
}

/**
 * Formats a timestamp (ms) into a concise human-readable relative label.
 */
export function formatRelativeTime(createdAtMs: number, nowMs: number = Date.now()): string {
  if (!Number.isFinite(createdAtMs) || createdAtMs <= 0) return 'Just now';
  const diffSec = Math.max(0, Math.floor((nowMs - createdAtMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return diffHr === 1 ? '1 hour ago' : `${diffHr} hours ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 30) return `${diffDay} days ago`;
  return new Date(createdAtMs).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
