export type AppNotificationChannel =
  | 'jee_cbt_backup'
  | 'jee_cbt_updates'
  | 'jee_cbt_reminders'
  | 'jee_cbt_alerts';

export interface AndroidNotificationsBridge {
  hasNotificationPermission?: () => boolean;
  requestNotificationPermission?: () => void;
  openNotificationSettings?: () => void;
  showNotification?: (
    id: number,
    channelId: string,
    title: string,
    body: string
  ) => boolean;
}

export interface AutoBackupMeta {
  lastDate: string;
  lastAt: number;
  status: 'ok' | 'needs_permission' | 'error';
  path: string;
  error?: string;
}

declare global {
  interface Window {
    JeeCbtAndroidNotifications?: AndroidNotificationsBridge;
  }
}

export const AUTO_BACKUP_META_KEY = 'jee_cbt_auto_backup_meta_v1';
export const NOTIFIED_DEV_IDS_KEY = 'jee_cbt_notified_dev_ids_v1';
export const NOTIFIED_APK_VERSION_KEY = 'jee_cbt_notified_apk_version_v1';
export const LAST_APK_CHECK_DAY_KEY = 'jee_cbt_last_apk_check_day_v1';
export const LAST_BACKUP_NOTIF_DAY_KEY = 'jee_cbt_last_backup_notif_day_v1';
export const LAST_PERM_NOTIF_DAY_KEY = 'jee_cbt_last_perm_notif_day_v1';
export const LAST_SRS_NOTIF_DAY_KEY = 'jee_cbt_last_srs_notif_day_v1';

export function getAndroidNotifications(): AndroidNotificationsBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.JeeCbtAndroidNotifications;
  return bridge && typeof bridge === 'object' ? bridge : null;
}

export function hasNativeNotificationsBridge(): boolean {
  return typeof getAndroidNotifications()?.showNotification === 'function';
}

export function hasNativeNotificationPermission(): boolean | null {
  const bridge = getAndroidNotifications();
  if (typeof bridge?.hasNotificationPermission !== 'function') return null;
  try {
    return Boolean(bridge.hasNotificationPermission());
  } catch {
    return false;
  }
}

export function requestNativeNotificationPermission(): boolean {
  const bridge = getAndroidNotifications();
  if (typeof bridge?.requestNotificationPermission !== 'function') return false;
  bridge.requestNotificationPermission();
  return true;
}

export function openNativeNotificationSettings(): boolean {
  const bridge = getAndroidNotifications();
  if (typeof bridge?.openNotificationSettings !== 'function') return false;
  bridge.openNotificationSettings();
  return true;
}

export function stableNotificationId(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = hash & 0x7fffffff;
  return positive === 0 ? 1001 : positive;
}

export function sendAppNotification(params: {
  id: number | string;
  channel: AppNotificationChannel;
  title: string;
  body: string;
}): boolean {
  const bridge = getAndroidNotifications();
  if (typeof bridge?.showNotification !== 'function') return false;
  try {
    const numericId =
      typeof params.id === 'number' && Number.isFinite(params.id)
        ? Math.max(1, Math.floor(params.id) & 0x7fffffff)
        : stableNotificationId(String(params.id));
    return Boolean(
      bridge.showNotification(
        numericId,
        params.channel,
        params.title.slice(0, 120),
        params.body.slice(0, 400)
      )
    );
  } catch {
    return false;
  }
}

export function getLocalDayKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shouldNotifyDailyKey(
  storageKey: string,
  now: Date = new Date(),
  storage?: Pick<Storage, 'getItem'>
): boolean {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return false;
  try {
    return store.getItem(storageKey) !== getLocalDayKey(now);
  } catch {
    return false;
  }
}

export function markDailyKeyNotified(
  storageKey: string,
  now: Date = new Date(),
  storage?: Pick<Storage, 'setItem'>
): void {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return;
  try {
    store.setItem(storageKey, getLocalDayKey(now));
  } catch {
    // Ignore storage quota errors
  }
}

export function readNotifiedIdSet(
  storageKey: string,
  storage?: Pick<Storage, 'getItem'>
): Set<string> | null {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return null;
  try {
    const raw = store.getItem(storageKey);
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string'));
  } catch {
    return new Set();
  }
}

export function writeNotifiedIdSet(
  storageKey: string,
  ids: Iterable<string>,
  storage?: Pick<Storage, 'setItem'>
): void {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return;
  try {
    const list = Array.from(new Set(ids)).slice(-200);
    store.setItem(storageKey, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

export function readAutoBackupMeta(
  storage?: Pick<Storage, 'getItem'>
): AutoBackupMeta | null {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return null;
  try {
    const raw = store.getItem(AUTO_BACKUP_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AutoBackupMeta>;
    if (
      typeof parsed.lastDate !== 'string' ||
      typeof parsed.lastAt !== 'number' ||
      (parsed.status !== 'ok' &&
        parsed.status !== 'needs_permission' &&
        parsed.status !== 'error')
    ) {
      return null;
    }
    return {
      lastDate: parsed.lastDate,
      lastAt: parsed.lastAt,
      status: parsed.status,
      path: typeof parsed.path === 'string' ? parsed.path : '',
      ...(typeof parsed.error === 'string' ? { error: parsed.error } : {}),
    };
  } catch {
    return null;
  }
}

export function writeAutoBackupMeta(
  meta: AutoBackupMeta,
  storage?: Pick<Storage, 'setItem'>
): void {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return;
  try {
    store.setItem(AUTO_BACKUP_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}
