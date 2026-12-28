import type { FourthStatKind, SrsDailyLimit, SrsScope, UserPreferences } from '../types/exam';

const PREFS_STORAGE_KEY = 'jee_cbt_user_prefs_v1';

export const SRS_DAILY_LIMIT_OPTIONS: readonly SrsDailyLimit[] = [10, 20, 30, 'all'] as const;
export const SRS_SCOPE_OPTIONS: readonly SrsScope[] = ['starred', 'all'] as const;

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  displayName: 'Student',
  username: 'jee_aspirant',
  email: '',
  storageMode: 'local',
  cloudSignedIn: false,
  fourthStatKind: 'best_score',
  targetExam: 'JEE Main',
  targetYear: 2027,
  targetScore: 180,
  targetExamDate: '',
  keyboardShortcutsEnabled: true,
  defaultTimerMode: 'default',
  defaultAllowScratchpad: false,
  softPacingAlertEnabled: true,
  mistakeSrsEnabled: false,
  srsDailyLimit: 20,
  srsScope: 'starred',
  srsIntroDismissed: false,
  themeMode: 'light',
  hasCompletedOnboarding: false,
  hasUsedSampleTemplates: false,
  readNotificationIds: [],
};

export const FOURTH_STAT_META: Record<
  FourthStatKind,
  { label: string; shortLabel: string; description: string }
> = {
  best_score: {
    label: 'Best Score',
    shortLabel: 'Best Score',
    description: 'Highest score achieved across CBT and offline tests.',
  },
  study_streak: {
    label: 'Study Streak',
    shortLabel: 'Study Streak',
    description: 'Consecutive days with at least one recorded test.',
  },
  focus_exits: {
    label: 'Mean Focus Exits',
    shortLabel: 'Focus Exits',
    description: 'Average tab switches per CBT mock test.',
  },
  target_score: {
    label: 'Target Score',
    shortLabel: 'Target Score',
    description: 'Your personal goal score set in Profile.',
  },
};

export function sanitizeUsername(input: string): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'jee_aspirant';
}

export function getAvatarInitial(displayName: string): string {
  const trimmed = displayName.trim();
  if (!trimmed) return 'J';
  return trimmed.charAt(0).toUpperCase();
}

