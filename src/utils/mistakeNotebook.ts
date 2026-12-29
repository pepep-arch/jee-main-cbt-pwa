import type {
  ExamAttempt,
  MistakeMeta,
  MistakeReasonTag,
  MistakeSrsRating,
  MistakeSrsState,
  OfflineAnalysisQuestion,
  OfflineTestAnalysis,
  Question,
  QuestionResultStatus,
  SrsScope,
  StarRating,
  TestPaper,
} from '../types/exam';
import { MISTAKE_REASON_TAGS } from '../types/exam';
import { computePaperMaxMarks, resolveQuestionMarkingScheme } from './testParser';
import { canonicalSubjectNameForMatch } from './scoring';

export type StarRatingFilter = 'all' | '5' | '4plus' | '3plus';

/**
 * Sanitizes an unknown value into a valid integer StarRating (0..5), or undefined if absent/invalid.
 */
export function normalizeStarRating(value: unknown): StarRating | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.min(5, Math.round(value))) as StarRating;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return Math.max(0, Math.min(5, Math.round(parsed))) as StarRating;
    }
  }
  return undefined;
}

/**
 * Derives the effective 0..5 star revision priority rating with full backward compatibility
 * for legacy boolean `bookmarked` records (`bookmarked: true` -> 3★).
 */
export function resolveStarRating(meta?: { starRating?: unknown; bookmarked?: boolean }): StarRating {
  if (!meta) return 0;
  const normalized = normalizeStarRating(meta.starRating);
  if (normalized !== undefined) return normalized;
  return meta.bookmarked ? 3 : 0;
}

/**
 * Tests whether a question's star rating matches the selected Starred filter chip.
 */
export function matchesStarRatingFilter(
  rating: StarRating,
  filter: StarRatingFilter = 'all'
): boolean {
  if (rating <= 0) return false;
  if (filter === '5') return rating === 5;
  if (filter === '4plus') return rating >= 4;
  if (filter === '3plus') return rating >= 3;
  return rating >= 1;
}

export const SYLLABUS_PENDING_PREFIX = '[To Be Reviewed After Finishing Syllabus]';

/**
 * Resolves whether a question belongs in the "Syllabus Pending" bucket.
 * Explicit boolean `syllabusPending` wins; otherwise auto-detects notes starting with SYLLABUS_PENDING_PREFIX.
 */
export function resolveSyllabusPending(meta?: {
  syllabusPending?: boolean;
  note?: string;
  remark?: string;
}): boolean {
  if (!meta) return false;
  if (typeof meta.syllabusPending === 'boolean') return meta.syllabusPending;
  const text = (meta.remark || meta.note || '').trim().toLowerCase();
  return text.startsWith(SYLLABUS_PENDING_PREFIX.toLowerCase());
}

export interface SrsStarProfile {
  maxIntervalDays: number;
  initialEaseFactor: number;
  priorityBoost: number;
}

/**
 * Returns the SM-2 scheduling cap, initial ease factor, and queue priority boost for a 0-5 star rating.
 * When `starRating` is omitted (`undefined`), falls back to the legacy default ease factor (2.2) and 30d cap.
 */
export function getSrsProfileForStarRating(starRating?: StarRating): SrsStarProfile {
  if (starRating === 5) return { maxIntervalDays: 7, initialEaseFactor: 1.8, priorityBoost: 60 };
  if (starRating === 4) return { maxIntervalDays: 14, initialEaseFactor: 2.0, priorityBoost: 40 };
  if (starRating === 3) return { maxIntervalDays: 21, initialEaseFactor: 2.2, priorityBoost: 20 };
  if (starRating === 2) return { maxIntervalDays: 30, initialEaseFactor: 2.4, priorityBoost: 10 };
  if (starRating === 1) return { maxIntervalDays: 30, initialEaseFactor: 2.4, priorityBoost: 5 };
  if (starRating === 0) return { maxIntervalDays: 30, initialEaseFactor: 2.4, priorityBoost: 0 };
  return {
    maxIntervalDays: SRS_MAX_INTERVAL_DAYS,
    initialEaseFactor: SRS_INITIAL_EASE_FACTOR,
    priorityBoost: 0,
  };
}

/**
 * Re-appends the current item once to the end of an active Smart Retry queue when rated "Again".
 */
export function requeueItemOnAgain<T extends { metaId: string }>(
  items: T[],
  currentIndex: number,
  requeuedMetaIds: string[]
): { items: T[]; requeuedMetaIds: string[]; requeued: boolean } {
  const current = items[currentIndex];
  if (!current || requeuedMetaIds.includes(current.metaId)) {
    return { items, requeuedMetaIds, requeued: false };
  }
  return {
    items: [...items, current],
    requeuedMetaIds: [...requeuedMetaIds, current.metaId],
    requeued: true,
  };
}

const DAY_MS = 86_400_000;

export interface MistakeNotebookItem {
  metaId: string;
  testId: string;
  paperTitle: string;
  source: 'cbt' | 'offline' | 'paper';
  questionId: string;
  qNo: number;
  subject: string;
  section: string;
  chapter: string;
  topic: string;
  type: Question['type'];
  latestStatus: QuestionResultStatus;
  latestSelectedAnswer: string;
  correctAnswer: string;
  lastAttemptId: string;
  lastAttemptAt: number;
  lastMissedAt?: number;
  latestAwardedMarks?: number;
  timesMissed: number;
  timesWrong: number;
  timesSkipped: number;
  timesPartial: number;
  timesCorrectAfterMiss: number;
  avgTimeSeconds: number;
  bookmarked: boolean;
  starRating: StarRating;
  syllabusPending?: boolean;
  mastered: boolean;
  note: string;
  reasonTag?: MistakeReasonTag;
  remark: string;
  srs?: MistakeSrsState;
  question: Question;
  sourcePaper: TestPaper;
}

export interface MistakeFilterOptions {
  status?: 'all' | 'wrong' | 'unattempted' | 'partial' | 'bookmarked' | 'mastered' | 'syllabus_pending';
  starFilter?: StarRatingFilter;
  subject?: string;
  chapter?: string;
  topic?: string;
  reasonTag?: MistakeReasonTag | 'All';
  dueOnly?: boolean;
  srsScope?: SrsScope;
  nowMs?: number;
  search?: string;
  hideMastered?: boolean;
}

export interface MistakeSummary {
  totalActive: number;
  wrongCount: number;
  skippedCount: number;
  partialCount: number;
  bookmarkedCount: number;
  masteredCount: number;
  syllabusPendingCount: number;
  totalNotes: number;
  dueCount: number;
}

export interface MistakeReasonCount {
  tag: MistakeReasonTag;
  count: number;
}

export interface MistakeChapterGroup {
  chapter: string;
  subject: string;
  items: MistakeNotebookItem[];
  wrongCount: number;
  leftCount: number;
  dueCount: number;
  bookmarkedCount: number;
}

export interface MistakeSubjectGroup {
  subject: string;
  chapters: MistakeChapterGroup[];
  totalCount: number;
  wrongCount: number;
  leftCount: number;
  dueCount: number;
  bookmarkedCount: number;
}

/**
 * Generates a Firestore- and IndexedDB-safe deterministic ID for a question across attempts.
 */
export function buildMistakeMetaId(testId: string, questionId: string): string {
  const raw = `${testId}__${questionId}`;
  const safe = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (safe.length <= 120) return safe;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  const suffix = `_${h1.toString(36)}${h2.toString(36)}`.slice(0, 14);
  return `${safe.slice(0, 120 - suffix.length)}${suffix}`;
}

/**
 * Resolves the canonical MistakeMeta identity for a question row inside an attempt,
 * preferring origin links from re-attempt/chapterwise drills over the drill's synthetic IDs.
 */
export function resolveQuestionMetaTarget(
  attemptTestId: string,
  questionId: string,
  question?: Pick<Question, 'originMetaId' | 'originTestId' | 'originQuestionId'>
): { metaId: string; testId: string; questionId: string } {
  const originTestId = question?.originTestId?.trim();
  const originQuestionId = question?.originQuestionId?.trim();
  const testId = originTestId || attemptTestId;
  const resolvedQuestionId = originQuestionId || questionId;
  const originMetaId = question?.originMetaId?.trim();
  const metaId =
    originMetaId ||
    (originTestId && originQuestionId
      ? buildMistakeMetaId(originTestId, originQuestionId)
      : buildMistakeMetaId(attemptTestId, questionId));
  return { metaId, testId, questionId: resolvedQuestionId };
}

