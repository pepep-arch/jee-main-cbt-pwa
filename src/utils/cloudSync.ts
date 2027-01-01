import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import type {
  CustomFolder,
  CustomFolderItem,
  DeveloperNotification,
  ExamAttempt,
  ImportedAnalysis,
  MistakeMeta,
  OfflineTestAnalysis,
  PublicPaperCategory,
  PublicPaperEntry,
  PyqCatalogEntry,
  StorageMode,
  TestPaper,
  UserPreferences,
  UserRequestItem,
  UserRequestKind,
  UserRequestStatus,
} from '../types/exam';
import { MISTAKE_REASON_TAGS } from '../types/exam';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import { getFirestoreErrorCode, isPermissionDeniedOrNotFound } from './firestoreErrors';
import { formatRelativeTime } from './adminConfig';
import {
  type DeletedRecordTombstones,
  sanitizeDeletedTombstones,
  sanitizeUsername,
} from './appPrefs';
import {
  MAX_CUSTOM_FOLDER_ITEMS,
  normalizeFolderColor,
  sanitizeCustomFolder,
  sanitizeCustomFolderItem,
} from './customFolders';
import { normalizeMistakeReasonTag, resolveStarRating } from './mistakeNotebook';
import { computePaperMaxMarks, validateAndNormalizePaper } from './scoring';
import {
  MAX_DOC_BYTES,
  MAX_USER_CHUNK_COUNT,
  PUBLIC_PAPER_CHUNK_CHARS,
  PUBLIC_PAPER_CHUNK_MAX_BYTES,
  PUBLIC_PAPER_INLINE_LIMIT_BYTES,
  USER_CHUNK_MAX_BYTES,
  USER_INLINE_LIMIT_BYTES,
  type ChunkRecord,
  type UserChunkableCollection,
  estimateUtf8Bytes,
  extractValidChunkCount,
  getRollbackChunkIndices,
  getStaleChunkIndices,
  isValidUserChunkDoc,
  parseChunkedRecord,
  prepareUserRecordChunks,
  splitJsonIntoChunks,
  splitJsonIntoUtf8Chunks,
  stripUndefinedDeep,
  toChunkDocId,
  utf8ByteLength,
} from './cloudSyncChunks';

export {
  MAX_USER_CHUNK_COUNT,
  PUBLIC_PAPER_CHUNK_CHARS,
  PUBLIC_PAPER_CHUNK_MAX_BYTES,
  PUBLIC_PAPER_INLINE_LIMIT_BYTES,
  USER_CHUNK_MAX_BYTES,
  USER_INLINE_LIMIT_BYTES,
  splitJsonIntoChunks,
  splitJsonIntoUtf8Chunks,
};

const SYNC_PAGE_SIZE = 200;
const MISTAKE_META_PAGE_SIZE = 500;
const MAX_SINGLE_RECORD_MB = Math.round((USER_CHUNK_MAX_BYTES * MAX_USER_CHUNK_COUNT) / 1_000_000);
export const SYNC_READ_TIMEOUT_MS = 20_000;
export const SYNC_WRITE_TIMEOUT_MS = 25_000;
const PUBLISH_TIMEOUT_MS = SYNC_WRITE_TIMEOUT_MS;
const MAX_CONSECUTIVE_PERMISSION_DENIED = 3;

const utf8Encoder = new TextEncoder();

export function clampUtf8String(value: string, maxBytes: number): string {
  if (maxBytes <= 0 || !value) return '';
  // Fast path: UTF-8 encodes each UTF-16 code unit into at most 3 bytes.
  if (value.length * 3 <= maxBytes) return value;
  if (utf8Encoder.encode(value).length <= maxBytes) return value;
  let bytes = 0;
  let out = '';
  for (const ch of value) {
    const chBytes = utf8Encoder.encode(ch).length;
    if (bytes + chBytes > maxBytes) break;
    out += ch;
    bytes += chBytes;
  }
  return out;
}

export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
  operation: 'read' | 'write' = 'write'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const action = operation === 'read' ? 'Read timed out' : 'Write timed out';
      const detail = operation === 'read' ? `while loading ${label}` : `while saving ${label}`;
      const err = new Error(
        `${action} after ${Math.max(1, Math.round(timeoutMs / 1000))}s ${detail}. Check connection or Firestore rules.`
      ) as Error & { code?: string };
      err.code = 'deadline-exceeded';
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

function withReadTimeout<T>(
  promise: Promise<T>,
  label: string,
  timeoutMs = SYNC_READ_TIMEOUT_MS
): Promise<T> {
  return withTimeout(promise, timeoutMs, label, 'read');
}

function withWriteTimeout<T>(
  promise: Promise<T>,
  label: string,
  timeoutMs = PUBLISH_TIMEOUT_MS
): Promise<T> {
  return withTimeout(promise, timeoutMs, label, 'write');
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
}

export function isNativeCapacitorPlatform(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  try {
    return typeof cap?.isNativePlatform === 'function' && cap.isNativePlatform() === true;
  } catch {
    return false;
  }
}

interface DocChunkState {
  isChunked: boolean;
  chunkCount: number;
  hasPayload: boolean;
}

const chunkStateCache = new WeakMap<
  CloudCollectionDocIds,
  Partial<Record<UserChunkableCollection, Map<string, DocChunkState>>>
>();

function sanitizeFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function sanitizeNonNegativeNumber(value: unknown): number {
  return Math.max(0, sanitizeFiniteNumber(value, 0));
}

function extractDocChunkState(data: DocumentData): DocChunkState {
  const chunkCount = extractValidChunkCount({
    isChunked: data.isChunked,
    chunkCount: data.chunkCount,
  });
  return {
    isChunked: data.isChunked === true,
    chunkCount,
    hasPayload: 'payload' in data && data.payload !== undefined,
  };
}

function buildChunkStateMap(docs: QueryDocumentSnapshot<DocumentData>[]): Map<string, DocChunkState> {
  const map = new Map<string, DocChunkState>();
  for (const d of docs) {
    map.set(d.id, extractDocChunkState(d.data()));
  }
  return map;
}

export interface CloudBackupSummary {
  paperCount: number;
  attemptCount: number;
  mistakeMetaCount: number;
  analysisCount: number;
  offlineAnalysisCount?: number;
  customFolderCount?: number;
  updatedAtMs: number | null;
}

export interface CloudUserProfile {
  ownerId: string;
  displayName?: string;
  username?: string;
  email?: string;
  storageMode?: StorageMode;
  preferences?: Partial<UserPreferences>;
  deletedRecords?: DeletedRecordTombstones;
  paperCount: number;
  attemptCount: number;
  mistakeMetaCount: number;
  analysisCount: number;
  offlineAnalysisCount: number;
  customFolderCount?: number;
  updatedAtMs: number | null;
}

export interface CloudPushResult {
  papersSynced: number;
  attemptsSynced: number;
  mistakeMetaSynced: number;
  analysesSynced: number;
  offlineAnalysesSynced: number;
  customFoldersSynced: number;
  skippedOversized: string[];
  skippedInvalid: string[];
  chunksUnavailable?: boolean;
}

export interface CloudCollectionDocIds {
  papers: Set<string>;
  attempts: Set<string>;
  mistakeMeta: Set<string>;
  analyses: Set<string>;
  offlineAnalyses: Set<string>;
  customFolders?: Set<string>;
}

export interface CloudPullResult {
  papers: TestPaper[];
  attempts: ExamAttempt[];
  mistakeMeta: MistakeMeta[];
  analyses: ImportedAnalysis[];
  offlineAnalyses: OfflineTestAnalysis[];
  customFolders: CustomFolder[];
  foldersUnavailable?: boolean;
  chunksUnavailable?: boolean;
  existingDocIds?: CloudCollectionDocIds;
}

async function fetchAllOwnedDocs(
  collectionPath: string,
  userId: string,
  pageSize: number
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const colRef = collection(db, collectionPath);
  const allDocs: QueryDocumentSnapshot<DocumentData>[] = [];
  let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;
  while (true) {
    const baseConstraints: QueryConstraint[] = [
      where('ownerId', '==', userId),
      orderBy(documentId()),
      ...(lastDoc ? [startAfter(lastDoc)] : []),
      limit(pageSize),
    ];
    const snap: QuerySnapshot<DocumentData> = await withReadTimeout(
      getDocs(query(colRef, ...baseConstraints)),
      collectionPath
    );
    if (snap.empty) break;
    allDocs.push(...snap.docs);
    if (snap.docs.length < pageSize) break;
    lastDoc = snap.docs[snap.docs.length - 1];
  }
  return allDocs;
}

function hashBoundedKey(raw: string, sanitized: string, maxLen: number): string {
  if (sanitized.length <= maxLen) return sanitized;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  const suffix = `_${h1.toString(36)}${h2.toString(36)}`.slice(0, 14);
  return `${sanitized.slice(0, maxLen - suffix.length)}${suffix}`;
}

function toSafeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_') || 'record';
  return hashBoundedKey(raw, cleaned, 128);
}

function toSafeUsername(raw: string): string {
  const sanitized = sanitizeUsername(raw).replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 40);
  return sanitized || 'jee_aspirant';
}

export function estimateByteSize(obj: unknown): number {
  return estimateUtf8Bytes(obj);
}

