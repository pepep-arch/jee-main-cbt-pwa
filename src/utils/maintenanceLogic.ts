export const MAINTENANCE_STORAGE_KEY = 'jee_cbt_maintenance_status';
export const DEFAULT_MAINTENANCE_MESSAGE =
  "We're updating JEE CBT with new features and improvements. Please check back shortly.";
export const OFFLINE_MAINTENANCE_MESSAGE =
  'JEE CBT is currently under maintenance or requires an internet connection to verify status. Please reconnect and tap Refresh Status.';
export const MAINTENANCE_MESSAGE_MAX_LENGTH = 500;
export const MAINTENANCE_ETA_MAX_LENGTH = 120;

export interface MaintenanceStatus {
  maintenanceMode: boolean;
  message: string;
  eta?: string;
  verifiedAt: number;
}

export interface MaintenanceGateInput {
  isAdminSignedIn: boolean;
  envOverride: boolean;
  checkingInitial: boolean;
  isOnline: boolean;
  liveVerifiedThisSession: boolean;
  liveStatus: MaintenanceStatus | null;
  cachedStatus: MaintenanceStatus | null;
}

export type MaintenanceGateReason = 'none' | 'admin_bypass' | 'maintenance' | 'offline_unverified';

export interface MaintenanceGateDecision {
  access: 'loading' | 'allow' | 'block';
  isMaintenanceOn: boolean;
  reason: MaintenanceGateReason;
  displayMessage: string;
  displayEta?: string;
}

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function truncateUtf8Bytes(input: string, maxBytes: number): string {
  const sliced = input.slice(0, maxBytes);
  if (!utf8Encoder) return sliced;
  if (utf8Encoder.encode(sliced).length <= maxBytes) return sliced;
  let result = '';
  let byteCount = 0;
  for (const ch of sliced) {
    const len = utf8Encoder.encode(ch).length;
    if (byteCount + len > maxBytes) break;
    result += ch;
    byteCount += len;
  }
  return result;
}

export function sanitizeMaintenanceMessage(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_MAINTENANCE_MESSAGE;
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_MAINTENANCE_MESSAGE;
  return truncateUtf8Bytes(trimmed, MAINTENANCE_MESSAGE_MAX_LENGTH);
}

export function sanitizeMaintenanceEta(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return truncateUtf8Bytes(trimmed, MAINTENANCE_ETA_MAX_LENGTH) || undefined;
}

export function normalizeMaintenanceStatus(
  data: {
    maintenanceMode?: unknown;
    message?: unknown;
    eta?: unknown;
    verifiedAt?: unknown;
  },
  fallbackVerifiedAt: number = Date.now()
): MaintenanceStatus {
  const eta = sanitizeMaintenanceEta(data.eta);
  const verifiedAt =
    typeof data.verifiedAt === 'number' && Number.isFinite(data.verifiedAt) && data.verifiedAt >= 0
      ? data.verifiedAt
      : fallbackVerifiedAt;
  return {
    maintenanceMode: Boolean(data.maintenanceMode),
    message: sanitizeMaintenanceMessage(data.message),
    ...(eta ? { eta } : {}),
    verifiedAt,
  };
}

export function isEnvMaintenanceOverride(
  envVal: string | boolean | undefined
): boolean {
  if (envVal === true) return true;
  if (typeof envVal === 'string') {
    return envVal.trim().toLowerCase() === 'true';
  }
  return false;
}

export function readCachedMaintenanceStatus(
  storage?: Pick<Storage, 'getItem'> | null
): MaintenanceStatus | null {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return null;
  try {
    const raw = target.getItem(MAINTENANCE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.maintenanceMode !== 'boolean') {
      return null;
    }
    return normalizeMaintenanceStatus(parsed, 0);
  } catch {
    return null;
  }
}

export function writeCachedMaintenanceStatus(
  status: MaintenanceStatus,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return;
  try {
    const payload: MaintenanceStatus = {
      maintenanceMode: Boolean(status.maintenanceMode),
      message: sanitizeMaintenanceMessage(status.message),
      ...(status.eta ? { eta: sanitizeMaintenanceEta(status.eta) } : {}),
      verifiedAt: Number.isFinite(status.verifiedAt) ? status.verifiedAt : Date.now(),
    };
    target.setItem(MAINTENANCE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function buildMaintenanceWritePayload(params: {
  maintenanceMode: boolean;
  message: string;
  eta?: string;
}): {
  maintenanceMode: boolean;
  message: string;
  eta?: string;
} {
  const message = sanitizeMaintenanceMessage(params.message);
  const eta = sanitizeMaintenanceEta(params.eta);
  return {
    maintenanceMode: Boolean(params.maintenanceMode),
    message,
    ...(eta ? { eta } : {}),
  };
}

/**
 * Strict access gate for Maintenance Mode + Launch Verification:
 * - Verified Developer Admin is ALWAYS allowed (online or offline).
 * - Build-time override (`VITE_MAINTENANCE_MODE === 'true'`) blocks everyone else immediately.
 * - Initial live check holds a neutral loading screen so main app never flashes underneath.
 * - Non-admins are blocked whenever live or cached status has `maintenanceMode === true`,
 *   OR before the live server confirms `maintenanceMode === false` this session.
 * - Once verified online this session, students may go offline (e.g., Offline-Only Strict Mode exams).
 */
export function evaluateMaintenanceGate(input: MaintenanceGateInput): MaintenanceGateDecision {
  const effectiveStatus = input.liveStatus ?? input.cachedStatus;
  const statusSaysMaintenance = Boolean(
    input.envOverride ||
      input.liveStatus?.maintenanceMode === true ||
      (!input.liveVerifiedThisSession && input.cachedStatus?.maintenanceMode === true)
  );
  const isMaintenanceOn = input.envOverride || Boolean(effectiveStatus?.maintenanceMode);

  if (input.isAdminSignedIn) {
    return {
      access: 'allow',
      isMaintenanceOn,
      reason: isMaintenanceOn ? 'admin_bypass' : 'none',
      displayMessage: effectiveStatus?.message ?? DEFAULT_MAINTENANCE_MESSAGE,
      displayEta: effectiveStatus?.eta,
    };
  }

  if (input.envOverride) {
    return {
      access: 'block',
      isMaintenanceOn: true,
      reason: 'maintenance',
      displayMessage: effectiveStatus?.message ?? DEFAULT_MAINTENANCE_MESSAGE,
      displayEta: effectiveStatus?.eta,
    };
  }

  if (input.checkingInitial) {
    return {
      access: 'loading',
      isMaintenanceOn: Boolean(input.cachedStatus?.maintenanceMode),
      reason: 'none',
      displayMessage: effectiveStatus?.message ?? DEFAULT_MAINTENANCE_MESSAGE,
      displayEta: effectiveStatus?.eta,
    };
  }

  if (statusSaysMaintenance) {
    return {
      access: 'block',
      isMaintenanceOn: true,
      reason: 'maintenance',
      displayMessage: effectiveStatus?.message ?? DEFAULT_MAINTENANCE_MESSAGE,
      displayEta: effectiveStatus?.eta,
    };
  }

  if (!input.liveVerifiedThisSession) {
    return {
      access: 'block',
      isMaintenanceOn: false,
      reason: 'offline_unverified',
      displayMessage: OFFLINE_MAINTENANCE_MESSAGE,
    };
  }

  return {
    access: 'allow',
    isMaintenanceOn: false,
    reason: 'none',
    displayMessage: effectiveStatus?.message ?? DEFAULT_MAINTENANCE_MESSAGE,
    displayEta: effectiveStatus?.eta,
  };
}