/**
 * Normalizes a free-text error reason label into one of the canonical MistakeReasonTag values.
 */
export function normalizeMistakeReasonTag(raw: unknown): MistakeReasonTag | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return undefined;

  for (const tag of MISTAKE_REASON_TAGS) {
    if (tag.toLowerCase() === cleaned) return tag;
  }

  if (cleaned.includes('concept') || cleaned.includes('theory') || cleaned.includes('unknown')) {
    return 'Concept Gap';
  }
  if (cleaned.includes('silly') || cleaned.includes('careless') || cleaned.includes('typo')) {
    return 'Silly Mistake';
  }
  if (cleaned.includes('calc') || cleaned.includes('arith') || cleaned.includes('sign')) {
    return 'Calculation Error';
  }
  if (cleaned.includes('time') || cleaned.includes('slow') || cleaned.includes('lengthy')) {
    return 'Time Shortage';
  }
  if (cleaned.includes('formula') || cleaned.includes('forgot') || cleaned.includes('identity')) {
    return 'Forgot Formula';
  }
  if (cleaned.includes('misread') || cleaned.includes('read') || cleaned.includes('not seen')) {
    return 'Misread Question';
  }
  if (
    cleaned.includes('fright') ||
    cleaned.includes('guess') ||
    cleaned.includes('unsure') ||
    cleaned.includes('fluke')
  ) {
    return 'Frightening Questions';
  }
  if (cleaned.includes('skip') || cleaned.includes('left') || cleaned.includes('intent')) {
    return 'Left Intentionally';
  }
  return 'Other';
}

/**
 * Returns whether an item is currently due for spaced-repetition review.
 */
export function isDueForSrs(
  item: Pick<
    MistakeNotebookItem,
    'mastered' | 'syllabusPending' | 'latestStatus' | 'srs' | 'lastAttemptAt'
  >,
  nowMs: number = Date.now()
): boolean {
  if (item.mastered || item.syllabusPending) return false;
  if (item.srs) {
    if (!item.srs.enabled) return false;
    return item.srs.dueAt <= nowMs;
  }
  // Unreviewed error or left questions are immediately due when SRS is enabled
  return (
    item.latestStatus === 'wrong' ||
    item.latestStatus === 'unattempted' ||
    item.latestStatus === 'partial'
  );
}

/**
 * Restricts the Smart Retry candidate pool to starred questions only when `scope === 'starred'`.
 */
export function filterItemsBySrsScope(
  items: MistakeNotebookItem[],
  scope: SrsScope = 'all'
): MistakeNotebookItem[] {
  return scope === 'starred' ? items.filter((i) => i.bookmarked) : items;
}

export const SRS_INITIAL_EASE_FACTOR = 2.2;
export const SRS_MIN_EASE_FACTOR = 1.3;
export const SRS_MAX_EASE_FACTOR = 2.8;
export const SRS_MAX_INTERVAL_DAYS = 30;
export const SRS_EXAM_BUFFER_DAYS = 3;