export function getTimeGreeting(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function formatFriendlyDate(date: Date): string {
  try {
    return date.toLocaleDateString('en-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return date.toDateString();
  }
}

export function computeStudyStreak(timestamps: number[], nowMs: number = Date.now()): number {
  if (timestamps.length === 0) return 0;

  const toDayKey = (ms: number) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  };

  const days = new Set(timestamps.filter((t) => Number.isFinite(t) && t > 0).map(toDayKey));
  if (days.size === 0) return 0;

  const cursor = new Date(nowMs);
  cursor.setHours(12, 0, 0, 0);

  // Allow streak to stay alive if user practiced yesterday even if not yet today
  if (!days.has(toDayKey(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
    if (!days.has(toDayKey(cursor.getTime()))) {
      return 0;
    }
  }

  let streak = 0;
  while (days.has(toDayKey(cursor.getTime()))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function loadUserPreferences(): UserPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_USER_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_USER_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const validStat: FourthStatKind =
      parsed.fourthStatKind === 'best_score' ||
      parsed.fourthStatKind === 'study_streak' ||
      parsed.fourthStatKind === 'focus_exits' ||
      parsed.fourthStatKind === 'target_score'
        ? parsed.fourthStatKind
        : DEFAULT_USER_PREFERENCES.fourthStatKind;
    return {
      displayName:
        typeof parsed.displayName === 'string' && parsed.displayName.trim()
          ? parsed.displayName.trim()
          : DEFAULT_USER_PREFERENCES.displayName,
      username:
        typeof parsed.username === 'string' && parsed.username.trim()
          ? sanitizeUsername(parsed.username)
          : DEFAULT_USER_PREFERENCES.username,
      email: typeof parsed.email === 'string' ? parsed.email.trim() : '',
      storageMode: parsed.storageMode === 'cloud' ? 'cloud' : 'local',
      cloudSignedIn: Boolean(parsed.cloudSignedIn),
      fourthStatKind: validStat,
      targetExam: parsed.targetExam === 'JEE Advanced' ? 'JEE Advanced' : 'JEE Main',
      targetYear:
        typeof parsed.targetYear === 'number' && parsed.targetYear >= 2025 && parsed.targetYear <= 2035
          ? Math.round(parsed.targetYear)
          : 2027,
      targetScore: (() => {
        const maxScore = parsed.targetExam === 'JEE Advanced' ? 360 : 300;
        return typeof parsed.targetScore === 'number' &&
          Number.isFinite(parsed.targetScore) &&
          parsed.targetScore >= 0 &&
          parsed.targetScore <= maxScore
          ? Math.round(parsed.targetScore)
          : DEFAULT_USER_PREFERENCES.targetScore;
      })(),
      targetExamDate:
        typeof parsed.targetExamDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.targetExamDate)
          ? parsed.targetExamDate
          : '',
      keyboardShortcutsEnabled:
        typeof parsed.keyboardShortcutsEnabled === 'boolean'
          ? parsed.keyboardShortcutsEnabled
          : true,
      defaultTimerMode:
        parsed.defaultTimerMode === 'custom' || parsed.defaultTimerMode === 'untimed'
          ? parsed.defaultTimerMode
          : 'default',
      defaultAllowScratchpad: Boolean(parsed.defaultAllowScratchpad),
      softPacingAlertEnabled:
        typeof parsed.softPacingAlertEnabled === 'boolean'
          ? parsed.softPacingAlertEnabled
          : true,
      mistakeSrsEnabled: Boolean(parsed.mistakeSrsEnabled),
      srsDailyLimit:
        parsed.srsDailyLimit === 10 ||
        parsed.srsDailyLimit === 20 ||
        parsed.srsDailyLimit === 30 ||
        parsed.srsDailyLimit === 'all'
          ? parsed.srsDailyLimit
          : 20,
      srsScope: parsed.srsScope === 'all' ? 'all' : 'starred',
      srsIntroDismissed: Boolean(parsed.srsIntroDismissed),
      themeMode:
        parsed.themeMode === 'dark' ||
        parsed.themeMode === 'system' ||
        parsed.themeMode === 'warm'
          ? parsed.themeMode
          : 'light',
      chapterStatusMap: (() => {
        if (!parsed.chapterStatusMap || typeof parsed.chapterStatusMap !== 'object') {
          return {};
        }
        const out: Record<string, 'not_started' | 'revising' | 'confident'> = {};
        for (const [k, v] of Object.entries(parsed.chapterStatusMap as Record<string, unknown>)) {
          if (v === 'not_started' || v === 'revising' || v === 'confident') {
            out[k] = v;
          }
        }
        return out;
      })(),
      dailyRetryGoal:
        typeof parsed.dailyRetryGoal === 'number' &&
        Number.isFinite(parsed.dailyRetryGoal) &&
        parsed.dailyRetryGoal >= 5 &&
        parsed.dailyRetryGoal <= 30
          ? Math.round(parsed.dailyRetryGoal)
          : 10,
      ...(typeof parsed.prefsUpdatedAt === 'number' &&
      Number.isFinite(parsed.prefsUpdatedAt) &&
      parsed.prefsUpdatedAt >= 0
        ? { prefsUpdatedAt: Math.round(parsed.prefsUpdatedAt) }
        : {}),
      hasCompletedOnboarding: Boolean(parsed.hasCompletedOnboarding),
      hasUsedSampleTemplates: Boolean(parsed.hasUsedSampleTemplates),
      readNotificationIds: Array.isArray(parsed.readNotificationIds)
        ? parsed.readNotificationIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

export function saveUserPreferences(prefs: UserPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export interface DeletedRecordTombstones {
  papers: Record<string, number>;
  attempts: Record<string, number>;
  analyses: Record<string, number>;
  offlineAnalyses: Record<string, number>;
  customFolders?: Record<string, number>;
}

const TOMBSTONES_STORAGE_KEY = 'jee_cbt_deleted_tombstones_v1';
const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_TOMBSTONES_SAFETY_CAP = 2000;

function getTombstonesStorageKey(uid?: string | null): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return clean ? `${TOMBSTONES_STORAGE_KEY}:${clean}` : TOMBSTONES_STORAGE_KEY;
}

export function createEmptyTombstones(): DeletedRecordTombstones {
  return { papers: {}, attempts: {}, analyses: {}, offlineAnalyses: {}, customFolders: {} };
}

function sanitizeTombstoneBucket(
  raw: unknown,
  nowMs: number = Date.now()
): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const minTs = nowMs - TOMBSTONE_TTL_MS;
  const entries: Array<[string, number]> = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (
      k &&
      k.length <= 200 &&
      typeof v === 'number' &&
      Number.isFinite(v) &&
      v > 0 &&
      v >= minTs
    ) {
      entries.push([k, Math.round(v)]);
    }
  }
  entries.sort((a, b) => b[1] - a[1]);
  const out: Record<string, number> = {};
  for (const [k, v] of entries.slice(0, MAX_TOMBSTONES_SAFETY_CAP)) {
    out[k] = v;
  }
  return out;
}

export function sanitizeDeletedTombstones(
  raw: unknown,
  nowMs: number = Date.now()
): DeletedRecordTombstones {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyTombstones();
  }
  const obj = raw as Record<string, unknown>;
  return {
    papers: sanitizeTombstoneBucket(obj.papers, nowMs),
    attempts: sanitizeTombstoneBucket(obj.attempts, nowMs),
    analyses: sanitizeTombstoneBucket(obj.analyses, nowMs),
    offlineAnalyses: sanitizeTombstoneBucket(obj.offlineAnalyses, nowMs),
    customFolders: sanitizeTombstoneBucket(obj.customFolders, nowMs),
  };
}

export function mergeDeletedTombstones(
  local: DeletedRecordTombstones,
  remote?: Partial<DeletedRecordTombstones> | null,
  nowMs: number = Date.now()
): DeletedRecordTombstones {
  const mergeBucket = (
    a: Record<string, number> | undefined,
    b?: Record<string, number>
  ): Record<string, number> => {
    const merged: Record<string, number> = { ...(a ?? {}) };
    if (b) {
      for (const [k, v] of Object.entries(b)) {
        if (typeof v === 'number' && Number.isFinite(v) && v > (merged[k] ?? 0)) {
          merged[k] = Math.round(v);
        }
      }
    }
    return sanitizeTombstoneBucket(merged, nowMs);
  };
  return {
    papers: mergeBucket(local.papers, remote?.papers),
    attempts: mergeBucket(local.attempts, remote?.attempts),
    analyses: mergeBucket(local.analyses, remote?.analyses),
    offlineAnalyses: mergeBucket(local.offlineAnalyses, remote?.offlineAnalyses),
    customFolders: mergeBucket(local.customFolders, remote?.customFolders),
  };
}

export function loadDeletedTombstones(uid?: string | null): DeletedRecordTombstones {
  if (typeof window === 'undefined') return createEmptyTombstones();
  try {
    const raw = window.localStorage.getItem(getTombstonesStorageKey(uid));
    if (!raw) return createEmptyTombstones();
    return sanitizeDeletedTombstones(JSON.parse(raw));
  } catch {
    return createEmptyTombstones();
  }
}

export function saveDeletedTombstones(
  tombstones: DeletedRecordTombstones,
  uid?: string | null
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getTombstonesStorageKey(uid),
      JSON.stringify(sanitizeDeletedTombstones(tombstones))
    );
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function clearDeletedTombstones(uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getTombstonesStorageKey(uid));
    if (uid) {
      window.localStorage.removeItem(TOMBSTONES_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function mergePreferencesNewestWins(
  localPrefs: UserPreferences,
  cloudPrefs?: Partial<UserPreferences> | null
): UserPreferences {
  if (!cloudPrefs || typeof cloudPrefs !== 'object') {
    return localPrefs;
  }
  const localTs =
    typeof localPrefs.prefsUpdatedAt === 'number' && Number.isFinite(localPrefs.prefsUpdatedAt)
      ? localPrefs.prefsUpdatedAt
      : 0;
  const cloudTs =
    typeof cloudPrefs.prefsUpdatedAt === 'number' && Number.isFinite(cloudPrefs.prefsUpdatedAt)
      ? cloudPrefs.prefsUpdatedAt
      : 0;

  const cloudWins = cloudTs > localTs;
  const localWins = localTs > cloudTs;
  const mergedChapterStatusMap: Record<string, 'not_started' | 'revising' | 'confident'> = {};
  const addStatuses = (src?: Record<string, unknown>) => {
    if (!src || typeof src !== 'object') return;
    for (const [k, v] of Object.entries(src)) {
      if (v === 'revising' || v === 'confident') {
        mergedChapterStatusMap[k] = v;
      } else if (v === 'not_started') {
        delete mergedChapterStatusMap[k];
      }
    }
  };
  if (cloudWins && cloudPrefs.chapterStatusMap !== undefined) {
    // Authoritative replacement prevents resetting a chapter to To Do from ping-ponging back
    addStatuses(cloudPrefs.chapterStatusMap);
  } else if (localWins && localPrefs.chapterStatusMap !== undefined) {
    addStatuses(localPrefs.chapterStatusMap);
  } else {
    addStatuses(cloudPrefs.chapterStatusMap);
    addStatuses(localPrefs.chapterStatusMap);
  }

  const base = cloudWins ? { ...localPrefs, ...cloudPrefs } : { ...cloudPrefs, ...localPrefs };
  return {
    ...base,
    chapterStatusMap: mergedChapterStatusMap,
    prefsUpdatedAt: Math.max(localTs, cloudTs) || undefined,
    // Keep device-local session fields intact
    cloudSignedIn: localPrefs.cloudSignedIn,
    storageMode: localPrefs.storageMode,
    email: localPrefs.email,
  };
}
