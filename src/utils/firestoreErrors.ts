export function getFirestoreErrorCode(error: unknown): string | undefined {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    return (error as { code: string }).code.toLowerCase();
  }
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const bracketMatch = msg.match(/\[([a-z0-9-]+)\]/i);
  if (bracketMatch) {
    return bracketMatch[1].toLowerCase();
  }
  return undefined;
}

export function isPermissionDeniedOrNotFound(error: unknown): boolean {
  const code = getFirestoreErrorCode(error);
  if (code === 'permission-denied' || code === 'not-found') return true;
  const msg = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  return (
    msg.includes('missing or insufficient permissions') ||
    msg.includes('permission-denied') ||
    msg.includes('permission denied')
  );
}

export function friendlyFirestoreError(error: unknown): string {
  const code = getFirestoreErrorCode(error);
  const raw = (error instanceof Error ? error.message : String(error ?? '')).trim();
  const lower = raw.toLowerCase();

  if (code?.startsWith('auth/')) {
    return raw || 'Authentication failed. Please sign in again.';
  }
  if (code === 'permission-denied' || lower.includes('missing or insufficient permissions')) {
    return 'Cloud permission denied. Your data is safe on this device — try signing out and back in, or ensure the latest Firestore rules are deployed.';
  }
  if (
    code === 'unavailable' ||
    lower.includes('client is offline') ||
    lower.includes('network-request-failed') ||
    lower.includes('failed to fetch') ||
    lower.includes('unavailable')
  ) {
    return 'Cloud is temporarily offline or unreachable. Your data is saved on this device and will sync automatically when you reconnect.';
  }
  if (code === 'deadline-exceeded' || lower.includes('timed out') || lower.includes('timeout')) {
    return 'Cloud request timed out. Check your internet connection and try again.';
  }
  if (code === 'resource-exhausted' || lower.includes('quota exceeded') || lower.includes('resource-exhausted')) {
    return 'Cloud quota was temporarily reached. Your data is safe on this device — please try again later.';
  }
  if (code === 'unauthenticated' || lower.includes('unauthenticated')) {
    return 'Your sign-in session expired. Please sign in again on Profile to resume cloud sync.';
  }
  if (code === 'failed-precondition' || lower.includes('failed-precondition')) {
    return 'Cloud database needs an index or rule update before this can sync. Your data remains safe on this device.';
  }
  if (code === 'not-found') {
    return 'The requested cloud record could not be found.';
  }
  if (code === 'aborted' || code === 'cancelled' || code === 'canceled') {
    return 'Cloud sync was interrupted. Please try again.';
  }
  if (code === 'invalid-argument') {
    const cleanDetail = raw.replace(/^\[invalid-argument\]\s*/i, '').slice(0, 140);
    return cleanDetail
      ? `Some data could not be synced to the cloud because its format was rejected (${cleanDetail}).`
      : 'Some data could not be synced to the cloud because its format was rejected.';
  }

  return raw || 'A cloud sync error occurred. Your data is safe on this device.';
}
