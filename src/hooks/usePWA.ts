import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export interface OfflineProbeResult {
  browserOnline: boolean;
  probeSucceeded: boolean;
  probeTimedOut: boolean;
}

export function isOfflineProbePassing(result: OfflineProbeResult): boolean {
  return !result.browserOnline && !result.probeSucceeded;
}

/**
 * Runs a live abort-timed connectivity probe regardless of navigator.onLine so
 * spoofed or stale navigator.onLine=false states cannot bypass Strict Mode checks.
 */
export async function probeDeviceConnectivity(
  timeoutMs = 3500,
  deps?: {
    getBrowserOnline?: () => boolean;
    fetchImpl?: typeof fetch;
  }
): Promise<OfflineProbeResult> {
  const browserOnline = deps?.getBrowserOnline
    ? deps.getBrowserOnline()
    : typeof navigator !== 'undefined'
      ? navigator.onLine !== false
      : true;
  const fetchFn = deps?.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);

  if (!fetchFn) {
    return { browserOnline, probeSucceeded: false, probeTimedOut: false };
  }

  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof globalThis.setTimeout> | null = null;

  try {
    await Promise.race([
      fetchFn(`https://clients3.google.com/generate_204?t=${Date.now()}`, {
        method: 'GET',
        mode: 'no-cors',
        cache: 'no-store',
        signal: controller.signal,
      }),
      new Promise<never>((_, reject) => {
        timer = globalThis.setTimeout(() => {
          timedOut = true;
          controller.abort();
          reject(new DOMException('Connectivity probe timed out', 'AbortError'));
        }, timeoutMs);
      }),
    ]);
    return { browserOnline, probeSucceeded: true, probeTimedOut: false };
  } catch (err) {
    const aborted =
      timedOut ||
      controller.signal.aborted ||
      (err instanceof Error && err.name === 'AbortError');
    return { browserOnline, probeSucceeded: false, probeTimedOut: aborted };
  } finally {
    if (timer !== null) {
      globalThis.clearTimeout(timer);
    }
  }
}

/**
 * Performs a real lightweight live connectivity check with a short timeout
 * even if navigator.onLine is false.
 * Uses Google's lightweight 204 endpoint directly so static hosts (which rewrite
 * unknown /api/* paths to index.html with 200 OK) do not produce false positives.
 */
export async function verifyActiveInternetConnectivity(timeoutMs = 3500): Promise<boolean> {
  const result = await probeDeviceConnectivity(timeoutMs);
  return result.probeSucceeded;
}

/**
 * Verifies the device is completely offline for Offline-Only Strict Mode.
 * Always executes the live probe even when navigator.onLine === false and returns
 * a structured result requiring BOTH !browserOnline && !probeSucceeded to pass.
 */
export async function verifyDeviceCompletelyOffline(
  timeoutMs = 3500,
  deps?: {
    getBrowserOnline?: () => boolean;
    fetchImpl?: typeof fetch;
  }
): Promise<OfflineProbeResult> {
  return probeDeviceConnectivity(timeoutMs, deps);
}