function compactPreferencesForCloud(
  prefs: Partial<UserPreferences>,
  deletedRecords?: DeletedRecordTombstones
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (prefs.fourthStatKind) out.fourthStatKind = prefs.fourthStatKind;
  if (prefs.targetExam) out.targetExam = prefs.targetExam;
  if (typeof prefs.targetYear === 'number') out.targetYear = prefs.targetYear;
  if (typeof prefs.targetScore === 'number') out.targetScore = prefs.targetScore;
  if (typeof prefs.keyboardShortcutsEnabled === 'boolean') {
    out.keyboardShortcutsEnabled = prefs.keyboardShortcutsEnabled;
  }
  if (
    prefs.defaultTimerMode === 'default' ||
    prefs.defaultTimerMode === 'custom' ||
    prefs.defaultTimerMode === 'untimed'
  ) {
    out.defaultTimerMode = prefs.defaultTimerMode;
  }
  if (typeof prefs.defaultAllowScratchpad === 'boolean') {
    out.defaultAllowScratchpad = prefs.defaultAllowScratchpad;
  }
  if (typeof prefs.softPacingAlertEnabled === 'boolean') {
    out.softPacingAlertEnabled = prefs.softPacingAlertEnabled;
  }
  if (typeof prefs.hasCompletedOnboarding === 'boolean') {
    out.hasCompletedOnboarding = prefs.hasCompletedOnboarding;
  }
  if (typeof prefs.hasUsedSampleTemplates === 'boolean') {
    out.hasUsedSampleTemplates = prefs.hasUsedSampleTemplates;
  }
  if (Array.isArray(prefs.readNotificationIds)) {
    out.readNotificationIds = prefs.readNotificationIds.slice(-100);
  }
  if (typeof prefs.mistakeSrsEnabled === 'boolean') {
    out.mistakeSrsEnabled = prefs.mistakeSrsEnabled;
  }
  if (
    typeof prefs.targetExamDate === 'string' &&
    (prefs.targetExamDate === '' || /^\d{4}-\d{2}-\d{2}$/.test(prefs.targetExamDate))
  ) {
    out.targetExamDate = prefs.targetExamDate;
  }
  if (
    prefs.srsDailyLimit === 10 ||
    prefs.srsDailyLimit === 20 ||
    prefs.srsDailyLimit === 30 ||
    prefs.srsDailyLimit === 'all'
  ) {
    out.srsDailyLimit = prefs.srsDailyLimit;
  }
  if (prefs.srsScope === 'starred' || prefs.srsScope === 'all') {
    out.srsScope = prefs.srsScope;
  }
  if (typeof prefs.srsIntroDismissed === 'boolean') {
    out.srsIntroDismissed = prefs.srsIntroDismissed;
  }
  if (
    prefs.themeMode === 'light' ||
    prefs.themeMode === 'dark' ||
    prefs.themeMode === 'system' ||
    prefs.themeMode === 'warm'
  ) {
    out.themeMode = prefs.themeMode;
  }
  if (prefs.chapterStatusMap && typeof prefs.chapterStatusMap === 'object') {
    const cleanMap: Record<string, 'revising' | 'confident'> = {};
    let count = 0;
    for (const [k, v] of Object.entries(prefs.chapterStatusMap)) {
      if (count >= 250) break;
      if (!k || (k.startsWith('__') && k.endsWith('__'))) continue;
      if (v === 'revising' || v === 'confident') {
        cleanMap[hashBoundedKey(k, k, 120)] = v;
        count += 1;
      }
    }
    out.chapterStatusMap = cleanMap;
  }
  if (
    typeof prefs.dailyRetryGoal === 'number' &&
    Number.isFinite(prefs.dailyRetryGoal) &&
    prefs.dailyRetryGoal >= 5 &&
    prefs.dailyRetryGoal <= 30
  ) {
    out.dailyRetryGoal = Math.round(prefs.dailyRetryGoal);
  }
  if (
    typeof prefs.prefsUpdatedAt === 'number' &&
    Number.isFinite(prefs.prefsUpdatedAt) &&
    prefs.prefsUpdatedAt >= 0
  ) {
    out.prefsUpdatedAt = Math.round(prefs.prefsUpdatedAt);
  }
  if (deletedRecords) {
    const clean = sanitizeDeletedTombstones(deletedRecords);
    const hasAny =
      Object.keys(clean.papers).length > 0 ||
      Object.keys(clean.attempts).length > 0 ||
      Object.keys(clean.analyses).length > 0 ||
      Object.keys(clean.offlineAnalyses).length > 0 ||
      Object.keys(clean.customFolders ?? {}).length > 0;
    if (hasAny) {
      out.deletedRecords = clean;
    }
  }
  return out;
}

function timestampToMs(val: unknown): number | null {
  if (!val || typeof val !== 'object') return null;
  const maybe = val as { toMillis?: () => number; seconds?: number };
  if (typeof maybe.toMillis === 'function') return maybe.toMillis();
  if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
  return null;
}

function formatMarkingLabelFromPaper(paper: TestPaper): string {
  const mcq = paper.markingScheme?.mcq;
  if (!mcq) return '+4/-1';
  const pos = mcq.correct >= 0 ? `+${mcq.correct}` : `${mcq.correct}`;
  const neg = mcq.wrong === 0 ? '0' : `${mcq.wrong}`;
  return `${pos}/${neg}`;
}

export function friendlyAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Switch to Log In instead.';
  }
  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password') || msg.includes('auth/user-not-found')) {
    return 'Invalid email or password. Please check and try again.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'Password should be at least 6 characters long.';
  }
  if (msg.includes('auth/invalid-email') || msg.includes('auth/missing-email')) {
    return 'Please enter a valid email address.';
  }
  if (msg.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is not enabled yet in Firebase Console (Authentication → Sign-in method → Email/Password).';
  }
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before finishing.';
  }
  if (msg.includes('auth/network-request-failed')) {
    return 'Network error. Check your connection and try again.';
  }
  if (
    msg.includes('disallowed_useragent') ||
    msg.includes('auth/operation-not-supported-in-this-environment')
  ) {
    return 'Google Sign-In popups are blocked inside the Android app WebView. Please sign in with Email & Password instead.';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  return msg;
}

// ─── Firebase Auth ───────────────────────────────────────────────────────────

export async function signInWithGoogleForBackup(): Promise<User> {
  if (isNativeCapacitorPlatform()) {
    const err = new Error(
      'Google Sign-In popups are blocked inside the Android app WebView (disallowed_useragent). Please sign in with Email & Password instead.'
    ) as Error & { code?: string };
    err.code = 'auth/operation-not-supported-in-this-environment';
    throw err;
  }
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signUpWithEmailPassword(params: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, params.email.trim(), params.password);
  const cleanName = params.displayName?.trim();
  if (cleanName) {
    try {
      await updateProfile(cred.user, { displayName: clampUtf8String(cleanName, 120) });
    } catch {
      // Non-fatal; Firestore profile stores displayName too
    }
  }
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // Non-fatal if verification email cannot be sent immediately
  }
  return cred.user;
}

export async function signInWithEmailPassword(params: {
  email: string;
  password: string;
}): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, params.email.trim(), params.password);
  return cred.user;
}

export async function sendVerificationEmailToUser(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function sendPasswordReset(email: string): Promise<void> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (err) {
    const codeMsg = err instanceof Error ? err.message : String(err);
    if (codeMsg.includes('auth/user-not-found')) {
      // Return silently so strangers cannot probe which emails are registered.
      return;
    }
    throw new Error(friendlyAuthError(err));
  }
}

export async function signOutFromBackup(): Promise<void> {
  await signOut(auth);
}

// ─── User Profile & Preferences Sync ─────────────────────────────────────────

