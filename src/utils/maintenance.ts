import {
  doc,
  getDocFromServer,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  MAINTENANCE_ETA_MAX_LENGTH,
  MAINTENANCE_MESSAGE_MAX_LENGTH,
  MAINTENANCE_STORAGE_KEY,
  MIN_SUPPORTED_VERSION_MAX_LENGTH,
  OFFLINE_MAINTENANCE_MESSAGE,
  buildMaintenanceWritePayload,
  compareAppVersions,
  evaluateMaintenanceGate,
  isEnvMaintenanceOverride,
  normalizeMaintenanceStatus,
  readCachedMaintenanceStatus,
  sanitizeMaintenanceEta,
  sanitizeMaintenanceMessage,
  sanitizeMinSupportedVersion,
  writeCachedMaintenanceStatus,
  type MaintenanceGateDecision,
  type MaintenanceGateInput,
  type MaintenanceGateReason,
  type MaintenanceStatus,
} from './maintenanceLogic';

export {
  DEFAULT_MAINTENANCE_MESSAGE,
  MAINTENANCE_ETA_MAX_LENGTH,
  MAINTENANCE_MESSAGE_MAX_LENGTH,
  MAINTENANCE_STORAGE_KEY,
  MIN_SUPPORTED_VERSION_MAX_LENGTH,
  OFFLINE_MAINTENANCE_MESSAGE,
  buildMaintenanceWritePayload,
  compareAppVersions,
  evaluateMaintenanceGate,
  isEnvMaintenanceOverride,
  normalizeMaintenanceStatus,
  readCachedMaintenanceStatus,
  sanitizeMaintenanceEta,
  sanitizeMaintenanceMessage,
  sanitizeMinSupportedVersion,
  writeCachedMaintenanceStatus,
};
export type {
  MaintenanceGateDecision,
  MaintenanceGateInput,
  MaintenanceGateReason,
  MaintenanceStatus,
};

const APP_CONFIG_COLLECTION = 'app_config';
const APP_CONFIG_STATUS_DOC = 'status';
const APP_CONFIG_STATUS_PATH = `${APP_CONFIG_COLLECTION}/${APP_CONFIG_STATUS_DOC}`;

export interface LiveMaintenanceFetchResult {
  verified: boolean;
  status: MaintenanceStatus | null;
  error?: string;
}

export function getEnvMaintenanceMode(): boolean {
  try {
    const envVal = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_MAINTENANCE_MODE;
    return isEnvMaintenanceOverride(envVal);
  } catch {
    return false;
  }
}

function getStatusDocRef() {
  return doc(db, APP_CONFIG_COLLECTION, APP_CONFIG_STATUS_DOC);
}

const MAINTENANCE_FETCH_TIMEOUT_MS = 7000;

/**
 * Fetches `app_config/status` directly from Firestore servers (bypassing local cache).
 * Never trusts cached Firestore snapshots to unlock the app.
 * Uses a timeout so captive portals / stalled connections fail promptly into retry UI.
 */
export async function fetchLiveMaintenanceStatus(
  timeoutMs: number = MAINTENANCE_FETCH_TIMEOUT_MS
): Promise<LiveMaintenanceFetchResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      verified: false,
      status: readCachedMaintenanceStatus(),
      error: 'No internet connection.',
    };
  }

  let timeoutId: ReturnType<typeof globalThis.setTimeout> | null = null;
  try {
    const snap = await Promise.race([
      getDocFromServer(getStatusDocRef()),
      new Promise<never>((_, reject) => {
        timeoutId = globalThis.setTimeout(() => {
          reject(new Error('Status check timed out.'));
        }, timeoutMs);
      }),
    ]);
    const now = Date.now();
    const status: MaintenanceStatus = snap.exists()
      ? normalizeMaintenanceStatus(snap.data() as Record<string, unknown>, now)
      : {
          maintenanceMode: false,
          message: DEFAULT_MAINTENANCE_MESSAGE,
          verifiedAt: now,
        };
    writeCachedMaintenanceStatus(status);
    return { verified: true, status };
  } catch (err) {
    return {
      verified: false,
      status: readCachedMaintenanceStatus(),
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (timeoutId !== null) {
      globalThis.clearTimeout(timeoutId);
    }
  }
}

/**
 * Attaches a real-time listener to `app_config/status` so open clients react immediately
 * when the developer toggles Maintenance Mode ON or OFF.
 * Reports `fromCache` explicitly so cached data can never be trusted to unlock the app.
 */
export function subscribeMaintenanceStatus(
  onUpdate: (payload: { status: MaintenanceStatus; fromCache: boolean }) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    getStatusDocRef(),
    { includeMetadataChanges: true },
    (snap) => {
      const fromCache = snap.metadata.fromCache;
      const now = Date.now();
      if (!snap.exists()) {
        if (fromCache) {
          return;
        }
        const status: MaintenanceStatus = {
          maintenanceMode: false,
          message: DEFAULT_MAINTENANCE_MESSAGE,
          verifiedAt: now,
        };
        writeCachedMaintenanceStatus(status);
        onUpdate({ status, fromCache: false });
        return;
      }
      const status = normalizeMaintenanceStatus(snap.data() as Record<string, unknown>, now);
      if (!fromCache) {
        writeCachedMaintenanceStatus(status);
      } else if (status.maintenanceMode) {
        writeCachedMaintenanceStatus(status);
      }
      onUpdate({ status, fromCache });
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        console.warn('Maintenance listener error:', error);
      }
    }
  );
}

/**
 * Writes the global Maintenance Mode configuration to `app_config/status`.
 * Requires a verified Developer Admin session (enforced by Firestore security rules).
 */
export async function setMaintenanceStatus(params: {
  maintenanceMode: boolean;
  message: string;
  eta?: string;
  minSupportedVersion?: string;
}): Promise<MaintenanceStatus> {
  const sanitized = buildMaintenanceWritePayload(params);
  try {
    await setDoc(getStatusDocRef(), {
      ...sanitized,
      updatedAt: serverTimestamp(),
    });
    const nextStatus: MaintenanceStatus = {
      ...sanitized,
      verifiedAt: Date.now(),
    };
    writeCachedMaintenanceStatus(nextStatus);
    return nextStatus;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, APP_CONFIG_STATUS_PATH);
  }
}
