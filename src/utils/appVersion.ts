export const DEFAULT_APP_VERSION = '1.1.0';

export function getAppVersion(): string {
  try {
    const fromEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_APP_VERSION;
    if (typeof fromEnv === 'string' && fromEnv.trim()) {
      return fromEnv.trim();
    }
  } catch {
    // Non-Vite runtime (e.g. Node unit tests)
  }
  return DEFAULT_APP_VERSION;
}

export function isNativeAndroidShell(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const cap = (
      window as unknown as {
        Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
      }
    ).Capacitor;
    if (typeof cap?.isNativePlatform === 'function') {
      return cap.isNativePlatform();
    }
    if (typeof cap?.getPlatform === 'function') {
      return cap.getPlatform() === 'android';
    }
  } catch {
    // Ignore restricted window access
  }
  return false;
}
