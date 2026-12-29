export const MAINTENANCE_STORAGE_KEY = 'jee_cbt_maintenance_status';
export const DEFAULT_MAINTENANCE_MESSAGE =
  "We're updating JEE CBT with new features and improvements. Please check back shortly.";
export const OFFLINE_MAINTENANCE_MESSAGE =
  'JEE CBT is currently under maintenance or requires an internet connection to verify status. Please reconnect and tap Refresh Status.';
export const MAINTENANCE_MESSAGE_MAX_LENGTH = 500;
export const MAINTENANCE_ETA_MAX_LENGTH = 120;
export const MIN_SUPPORTED_VERSION_MAX_LENGTH = 32;
const VERSION_PATTERN = /^[vV]?[0-9]+(\.[0-9]+){0,3}(-[0-9A-Za-z.+-]+)?$/;

export interface MaintenanceStatus {
  maintenanceMode: boolean;
  message: string;
  eta?: string;
  minSupportedVersion?: string;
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
  currentAppVersion?: string;
}

export type MaintenanceGateReason =
  | 'none'
  | 'admin_bypass'
  | 'maintenance'
  | 'offline_unverified'
  | 'update_required';

export interface MaintenanceGateDecision {
  access: 'loading' | 'allow' | 'block';
  isMaintenanceOn: boolean;
  reason: MaintenanceGateReason;
  displayMessage: string;
  displayEta?: string;
  requiredVersion?: string;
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

export function sanitizeMinSupportedVersion(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MIN_SUPPORTED_VERSION_MAX_LENGTH) return undefined;
  if (!VERSION_PATTERN.test(trimmed)) return undefined;
  return trimmed;
}

/**
 * Compares dotted numeric version strings (e.g. "1.2.0" vs "1.10.0", "2026.12.29" vs "2026.12.30").
 * Returns -1 if current < minimum, 0 if equal, 1 if current > minimum.
 */
export function compareAppVersions(current: string, minimum: string): number {
  const parse = (val: string) =>
    val
      .trim()
      .replace(/^[vV]/, '')
      .split(/[-+]/)[0]
      .split('.')
      .map((part) => Number.parseInt(part, 10))
      .map((n) => (Number.isFinite(n) && n >= 0 ? n : 0));

  const a = parse(current);
  const b = parse(minimum);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av < bv) return -1;
    if (av > bv) return 1;
  }
  return 0;
}

export function normalizeMaintenanceStatus(
  data: {
    maintenanceMode?: unknown;
    message?: unknown;
    eta?: unknown;
    minSupportedVersion?: unknown;
    verifiedAt?: unknown;
  },
  fallbackVerifiedAt: number = Date.now()
): MaintenanceStatus {
  const eta = sanitizeMaintenanceEta(data.eta);
  const minSupportedVersion = sanitizeMinSupportedVersion(data.minSupportedVersion);
  const verifiedAt =
    typeof data.verifiedAt === 'number' && Number.isFinite(data.verifiedAt) && data.verifiedAt >= 0
      ? data.verifiedAt
      : fallbackVerifiedAt;
  return {
    maintenanceMode: Boolean(data.maintenanceMode),
    message: sanitizeMaintenanceMessage(data.message),
    ...(eta ? { eta } : {}),
    ...(minSupportedVersion ? { minSupportedVersion } : {}),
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
    const minSupportedVersion = sanitizeMinSupportedVersion(status.minSupportedVersion);
    const payload: MaintenanceStatus = {
      maintenanceMode: Boolean(status.maintenanceMode),
      message: sanitizeMaintenanceMessage(status.message),
      ...(status.eta ? { eta: sanitizeMaintenanceEta(status.eta) } : {}),
      ...(minSupportedVersion ? { minSupportedVersion } : {}),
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
  minSupportedVersion?: string;
}): {
  maintenanceMode: boolean;
  message: string;
  eta?: string;
  minSupportedVersion?: string;
} {
  const message = sanitizeMaintenanceMessage(params.message);
  const eta = sanitizeMaintenanceEta(params.eta);
  const minSupportedVersion = sanitizeMinSupportedVersion(params.minSupportedVersion);
  return {
    maintenanceMode: Boolean(params.maintenanceMode),
    message,
    ...(eta ? { eta } : {}),
    ...(minSupportedVersion ? { minSupportedVersion } : {}),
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

  const requiredVersion = sanitizeMinSupportedVersion(input.liveStatus?.minSupportedVersion);
  if (
    requiredVersion &&
    input.currentAppVersion &&
    compareAppVersions(input.currentAppVersion, requiredVersion) < 0
  ) {
    return {
      access: 'block',
      isMaintenanceOn: false,
      reason: 'update_required',
      displayMessage: `A newer version of JEE CBT (${requiredVersion} or later) is required to continue. Please update the app below.`,
      requiredVersion,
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