function parseTargetExamDateMs(targetExamDate?: string): number | null {
  if (!targetExamDate || typeof targetExamDate !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(targetExamDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  const local = new Date(year, month - 1, day);
  if (
    local.getFullYear() !== year ||
    local.getMonth() !== month - 1 ||
    local.getDate() !== day
  ) {
    return null;
  }
  const ms = local.getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Clamps a newly computed due timestamp so it is never later than `examDate - 3 days`.
 * If already within 3 days of the exam (or past the buffer), schedules for tomorrow.
 */
export function clampDueAtToExamDate(
  dueAtMs: number,
  targetExamDate: string | undefined,
  nowMs: number = Date.now(),
  rating?: MistakeSrsRating
): number {
  const examDateMs = parseTargetExamDateMs(targetExamDate);
  if (examDateMs === null) return dueAtMs;

  // If the exam date has already passed, do not trap reviews in a perpetual tomorrow loop.
  if (examDateMs <= nowMs) return dueAtMs;

  const bufferMs = SRS_EXAM_BUFFER_DAYS * DAY_MS;
  if (examDateMs - nowMs <= bufferMs) {
    if (rating === 'again') {
      return Math.min(dueAtMs, nowMs + 3_600_000);
    }
    return nowMs + DAY_MS;
  }

  const maxAllowedDueAt = examDateMs - bufferMs;
  return Math.min(dueAtMs, maxAllowedDueAt);
}

/**
 * Creates the exam-optimized initial Smart Retry (SRS) state for a newly missed/left question.
 */
export function createInitialSrsState(
  nowMs: number = Date.now(),
  targetExamDate?: string,
  starRating?: StarRating
): MistakeSrsState {
  const profile = getSrsProfileForStarRating(starRating);
  const rawDueAt = nowMs + DAY_MS;
  return {
    enabled: true,
    intervalDays: 1,
    easeFactor: profile.initialEaseFactor,
    reps: 0,
    dueAt: clampDueAtToExamDate(rawDueAt, targetExamDate, nowMs),
    lastReviewedAt: nowMs,
  };
}

/**
 * Formats an SRS interval in compact plain English (e.g. `1d`, `3d`, `7d`, `14d`).
 */
export function formatSrsIntervalLabel(days: number): string {
  const safe = Math.max(1, Math.round(days));
  return `${safe}d`;
}

/**
 * Suggests/triggers mastery once the student logs 3 consecutive Good or Easy reviews.
 */
export function shouldAutoMasterSrs(
  rating: MistakeSrsRating,
  nextSrs: Pick<MistakeSrsState, 'reps'>
): boolean {
  return (rating === 'good' || rating === 'easy') && nextSrs.reps >= 3;
}

/**
 * Computes the next exam-optimized SM-2 spaced-repetition state after a self-rating.
 * Defaults for new items follow the 1-5 star priority profile (5★: 7d/1.8, 4★: 14d/2.0, 3★: 21d/2.2, 0-2★: 30d/2.4),
 * or legacy 2.2 / 30d when `starRating` is omitted. Optionally clamped to `targetExamDate - 3 days`.
 */
export function computeNextSrsState(
  prev: MistakeSrsState | undefined,
  rating: MistakeSrsRating,
  nowMs: number = Date.now(),
  targetExamDate?: string,
  starRating?: StarRating
): MistakeSrsState {
  const profile = getSrsProfileForStarRating(starRating);
  const maxIntervalDays = profile.maxIntervalDays;
  const baseEase =
    prev && Number.isFinite(prev.easeFactor)
      ? Math.max(SRS_MIN_EASE_FACTOR, Math.min(SRS_MAX_EASE_FACTOR, prev.easeFactor))
      : profile.initialEaseFactor;
  const baseReps = prev && Number.isFinite(prev.reps) ? Math.max(0, Math.round(prev.reps)) : 0;
  const baseInterval =
    prev && Number.isFinite(prev.intervalDays) && prev.intervalDays > 0
      ? prev.intervalDays
      : 1;

  let intervalDays: number;
  let easeFactor: number;
  let reps: number;

  switch (rating) {
    case 'again':
      reps = 0;
      intervalDays = 1;
      easeFactor = Math.max(SRS_MIN_EASE_FACTOR, Number((baseEase - 0.2).toFixed(2)));
      break;
    case 'hard':
      // Reset consecutive Good/Easy streak so Hard->Hard->Good never triggers premature auto-mastery.
      reps = 0;
      intervalDays =
        !prev || baseInterval <= 1
          ? 1
          : Math.min(maxIntervalDays, Math.round(baseInterval * 1.2));
      easeFactor = Math.max(SRS_MIN_EASE_FACTOR, Number((baseEase - 0.15).toFixed(2)));
      break;
    case 'good':
      reps = baseReps + 1;
      intervalDays =
        reps === 1
          ? Math.min(maxIntervalDays, 3)
          : reps === 2
            ? Math.min(maxIntervalDays, 7)
            : Math.min(maxIntervalDays, Math.round(baseInterval * baseEase));
      easeFactor = Math.min(
        SRS_MAX_EASE_FACTOR,
        Math.max(SRS_MIN_EASE_FACTOR, Number(baseEase.toFixed(2)))
      );
      break;
    case 'easy':
      reps = baseReps + 1;
      intervalDays =
        reps === 1
          ? Math.min(maxIntervalDays, 5)
          : Math.min(maxIntervalDays, Math.round(baseInterval * baseEase * 1.3));
      easeFactor = Math.min(SRS_MAX_EASE_FACTOR, Number((baseEase + 0.15).toFixed(2)));
      break;
  }

  const rawDueAt = nowMs + intervalDays * DAY_MS;

  return {
    enabled: true,
    intervalDays,
    easeFactor,
    reps,
    dueAt: clampDueAtToExamDate(rawDueAt, targetExamDate, nowMs, rating),
    lastReviewedAt: nowMs,
  };
}

function isSameLocalDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * Sorts due questions with overdue items first, prioritizing Concept Gap and Wrong items,
 * and caps the queue to the remaining daily limit (default 20, or `'all'`).
 */
export function sortAndCapDueQueue(
  items: MistakeNotebookItem[],
  dailyLimit: 10 | 20 | 30 | 'all' = 20,
  nowMs: number = Date.now()
): MistakeNotebookItem[] {
  const ranked = items
    .filter((i) => isDueForSrs(i, nowMs))
    .sort((a, b) => {
      const aStar = a.starRating ?? (a.bookmarked ? 3 : 0);
      const bStar = b.starRating ?? (b.bookmarked ? 3 : 0);
      if (aStar !== bStar) return bStar - aStar;

      const aOverdue = Boolean(a.srs?.enabled && a.srs.dueAt <= nowMs);
      const bOverdue = Boolean(b.srs?.enabled && b.srs.dueAt <= nowMs);
      if (aOverdue !== bOverdue) return aOverdue ? -1 : 1;

      const aConcept = a.reasonTag === 'Concept Gap' ? 0 : 1;
      const bConcept = b.reasonTag === 'Concept Gap' ? 0 : 1;
      if (aConcept !== bConcept) return aConcept - bConcept;

      const statusRank = (s: QuestionResultStatus) =>
        s === 'wrong' ? 0 : s === 'partial' ? 1 : s === 'unattempted' ? 2 : 3;
      const srDiff = statusRank(a.latestStatus) - statusRank(b.latestStatus);
      if (srDiff !== 0) return srDiff;

      const aDue = a.srs?.enabled ? a.srs.dueAt : a.lastAttemptAt;
      const bDue = b.srs?.enabled ? b.srs.dueAt : b.lastAttemptAt;
      if (aDue !== bDue) return aDue - bDue;

      return a.qNo - b.qNo;
    });

  if (dailyLimit === 'all') return ranked;
  const reviewedTodayCount = items.filter(
    (i) => i.srs?.lastReviewedAt && isSameLocalDay(i.srs.lastReviewedAt, nowMs)
  ).length;
  const remaining = Math.max(0, dailyLimit - reviewedTodayCount);
  return ranked.slice(0, remaining);
}

export function isDrillableMistakeItem(item: MistakeNotebookItem): boolean {
  const q = item.question;
  if (!q || !q.questionHtml || !q.questionHtml.trim()) return false;
  if (!item.correctAnswer || !item.correctAnswer.trim()) return false;
  if (q.type === 'MCQ' || q.type === 'MSQ') {
    return Array.isArray(q.options) && q.options.length >= 2;
  }
  return true;
}

export interface DailyRetryQueueResult {
  queue: MistakeNotebookItem[];
  dueCount: number;
  starredFillCount: number;
  activeFillCount: number;
}

/**
 * Shared builder for the 10-question untimed Daily Retry session:
 * pulls due mistakes first (respecting today's completed reviews), then fills remaining spots
 * with starred/bookmarked questions, then active unmastered mistakes.
 */
export function buildDailyRetryQueue(
  items: MistakeNotebookItem[],
  nowMs: number = Date.now(),
  limit: number = 10
): DailyRetryQueueResult {
  const remaining = Math.max(0, limit - countReviewedToday(items, nowMs));
  if (remaining === 0) {
    return {
      queue: [],
      dueCount: 0,
      starredFillCount: 0,
      activeFillCount: 0,
    };
  }
  const isReviewedToday = (item: MistakeNotebookItem) =>
    Boolean(item.srs?.lastReviewedAt && isSameLocalDay(item.srs.lastReviewedAt, nowMs));
  const drillable = items.filter((item) => isDrillableMistakeItem(item) && !isReviewedToday(item));
  const dueQueue = sortAndCapDueQueue(drillable, 'all', nowMs).slice(0, remaining);
  const queue: MistakeNotebookItem[] = [...dueQueue];
  const seen = new Set(queue.map((i) => i.metaId));
  let starredFillCount = 0;
  let activeFillCount = 0;

  if (queue.length < remaining) {
    for (const s of drillable) {
      if (queue.length >= remaining) break;
      if (s.bookmarked && !s.mastered && !seen.has(s.metaId)) {
        queue.push(s);
        seen.add(s.metaId);
        starredFillCount += 1;
      }
    }
  }
  if (queue.length < remaining) {
    for (const m of drillable) {
      if (queue.length >= remaining) break;
      if (!m.mastered && m.timesMissed > 0 && !seen.has(m.metaId)) {
        queue.push(m);
        seen.add(m.metaId);
        activeFillCount += 1;
      }
    }
  }

  return {
    queue,
    dueCount: dueQueue.length,
    starredFillCount,
    activeFillCount,
  };
}

/**
 * Counts how many mistake/notebook cards were reviewed today (local calendar day).
 */
export function countReviewedToday(
  items: Array<Pick<MistakeNotebookItem, 'srs'>>,
  nowMs: number = Date.now()
): number {
  return items.filter((i) => i.srs?.lastReviewedAt && isSameLocalDay(i.srs.lastReviewedAt, nowMs))
    .length;
}

export interface ExamCountdownInfo {
  daysLeft: number;
  label: string;
  isPast: boolean;
  isToday: boolean;
}

/**
 * Computes a friendly local-day countdown from today to `targetExamDate` (`YYYY-MM-DD`).
 */
export function getExamCountdown(
  targetExamDate: string | undefined,
  examName: string = 'JEE Main',
  nowMs: number = Date.now()
): ExamCountdownInfo | null {
  if (!targetExamDate || !/^\d{4}-\d{2}-\d{2}$/.test(targetExamDate.trim())) return null;
  const [y, m, d] = targetExamDate.trim().split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  const check = new Date(y, m - 1, d);
  if (check.getFullYear() !== y || check.getMonth() !== m - 1 || check.getDate() !== d) {
    return null;
  }
  const now = new Date(nowMs);
  const todayStart = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const targetStart = Date.UTC(y, m - 1, d);
  const daysLeft = Math.round((targetStart - todayStart) / DAY_MS);
  if (daysLeft < 0) {
    return { daysLeft, label: `${examName} date passed · update in Profile`, isPast: true, isToday: false };
  }
  if (daysLeft === 0) {
    return { daysLeft: 0, label: `${examName} is today — all the best!`, isPast: false, isToday: true };
  }
  return {
    daysLeft,
    label: `${daysLeft} day${daysLeft === 1 ? '' : 's'} to ${examName}`,
    isPast: false,
    isToday: false,
  };
}

export interface WeeklyMistakeTrendBucket {
  weekKey: string;
  label: string;
  silly: number;
  concept: number;
  time: number;
  other: number;
  total: number;
}

/**
 * Groups mistake items by week (most recent `maxWeeks` weeks) to show whether
 * Silly Mistakes, Concept Gaps, and Time Pressure errors are going down over time.
 */
export function computeWeeklyMistakeReasonTrend(
  items: MistakeNotebookItem[],
  maxWeeks: number = 6
): WeeklyMistakeTrendBucket[] {
  const buckets = new Map<string, WeeklyMistakeTrendBucket & { sortTs: number }>();
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  for (const item of items) {
    const missTs = item.lastMissedAt || item.lastAttemptAt;
    if (item.timesMissed <= 0 || !missTs) continue;
    const dt = new Date(missTs);
    // Start of week (Monday)
    const day = (dt.getDay() + 6) % 7;
    const weekStart = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - day);
    const weekKey = `${weekStart.getFullYear()}-${String(weekStart.getMonth() + 1).padStart(2, '0')}-${String(weekStart.getDate()).padStart(2, '0')}`;
    let bucket = buckets.get(weekKey);
    if (!bucket) {
      bucket = {
        weekKey,
        label: `${MONTHS[weekStart.getMonth()]} ${weekStart.getDate()}`,
        silly: 0,
        concept: 0,
        time: 0,
        other: 0,
        total: 0,
        sortTs: weekStart.getTime(),
      };
      buckets.set(weekKey, bucket);
    }
    bucket.total += 1;
    if (
      item.reasonTag === 'Silly Mistake' ||
      item.reasonTag === 'Calculation Error' ||
      item.reasonTag === 'Misread Question'
    ) {
      bucket.silly += 1;
    } else if (item.reasonTag === 'Concept Gap' || item.reasonTag === 'Forgot Formula') {
      bucket.concept += 1;
    } else if (item.reasonTag === 'Time Shortage') {
      bucket.time += 1;
    } else {
      bucket.other += 1;
    }
  }

  return Array.from(buckets.values())
    .sort((a, b) => a.sortTs - b.sortTs)
    .slice(-maxWeeks)
    .map(({ sortTs: _unused, ...rest }) => rest);
}

function getEffectiveRemark(meta?: MistakeMeta): string {
  if (!meta) return '';
  if (typeof meta.remark === 'string' && meta.remark.trim()) return meta.remark;
  return meta.note ?? '';
}

function buildSyntheticOfflinePaper(analysis: OfflineTestAnalysis): TestPaper {
  const subjects = Array.from(
    new Set(
      (analysis.questions ?? [])
        .map((q) => q.subject?.trim())
        .filter((s): s is string => Boolean(s))
    )
  );
  const questions: Question[] = (analysis.questions ?? []).map((oq, idx) => ({
    id: oq.questionId,
    qNo: oq.qNo ?? idx + 1,
    subject: oq.subject || 'General',
    section: oq.section || 'Sec A',
    type: oq.type || 'MCQ',
    chapter: oq.chapter || 'General',
    topic: oq.topic || '',
    sourceTag: analysis.title,
    questionHtml:
      oq.questionHtml?.trim() ||
      `<p>${analysis.title} — ${oq.subject || 'General'}${oq.chapter ? ` · ${oq.chapter}` : ''}${oq.topic ? ` (${oq.topic})` : ''}</p>`,
    options: oq.options ?? [],
    correctAnswer: oq.correctAnswer ?? '',
    solutionHtml: oq.solutionHtml ?? '',
  }));

  return {
    testId: analysis.id,
    title: analysis.title,
    subtitle: 'Imported Offline Analysis',
    examType: analysis.examType || 'Offline Test',
    durationMinutes: null,
    subjects: subjects.length > 0 ? subjects : ['General'],
    hasSubjects: subjects.length > 0,
    markingScheme: {
      mcq: { correct: 4, wrong: -1 },
      numerical: { correct: 4, wrong: -1 },
    },
    questions,
    importedAt: analysis.importedAt,
    totalMarks: analysis.maxMarks,
    maxMarks: analysis.maxMarks,
    mcqCount: questions.filter((q) => q.type === 'MCQ').length,
    numericalCount: questions.filter((q) => q.type === 'NUMERICAL').length,
  };
}

function offlineQuestionToQuestion(
  oq: OfflineAnalysisQuestion,
  analysisTitle: string,
  idx: number
): Question {
  return {
    id: oq.questionId,
    qNo: oq.qNo ?? idx + 1,
    subject: oq.subject || 'General',
    section: oq.section || 'Sec A',
    type: oq.type || 'MCQ',
    chapter: oq.chapter || 'General',
    topic: oq.topic || '',
    sourceTag: analysisTitle,
    questionHtml:
      oq.questionHtml?.trim() ||
      `<p>${analysisTitle} — ${oq.subject || 'General'}${oq.chapter ? ` · ${oq.chapter}` : ''}${oq.topic ? ` (${oq.topic})` : ''}</p>`,
    options: oq.options ?? [],
    correctAnswer: oq.correctAnswer ?? '',
    solutionHtml: oq.solutionHtml ?? '',
  };
}

/**
 * Aggregates wrong, skipped, partial, and bookmarked/remarked questions across all saved attempts,
 * imported offline analyses, and (optionally) bookmarked questions from loaded papers.
 */
export function buildMistakeNotebook(
  attempts: ExamAttempt[],
  metaList: MistakeMeta[],
  offlineAnalyses: OfflineTestAnalysis[] = [],
  papers: TestPaper[] = []
): MistakeNotebookItem[] {
  const metaMap = new Map<string, MistakeMeta>();
  for (const m of metaList) {
    metaMap.set(m.metaId, m);
  }

  const chronological = [...attempts].sort((a, b) => a.submittedAt - b.submittedAt);

  type Accumulator = {
    metaId: string;
    testId: string;
    paperTitle: string;
    source: 'cbt' | 'offline' | 'paper';
    questionId: string;
    qNo: number;
    subject: string;
    section: string;
    chapter: string;
    topic: string;
    type: Question['type'];
    latestStatus: QuestionResultStatus;
    latestSelectedAnswer: string;
    correctAnswer: string;
    lastAttemptId: string;
    lastAttemptAt: number;
    lastMissedAt: number;
    latestAwardedMarks?: number;
    sourceImportedAt?: number;
    timesWrong: number;
    timesSkipped: number;
    timesPartial: number;
    timesSeen: number;
    timesCorrectAfterMiss: number;
    everMissed: boolean;
    totalTimeSeconds: number;
    question: Question;
    sourcePaper: TestPaper;
    inlineReasonTag?: MistakeReasonTag;
    inlineRemark?: string;
    inlineBookmarked?: boolean;
    inlineStarRating?: StarRating;
  };

  const map = new Map<string, Accumulator>();

  for (const attempt of chronological) {
    const qLookup = new Map(attempt.paperSnapshot.questions.map((q) => [q.id, q]));
    for (const row of attempt.questionTelemetry) {
      const fullQ = qLookup.get(row.questionId);
      if (!fullQ) continue;

      const isLinkedDrillRow = Boolean(
        fullQ.originMetaId || (fullQ.originTestId && fullQ.originQuestionId)
      );
      const target = resolveQuestionMetaTarget(attempt.testId, row.questionId, fullQ);
      const metaId = target.metaId;
      const savedMeta = metaMap.get(metaId);
      const isMiss =
        row.status === 'wrong' || row.status === 'unattempted' || row.status === 'partial';
      const hasUserMeta = Boolean(
        savedMeta &&
          (resolveStarRating(savedMeta) > 0 ||
            Boolean(savedMeta.syllabusPending) ||
            savedMeta.mastered ||
            savedMeta.note.trim().length > 0 ||
            Boolean(savedMeta.remark?.trim()) ||
            Boolean(savedMeta.reasonTag))
      );

      let acc = map.get(metaId);
      if (!acc) {
        if (!isMiss && !hasUserMeta) continue;
        acc = {
          metaId,
          testId: target.testId,
          paperTitle: fullQ.sourceTag || attempt.paperTitle,
          source: 'cbt',
          questionId: target.questionId,
          qNo: row.qNo,
          subject: row.subject || fullQ.subject || 'General',
          section: row.section || fullQ.section || 'A',
          chapter: row.chapter || fullQ.chapter || '',
          topic: row.topic || fullQ.topic || '',
          type: row.type,
          latestStatus: row.status,
          latestSelectedAnswer: row.selectedAnswer,
          correctAnswer: row.correctAnswer,
          lastAttemptId: attempt.attemptId,
          lastAttemptAt: attempt.submittedAt,
          lastMissedAt: isMiss ? attempt.submittedAt : 0,
          latestAwardedMarks:
            typeof row.marks === 'number' && Number.isFinite(row.marks) ? row.marks : undefined,
          timesWrong: 0,
          timesSkipped: 0,
          timesPartial: 0,
          timesSeen: 0,
          timesCorrectAfterMiss: 0,
          everMissed: false,
          totalTimeSeconds: 0,
          question: fullQ,
          sourcePaper: attempt.paperSnapshot,
        };
        map.set(metaId, acc);
      }

      acc.timesSeen += 1;
      acc.totalTimeSeconds += Math.max(0, row.activeTimeSeconds);
      acc.latestStatus = row.status;
      acc.latestSelectedAnswer = row.selectedAnswer;
      acc.correctAnswer = row.correctAnswer;
      acc.lastAttemptId = attempt.attemptId;
      acc.lastAttemptAt = attempt.submittedAt;
      acc.latestAwardedMarks =
        typeof row.marks === 'number' && Number.isFinite(row.marks) ? row.marks : undefined;
      if (!isLinkedDrillRow) {
        acc.question = fullQ;
        acc.sourcePaper = attempt.paperSnapshot;
        acc.paperTitle = attempt.paperTitle;
        acc.qNo = row.qNo;
      }
      acc.chapter = row.chapter || fullQ.chapter || acc.chapter;
      acc.topic = row.topic || fullQ.topic || acc.topic;

      if (row.status === 'wrong') {
        acc.timesWrong += 1;
        acc.everMissed = true;
        acc.lastMissedAt = attempt.submittedAt;
      } else if (row.status === 'unattempted') {
        acc.timesSkipped += 1;
        acc.everMissed = true;
        acc.lastMissedAt = attempt.submittedAt;
      } else if (row.status === 'partial') {
        acc.timesPartial += 1;
        acc.everMissed = true;
        acc.lastMissedAt = attempt.submittedAt;
      } else if (row.status === 'correct' && acc.everMissed) {
        acc.timesCorrectAfterMiss += 1;
      }
    }
  }

  // Merge imported offline analyses question records (errors, left, bookmarked, or remarked)
  const chronologicalOffline = [...offlineAnalyses].sort((a, b) => a.testDate - b.testDate);
  for (const off of chronologicalOffline) {
    if (!Array.isArray(off.questions) || off.questions.length === 0) continue;
    const syntheticPaper = buildSyntheticOfflinePaper(off);
    for (let idx = 0; idx < off.questions.length; idx += 1) {
      const oq = off.questions[idx];
      const testId = oq.testId?.trim() || off.id;
      const metaId = buildMistakeMetaId(testId, oq.questionId);
      const savedMeta = metaMap.get(metaId);
      const isMiss =
        oq.status === 'wrong' || oq.status === 'unattempted' || oq.status === 'partial';
      const inlineStar = normalizeStarRating(oq.starRating);
      const effectiveStarRating = savedMeta
        ? resolveStarRating(savedMeta)
        : resolveStarRating({ starRating: inlineStar, bookmarked: oq.bookmarked });
      const effectiveBookmarked = effectiveStarRating > 0;

      if (!map.has(metaId)) {
        // Offline JSONs may include all 75 questions for full review; keep correct questions out of Mistakes unless starred.
        if (oq.status === 'correct' && !effectiveBookmarked) continue;
        if (!isMiss && !effectiveBookmarked) continue;
        const qObj = offlineQuestionToQuestion(oq, off.title, idx);
        map.set(metaId, {
          metaId,
          testId,
          paperTitle: off.title,
          source: 'offline',
          questionId: oq.questionId,
          qNo: qObj.qNo,
          subject: qObj.subject,
          section: qObj.section,
          chapter: qObj.chapter,
          topic: qObj.topic,
          type: qObj.type,
          latestStatus: oq.status,
          latestSelectedAnswer: oq.selectedAnswer ?? '',
          correctAnswer: oq.correctAnswer ?? '',
          lastAttemptId: off.id,
          lastAttemptAt: off.testDate,
          lastMissedAt: isMiss ? off.testDate : 0,
          sourceImportedAt: off.importedAt,
          timesWrong: oq.status === 'wrong' ? 1 : 0,
          timesSkipped: oq.status === 'unattempted' ? 1 : 0,
          timesPartial: oq.status === 'partial' ? 1 : 0,
          timesSeen: 1,
          timesCorrectAfterMiss: 0,
          everMissed: isMiss,
          totalTimeSeconds: 0,
          question: qObj,
          sourcePaper: syntheticPaper,
          inlineReasonTag: oq.reasonTag,
          inlineRemark: oq.remark,
          inlineBookmarked: oq.bookmarked,
          ...(inlineStar !== undefined ? { inlineStarRating: inlineStar } : {}),
        });
      } else {
        const existing = map.get(metaId)!;
        if (!existing.inlineReasonTag && oq.reasonTag) existing.inlineReasonTag = oq.reasonTag;
        if (!existing.inlineRemark && oq.remark?.trim()) existing.inlineRemark = oq.remark.trim();
        if (oq.bookmarked) existing.inlineBookmarked = true;
        if (inlineStar !== undefined) {
          existing.inlineStarRating =
            existing.inlineStarRating !== undefined
              ? (Math.max(existing.inlineStarRating, inlineStar) as StarRating)
              : inlineStar;
        }
      }
    }
  }

  // Include questions bookmarked directly during live exam or from saved papers before submitting
  if (papers.length > 0 && metaList.length > 0) {
    for (const paper of papers) {
      for (const q of paper.questions) {
        const metaId = buildMistakeMetaId(paper.testId, q.id);
        if (map.has(metaId)) continue;
        const savedMeta = metaMap.get(metaId);
        if (
          !savedMeta ||
          !(
            resolveStarRating(savedMeta) > 0 ||
            savedMeta.note.trim().length > 0 ||
            Boolean(savedMeta.remark?.trim()) ||
            Boolean(savedMeta.reasonTag)
          )
        ) {
          continue;
        }
        map.set(metaId, {
          metaId,
          testId: paper.testId,
          paperTitle: paper.title,
          source: 'paper',
          questionId: q.id,
          qNo: q.qNo,
          subject: q.subject || 'General',
          section: q.section || 'Sec A',
          chapter: q.chapter || '',
          topic: q.topic || '',
          type: q.type,
          latestStatus: 'unattempted',
          latestSelectedAnswer: '',
          correctAnswer: q.correctAnswer,
          lastAttemptId: '',
          lastAttemptAt: savedMeta.updatedAt || paper.importedAt,
          lastMissedAt: 0,
          timesWrong: 0,
          timesSkipped: 0,
          timesPartial: 0,
          timesSeen: 0,
          timesCorrectAfterMiss: 0,
          everMissed: false,
          totalTimeSeconds: 0,
          question: q,
          sourcePaper: paper,
        });
      }
    }
  }

  const items: MistakeNotebookItem[] = [];
  for (const acc of map.values()) {
    const saved = metaMap.get(acc.metaId);
    const timesMissed = acc.timesWrong + acc.timesSkipped + acc.timesPartial;
    const remark = saved ? getEffectiveRemark(saved) : acc.inlineRemark || '';
    const latestIsMiss =
      acc.latestStatus === 'wrong' ||
      acc.latestStatus === 'unattempted' ||
      acc.latestStatus === 'partial';
    const effectiveMissAt =
      acc.source === 'offline' &&
      acc.sourceImportedAt &&
      acc.lastAttemptAt > acc.sourceImportedAt
        ? acc.sourceImportedAt
        : acc.lastAttemptAt;
    const isNotFutureMiss = effectiveMissAt <= Date.now() + 60_000;
    const remissedAfterMastery = Boolean(
      saved?.mastered &&
        latestIsMiss &&
        isNotFutureMiss &&
        effectiveMissAt > (saved.updatedAt || 0)
    );
    const effectiveMastered = Boolean(saved?.mastered && !remissedAfterMastery);
    const starRating = saved
      ? resolveStarRating(saved)
      : resolveStarRating({ starRating: acc.inlineStarRating, bookmarked: acc.inlineBookmarked });
    const syllabusPending = saved
      ? resolveSyllabusPending(saved)
      : resolveSyllabusPending({ remark: acc.inlineRemark });
    items.push({
      metaId: acc.metaId,
      testId: acc.testId,
      paperTitle: acc.paperTitle,
      source: acc.source,
      questionId: acc.questionId,
      qNo: acc.qNo,
      subject: acc.subject,
      section: acc.section,
      chapter: acc.chapter,
      topic: acc.topic,
      type: acc.type,
      latestStatus: acc.latestStatus,
      latestSelectedAnswer: acc.latestSelectedAnswer,
      correctAnswer: acc.correctAnswer,
      lastAttemptId: acc.lastAttemptId,
      lastAttemptAt: acc.lastAttemptAt,
      ...(acc.lastMissedAt > 0 ? { lastMissedAt: acc.lastMissedAt } : {}),
      ...(acc.latestAwardedMarks !== undefined
        ? { latestAwardedMarks: acc.latestAwardedMarks }
        : {}),
      timesMissed,
      timesWrong: acc.timesWrong,
      timesSkipped: acc.timesSkipped,
      timesPartial: acc.timesPartial,
      timesCorrectAfterMiss: acc.timesCorrectAfterMiss,
      avgTimeSeconds: acc.timesSeen > 0 ? Math.round(acc.totalTimeSeconds / acc.timesSeen) : 0,
      bookmarked: starRating > 0,
      starRating,
      syllabusPending,
      mastered: effectiveMastered,
      note: saved?.note ?? remark,
      reasonTag: normalizeMistakeReasonTag(saved ? saved.reasonTag : acc.inlineReasonTag),
      remark,
      srs:
        saved?.srs &&
        saved.srs.enabled &&
        acc.lastAttemptAt > saved.srs.lastReviewedAt &&
        latestIsMiss
          ? {
              ...saved.srs,
              reps: 0,
              intervalDays: 1,
              dueAt: acc.lastAttemptAt,
            }
          : saved?.srs,
      question: acc.question,
      sourcePaper: acc.sourcePaper,
    });
  }

  return items.sort((a, b) => {
    if (a.mastered !== b.mastered) return a.mastered ? 1 : -1;
    if (b.starRating !== a.starRating) return b.starRating - a.starRating;
    if (b.lastAttemptAt !== a.lastAttemptAt) return b.lastAttemptAt - a.lastAttemptAt;
    return a.qNo - b.qNo;
  });
}

export function computeMistakeSummary(
  items: MistakeNotebookItem[],
  nowMs: number = Date.now()
): MistakeSummary {
  let wrongCount = 0;
  let skippedCount = 0;
  let partialCount = 0;
  let bookmarkedCount = 0;
  let masteredCount = 0;
  let syllabusPendingCount = 0;
  let totalNotes = 0;
  let dueCount = 0;
  let totalActive = 0;

  for (const item of items) {
    if (item.bookmarked) bookmarkedCount += 1;
    if (item.remark.trim().length > 0 || item.note.trim().length > 0) totalNotes += 1;
    if (item.mastered) {
      masteredCount += 1;
      continue;
    }
    if (item.syllabusPending) {
      syllabusPendingCount += 1;
    }
    const isErrorOrLeft =
      item.timesMissed > 0 ||
      item.latestStatus === 'wrong' ||
      item.latestStatus === 'unattempted' ||
      item.latestStatus === 'partial';
    if (isErrorOrLeft) {
      totalActive += 1;
    }
    if (item.latestStatus === 'wrong') wrongCount += 1;
    else if (item.latestStatus === 'unattempted') skippedCount += 1;
    else if (item.latestStatus === 'partial') partialCount += 1;

    if (isErrorOrLeft && isDueForSrs(item, nowMs)) {
      dueCount += 1;
    }
  }

  return {
    totalActive,
    wrongCount,
    skippedCount,
    partialCount,
    bookmarkedCount,
    masteredCount,
    syllabusPendingCount,
    totalNotes,
    dueCount,
  };
}

/**
 * Counts tagged mistake reasons across items (descending by frequency).
 */
export function computeReasonBreakdown(items: MistakeNotebookItem[]): MistakeReasonCount[] {
  const counts = new Map<MistakeReasonTag, number>();
  for (const item of items) {
    if (item.mastered) continue;
    if (!item.reasonTag) continue;
    counts.set(item.reasonTag, (counts.get(item.reasonTag) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export interface MistakeReasonCost {
  tag: MistakeReasonTag;
  count: number;
  marksLost: number;
}

/**
 * Estimates marks lost per mistake reason tag (positive number = marks left on the table / lost).
 * Wrong answers count +maxMarks plus |negativeMarks|; skipped/left answers count +maxMarks.
 */
export function computeReasonMarksCost(items: MistakeNotebookItem[]): MistakeReasonCost[] {
  const map = new Map<MistakeReasonTag, { count: number; marksLost: number }>();
  for (const item of items) {
    if (item.mastered || !item.reasonTag) continue;
    const rule = resolveQuestionMarkingScheme(item.question, item.sourcePaper);
    const pos = Math.max(0, rule.correct ?? 4);
    const neg = Math.abs(rule.wrong ?? 1);
    const lost =
      item.latestStatus === 'wrong'
        ? pos + neg
        : item.latestStatus === 'unattempted'
          ? pos
          : item.latestStatus === 'partial'
            ? typeof item.latestAwardedMarks === 'number' && Number.isFinite(item.latestAwardedMarks)
              ? Math.max(0, Number((pos - item.latestAwardedMarks).toFixed(2)))
              : pos > 0
                ? Math.max(1, Math.round(pos * 0.5))
                : 0
            : 0;
    if (lost <= 0) continue;
    const cur = map.get(item.reasonTag) ?? { count: 0, marksLost: 0 };
    map.set(item.reasonTag, {
      count: cur.count + 1,
      marksLost: Number((cur.marksLost + lost).toFixed(2)),
    });
  }
  return Array.from(map.entries())
    .map(([tag, stats]) => ({ tag, ...stats }))
    .sort((a, b) => b.marksLost - a.marksLost || b.count - a.count);
}

const MISTAKE_CHAPTER_ALIAS_MAP: Record<string, string> = {
  'alternating current': 'Electromagnetic Induction and Alternating Currents',
  'alternating currents': 'Electromagnetic Induction and Alternating Currents',
  'electromagnetic induction': 'Electromagnetic Induction and Alternating Currents',
  'emi and ac': 'Electromagnetic Induction and Alternating Currents',
  emi: 'Electromagnetic Induction and Alternating Currents',
  ac: 'Electromagnetic Induction and Alternating Currents',
  semiconductors: 'Electronic Devices',
  'semiconductor electronics': 'Electronic Devices',
  capacitors: 'Electrostatics',
  capacitor: 'Electrostatics',
  capacitance: 'Electrostatics',
};

/**
 * Normalizes legacy/short chapter aliases (e.g. Alternating Current -> Electromagnetic Induction and Alternating Currents)
 * so duplicate chapter rows merge cleanly in Mistake Notebook groupings.
 */
export function normalizeMistakeChapterName(chapter: string): string {
  const trimmed = (chapter || '').trim();
  if (!trimmed) return 'Uncategorized';
  const key = trimmed.toLowerCase().replace(/\s+/g, ' ');
  return MISTAKE_CHAPTER_ALIAS_MAP[key] ?? trimmed;
}

/**
 * Groups notebook items into Subject -> Chapter hierarchy with Wrong, Left, and Due counts.
 */
export function groupMistakesBySubjectChapter(
  items: MistakeNotebookItem[],
  nowMs: number = Date.now(),
  srsScope: SrsScope = 'all'
): MistakeSubjectGroup[] {
  const subjectOrder = new Map<string, number>([
    ['physics', 0],
    ['chemistry', 1],
    ['mathematics', 2],
    ['maths', 2],
  ]);

  const subjectMap = new Map<string, Map<string, MistakeNotebookItem[]>>();

  for (const item of items) {
    const subj = item.subject.trim() || 'General';
    const chap = normalizeMistakeChapterName(item.chapter);
    let chapMap = subjectMap.get(subj);
    if (!chapMap) {
      chapMap = new Map();
      subjectMap.set(subj, chapMap);
    }
    let list = chapMap.get(chap);
    if (!list) {
      list = [];
      chapMap.set(chap, list);
    }
    list.push(item);
  }

  const groups: MistakeSubjectGroup[] = [];
  for (const [subject, chapMap] of subjectMap.entries()) {
    const chapters: MistakeChapterGroup[] = [];
    let wrongTotal = 0;
    let leftTotal = 0;
    let dueTotal = 0;
    let bookmarkedTotal = 0;
    let countTotal = 0;

    for (const [chapter, chapItems] of chapMap.entries()) {
      const wrongCount = chapItems.filter((i) => !i.mastered && i.latestStatus === 'wrong').length;
      const leftCount = chapItems.filter(
        (i) => !i.mastered && i.latestStatus === 'unattempted'
      ).length;
      const dueCount = chapItems.filter(
        (i) => (srsScope !== 'starred' || i.bookmarked) && isDueForSrs(i, nowMs)
      ).length;
      const bookmarkedCount = chapItems.filter((i) => i.bookmarked).length;

      chapters.push({
        chapter,
        subject,
        items: chapItems,
        wrongCount,
        leftCount,
        dueCount,
        bookmarkedCount,
      });

      countTotal += chapItems.length;
      wrongTotal += wrongCount;
      leftTotal += leftCount;
      dueTotal += dueCount;
      bookmarkedTotal += bookmarkedCount;
    }

    chapters.sort(
      (a, b) =>
        b.wrongCount + b.leftCount - (a.wrongCount + a.leftCount) ||
        a.chapter.localeCompare(b.chapter)
    );

    groups.push({
      subject,
      chapters,
      totalCount: countTotal,
      wrongCount: wrongTotal,
      leftCount: leftTotal,
      dueCount: dueTotal,
      bookmarkedCount: bookmarkedTotal,
    });
  }

  groups.sort((a, b) => {
    const ra = subjectOrder.get(a.subject.toLowerCase()) ?? 99;
    const rb = subjectOrder.get(b.subject.toLowerCase()) ?? 99;
    if (ra !== rb) return ra - rb;
    return a.subject.localeCompare(b.subject);
  });

  return groups;
}

export function filterMistakeItems(
  items: MistakeNotebookItem[],
  filters: MistakeFilterOptions
): MistakeNotebookItem[] {
  const status = filters.status ?? 'all';
  const subject = filters.subject ?? 'All';
  const chapter = filters.chapter ?? 'All';
  const topic = filters.topic ?? 'All';
  const reasonTag = filters.reasonTag ?? 'All';
  const dueOnly = Boolean(filters.dueOnly);
  const srsScope = filters.srsScope ?? 'all';
  const nowMs = filters.nowMs ?? Date.now();
  const query = (filters.search ?? '').trim().toLowerCase();

  return items.filter((item) => {
    if (status === 'mastered') {
      if (!item.mastered) return false;
    } else if (status === 'syllabus_pending') {
      if (!item.syllabusPending || item.mastered) return false;
    } else if (status === 'bookmarked') {
      const rating = item.starRating ?? (item.bookmarked ? 3 : 0);
      if (!matchesStarRatingFilter(rating, filters.starFilter ?? 'all')) return false;
    } else {
      if (filters.hideMastered && item.mastered) return false;
      if (status !== 'all' && item.latestStatus !== status) return false;
    }

    if (
      subject !== 'All' &&
      canonicalSubjectNameForMatch(item.subject) !== canonicalSubjectNameForMatch(subject)
    ) {
      return false;
    }
    if (chapter !== 'All' && item.chapter !== chapter) return false;
    if (topic !== 'All' && item.topic !== topic) return false;
    if (reasonTag !== 'All' && item.reasonTag !== reasonTag) return false;
    if (dueOnly) {
      if (srsScope === 'starred' && !item.bookmarked) return false;
      if (!isDueForSrs(item, nowMs)) return false;
    }

    if (query) {
      const hay = [
        item.paperTitle,
        item.subject,
        item.chapter,
        item.topic,
        item.note,
        item.remark,
        item.reasonTag ?? '',
        `q.${item.qNo}`,
        item.question.questionHtml.replace(/<[^>]+>/g, ' '),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

export interface ImportedMetaPatch {
  testId: string;
  questionId: string;
  reasonTag?: MistakeReasonTag;
  remark?: string;
  bookmarked?: boolean;
  starRating?: StarRating;
  toRevise?: boolean;
}

/**
 * Classifies a JEE chapter name into a broad subject unit so the Mistakes tab
 * stays neatly organized (e.g. Mathematics -> Algebra / Trigonometry / Calculus).
 */
export function classifyChapterUnit(subject: string, chapter: string): string {
  const s = (subject || '').trim().toLowerCase();
  const c = (chapter || '').trim().toLowerCase();

  if (s.includes('math')) {
    if (/(trig|inverse trig|height|distance)/.test(c)) return 'Trigonometry';
    if (/(limit|continuit|differentiab|deriv|integrat|diff.*eq|area under|application of deriv|calculus|aod|auc)/.test(c)) {
      return 'Calculus';
    }
    if (/(straight line|circle|parabola|ellipse|hyperbola|conic|coordinate|locus|pair of lines)/.test(c)) {
      return 'Coordinate Geometry';
    }
    if (/(vector|3d|three dimension|plane|direction cosine)/.test(c)) return 'Vectors & 3D';
    if (/(probabilit|statistic|mean|variance|dispersion|reasoning)/.test(c)) {
      return 'Statistics & Probability';
    }
    if (/(quadratic|complex|matrix|matrices|determinant|sequence|series|ap|gp|binomial|permutation|combination|p&c|set|relation|function|logarithm|induction|algebra)/.test(c)) {
      return 'Algebra';
    }
    return 'Other Mathematics';
  }

  if (s.includes('phys')) {
    if (/(thermo|ktg|kinetic theory|heat|calorimetr|radiation|conduction|thermal)/.test(c)) {
      return 'Thermodynamics & KTG';
    }
    if (/(electro|capacit|current|circuit|magnet|emi|electromagnetic induction|alternating|\bac\b|em wave|gauss)/.test(c)) {
      return 'Electrodynamics';
    }
    if (/(optic|ray|wave|sound|doppler|oscillat|shm|harmonic|interference|diffraction|polariz)/.test(c)) {
      return 'Optics & Waves';
    }
    if (/(modern|atomic|nucle|photoelectric|dual nature|de broglie|semiconductor|bohr|x-ray|radioactiv|communication|logic gate)/.test(c)) {
      return 'Modern Physics';
    }
    if (/(kinematic|projectile|newton|nlm|friction|work|energy|power|circular|centre of mass|com|momentum|rotation|gravitat|elastic|solid|fluid|surface tension|viscosity|mechanics|unit|dimension|error|vector)/.test(c)) {
      return 'Mechanics';
    }
    return 'General Physics';
  }

  if (s.includes('chem')) {
    if (/(hydrocarbon|alkane|alkene|alkyne|aromatic|benzene|halide|alcohol|phenol|ether|aldehyde|ketone|carboxyl|acid|amine|biomolecule|polymer|goc|isomer|organic|reaction mechanism|carbonyl|diazonium|haloalkane|haloarene)/.test(c)) {
      return 'Organic Chemistry';
    }
    if (/(periodic|bonding|s-block|p-block|d-block|f-block|d and f|coordinat|metallurgy|hydrogen|environmental|inorganic|qualitative|salt analysis)/.test(c)) {
      return 'Inorganic Chemistry';
    }
    if (/(mole|stoich|atomic structure|gaseous|solid state|solution|colligative|equilibri|ionic|thermo|enthalpy|entropy|electrochem|kinetics|surface|redox|physical)/.test(c)) {
      return 'Physical Chemistry';
    }
    return 'General Chemistry';
  }

  return 'General';
}

/**
 * Merges imported question remarks, reason tags, bookmarks, and toRevise flags into existing MistakeMeta records
 * without overwriting non-empty local remarks when the imported value is blank.
 */
export function mergeImportedMetaEntries(
  existingMeta: MistakeMeta[],
  patches: ImportedMetaPatch[],
  nowMs: number = Date.now()
): MistakeMeta[] {
  const existingMap = new Map(existingMeta.map((m) => [m.metaId, m]));
  const updated: MistakeMeta[] = [];

  for (const patch of patches) {
    const testId = patch.testId.trim();
    const questionId = patch.questionId.trim();
    if (!testId || !questionId) continue;
    const cleanRemark = typeof patch.remark === 'string' ? patch.remark.trim() : '';
    const hasReason = Boolean(patch.reasonTag);
    const hasBookmark = typeof patch.bookmarked === 'boolean';
    const normalizedPatchStar = normalizeStarRating(patch.starRating);
    const hasPositiveStar = normalizedPatchStar !== undefined && normalizedPatchStar > 0;
    const hasToRevise = Boolean(patch.toRevise);

    if (!cleanRemark && !hasReason && !patch.bookmarked && !hasPositiveStar && !hasToRevise) continue;

    const metaId = buildMistakeMetaId(testId, questionId);
    const prev = existingMap.get(metaId);
    const prevRemark = getEffectiveRemark(prev).trim();
    const nextRemark = cleanRemark || prevRemark;
    const nextReasonTag = patch.reasonTag ?? prev?.reasonTag;
    const prevStar = resolveStarRating(prev);
    let nextStarRating: StarRating = prevStar;
    if (normalizedPatchStar !== undefined) {
      nextStarRating = Math.max(prevStar, normalizedPatchStar) as StarRating;
    } else if (hasBookmark && patch.bookmarked) {
      nextStarRating = prevStar > 0 ? prevStar : 3;
    }
    const nextBookmarked = nextStarRating > 0;
    const includeStarField =
      nextStarRating > 0 || prev?.starRating !== undefined || normalizedPatchStar !== undefined;
    const nextSrs = hasToRevise
      ? prev?.srs
        ? { ...prev.srs, enabled: true, dueAt: Math.min(prev.srs.dueAt, nowMs) }
        : createInitialSrsState(nowMs)
      : prev?.srs;

    const next: MistakeMeta = {
      metaId,
      testId,
      questionId,
      bookmarked: nextBookmarked,
      ...(includeStarField ? { starRating: nextStarRating } : {}),
      ...(typeof prev?.syllabusPending === 'boolean'
        ? { syllabusPending: prev.syllabusPending }
        : {}),
      mastered: hasToRevise ? false : (prev?.mastered ?? false),
      note: nextRemark,
      ...(nextReasonTag ? { reasonTag: nextReasonTag } : {}),
      ...(nextRemark ? { remark: nextRemark } : {}),
      ...(nextSrs ? { srs: nextSrs } : {}),
      updatedAt: nowMs,
    };

    existingMap.set(metaId, next);
    updated.push(next);
  }

  return updated;
}

/**
 * Builds a self-contained runnable TestPaper for re-attempting selected mistake/skipped questions.
 * Preserves passages, marking rules, solutions, and subjects cleanly.
 */
export function buildReattemptPaper(params: {
  items: MistakeNotebookItem[];
  title: string;
  durationMinutes?: number | null;
  tags?: string[];
  nowMs?: number;
}): TestPaper {
  const { items, title, durationMinutes = null, tags = ['Re-attempt'], nowMs = Date.now() } = params;
  if (items.length === 0) {
    throw new Error('Select at least one question to start a re-attempt drill.');
  }

  const subjects: string[] = [];
  const seenSubjects = new Set<string>();
  const questions: Question[] = [];
  let mcqCount = 0;
  let msqCount = 0;
  let numericalCount = 0;
  let textCount = 0;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const srcQ = item.question;
    const subject = srcQ.subject || item.subject || 'General';
    if (subject && !seenSubjects.has(subject)) {
      seenSubjects.add(subject);
      subjects.push(subject);
    }

    const passageFromPaper =
      srcQ.passageHtml ||
      (srcQ.passageId && item.sourcePaper.passages?.[srcQ.passageId]?.html) ||
      undefined;

    const resolvedRule = resolveQuestionMarkingScheme(srcQ, item.sourcePaper);
    const clonedQ: Question = {
      ...srcQ,
      id: `${item.metaId}__r${i + 1}`,
      qNo: i + 1,
      subject,
      section: srcQ.section || 'A',
      sourceTag: item.paperTitle,
      markingScheme: resolvedRule,
      marks: resolvedRule.correct,
      negativeMarks: resolvedRule.wrong,
      originMetaId: item.metaId,
      originTestId: item.testId,
      originQuestionId: item.questionId,
      ...(passageFromPaper ? { passageHtml: passageFromPaper, passageId: undefined } : {}),
    };

    if (clonedQ.type === 'MCQ') mcqCount += 1;
    else if (clonedQ.type === 'MSQ') msqCount += 1;
    else if (clonedQ.type === 'NUMERICAL') numericalCount += 1;
    else if (clonedQ.type === 'TEXT') textCount += 1;

    questions.push(clonedQ);
  }

  const baseScheme = items[0].sourcePaper.markingScheme;
  const maxMarks = computePaperMaxMarks(questions, undefined, baseScheme);
  const testId = `REATTEMPT-${nowMs}`;

  return {
    testId,
    title: title.trim() || `Re-attempt Drill (${questions.length} Qs)`,
    subtitle: `Targeted practice built from ${questions.length} saved mistake/skipped question${questions.length === 1 ? '' : 's'}`,
    examType: 'Re-attempt',
    tags,
    durationMinutes: durationMinutes && durationMinutes > 0 ? Math.round(durationMinutes) : null,
    subjects,
    hasSubjects: subjects.length > 0 && !(subjects.length === 1 && subjects[0] === 'General'),
    markingScheme: baseScheme,
    allowCalculator: items.some((i) => Boolean(i.sourcePaper.allowCalculator)),
    questions,
    importedAt: nowMs,
    totalMarks: maxMarks,
    maxMarks,
    mcqCount,
    msqCount,
    numericalCount,
    textCount,
  };
}

export interface DailyDrillQueueItem {
  item: MistakeNotebookItem;
  priorityScore: number;
  reason: 'Repeat miss' | 'Starred' | 'Due for review' | 'Recent wrong' | 'Skipped';
  daysSinceLastAttempt: number;
}

export interface DailyDrillQueueSummary {
  dueItems: DailyDrillQueueItem[];
  totalUnmastered: number;
  repeatMissCount: number;
  starredDueCount: number;
  overdueCount: number;
}

/**
 * Ranks unmastered mistake notebook items into a spaced-repetition daily drill queue.
 * Prioritizes unresolved wrong answers, repeat misses, starred questions, and older stale items.
 */
export function computeDailyDrillQueue(
  items: MistakeNotebookItem[],
  opts: { maxItems?: number; nowMs?: number } = {}
): DailyDrillQueueSummary {
  const maxItems = Math.max(1, opts.maxItems ?? 10);
  const nowMs = opts.nowMs ?? Date.now();

  const ranked: DailyDrillQueueItem[] = [];
  let repeatMissCount = 0;
  let starredDueCount = 0;
  let overdueCount = 0;

  for (const item of items) {
    if (item.mastered || item.syllabusPending) continue;

    const daysSince = Math.max(0, (nowMs - item.lastAttemptAt) / DAY_MS);
    let score = 0;

    if (item.latestStatus === 'wrong') score += 40;
    else if (item.latestStatus === 'partial') score += 28;
    else if (item.latestStatus === 'unattempted') score += 16;
    else score += 6;

    if (item.timesMissed >= 2) {
      score += Math.min(36, (item.timesMissed - 1) * 14);
      repeatMissCount += 1;
    }
    const effectiveStar = item.starRating ?? (item.bookmarked ? 3 : 0);
    score += getSrsProfileForStarRating(effectiveStar).priorityBoost;
    if (item.bookmarked) {
      starredDueCount += 1;
    }

    if (daysSince >= 7) {
      score += 24;
      overdueCount += 1;
    } else if (daysSince >= 3) {
      score += 14;
      overdueCount += 1;
    } else if (daysSince >= 1) {
      score += 6;
    }

    let reason: DailyDrillQueueItem['reason'];
    if (item.timesMissed >= 2) reason = 'Repeat miss';
    else if (item.bookmarked) reason = 'Starred';
    else if (daysSince >= 3) reason = 'Due for review';
    else if (item.latestStatus === 'wrong' || item.latestStatus === 'partial') reason = 'Recent wrong';
    else reason = 'Skipped';

    ranked.push({
      item,
      priorityScore: Math.round(score),
      reason,
      daysSinceLastAttempt: Math.floor(daysSince),
    });
  }

  ranked.sort(
    (a, b) =>
      b.priorityScore - a.priorityScore ||
      a.item.lastAttemptAt - b.item.lastAttemptAt ||
      a.item.qNo - b.item.qNo
  );

  return {
    dueItems: ranked.slice(0, maxItems),
    totalUnmastered: ranked.length,
    repeatMissCount,
    starredDueCount,
    overdueCount,
  };
}