export async function fetchUserProfileFromCloud(userId: string): Promise<CloudUserProfile | null> {
  const path = `users/${userId}`;
  try {
    const snap = await withReadTimeout(getDoc(doc(db, 'users', userId)), path);
    if (!snap.exists()) return null;
    const data = snap.data();
    const rawPrefs =
      data.preferences && typeof data.preferences === 'object'
        ? ({ ...(data.preferences as Record<string, unknown>) })
        : undefined;
    let deletedRecords: DeletedRecordTombstones | undefined;
    if (rawPrefs && 'deletedRecords' in rawPrefs) {
      deletedRecords = sanitizeDeletedTombstones(rawPrefs.deletedRecords);
      delete rawPrefs.deletedRecords;
    }
    const prefsMap = rawPrefs as Partial<UserPreferences> | undefined;
    return {
      ownerId: String(data.ownerId ?? userId),
      displayName: typeof data.displayName === 'string' ? data.displayName : undefined,
      username: typeof data.username === 'string' ? data.username : undefined,
      email: typeof data.email === 'string' ? data.email : undefined,
      storageMode:
        data.storageMode === 'local' || data.storageMode === 'cloud'
          ? data.storageMode
          : undefined,
      preferences: prefsMap,
      ...(deletedRecords ? { deletedRecords } : {}),
      paperCount: typeof data.paperCount === 'number' ? data.paperCount : 0,
      attemptCount: typeof data.attemptCount === 'number' ? data.attemptCount : 0,
      mistakeMetaCount: typeof data.mistakeMetaCount === 'number' ? data.mistakeMetaCount : 0,
      analysisCount: typeof data.analysisCount === 'number' ? data.analysisCount : 0,
      offlineAnalysisCount:
        typeof data.offlineAnalysisCount === 'number' ? data.offlineAnalysisCount : 0,
      ...(typeof data.customFolderCount === 'number'
        ? { customFolderCount: data.customFolderCount }
        : {}),
      updatedAtMs: timestampToMs(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchCloudBackupSummary(userId: string): Promise<CloudBackupSummary | null> {
  const profile = await fetchUserProfileFromCloud(userId);
  if (!profile) return null;
  return {
    paperCount: profile.paperCount,
    attemptCount: profile.attemptCount,
    mistakeMetaCount: profile.mistakeMetaCount,
    analysisCount: profile.analysisCount,
    offlineAnalysisCount: profile.offlineAnalysisCount,
    ...(profile.customFolderCount !== undefined
      ? { customFolderCount: profile.customFolderCount }
      : {}),
    updatedAtMs: profile.updatedAtMs,
  };
}

function buildAtomicPrefsDotPatch(
  preferences?: Partial<UserPreferences>,
  deletedRecords?: DeletedRecordTombstones
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  const compactedPrefs = preferences
    ? compactPreferencesForCloud(preferences, deletedRecords)
    : undefined;
  if (compactedPrefs) {
    for (const [k, v] of Object.entries(compactedPrefs)) {
      patch[`preferences.${k}`] = v;
    }
    if (deletedRecords !== undefined && !('deletedRecords' in compactedPrefs)) {
      patch['preferences.deletedRecords'] = deleteField();
    }
  } else if (deletedRecords !== undefined) {
    const cleanDel = sanitizeDeletedTombstones(deletedRecords);
    const hasAnyDel =
      Object.keys(cleanDel.papers).length > 0 ||
      Object.keys(cleanDel.attempts).length > 0 ||
      Object.keys(cleanDel.analyses).length > 0 ||
      Object.keys(cleanDel.offlineAnalyses).length > 0 ||
      Object.keys(cleanDel.customFolders ?? {}).length > 0;
    patch['preferences.deletedRecords'] = hasAnyDel ? cleanDel : deleteField();
  }
  return patch;
}

export async function saveUserProfileToCloud(params: {
  user: User;
  displayName?: string;
  username?: string;
  storageMode?: StorageMode;
  preferences?: Partial<UserPreferences>;
  deletedRecords?: DeletedRecordTombstones;
}): Promise<void> {
  const { user, displayName, username, storageMode, preferences, deletedRecords } = params;
  const uid = user.uid;
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await withReadTimeout(getDoc(ref), path);
    const safeDisplayName = clampUtf8String((displayName ?? user.displayName ?? '').trim(), 120).trim();
    const safeEmail = clampUtf8String((user.email ?? '').trim(), 200).trim();
    const compactedPrefs = preferences
      ? compactPreferencesForCloud(preferences, deletedRecords)
      : undefined;
    if (snap.exists()) {
      const updatePatch: Record<string, unknown> = {
        ...(safeDisplayName ? { displayName: safeDisplayName } : {}),
        ...(username ? { username: toSafeUsername(username) } : {}),
        ...(safeEmail ? { email: safeEmail } : {}),
        ...(storageMode ? { storageMode } : {}),
        ...buildAtomicPrefsDotPatch(preferences, deletedRecords),
        updatedAt: serverTimestamp(),
      };
      await withWriteTimeout(updateDoc(ref, updatePatch), 'user profile');
    } else {
      await withWriteTimeout(
        setDoc(ref, {
          ownerId: uid,
          paperCount: 0,
          attemptCount: 0,
          mistakeMetaCount: 0,
          analysisCount: 0,
          offlineAnalysisCount: 0,
          ...(safeDisplayName ? { displayName: safeDisplayName } : {}),
          ...(username ? { username: toSafeUsername(username) } : {}),
          ...(safeEmail ? { email: safeEmail } : {}),
          ...(storageMode ? { storageMode } : {}),
          ...(compactedPrefs ? { preferences: compactedPrefs } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        'user profile'
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ─── Full Bidirectional User Backup Sync ─────────────────────────────────────

async function resolveExistingChunkState(
  userId: string,
  col: UserChunkableCollection,
  docId: string,
  cachedMap?: Map<string, DocChunkState>
): Promise<DocChunkState> {
  const cached = cachedMap?.get(docId);
  if (cached) return cached;
  try {
    const snap = await withReadTimeout(
      getDoc(doc(db, 'users', userId, col, docId)),
      `users/${userId}/${col}/${docId}`
    );
    if (!snap.exists()) {
      return { isChunked: false, chunkCount: 0, hasPayload: false };
    }
    return extractDocChunkState(snap.data());
  } catch (err) {
    if (isPermissionDeniedOrNotFound(err)) {
      return { isChunked: false, chunkCount: 0, hasPayload: false };
    }
    throw err;
  }
}

async function deleteChunkIndices(
  userId: string,
  col: UserChunkableCollection,
  docId: string,
  indices: number[]
): Promise<void> {
  if (indices.length === 0) return;
  await Promise.all(
    indices.map((idx) =>
      withWriteTimeout(
        deleteDoc(doc(db, 'users', userId, col, docId, 'chunks', toChunkDocId(idx))),
        `chunk ${col}/${docId}/${idx}`
      ).catch(() => {
        // Best-effort cleanup; ignore missing chunks or unavailable rules
      })
    )
  );
}

async function deleteSubcollectionChunks(
  userId: string,
  col: UserChunkableCollection,
  docId: string
): Promise<void> {
  try {
    const chunkCol = collection(db, 'users', userId, col, docId, 'chunks');
    const snap = await withReadTimeout(
      getDocs(query(chunkCol, where('ownerId', '==', userId))),
      `users/${userId}/${col}/${docId}/chunks`
    );
    if (snap.empty) return;
    await Promise.all(
      snap.docs.map((chunkDoc) =>
        withWriteTimeout(
          deleteDoc(doc(db, 'users', userId, col, docId, 'chunks', chunkDoc.id)),
          `chunk ${col}/${docId}/${chunkDoc.id}`
        ).catch(() => {
          // Best-effort cleanup; never block parent deletion
        })
      )
    );
  } catch (err) {
    if (isPermissionDeniedOrNotFound(err)) {
      return;
    }
    console.warn(`Could not clean up chunks for users/${userId}/${col}/${docId}:`, err);
  }
}

async function clearChunksBeforeCreate(
  userId: string,
  col: UserChunkableCollection,
  docId: string
): Promise<{ ok: true } | { ok: false; reason: 'rules-unavailable'; error: unknown }> {
  try {
    const chunkCol = collection(db, 'users', userId, col, docId, 'chunks');
    const snap = await withReadTimeout(
      getDocs(query(chunkCol, where('ownerId', '==', userId))),
      `users/${userId}/${col}/${docId}/chunks`
    );
    if (snap.empty) return { ok: true };
    await Promise.all(
      snap.docs.map(async (chunkDoc) => {
        try {
          await withWriteTimeout(
            deleteDoc(doc(db, 'users', userId, col, docId, 'chunks', chunkDoc.id)),
            `chunk ${col}/${docId}/${chunkDoc.id}`
          );
        } catch (err) {
          if (getFirestoreErrorCode(err) === 'not-found') return;
          throw err;
        }
      })
    );
    return { ok: true };
  } catch (error) {
    if (isPermissionDeniedOrNotFound(error)) {
      return { ok: false, reason: 'rules-unavailable', error };
    }
    throw error;
  }
}

async function uploadRecordChunks(params: {
  userId: string;
  col: UserChunkableCollection;
  docId: string;
  chunks: string[];
  label: string;
  onProgress?: (label: string) => void;
}): Promise<{ ok: true } | { ok: false; reason: 'rules-unavailable'; error: unknown }> {
  const { userId, col, docId, chunks, label, onProgress } = params;
  // Security rules forbid chunk updates (`allow update: if false`), so always delete any
  // previously stored or orphaned chunks before recreating (including after crashed new uploads).
  // If chunk rules are not deployed yet, `list` throws permission-denied immediately here.
  const clearRes = await clearChunksBeforeCreate(userId, col, docId);
  if (!clearRes.ok) {
    return clearRes;
  }
  const uploadedIndices: number[] = [];
  for (let i = 0; i < chunks.length; i += 1) {
    onProgress?.(`Uploading ${label} (${i + 1}/${chunks.length})...`);
    try {
      await withWriteTimeout(
        setDoc(doc(db, 'users', userId, col, docId, 'chunks', toChunkDocId(i)), {
          ownerId: userId,
          index: i,
          data: chunks[i],
          createdAt: serverTimestamp(),
        }),
        `${label} part ${i + 1}/${chunks.length}`
      );
      uploadedIndices.push(i);
    } catch (error) {
      await deleteChunkIndices(
        userId,
        col,
        docId,
        getRollbackChunkIndices(uploadedIndices, 0)
      );
      if (isPermissionDeniedOrNotFound(error)) {
        return { ok: false, reason: 'rules-unavailable', error };
      }
      throw error;
    }
  }
  return { ok: true };
}

export async function pushLocalBackupToCloud(params: {
  user: User;
  papers: TestPaper[];
  attempts: ExamAttempt[];
  mistakeMeta: MistakeMeta[];
  analyses: ImportedAnalysis[];
  offlineAnalyses?: OfflineTestAnalysis[];
  customFolders?: CustomFolder[];
  profile?: {
    displayName?: string;
    username?: string;
    storageMode?: StorageMode;
    preferences?: Partial<UserPreferences>;
    deletedRecords?: DeletedRecordTombstones;
  };
  profileCounts?: {
    paperCount: number;
    attemptCount: number;
    mistakeMetaCount: number;
    analysisCount: number;
    offlineAnalysisCount: number;
    customFolderCount?: number;
  };
  knownExistingIds?: Partial<CloudCollectionDocIds>;
  skipCustomFolders?: boolean;
  onProgress?: (label: string) => void;
}): Promise<CloudPushResult> {
  const {
    user,
    papers,
    attempts,
    mistakeMeta,
    analyses,
    offlineAnalyses = [],
    customFolders = [],
    profile,
    profileCounts,
    knownExistingIds,
    skipCustomFolders = false,
    onProgress,
  } = params;
  const uid = user.uid;
  const skippedOversized: string[] = [];
  const skippedInvalid: string[] = [];
  let chunksUnavailable = false;
  let chunksPermissionDenied = false;
  const skippedNewCounts = {
    papers: 0,
    attempts: 0,
    analyses: 0,
    offlineAnalyses: 0,
    customFolders: 0,
  };

  let consecutivePermissionDenied = 0;

  const handleDocWriteError = (
    error: unknown,
    path: string,
    label: string,
    isNew: boolean,
    bucket?: keyof typeof skippedNewCounts
  ): void => {
    const code = getFirestoreErrorCode(error);
    const detail = error instanceof Error ? error.message : String(error);
    if (code === 'invalid-argument') {
      console.error('Firestore invalid-argument skipped:', path, detail);
      skippedInvalid.push(`${label}: ${detail.slice(0, 120)}`);
      if (isNew && bucket) skippedNewCounts[bucket] += 1;
      return;
    }
    if (code === 'permission-denied') {
      consecutivePermissionDenied += 1;
      if (consecutivePermissionDenied < MAX_CONSECUTIVE_PERMISSION_DENIED) {
        console.warn('Firestore permission-denied skipped:', path, detail);
        skippedInvalid.push(`${label} (permission-denied): ${detail.slice(0, 120)}`);
        if (isNew && bucket) skippedNewCounts[bucket] += 1;
        return;
      }
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  };

  let papersSynced = 0;
  let attemptsSynced = 0;
  let mistakeMetaSynced = 0;
  let analysesSynced = 0;
  let offlineAnalysesSynced = 0;
  let customFoldersSynced = 0;

  const cachedChunkStatesFromPull = knownExistingIds
    ? chunkStateCache.get(knownExistingIds as CloudCollectionDocIds)
    : undefined;

  const fetchIdsAndStates = async (
    sub: string,
    pageSize: number,
    trackChunkState: boolean
  ): Promise<{ ids: Set<string>; states?: Map<string, DocChunkState> }> => {
    const docs = await fetchAllOwnedDocs(`users/${uid}/${sub}`, uid, pageSize);
    return {
      ids: new Set(docs.map((d) => d.id)),
      ...(trackChunkState ? { states: buildChunkStateMap(docs) } : {}),
    };
  };

  const [paperInfo, attemptInfo, metaInfo, analysisInfo, offlineInfo, folderInfo] =
    await Promise.all([
      knownExistingIds?.papers
        ? Promise.resolve({
            ids: knownExistingIds.papers,
            states: cachedChunkStatesFromPull?.papers,
          })
        : papers.length > 0
          ? fetchIdsAndStates('papers', SYNC_PAGE_SIZE, true)
          : Promise.resolve({ ids: new Set<string>(), states: new Map<string, DocChunkState>() }),
      knownExistingIds?.attempts
        ? Promise.resolve({
            ids: knownExistingIds.attempts,
            states: cachedChunkStatesFromPull?.attempts,
          })
        : attempts.length > 0
          ? fetchIdsAndStates('attempts', SYNC_PAGE_SIZE, true)
          : Promise.resolve({ ids: new Set<string>(), states: new Map<string, DocChunkState>() }),
      knownExistingIds?.mistakeMeta
        ? Promise.resolve({ ids: knownExistingIds.mistakeMeta })
        : mistakeMeta.length > 0
          ? fetchIdsAndStates('mistakeMeta', MISTAKE_META_PAGE_SIZE, false)
          : Promise.resolve({ ids: new Set<string>() }),
      knownExistingIds?.analyses
        ? Promise.resolve({
            ids: knownExistingIds.analyses,
            states: cachedChunkStatesFromPull?.analyses,
          })
        : analyses.length > 0
          ? fetchIdsAndStates('analyses', SYNC_PAGE_SIZE, true)
          : Promise.resolve({ ids: new Set<string>(), states: new Map<string, DocChunkState>() }),
      knownExistingIds?.offlineAnalyses
        ? Promise.resolve({
            ids: knownExistingIds.offlineAnalyses,
            states: cachedChunkStatesFromPull?.offlineAnalyses,
          })
        : offlineAnalyses.length > 0
          ? fetchIdsAndStates('offlineAnalyses', SYNC_PAGE_SIZE, true)
          : Promise.resolve({ ids: new Set<string>(), states: new Map<string, DocChunkState>() }),
      skipCustomFolders
        ? Promise.resolve({ ids: new Set<string>(), states: new Map<string, DocChunkState>() })
        : knownExistingIds?.customFolders
          ? Promise.resolve({
              ids: knownExistingIds.customFolders,
              states: cachedChunkStatesFromPull?.customFolders,
            })
          : customFolders.length > 0
            ? fetchIdsAndStates('customFolders', SYNC_PAGE_SIZE, true)
            : Promise.resolve({ ids: new Set<string>(), states: new Map<string, DocChunkState>() }),
    ]);

  const existingPaperIds = paperInfo.ids;
  const existingAttemptIds = attemptInfo.ids;
  const existingMetaIds = metaInfo.ids;
  const existingAnalysisIds = analysisInfo.ids;
  const existingOfflineIds = offlineInfo.ids;
  const existingFolderIds = folderInfo.ids;

  const markChunkRuleError = (
    error: unknown,
    displayLabel: string,
    isNew: boolean,
    bucket: keyof typeof skippedNewCounts
  ): void => {
    chunksUnavailable = true;
    if (getFirestoreErrorCode(error) === 'permission-denied') {
      chunksPermissionDenied = true;
    }
    console.warn(
      `Chunked cloud sync skipped for ${displayLabel} (latest Firestore rules may not be deployed yet):`,
      error
    );
    skippedOversized.push(`${displayLabel} (rules update needed)`);
    if (isNew) skippedNewCounts[bucket] += 1;
  };

  const writeChunkableUserRecord = async (spec: {
    col: UserChunkableCollection;
    bucket: keyof typeof skippedNewCounts;
    docId: string;
    idField: 'recordId' | 'folderId';
    label: string;
    exists: boolean;
    cachedStates?: Map<string, DocChunkState>;
    metadata: Record<string, unknown>;
    inlineField: Record<string, unknown>;
    chunkedParentOverride: Record<string, unknown>;
    serializedChunkBody: string;
  }): Promise<boolean> => {
    const {
      col,
      bucket,
      docId,
      idField,
      label,
      exists,
      cachedStates,
      metadata,
      inlineField,
      chunkedParentOverride,
      serializedChunkBody,
    } = spec;
    const isNew = !exists;
    const path = `users/${uid}/${col}/${docId}`;
    const ref = doc(db, 'users', uid, col, docId);
    const prepared = prepareUserRecordChunks(serializedChunkBody);

    if (prepared.mode === 'oversized') {
      skippedOversized.push(`${label} (>${MAX_SINGLE_RECORD_MB} MB limit)`);
      if (isNew) skippedNewCounts[bucket] += 1;
      return false;
    }

    if (prepared.mode === 'inline') {
      try {
        const prevState = exists
          ? await resolveExistingChunkState(uid, col, docId, cachedStates)
          : { isChunked: false, chunkCount: 0, hasPayload: false };
        if (exists) {
          await withWriteTimeout(
            setDoc(
              ref,
              {
                ...metadata,
                ...inlineField,
                ...(prevState.isChunked ? { isChunked: false, chunkCount: 0 } : {}),
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ),
            label
          );
          if (prevState.chunkCount > 0) {
            await deleteChunkIndices(uid, col, docId, getStaleChunkIndices(prevState.chunkCount, 0));
          }
        } else {
          await withWriteTimeout(
            setDoc(ref, {
              ownerId: uid,
              [idField]: docId,
              ...metadata,
              ...inlineField,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
            label
          );
        }
        consecutivePermissionDenied = 0;
        return true;
      } catch (error) {
        handleDocWriteError(error, path, label, isNew, bucket);
        return false;
      }
    }

    // Chunked write path (> USER_INLINE_LIMIT_BYTES, <= MAX_USER_CHUNK_COUNT chunks)
    if (chunksPermissionDenied) {
      chunksUnavailable = true;
      skippedOversized.push(`${label} (rules update needed)`);
      if (isNew) skippedNewCounts[bucket] += 1;
      return false;
    }

    const prevState = exists
      ? await resolveExistingChunkState(uid, col, docId, cachedStates)
      : { isChunked: false, chunkCount: 0, hasPayload: false };

    let uploadRes: { ok: true } | { ok: false; reason: 'rules-unavailable'; error: unknown };
    try {
      uploadRes = await uploadRecordChunks({
        userId: uid,
        col,
        docId,
        chunks: prepared.chunks,
        label,
        onProgress,
      });
    } catch (error) {
      handleDocWriteError(error, path, label, isNew, bucket);
      return false;
    }

    if (!uploadRes.ok) {
      markChunkRuleError(uploadRes.error, label, isNew, bucket);
      return false;
    }

    const allUploadedIndices = prepared.chunks.map((_, idx) => idx);
    try {
      if (exists) {
        await withWriteTimeout(
          setDoc(
            ref,
            {
              ...metadata,
              ...chunkedParentOverride,
              ...(col !== 'customFolders' && prevState.hasPayload ? { payload: deleteField() } : {}),
              isChunked: true,
              chunkCount: prepared.chunks.length,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          ),
          label
        );
      } else {
        await withWriteTimeout(
          setDoc(ref, {
            ownerId: uid,
            [idField]: docId,
            ...metadata,
            ...chunkedParentOverride,
            isChunked: true,
            chunkCount: prepared.chunks.length,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
          label
        );
      }
    } catch (error) {
      await deleteChunkIndices(
        uid,
        col,
        docId,
        getRollbackChunkIndices(allUploadedIndices, 0)
      );
      if (isPermissionDeniedOrNotFound(error)) {
        markChunkRuleError(error, label, isNew, bucket);
        return false;
      }
      handleDocWriteError(error, path, label, isNew, bucket);
      return false;
    }

    consecutivePermissionDenied = 0;
    return true;
  };

  onProgress?.('Syncing papers...');
  for (const paper of papers) {
    const docId = toSafeDocId(paper.testId);
    const cleanPayload = stripUndefinedDeep(paper);
    const safeTitle = clampUtf8String((paper.title || 'Untitled Paper').trim() || 'Untitled Paper', 240).trim() || 'Untitled Paper';
    const ok = await writeChunkableUserRecord({
      col: 'papers',
      bucket: 'papers',
      docId,
      idField: 'recordId',
      label: `Paper: ${safeTitle}`,
      exists: existingPaperIds.has(docId),
      cachedStates: paperInfo.states,
      metadata: {
        title: safeTitle,
        questionCount: Math.max(1, paper.questions.length),
        importedAt: sanitizeNonNegativeNumber(paper.importedAt),
      },
      inlineField: { payload: cleanPayload },
      chunkedParentOverride: {},
      serializedChunkBody: JSON.stringify(cleanPayload),
    });
    if (ok) papersSynced += 1;
  }

  onProgress?.('Syncing exam attempts...');
  for (const attempt of attempts) {
    const docId = toSafeDocId(attempt.attemptId);
    const cleanPayload = stripUndefinedDeep(attempt);
    const safeTitle = clampUtf8String((attempt.paperTitle || 'Untitled Attempt').trim() || 'Untitled Attempt', 240).trim() || 'Untitled Attempt';
    const ok = await writeChunkableUserRecord({
      col: 'attempts',
      bucket: 'attempts',
      docId,
      idField: 'recordId',
      label: `Attempt: ${safeTitle}`,
      exists: existingAttemptIds.has(docId),
      cachedStates: attemptInfo.states,
      metadata: {
        paperTitle: safeTitle,
        submittedAt: sanitizeNonNegativeNumber(attempt.submittedAt),
        totalScore: sanitizeFiniteNumber(attempt.totalScore),
        maxMarks: sanitizeNonNegativeNumber(attempt.maxMarks),
      },
      inlineField: { payload: cleanPayload },
      chunkedParentOverride: {},
      serializedChunkBody: JSON.stringify(cleanPayload),
    });
    if (ok) attemptsSynced += 1;
  }

  onProgress?.('Syncing mistake notebook notes...');
  for (const meta of mistakeMeta) {
    const docId = toSafeDocId(meta.metaId);
    const path = `users/${uid}/mistakeMeta/${docId}`;
    const optionalFields: Record<string, unknown> = {};
    const normalizedReasonTag = normalizeMistakeReasonTag(meta.reasonTag);
    if (normalizedReasonTag && MISTAKE_REASON_TAGS.includes(normalizedReasonTag)) {
      optionalFields.reasonTag = normalizedReasonTag;
    }
    if (typeof meta.remark === 'string') {
      optionalFields.remark = clampUtf8String(meta.remark, 4000);
    }
    if (
      meta.srs &&
      typeof meta.srs === 'object' &&
      typeof meta.srs.enabled === 'boolean' &&
      Number.isFinite(meta.srs.intervalDays) &&
      Number.isFinite(meta.srs.easeFactor) &&
      Number.isFinite(meta.srs.reps) &&
      Number.isFinite(meta.srs.dueAt) &&
      Number.isFinite(meta.srs.lastReviewedAt)
    ) {
      optionalFields.srs = {
        enabled: meta.srs.enabled,
        intervalDays: Math.max(0, Math.min(3650, meta.srs.intervalDays)),
        easeFactor: Math.max(1.3, Math.min(4, meta.srs.easeFactor)),
        reps: Math.max(0, Math.min(1000, Math.round(meta.srs.reps))),
        dueAt: Math.max(0, meta.srs.dueAt),
        lastReviewedAt: Math.max(0, meta.srs.lastReviewedAt),
      };
    }
    const normalizedStarRating = resolveStarRating(meta);
    const normalizedBookmarked = normalizedStarRating > 0;
    if (typeof meta.syllabusPending === 'boolean') {
      optionalFields.syllabusPending = meta.syllabusPending;
    }
    const safeTestId = clampUtf8String(meta.testId || 'unknown', 128) || 'unknown';
    const safeQuestionId = clampUtf8String(meta.questionId || 'unknown', 128) || 'unknown';
    const safeNote = clampUtf8String(meta.note ?? '', 4000);
    try {
      const ref = doc(db, 'users', uid, 'mistakeMeta', docId);
      if (existingMetaIds.has(docId)) {
        await withWriteTimeout(
          setDoc(
            ref,
            {
              testId: safeTestId,
              questionId: safeQuestionId,
              bookmarked: normalizedBookmarked,
              starRating: normalizedStarRating,
              mastered: Boolean(meta.mastered),
              note: safeNote,
              ...optionalFields,
              ...(!('syllabusPending' in optionalFields) ? { syllabusPending: deleteField() } : {}),
              ...(!('reasonTag' in optionalFields) ? { reasonTag: deleteField() } : {}),
              ...(!('remark' in optionalFields) ? { remark: deleteField() } : {}),
              ...(!('srs' in optionalFields) ? { srs: deleteField() } : {}),
              updatedAtMs: sanitizeNonNegativeNumber(meta.updatedAt),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          ),
          `note ${meta.metaId}`
        );
      } else {
        await withWriteTimeout(
          setDoc(ref, {
            ownerId: uid,
            metaId: docId,
            testId: safeTestId,
            questionId: safeQuestionId,
            bookmarked: normalizedBookmarked,
            starRating: normalizedStarRating,
            mastered: Boolean(meta.mastered),
            note: safeNote,
            ...optionalFields,
            updatedAtMs: sanitizeNonNegativeNumber(meta.updatedAt),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
          `note ${meta.metaId}`
        );
      }
      consecutivePermissionDenied = 0;
      mistakeMetaSynced += 1;
    } catch (error) {
      handleDocWriteError(error, path, `Note "${meta.metaId}"`, !existingMetaIds.has(docId));
    }
  }

  onProgress?.('Syncing imported analyses...');
  for (const analysis of analyses) {
    const docId = toSafeDocId(analysis.analysisId);
    const cleanPayload = stripUndefinedDeep(analysis);
    const safeTitle = clampUtf8String((analysis.title || 'Untitled Analysis').trim() || 'Untitled Analysis', 240).trim() || 'Untitled Analysis';
    const safeAttemptId = clampUtf8String(analysis.attemptId || 'unknown', 160) || 'unknown';
    const ok = await writeChunkableUserRecord({
      col: 'analyses',
      bucket: 'analyses',
      docId,
      idField: 'recordId',
      label: `Analysis: ${safeTitle}`,
      exists: existingAnalysisIds.has(docId),
      cachedStates: analysisInfo.states,
      metadata: {
        attemptId: safeAttemptId,
        title: safeTitle,
        importedAt: sanitizeNonNegativeNumber(analysis.importedAt),
      },
      inlineField: { payload: cleanPayload },
      chunkedParentOverride: {},
      serializedChunkBody: JSON.stringify(cleanPayload),
    });
    if (ok) analysesSynced += 1;
  }

  onProgress?.('Syncing offline coaching analyses...');
  for (const off of offlineAnalyses) {
    const docId = toSafeDocId(off.id);
    const cleanPayload = stripUndefinedDeep(off);
    const safeTitle = clampUtf8String((off.title || 'Untitled Offline Test').trim() || 'Untitled Offline Test', 240).trim() || 'Untitled Offline Test';
    const ok = await writeChunkableUserRecord({
      col: 'offlineAnalyses',
      bucket: 'offlineAnalyses',
      docId,
      idField: 'recordId',
      label: `Offline test: ${safeTitle}`,
      exists: existingOfflineIds.has(docId),
      cachedStates: offlineInfo.states,
      metadata: {
        title: safeTitle,
        testDate: sanitizeNonNegativeNumber(off.testDate),
        totalScore: sanitizeFiniteNumber(off.totalScore),
        maxMarks: sanitizeNonNegativeNumber(off.maxMarks),
      },
      inlineField: { payload: cleanPayload },
      chunkedParentOverride: {},
      serializedChunkBody: JSON.stringify(cleanPayload),
    });
    if (ok) offlineAnalysesSynced += 1;
  }

  if (!skipCustomFolders) {
    onProgress?.('Syncing custom folders...');
    for (const folder of customFolders) {
      const docId = toSafeDocId(folder.folderId);
      const cleanName = clampUtf8String(folder.name.trim(), 80).trim();
      if (!cleanName) {
        if (!existingFolderIds.has(docId)) skippedNewCounts.customFolders += 1;
        continue;
      }
      const rawItems = Array.isArray(folder.items) ? folder.items : [];
      const sanitizedItems: CustomFolderItem[] = [];
      const seenMetaIds = new Set<string>();
      for (const entry of rawItems) {
        const cleanItem = sanitizeCustomFolderItem(entry);
        if (cleanItem && !seenMetaIds.has(cleanItem.metaId)) {
          seenMetaIds.add(cleanItem.metaId);
          sanitizedItems.push(cleanItem);
          if (sanitizedItems.length >= MAX_CUSTOM_FOLDER_ITEMS) break;
        }
      }
      if (sanitizedItems.length < rawItems.length) {
        console.warn(
          `Sanitized custom folder "${cleanName}": dropped ${rawItems.length - sanitizedItems.length} invalid/duplicate legacy item(s).`
        );
      }
      const cleanItems = stripUndefinedDeep(sanitizedItems);
      const ok = await writeChunkableUserRecord({
        col: 'customFolders',
        bucket: 'customFolders',
        docId,
        idField: 'folderId',
        label: `Folder: ${cleanName}`,
        exists: existingFolderIds.has(docId),
        cachedStates: folderInfo.states,
        metadata: {
          name: cleanName,
          color: normalizeFolderColor(folder.color),
          createdAtMs: sanitizeNonNegativeNumber(folder.createdAt),
          updatedAtMs: sanitizeNonNegativeNumber(folder.updatedAt),
        },
        inlineField: { items: cleanItems },
        chunkedParentOverride: { items: [] },
        serializedChunkBody: JSON.stringify(cleanItems),
      });
      if (ok) customFoldersSynced += 1;
    }
  }

  onProgress?.('Updating cloud profile...');
  const profilePath = `users/${uid}`;
  try {
    const profileRef = doc(db, 'users', uid);
    const profileSnap = await withReadTimeout(getDoc(profileRef), profilePath);
    const resolvedDisplayName = clampUtf8String(
      (profile?.displayName ?? user.displayName ?? '').trim(),
      120
    ).trim();
    const resolvedEmail = clampUtf8String((user.email ?? '').trim(), 200).trim();
    const profileBase: Record<string, unknown> = {
      ...(resolvedDisplayName ? { displayName: resolvedDisplayName } : {}),
      ...(profile?.username ? { username: toSafeUsername(profile.username) } : {}),
      ...(resolvedEmail ? { email: resolvedEmail } : {}),
      ...(profile?.storageMode ? { storageMode: profile.storageMode } : {}),
      paperCount: Math.max(0, (profileCounts?.paperCount ?? papersSynced) - skippedNewCounts.papers),
      attemptCount: Math.max(
        0,
        (profileCounts?.attemptCount ?? attemptsSynced) - skippedNewCounts.attempts
      ),
      mistakeMetaCount: profileCounts?.mistakeMetaCount ?? mistakeMetaSynced,
      analysisCount: Math.max(
        0,
        (profileCounts?.analysisCount ?? analysesSynced) - skippedNewCounts.analyses
      ),
      offlineAnalysisCount: Math.max(
        0,
        (profileCounts?.offlineAnalysisCount ?? offlineAnalysesSynced) -
          skippedNewCounts.offlineAnalyses
      ),
      ...(!skipCustomFolders
        ? {
            customFolderCount: Math.max(
              0,
              (profileCounts?.customFolderCount ?? customFoldersSynced) -
                skippedNewCounts.customFolders
            ),
          }
        : {}),
      updatedAt: serverTimestamp(),
    };
    const compactedPrefs = profile?.preferences
      ? compactPreferencesForCloud(profile.preferences, profile.deletedRecords)
      : undefined;
    if (profileSnap.exists()) {
      const atomicPatch: Record<string, unknown> = {
        ...profileBase,
        ...buildAtomicPrefsDotPatch(profile?.preferences, profile?.deletedRecords),
      };
      await withWriteTimeout(updateDoc(profileRef, atomicPatch), 'cloud profile');
    } else {
      await withWriteTimeout(
        setDoc(profileRef, {
          ownerId: uid,
          ...profileBase,
          ...(compactedPrefs ? { preferences: compactedPrefs } : {}),
          createdAt: serverTimestamp(),
        }),
        'cloud profile'
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }

  return {
    papersSynced,
    attemptsSynced,
    mistakeMetaSynced,
    analysesSynced,
    offlineAnalysesSynced,
    customFoldersSynced,
    skippedOversized,
    skippedInvalid,
    ...(chunksUnavailable ? { chunksUnavailable: true } : {}),
  };
}

export async function pullCloudBackupRecords(
  userId: string,
  onProgress?: (label: string) => void
): Promise<CloudPullResult> {
  const papersPath = `users/${userId}/papers`;
  const attemptsPath = `users/${userId}/attempts`;
  const metaPath = `users/${userId}/mistakeMeta`;
  const analysesPath = `users/${userId}/analyses`;
  const offlinePath = `users/${userId}/offlineAnalyses`;
  const foldersPath = `users/${userId}/customFolders`;

  try {
    onProgress?.('Fetching cloud backup...');
    let foldersUnavailable = false;
    const [papersDocs, attemptsDocs, metaDocs, analysesDocs, offlineDocs, folderDocs] =
      await Promise.all([
        fetchAllOwnedDocs(papersPath, userId, SYNC_PAGE_SIZE),
        fetchAllOwnedDocs(attemptsPath, userId, SYNC_PAGE_SIZE),
        fetchAllOwnedDocs(metaPath, userId, MISTAKE_META_PAGE_SIZE),
        fetchAllOwnedDocs(analysesPath, userId, SYNC_PAGE_SIZE),
        fetchAllOwnedDocs(offlinePath, userId, SYNC_PAGE_SIZE),
        fetchAllOwnedDocs(foldersPath, userId, SYNC_PAGE_SIZE).catch((err) => {
          if (isPermissionDeniedOrNotFound(err)) {
            console.warn(
              'Custom folders cloud sync skipped (latest Firestore rules may not be deployed yet):',
              err
            );
            foldersUnavailable = true;
            return [] as QueryDocumentSnapshot<DocumentData>[];
          }
          throw err;
        }),
      ]);

    const existingDocIds: CloudCollectionDocIds = {
      papers: new Set(papersDocs.map((d) => d.id)),
      attempts: new Set(attemptsDocs.map((d) => d.id)),
      mistakeMeta: new Set(metaDocs.map((d) => d.id)),
      analyses: new Set(analysesDocs.map((d) => d.id)),
      offlineAnalyses: new Set(offlineDocs.map((d) => d.id)),
      ...(foldersUnavailable ? {} : { customFolders: new Set(folderDocs.map((d) => d.id)) }),
    };

    chunkStateCache.set(existingDocIds, {
      papers: buildChunkStateMap(papersDocs),
      attempts: buildChunkStateMap(attemptsDocs),
      analyses: buildChunkStateMap(analysesDocs),
      offlineAnalyses: buildChunkStateMap(offlineDocs),
      ...(foldersUnavailable ? {} : { customFolders: buildChunkStateMap(folderDocs) }),
    });

    let chunksUnavailable = false;
    let chunksPermissionDenied = false;

    const fetchChunkedPayload = async <T>(
      col: UserChunkableCollection,
      docId: string,
      expectedCount: number
    ): Promise<T | null> => {
      if (chunksPermissionDenied) {
        chunksUnavailable = true;
        return null;
      }
      if (expectedCount <= 0) {
        console.warn(`Skipping chunked record users/${userId}/${col}/${docId} with invalid chunkCount.`);
        return null;
      }
      try {
        const chunkCol = collection(db, 'users', userId, col, docId, 'chunks');
        // Filter by ownerId without orderBy to avoid requiring a composite index; sort client-side.
        const snap = await withReadTimeout(
          getDocs(query(chunkCol, where('ownerId', '==', userId))),
          `users/${userId}/${col}/${docId}/chunks`
        );
        const records: ChunkRecord[] = [];
        for (const chunkDoc of snap.docs) {
          const chunkData = chunkDoc.data();
          if (isValidUserChunkDoc(chunkData, chunkDoc.id)) {
            records.push({ index: chunkData.index, data: chunkData.data });
          }
        }
        return parseChunkedRecord<T>(records, expectedCount);
      } catch (err) {
        if (isPermissionDeniedOrNotFound(err)) {
          console.warn(
            `Chunked record users/${userId}/${col}/${docId} skipped (latest Firestore rules may not be deployed yet):`,
            err
          );
          chunksUnavailable = true;
          if (getFirestoreErrorCode(err) === 'permission-denied') {
            chunksPermissionDenied = true;
          }
          return null;
        }
        console.warn(`Could not reconstruct chunked record users/${userId}/${col}/${docId}:`, err);
        return null;
      }
    };

    const resolveDocsPayload = async <T>(
      col: UserChunkableCollection,
      docs: QueryDocumentSnapshot<DocumentData>[],
      validator: (val: unknown) => val is T
    ): Promise<T[]> => {
      const results: T[] = [];
      for (const d of docs) {
        const data = d.data();
        if (data.isChunked === true) {
          const expectedCount = extractValidChunkCount(data);
          const reconstructed = await fetchChunkedPayload<unknown>(col, d.id, expectedCount);
          if (reconstructed !== null && validator(reconstructed)) {
            results.push(reconstructed);
          }
        } else if (validator(data.payload)) {
          results.push(data.payload);
        }
      }
      return results;
    };

    const papers = await resolveDocsPayload<TestPaper>(
      'papers',
      papersDocs,
      (p): p is TestPaper =>
        Boolean(p && typeof p === 'object' && typeof (p as TestPaper).testId === 'string')
    );

    const attempts = await resolveDocsPayload<ExamAttempt>(
      'attempts',
      attemptsDocs,
      (a): a is ExamAttempt =>
        Boolean(a && typeof a === 'object' && typeof (a as ExamAttempt).attemptId === 'string')
    );

    const mistakeMeta: MistakeMeta[] = metaDocs.map((d) => {
      const data = d.data();
      const srsRaw =
        data.srs && typeof data.srs === 'object' ? (data.srs as Record<string, unknown>) : null;
      const validSrs =
        srsRaw &&
        typeof srsRaw.enabled === 'boolean' &&
        typeof srsRaw.intervalDays === 'number' &&
        typeof srsRaw.easeFactor === 'number' &&
        typeof srsRaw.reps === 'number' &&
        typeof srsRaw.dueAt === 'number' &&
        typeof srsRaw.lastReviewedAt === 'number'
          ? {
              enabled: srsRaw.enabled,
              intervalDays: srsRaw.intervalDays,
              easeFactor: srsRaw.easeFactor,
              reps: srsRaw.reps,
              dueAt: srsRaw.dueAt,
              lastReviewedAt: srsRaw.lastReviewedAt,
            }
          : undefined;
      const resolvedStar = resolveStarRating({
        starRating: data.starRating,
        bookmarked: Boolean(data.bookmarked),
      });
      return {
        metaId: String(data.metaId ?? d.id),
        testId: String(data.testId ?? ''),
        questionId: String(data.questionId ?? ''),
        bookmarked: resolvedStar > 0,
        starRating: resolvedStar,
        ...(typeof data.syllabusPending === 'boolean'
          ? { syllabusPending: data.syllabusPending }
          : {}),
        mastered: Boolean(data.mastered),
        note: typeof data.note === 'string' ? data.note : '',
        ...(typeof data.reasonTag === 'string'
          ? (() => {
              const normalized = normalizeMistakeReasonTag(data.reasonTag);
              return normalized && (MISTAKE_REASON_TAGS as readonly string[]).includes(normalized)
                ? { reasonTag: normalized }
                : {};
            })()
          : {}),
        ...(typeof data.remark === 'string' ? { remark: data.remark } : {}),
        ...(validSrs ? { srs: validSrs } : {}),
        updatedAt: typeof data.updatedAtMs === 'number' ? data.updatedAtMs : 0,
      };
    });

    const analyses = await resolveDocsPayload<ImportedAnalysis>(
      'analyses',
      analysesDocs,
      (an): an is ImportedAnalysis =>
        Boolean(
          an && typeof an === 'object' && typeof (an as ImportedAnalysis).analysisId === 'string'
        )
    );

    const offlineAnalyses = await resolveDocsPayload<OfflineTestAnalysis>(
      'offlineAnalyses',
      offlineDocs,
      (o): o is OfflineTestAnalysis =>
        Boolean(o && typeof o === 'object' && typeof (o as OfflineTestAnalysis).id === 'string')
    );

    const customFolders: CustomFolder[] = [];
    for (const d of folderDocs) {
      const data = d.data();
      let items: unknown = data.items;
      if (data.isChunked === true) {
        const expectedCount = extractValidChunkCount(data);
        const reconstructedItems = await fetchChunkedPayload<unknown>(
          'customFolders',
          d.id,
          expectedCount
        );
        if (!Array.isArray(reconstructedItems)) {
          continue;
        }
        items = reconstructedItems;
      }
      const sanitized = sanitizeCustomFolder({
        folderId: String(data.folderId ?? d.id),
        name: data.name,
        color: data.color,
        items,
        createdAt: typeof data.createdAtMs === 'number' ? data.createdAtMs : 0,
        updatedAt: typeof data.updatedAtMs === 'number' ? data.updatedAtMs : 0,
      });
      if (sanitized) customFolders.push(sanitized);
    }

    return {
      papers,
      attempts,
      mistakeMeta,
      analyses,
      offlineAnalyses,
      customFolders,
      ...(foldersUnavailable ? { foldersUnavailable: true } : {}),
      ...(chunksUnavailable ? { chunksUnavailable: true } : {}),
      existingDocIds,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${userId}`);
  }
}

export async function deleteCloudPaper(userId: string, testId: string): Promise<void> {
  const docId = toSafeDocId(testId);
  await deleteSubcollectionChunks(userId, 'papers', docId);
  await withWriteTimeout(deleteDoc(doc(db, 'users', userId, 'papers', docId)), `paper ${docId}`);
}

export async function deleteCloudAttempt(userId: string, attemptId: string): Promise<void> {
  const docId = toSafeDocId(attemptId);
  await deleteSubcollectionChunks(userId, 'attempts', docId);
  await withWriteTimeout(deleteDoc(doc(db, 'users', userId, 'attempts', docId)), `attempt ${docId}`);
}

export async function deleteCloudAnalysis(userId: string, analysisId: string): Promise<void> {
  const docId = toSafeDocId(analysisId);
  await deleteSubcollectionChunks(userId, 'analyses', docId);
  await withWriteTimeout(deleteDoc(doc(db, 'users', userId, 'analyses', docId)), `analysis ${docId}`);
}

export async function deleteCloudOfflineAnalysis(userId: string, id: string): Promise<void> {
  const docId = toSafeDocId(id);
  await deleteSubcollectionChunks(userId, 'offlineAnalyses', docId);
  await withWriteTimeout(
    deleteDoc(doc(db, 'users', userId, 'offlineAnalyses', docId)),
    `offline analysis ${docId}`
  );
}

export async function deleteCloudCustomFolder(userId: string, folderId: string): Promise<void> {
  const docId = toSafeDocId(folderId);
  await deleteSubcollectionChunks(userId, 'customFolders', docId);
  await withWriteTimeout(
    deleteDoc(doc(db, 'users', userId, 'customFolders', docId)),
    `custom folder ${docId}`
  );
}

// ─── Live Public PYQs Catalog (Firestore) ────────────────────────────────────

export async function fetchPublicPyqs(): Promise<PyqCatalogEntry[]> {
  const path = 'public_pyqs';
  try {
    const q = query(
      collection(db, path),
      orderBy('year', 'desc'),
      limit(100)
    );
    const snap = await withReadTimeout(getDocs(q), path);
    const items: PyqCatalogEntry[] = [];
    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      const rawPaper = data.paperJson;
      if (!rawPaper || typeof rawPaper !== 'object') continue;
      try {
        const normalized = validateAndNormalizePaper(rawPaper);
        const publishedMs = timestampToMs(data.publishedAt) ?? Date.now();
        items.push({
          id: String(data.pyqId ?? docSnap.id),
          year: typeof data.year === 'number' ? data.year : new Date(publishedMs).getFullYear(),
          shiftLabel: typeof data.shiftLabel === 'string' ? data.shiftLabel : 'Official Shift',
          title: typeof data.title === 'string' ? data.title : normalized.title,
          badge: typeof data.badge === 'string' ? data.badge : 'OFFICIAL',
          questionCount:
            typeof data.questionCount === 'number' ? data.questionCount : normalized.questions.length,
          durationMinutes:
            typeof data.durationMinutes === 'number'
              ? data.durationMinutes
              : normalized.durationMinutes ?? 0,
          markingLabel:
            typeof data.markingLabel === 'string'
              ? data.markingLabel
              : formatMarkingLabelFromPaper(normalized),
          paper: {
            ...normalized,
            importedAt: publishedMs,
          },
        });
      } catch {
        // Skip malformed catalog entry gracefully
      }
    }
    return items.sort((a, b) => b.year - a.year || a.title.localeCompare(b.title));
  } catch (error) {
    console.warn('Could not load live public_pyqs:', error);
    throw error;
  }
}

export async function publishPublicPyq(params: {
  user: User;
  year: number;
  shiftLabel: string;
  title: string;
  badge: string;
  paper: TestPaper;
}): Promise<PyqCatalogEntry> {
  const { user, year, shiftLabel, title, badge, paper } = params;
  const slugBase = `${year}-${shiftLabel}-${title}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const pyqId = toSafeDocId(`pyq-${slugBase || 'paper'}-${Date.now().toString(36)}`);
  const cleanPaper = stripUndefinedDeep({
    ...paper,
    testId: paper.testId || pyqId,
    title: clampUtf8String(title.trim(), 200).trim(),
    examType: `PYQ ${year}`,
  });

  if (estimateByteSize(cleanPaper) > MAX_DOC_BYTES) {
    throw new Error(
      'This paper JSON exceeds the 900 KB single-document limit for the legacy Public PYQs catalog. Publish it via the Public Papers (chunked) tab instead, which supports large papers automatically.'
    );
  }

  const questionCount = Math.max(1, cleanPaper.questions.length);
  const durationMinutes = Math.max(0, Math.min(600, Math.round(cleanPaper.durationMinutes ?? 0)));
  const markingLabel = clampUtf8String(formatMarkingLabelFromPaper(cleanPaper), 32);
  const cleanShift = clampUtf8String(shiftLabel.trim(), 80).trim();
  const cleanTitle = clampUtf8String(title.trim(), 200).trim();
  const cleanBadge = clampUtf8String((badge.trim() || 'OFFICIAL').toUpperCase(), 32).trim();

  const path = `public_pyqs/${pyqId}`;
  try {
    await withWriteTimeout(
      setDoc(doc(db, 'public_pyqs', pyqId), {
        pyqId,
        year: Math.max(2000, Math.min(2035, Math.round(year))),
        shiftLabel: cleanShift,
        title: cleanTitle,
        badge: cleanBadge,
        questionCount,
        durationMinutes,
        markingLabel,
        paperJson: cleanPaper,
        publishedBy: user.uid,
        publishedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      `PYQ "${cleanTitle}"`
    );

    return {
      id: pyqId,
      year: Math.round(year),
      shiftLabel: cleanShift,
      title: cleanTitle,
      badge: cleanBadge,
      questionCount,
      durationMinutes,
      markingLabel,
      paper: cleanPaper,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deletePublicPyq(pyqId: string): Promise<void> {
  const path = `public_pyqs/${pyqId}`;
  try {
    await deleteDoc(doc(db, 'public_pyqs', pyqId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ─── Live Developer Notifications (Firestore) ────────────────────────────────

export async function fetchDeveloperNotifications(): Promise<DeveloperNotification[]> {
  const path = 'developer_notifications';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(50));
    const snap = await withReadTimeout(getDocs(q), path);
    return snap.docs.map((docSnap) => {
      const data = docSnap.data();
      const createdMs = timestampToMs(data.createdAt) ?? Date.now();
      const badge: DeveloperNotification['badge'] =
        data.badge === 'NEW PYQ' || data.badge === 'FEATURE' || data.badge === 'UPDATE'
          ? data.badge
          : 'UPDATE';
      return {
        id: String(data.notifId ?? docSnap.id),
        badge,
        title: typeof data.title === 'string' ? data.title : 'Update',
        body: typeof data.body === 'string' ? data.body : '',
        createdAt: new Date(createdMs).toISOString(),
        relativeTime: formatRelativeTime(createdMs),
      };
    });
  } catch (error) {
    console.warn('Could not load live developer_notifications:', error);
    throw error;
  }
}

export async function publishDeveloperNotification(params: {
  user: User;
  badge: DeveloperNotification['badge'];
  title: string;
  body: string;
}): Promise<DeveloperNotification> {
  const { user, badge, title, body } = params;
  const notifId = toSafeDocId(`notif-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
  const cleanTitle = clampUtf8String(title.trim(), 160).trim();
  const cleanBody = clampUtf8String(body.trim(), 2000).trim();
  const path = `developer_notifications/${notifId}`;
  try {
    await withWriteTimeout(
      setDoc(doc(db, 'developer_notifications', notifId), {
        notifId,
        badge,
        title: cleanTitle,
        body: cleanBody,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      `notification "${cleanTitle}"`
    );
    const now = Date.now();
    return {
      id: notifId,
      badge,
      title: cleanTitle,
      body: cleanBody,
      createdAt: new Date(now).toISOString(),
      relativeTime: 'Just now',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteDeveloperNotification(notifId: string): Promise<void> {
  const path = `developer_notifications/${notifId}`;
  try {
    await deleteDoc(doc(db, 'developer_notifications', notifId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ─── User QP & Feature Requests (Firestore, owner + admin private) ───────────

export async function fetchUserRequests(params: {
  user: User;
  isAdmin: boolean;
}): Promise<UserRequestItem[]> {
  const { user, isAdmin } = params;
  const path = 'user_requests';
  try {
    const q = isAdmin
      ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(100))
      : query(collection(db, path), where('requesterUid', '==', user.uid), limit(50));
    const snap = await withReadTimeout(getDocs(q), path);
    const items: UserRequestItem[] = snap.docs.map((docSnap) => {
      const data = docSnap.data();
      const createdAtMs = timestampToMs(data.createdAt) ?? Date.now();
      const updatedAtMs = timestampToMs(data.updatedAt) ?? createdAtMs;
      const kind: UserRequestKind = data.kind === 'qp' ? 'qp' : 'feature';
      const status: UserRequestStatus =
        data.status === 'planned' || data.status === 'done' || data.status === 'declined'
          ? data.status
          : 'open';
      return {
        id: String(data.requestId ?? docSnap.id),
        kind,
        title: typeof data.title === 'string' ? data.title : 'Untitled request',
        details: typeof data.details === 'string' ? data.details : '',
        ...(typeof data.examMeta === 'string' && data.examMeta.trim()
          ? { examMeta: data.examMeta.trim() }
          : {}),
        status,
        requesterUid: typeof data.requesterUid === 'string' ? data.requesterUid : '',
        requesterName:
          typeof data.requesterName === 'string' && data.requesterName.trim()
            ? data.requesterName.trim()
            : 'Student',
        ...(typeof data.requesterEmail === 'string' && data.requesterEmail.trim()
          ? { requesterEmail: data.requesterEmail.trim() }
          : {}),
        ...(typeof data.adminNote === 'string' && data.adminNote.trim()
          ? { adminNote: data.adminNote.trim() }
          : {}),
        createdAtMs,
        updatedAtMs,
        relativeTime: formatRelativeTime(createdAtMs),
      };
    });
    return items.sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    console.warn('Could not load user_requests:', error);
    throw error;
  }
}

export async function submitUserRequest(params: {
  user: User;
  kind: UserRequestKind;
  title: string;
  details: string;
  examMeta?: string;
  displayName?: string;
}): Promise<UserRequestItem> {
  const { user, kind, title, details, examMeta, displayName } = params;
  const requestId = toSafeDocId(
    `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  );
  const cleanTitle = clampUtf8String(title.trim(), 160).trim();
  const cleanDetails = clampUtf8String(details.trim(), 2000).trim();
  const cleanMeta = clampUtf8String(examMeta?.trim() ?? '', 120).trim();
  const cleanName =
    clampUtf8String(displayName?.trim() || user.displayName?.trim() || 'Student', 120).trim() ||
    'Student';
  const cleanEmail = clampUtf8String((user.email ?? '').trim(), 200).trim();

  if (!cleanTitle || !cleanDetails) {
    throw new Error('Please enter both a title and details for your request.');
  }

  const payload: Record<string, unknown> = {
    requestId,
    kind,
    title: cleanTitle,
    details: cleanDetails,
    ...(cleanMeta ? { examMeta: cleanMeta } : {}),
    status: 'open',
    requesterUid: user.uid,
    requesterName: cleanName,
    ...(cleanEmail ? { requesterEmail: cleanEmail } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const path = `user_requests/${requestId}`;
  try {
    await withWriteTimeout(setDoc(doc(db, 'user_requests', requestId), payload), `request "${cleanTitle}"`);
    const now = Date.now();
    return {
      id: requestId,
      kind,
      title: cleanTitle,
      details: cleanDetails,
      ...(cleanMeta ? { examMeta: cleanMeta } : {}),
      status: 'open',
      requesterUid: user.uid,
      requesterName: cleanName,
      ...(cleanEmail ? { requesterEmail: cleanEmail } : {}),
      createdAtMs: now,
      updatedAtMs: now,
      relativeTime: 'Just now',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUserRequestStatus(params: {
  requestId: string;
  status: UserRequestStatus;
  adminNote?: string;
}): Promise<void> {
  const { requestId, status, adminNote } = params;
  const path = `user_requests/${requestId}`;
  const cleanNote = clampUtf8String(adminNote?.trim() ?? '', 500).trim();
  try {
    const ref = doc(db, 'user_requests', requestId);
    await withWriteTimeout(
      setDoc(
        ref,
        {
          status,
          ...(cleanNote ? { adminNote: cleanNote } : { adminNote: '' }),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ),
      `request ${requestId}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserRequest(requestId: string): Promise<void> {
  const path = `user_requests/${requestId}`;
  try {
    await deleteDoc(doc(db, 'user_requests', requestId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ─── Public Developer Papers (PYQs & Public Mocks, auto-chunked >700 KB) ─────
// Chunking constants and UTF-8-safe splitters are imported & re-exported from ./cloudSyncChunks.

export async function fetchPublicPapers(options?: {
  includeHidden?: boolean;
}): Promise<PublicPaperEntry[]> {
  const path = 'public_papers';
  const includeHidden = Boolean(options?.includeHidden);
  try {
    // Non-admin queries explicitly filter isHidden == false so Firestore security rules
    // allow the list query; sorting happens client-side to avoid requiring a composite index.
    const q = includeHidden
      ? query(collection(db, path), orderBy('publishedAt', 'desc'), limit(150))
      : query(collection(db, path), where('isHidden', '==', false), limit(150));
    const snap = await withReadTimeout(getDocs(q), path);
    const entries: PublicPaperEntry[] = [];
    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      const isHidden = Boolean(data.isHidden);
      if (isHidden && !includeHidden) continue;

      const publishedAtMs = timestampToMs(data.publishedAt) ?? Date.now();
      const category: PublicPaperCategory = data.category === 'pyq' ? 'pyq' : 'public_mock';
      const isChunked = Boolean(data.isChunked);
      const chunkCount = typeof data.chunkCount === 'number' ? Math.max(0, data.chunkCount) : 0;

      let inlinePaper: TestPaper | undefined;
      if (!isChunked && data.paperJson && typeof data.paperJson === 'object') {
        try {
          inlinePaper = {
            ...validateAndNormalizePaper(data.paperJson),
            importedAt: publishedAtMs,
          };
        } catch {
          // Leave undefined; re-check on launch
        }
      }

      entries.push({
        id: String(data.paperId ?? docSnap.id),
        category,
        year: typeof data.year === 'number' ? data.year : new Date(publishedAtMs).getFullYear(),
        shiftLabel: typeof data.shiftLabel === 'string' ? data.shiftLabel : '',
        title: typeof data.title === 'string' ? data.title : inlinePaper?.title ?? 'Untitled Paper',
        badge:
          typeof data.badge === 'string' && data.badge.trim()
            ? data.badge.trim()
            : category === 'pyq'
              ? 'OFFICIAL'
              : 'PUBLIC MOCK',
        questionCount:
          typeof data.questionCount === 'number'
            ? data.questionCount
            : inlinePaper?.questions.length ?? 0,
        durationMinutes:
          typeof data.durationMinutes === 'number'
            ? data.durationMinutes
            : inlinePaper?.durationMinutes ?? 0,
        markingLabel:
          typeof data.markingLabel === 'string'
            ? data.markingLabel
            : inlinePaper
              ? formatMarkingLabelFromPaper(inlinePaper)
              : '+4/-1',
        maxMarks:
          typeof data.maxMarks === 'number' ? data.maxMarks : inlinePaper?.totalMarks ?? 0,
        subjects: Array.isArray(data.subjects)
          ? data.subjects.filter((s): s is string => typeof s === 'string')
          : [],
        isHidden,
        isChunked,
        chunkCount,
        sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : 0,
        publishedAtMs,
        ...(inlinePaper ? { paper: inlinePaper } : {}),
      });
    }
    return entries.sort((a, b) => b.publishedAtMs - a.publishedAtMs);
  } catch (error) {
    console.warn('Could not load live public_papers:', error);
    throw error;
  }
}

export async function loadFullPublicPaper(entry: PublicPaperEntry): Promise<TestPaper> {
  if (entry.paper) return entry.paper;
  if (!entry.isChunked) {
    const snap = await withReadTimeout(
      getDoc(doc(db, 'public_papers', entry.id)),
      `public_papers/${entry.id}`
    );
    if (!snap.exists()) {
      throw new Error('This published paper is no longer available.');
    }
    const raw = snap.data().paperJson;
    if (!raw || typeof raw !== 'object') {
      throw new Error('Published paper payload is missing.');
    }
    return {
      ...validateAndNormalizePaper(raw),
      importedAt: entry.publishedAtMs,
    };
  }

  const chunkCol = collection(db, 'public_papers', entry.id, 'chunks');
  const q = query(chunkCol, orderBy('index', 'asc'));
  const snap = await withReadTimeout(getDocs(q), `public_papers/${entry.id}/chunks`);
  if (snap.empty) {
    throw new Error('Paper chunks could not be found in Firestore.');
  }
  if (entry.chunkCount > 0 && snap.size !== entry.chunkCount) {
    throw new Error(
      `Published paper is incomplete (${snap.size}/${entry.chunkCount} parts available).`
    );
  }
  const assembled = snap.docs
    .map((d) => ({
      index: typeof d.data().index === 'number' ? d.data().index : 0,
      data: typeof d.data().data === 'string' ? d.data().data : '',
    }))
    .sort((a, b) => a.index - b.index)
    .map((c) => c.data)
    .join('');
  const parsed = JSON.parse(assembled);
  return {
    ...validateAndNormalizePaper(parsed),
    importedAt: entry.publishedAtMs,
  };
}

function enrichFirestoreErrorMessage(error: unknown): Error {
  const code =
    error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : undefined;
  const baseMessage = error instanceof Error ? error.message : String(error);
  const formatted =
    code && !baseMessage.toLowerCase().includes(code.toLowerCase())
      ? `[${code}] ${baseMessage}`
      : baseMessage;
  const wrapped = new Error(formatted) as Error & { code?: string };
  if (code) wrapped.code = code;
  return wrapped;
}

export async function publishPublicPaper(params: {
  user: User;
  category: PublicPaperCategory;
  year: number;
  shiftLabel: string;
  title: string;
  badge: string;
  paper: TestPaper;
  onProgress?: (label: string) => void;
}): Promise<PublicPaperEntry> {
  const { user, category, year, shiftLabel, title, badge, paper, onProgress } = params;
  const slugBase = `${category}-${year}-${title}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const paperId = toSafeDocId(`pub-${slugBase || 'paper'}-${Date.now().toString(36)}`);
  const cleanTitle = clampUtf8String(title.trim(), 200).trim();
  const cleanShift = clampUtf8String(shiftLabel.trim(), 80).trim();
  const cleanBadge = clampUtf8String(
    (badge.trim() || (category === 'pyq' ? 'OFFICIAL' : 'PUBLIC MOCK')).toUpperCase(),
    32
  ).trim();
  const cleanPaper = stripUndefinedDeep({
    ...paper,
    testId: paper.testId || paperId,
    title: cleanTitle,
    examType: category === 'pyq' ? `PYQ ${year}` : paper.examType || 'Public Mock',
  });

  const serialized = JSON.stringify(cleanPaper);
  const sizeBytes = utf8ByteLength(serialized);
  const shouldChunk = sizeBytes > PUBLIC_PAPER_INLINE_LIMIT_BYTES;
  const chunks = shouldChunk ? splitJsonIntoUtf8Chunks(serialized, PUBLIC_PAPER_CHUNK_MAX_BYTES) : [];
  const subjects = Array.from(
    new Set(cleanPaper.questions.map((q) => (q.subject || '').trim()).filter(Boolean))
  ).slice(0, 12);
  const questionCount = Math.max(1, cleanPaper.questions.length);
  const durationMinutes = Math.max(0, Math.min(600, Math.round(cleanPaper.durationMinutes ?? 0)));
  const markingLabel = clampUtf8String(formatMarkingLabelFromPaper(cleanPaper), 32);

  const uploadedChunkIndices: number[] = [];
  const rollbackChunks = async () => {
    for (const idx of uploadedChunkIndices) {
      try {
        await deleteDoc(doc(db, 'public_papers', paperId, 'chunks', String(idx)));
      } catch {
        // Best-effort cleanup
      }
    }
  };

  if (shouldChunk) {
    for (let i = 0; i < chunks.length; i += 1) {
      onProgress?.(`Uploading part ${i + 1}/${chunks.length}...`);
      const chunkPath = `public_papers/${paperId}/chunks/${i}`;
      try {
        await withWriteTimeout(
          setDoc(doc(db, 'public_papers', paperId, 'chunks', String(i)), {
            index: i,
            data: chunks[i],
            uploadedBy: user.uid,
            createdAt: serverTimestamp(),
          }),
          `part ${i + 1}/${chunks.length}`
        );
        uploadedChunkIndices.push(i);
      } catch (error) {
        await rollbackChunks();
        handleFirestoreError(enrichFirestoreErrorMessage(error), OperationType.CREATE, chunkPath);
      }
    }
  }

  const computedMaxMarks =
    (typeof cleanPaper.maxMarks === 'number' && cleanPaper.maxMarks > 0 ? cleanPaper.maxMarks : undefined) ??
    (typeof cleanPaper.totalMarks === 'number' && cleanPaper.totalMarks > 0 ? cleanPaper.totalMarks : undefined) ??
    computePaperMaxMarks(cleanPaper.questions, cleanPaper.sections, cleanPaper.markingScheme);

  onProgress?.('Saving paper...');
  const metaPath = `public_papers/${paperId}`;
  try {
    await withWriteTimeout(
      setDoc(doc(db, 'public_papers', paperId), {
        paperId,
        category,
        year: Math.max(2000, Math.min(2035, Math.round(year))),
        shiftLabel: cleanShift,
        title: cleanTitle,
        badge: cleanBadge,
        questionCount,
        durationMinutes,
        markingLabel,
        maxMarks: computedMaxMarks,
        subjects,
        isHidden: false,
        isChunked: shouldChunk,
        chunkCount: chunks.length,
        sizeBytes,
        ...(!shouldChunk ? { paperJson: cleanPaper } : {}),
        publishedBy: user.uid,
        publishedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      `paper "${cleanTitle}"`
    );
  } catch (error) {
    await rollbackChunks();
    handleFirestoreError(enrichFirestoreErrorMessage(error), OperationType.CREATE, metaPath);
  }

  return {
    id: paperId,
    category,
    year: Math.round(year),
    shiftLabel: cleanShift,
    title: cleanTitle,
    badge: cleanBadge,
    questionCount,
    durationMinutes,
    markingLabel,
    maxMarks: computedMaxMarks,
    subjects,
    isHidden: false,
    isChunked: shouldChunk,
    chunkCount: chunks.length,
    sizeBytes,
    publishedAtMs: Date.now(),
    paper: cleanPaper,
  };
}

export async function setPublicPaperHidden(paperId: string, isHidden: boolean): Promise<void> {
  const path = `public_papers/${paperId}`;
  try {
    await withWriteTimeout(
      setDoc(
        doc(db, 'public_papers', paperId),
        { isHidden, updatedAt: serverTimestamp() },
        { merge: true }
      ),
      `public paper ${paperId}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePublicPaper(paperId: string, chunkCount: number): Promise<void> {
  if (chunkCount > 0) {
    for (let i = 0; i < chunkCount; i += 1) {
      try {
        await deleteDoc(doc(db, 'public_papers', paperId, 'chunks', String(i)));
      } catch {
        // Ignore already-deleted chunk
      }
    }
  }
  const path = `public_papers/${paperId}`;
  try {
    await deleteDoc(doc(db, 'public_papers', paperId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
