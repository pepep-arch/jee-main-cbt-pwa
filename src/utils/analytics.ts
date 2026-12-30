import type {
  ChapterStats,
  ExamAttempt,
  SubjectStats,
  TopicStats,
} from '../types/exam';
import { getSubjectTimeSinkThresholdSec } from './insights';

export type MasteryBand = 'weak' | 'developing' | 'strong' | 'unattempted';
export type AnalysisTimeWindow = 'all' | 'last_5' | 'last_30_days';

export const DEFAULT_FAST_SLOW_THRESHOLD_SEC = 120;
const DAY_MS = 86_400_000;
const ANALYTICS_CACHE_MAX_ENTRIES = 24;

export interface CrossAttemptSubjectTrendPoint {
  attemptId: string;
  paperTitle: string;
  submittedAt: number;
  score: number;
  maxMarks: number;
  scorePercent: number;
  accuracy: number;
  correct: number;
  wrong: number;
  partial?: number;
  unattempted: number;
  activeTimeSeconds: number;
}

export interface AggregatedSubjectRow extends SubjectStats {
  attemptsCount: number;
  scorePercent: number;
  avgTimePerQuestionSec: number;
  totalQuestions: number;
  band: MasteryBand;
  /** Recent-half minus earlier-half accuracy (percentage points), null if < 2 attempts. */
  accuracyDelta: number | null;
  trend: CrossAttemptSubjectTrendPoint[];
}

export interface AggregatedChapterRow extends ChapterStats {
  normalizedKey: string;
  questionsCount: number;
  scorePercent: number;
  avgTimePerQuestionSec: number;
  /** Average active time spent on attempted questions (excludes 0s skips). */
  avgTimePerAttemptedSec?: number;
  band: MasteryBand;
  /** Recent-half minus earlier-half accuracy (percentage points), null if < 2 attempts. */
  accuracyDelta: number | null;
}

export interface AggregatedTopicRow extends TopicStats {
  normalizedChapterKey: string;
  questionsCount: number;
  scorePercent: number;
  avgTimePerQuestionSec: number;
  band: MasteryBand;
}

export interface SubjectNegativeLeakRow {
  subject: string;
  marksLost: number;
  wrongNegativeCount: number;
  wrongTotalCount: number;
  currentScore: number;
  potentialScore: number;
  maxMarks: number;
}

export interface NegativeMarkingLeakSummary {
  totalMarksLost: number;
  wrongNegativeCount: number;
  wrongTotalCount: number;
  currentScore: number;
  potentialScoreWithoutNegatives: number;
  worstSubject: SubjectNegativeLeakRow | null;
  perSubject: SubjectNegativeLeakRow[];
}

export interface SpeedAccuracyQuadrantSummary {
  thresholdSeconds: number;
  fastCorrect: number;
  slowCorrect: number;
  fastWrong: number;
  slowWrong: number;
  totalClassified: number;
}

export interface CrossAttemptAnalytics {
  attemptCount: number;
  totalQuestionsPracticed: number;
  avgScorePercent: number;
  bestScorePercent: number;
  avgAccuracy: number;
  totalActiveTimeSeconds: number;
  totalRightToWrong: number;
  totalWrongToRight: number;
  avgCorrectTimeSec: number | null;
  avgWrongTimeSec: number | null;
  subjects: string[];
  subjectRows: AggregatedSubjectRow[];
  chapterRows: AggregatedChapterRow[];
  topicRows: AggregatedTopicRow[];
  weakestChapter: AggregatedChapterRow | null;
  weakestTopic: AggregatedTopicRow | null;
  negativeLeak: NegativeMarkingLeakSummary;
  quadrants: SpeedAccuracyQuadrantSummary;
  quadrantsBySubject: Record<string, SpeedAccuracyQuadrantSummary>;
}

const LOWERCASE_WORDS = new Set(['and', 'of', 'in', 'on', 'to', 'for', 'the', 'with', 'at', 'by']);
const ACRONYM_MAP: Record<string, string> = {
  '3d': '3D',
  em: 'EM',
  emi: 'EMI',
  shm: 'SHM',
  ktg: 'KTG',
  ac: 'AC',
  dc: 'DC',
  goc: 'GOC',
  aod: 'AOD',
  nlm: 'NLM',
  wep: 'WEP',
  pnc: 'P&C',
  ph: 'pH',
  s: 's',
  p: 'p',
  d: 'd',
  f: 'f',
};

/**
 * Canonical JEE chapter alias map: normalized key -> canonical merged key.
 */
const CHAPTER_ALIAS_MAP: Record<string, string> = {
  '3d geometry': 'three dimensional geometry',
  '3 d geometry': 'three dimensional geometry',
  'three dimensional geometry': 'three dimensional geometry',
  '3 dimensional geometry': 'three dimensional geometry',
  'geometry 3d': 'three dimensional geometry',

  'p and c': 'permutations and combinations',
  pnc: 'permutations and combinations',
  'permutation and combination': 'permutations and combinations',
  'permutation and combinations': 'permutations and combinations',
  'permutations and combination': 'permutations and combinations',
  'permutations and combinations': 'permutations and combinations',

  'em waves': 'electromagnetic waves',
  'em wave': 'electromagnetic waves',
  'e m waves': 'electromagnetic waves',
  'electromagnetic wave': 'electromagnetic waves',
  'electromagnetic waves': 'electromagnetic waves',

  goc: 'general organic chemistry',
  'general organic chemistry': 'general organic chemistry',
  'basic concepts of organic chemistry': 'general organic chemistry',
  'organic chemistry basic principles': 'general organic chemistry',

  aod: 'applications of derivatives',
  'application of derivative': 'applications of derivatives',
  'application of derivatives': 'applications of derivatives',
  'applications of derivative': 'applications of derivatives',
  'applications of derivatives': 'applications of derivatives',

  emi: 'electromagnetic induction',
  'electromagnetic induction': 'electromagnetic induction',

  ac: 'alternating current',
  'alternating current': 'alternating current',
  'alternating currents': 'alternating current',

  shm: 'simple harmonic motion',
  'simple harmonic motion': 'simple harmonic motion',
  'oscillations and shm': 'simple harmonic motion',

  ktg: 'kinetic theory of gases',
  'kinetic theory': 'kinetic theory of gases',
  'kinetic theory of gases': 'kinetic theory of gases',

  nlm: 'laws of motion',
  'newtons laws of motion': 'laws of motion',
  'newton laws of motion': 'laws of motion',
  'laws of motion': 'laws of motion',

  wep: 'work energy and power',
  'work energy power': 'work energy and power',
  'work energy and power': 'work energy and power',

  com: 'centre of mass',
  'center of mass': 'centre of mass',
  'centre of mass': 'centre of mass',
  'centre of mass and collision': 'centre of mass',
  'center of mass and collisions': 'centre of mass',

  'sequence and series': 'sequences and series',
  'sequences and series': 'sequences and series',

  'p block': 'p block elements',
  'p block elements': 'p block elements',
  's block': 's block elements',
  's block elements': 's block elements',
  'd and f block': 'd and f block elements',
  'd f block elements': 'd and f block elements',
  'd and f block elements': 'd and f block elements',

  'matrix and determinant': 'matrices and determinants',
  'matrix and determinants': 'matrices and determinants',
  'matrices and determinant': 'matrices and determinants',
  'matrices and determinants': 'matrices and determinants',

  'straight line': 'straight lines',
  'straight lines': 'straight lines',

  vector: 'vectors',
  vectors: 'vectors',
  'vector algebra': 'vectors',

  'complex number': 'complex numbers',
  'complex numbers': 'complex numbers',

  'conic section': 'conic sections',
  'conic sections': 'conic sections',

  'quadratic equation': 'quadratic equations',
  'quadratic equations': 'quadratic equations',

  'differential equation': 'differential equations',
  'differential equations': 'differential equations',

  'units and dimension': 'units and dimensions',
  'units and dimensions': 'units and dimensions',
  'units and measurements': 'units and dimensions',

  'area under curve': 'area under curves',
  'area under the curve': 'area under curves',
  'area under curves': 'area under curves',

  'ray optics': 'ray optics',
  'geometrical optics': 'ray optics',
  'ray optics and optical instruments': 'ray optics',

  'alcohol phenol and ether': 'alcohols phenols and ethers',
  'alcohols phenols and ethers': 'alcohols phenols and ethers',

  'aldehydes and ketones': 'aldehydes and ketones',
  'aldehydes ketones and carboxylic acids': 'aldehydes and ketones',

  haloalkanes: 'haloalkanes and haloarenes',
  'haloalkanes and haloarenes': 'haloalkanes and haloarenes',

  'chemical bonding': 'chemical bonding',
  'chemical bonding and molecular structure': 'chemical bonding',

  'coordination compound': 'coordination compounds',
  'coordination compounds': 'coordination compounds',
};

/**
 * Pure helper to normalize JEE chapter/topic names into a canonical merge key.
 * Collapses whitespace, normalizes `&` <-> `and`, removes punctuation noise, and maps aliases.
 */
export function normalizeChapterKey(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/\s*&\s*/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[-,/|:;()]+/g, ' ')
    .replace(/\.+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';
  return CHAPTER_ALIAS_MAP[cleaned] ?? cleaned;
}

/**
 * Produces a clean Title Case display label while preserving common JEE acronyms & conjunctions.
 */
export function formatChapterDisplayLabel(raw: string): string {
  const collapsed = raw.trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';

  return collapsed
    .split(' ')
    .map((word, index) => {
      const bare = word.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      if (word === '&') return '&';
      if (index > 0 && LOWERCASE_WORDS.has(bare)) return bare;
      if (ACRONYM_MAP[bare] && word.length <= 4) {
        return ACRONYM_MAP[bare];
      }
      // Keep mixed-case words like "p-Block" or "d-Block" clean
      if (/^[spdf]-[a-z]/i.test(word)) {
        return `${word[0].toLowerCase()}-${word[2].toUpperCase()}${word.slice(3).toLowerCase()}`;
      }
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

function isLikelyAbbreviation(label: string): boolean {
  const compact = label.trim();
  if (compact.length <= 4) return true;
  if (/^(p\s*&\s*c|em\s+waves?|3d\s+)/i.test(compact)) return false;
  return compact === compact.toUpperCase() && compact.length <= 6;
}

/**
 * Picks the cleanest readable display label when merging two chapter name variants.
 */
export function pickPreferredChapterLabel(existing: string, candidate: string): string {
  const a = existing.trim();
  const b = candidate.trim();
  if (!a) return formatChapterDisplayLabel(b);
  if (!b) return a;

  const aAbbr = isLikelyAbbreviation(a);
  const bAbbr = isLikelyAbbreviation(b);
  if (aAbbr && !bAbbr) return formatChapterDisplayLabel(b);
  if (!aAbbr && bAbbr) return a;

  // Prefer the version using '&' cleanly when otherwise similar (e.g. "Permutations & Combinations")
  const aNorm = a.toLowerCase().replace(/\s*&\s*/g, ' and ').replace(/[-,]/g, ' ').replace(/\s+/g, ' ');
  const bNorm = b.toLowerCase().replace(/\s*&\s*/g, ' and ').replace(/[-,]/g, ' ').replace(/\s+/g, ' ');
  if (aNorm === bNorm) {
    // Prefer existing if already well-cased; otherwise prefer the candidate
    if (a.includes('&') && !b.includes('&')) return a;
    if (b.includes('&') && !a.includes('&')) return b;
    return a;
  }

  return b.length > a.length ? formatChapterDisplayLabel(b) : a;
}

/**
 * Filters any dated items according to the selected Analysis time window.
 */
export function filterByTimeWindow<T>(
  items: T[],
  window: AnalysisTimeWindow,
  getDateMs: (item: T) => number,
  nowMs: number = Date.now()
): T[] {
  if (window === 'all' || items.length === 0) return items;
  if (window === 'last_5') {
    return [...items].sort((a, b) => getDateMs(b) - getDateMs(a)).slice(0, 5);
  }
  const cutoff = nowMs - 30 * DAY_MS;
  return items.filter((item) => getDateMs(item) >= cutoff);
}

/**
 * Filters CBT attempts and Offline analyses together under one shared time window,
 * so `Last 5 Tests` selects the 5 most recent tests across BOTH sources combined.
 */
export function filterCombinedByTimeWindow<TAttempt extends { submittedAt: number }, TOffline extends { testDate: number }>(
  attempts: TAttempt[],
  offlineAnalyses: TOffline[],
  window: AnalysisTimeWindow,
  nowMs: number = Date.now()
): { attempts: TAttempt[]; offlineAnalyses: TOffline[] } {
  if (window === 'all') {
    return { attempts, offlineAnalyses };
  }
  if (window === 'last_30_days') {
    const cutoff = nowMs - 30 * DAY_MS;
    return {
      attempts: attempts.filter((a) => a.submittedAt >= cutoff),
      offlineAnalyses: offlineAnalyses.filter((o) => o.testDate >= cutoff),
    };
  }
  // last_5: rank combined pool by date descending and preserve up to 5 most recent
  const combined: Array<
    | { kind: 'cbt'; dateMs: number; item: TAttempt }
    | { kind: 'offline'; dateMs: number; item: TOffline }
  > = [
    ...attempts.map((item) => ({ kind: 'cbt' as const, dateMs: item.submittedAt, item })),
    ...offlineAnalyses.map((item) => ({ kind: 'offline' as const, dateMs: item.testDate, item })),
  ];
  combined.sort((a, b) => b.dateMs - a.dateMs);
  const picked = combined.slice(0, 5);
  const outAttempts: TAttempt[] = [];
  const outOffline: TOffline[] = [];
  for (const entry of picked) {
    if (entry.kind === 'cbt') outAttempts.push(entry.item);
    else outOffline.push(entry.item);
  }
  return { attempts: outAttempts, offlineAnalyses: outOffline };
}

export function classifyMasteryBand(accuracy: number, attemptedCount: number): MasteryBand {
  if (attemptedCount <= 0) return 'unattempted';
  if (accuracy < 50) return 'weak';
  if (accuracy < 75) return 'developing';
  return 'strong';
}

export function masteryBandLabel(band: MasteryBand): string {
  switch (band) {
    case 'weak':
      return 'Needs Focus';
    case 'developing':
      return 'Improving';
    case 'strong':
      return 'Strong';
    case 'unattempted':
      return 'Untested';
  }
}

/**
 * Computes recent-half minus earlier-half accuracy delta (percentage points).
 * Returns null if there are fewer than 2 attempts with attempted questions.
 */
export function computeAccuracyDelta(
  points: Array<{ correct: number; attempted: number }>
): number | null {
  const valid = points.filter((p) => p.attempted > 0);
  if (valid.length < 2) return null;

  const mid = Math.floor(valid.length / 2);
  let earlyCorrect = 0;
  let earlyAttempted = 0;
  for (let i = 0; i < mid; i += 1) {
    earlyCorrect += valid[i].correct;
    earlyAttempted += valid[i].attempted;
  }

  let recentCorrect = 0;
  let recentAttempted = 0;
  for (let i = mid; i < valid.length; i += 1) {
    recentCorrect += valid[i].correct;
    recentAttempted += valid[i].attempted;
  }

  if (earlyAttempted <= 0 || recentAttempted <= 0) return null;
  const earlyAcc = (earlyCorrect / earlyAttempted) * 100;
  const recentAcc = (recentCorrect / recentAttempted) * 100;
  return Number((recentAcc - earlyAcc).toFixed(1));
}

function finalizeRowsWithBand<
  T extends {
    correct: number;
    wrong: number;
    partial: number;
    unattempted: number;
    score: number;
    maxMarks: number;
    activeTimeSeconds: number;
  },
>(row: T) {
  const attempted = row.correct + row.wrong + row.partial;
  const questionsCount = attempted + row.unattempted;
  const accuracy = attempted > 0 ? Number(((row.correct / attempted) * 100).toFixed(1)) : 0;
  const scorePercent =
    row.maxMarks > 0 ? Number(((row.score / row.maxMarks) * 100).toFixed(1)) : 0;
  const avgTimePerQuestionSec =
    questionsCount > 0 ? Math.round(row.activeTimeSeconds / questionsCount) : 0;
  return {
    ...row,
    questionsCount,
    accuracy,
    scorePercent,
    avgTimePerQuestionSec,
    band: classifyMasteryBand(accuracy, attempted),
  };
}

function createEmptyQuadrant(thresholdSeconds: number): SpeedAccuracyQuadrantSummary {
  return {
    thresholdSeconds,
    fastCorrect: 0,
    slowCorrect: 0,
    fastWrong: 0,
    slowWrong: 0,
    totalClassified: 0,
  };
}

/**
 * Lightweight object-reference identity table so repeated analytics calls over the same
 * attempt objects (even in newly filtered arrays) hit the LRU cache in O(attempts)
 * without touching HTML stems, options, or base64 diagrams.
 */
const objectRefIds = new WeakMap<object, number>();
let nextObjectRefId = 1;

export function getLightweightRefId(obj: object): number {
  let id = objectRefIds.get(obj);
  if (id === undefined) {
    id = nextObjectRefId++;
    objectRefIds.set(obj, id);
  }
  return id;
}

export function buildAttemptsCacheKey(attempts: ExamAttempt[]): string {
  if (attempts.length === 0) return 'empty';
  let key = '';
  for (let i = 0; i < attempts.length; i += 1) {
    const a = attempts[i];
    if (i > 0) key += '|';
    key += `${getLightweightRefId(a)}:${a.submittedAt}:${a.totalScore}:${a.accuracy}:${a.questionTelemetry.length}:${a.includeInAnalysis === false ? 0 : 1}`;
  }
  return key;
}

const analyticsCache = new Map<string, CrossAttemptAnalytics>();

export function clearAnalyticsCache(): void {
  analyticsCache.clear();
}

/**
 * Reads subject names strictly from lightweight metadata — never scans raw question HTML/base64.
 */
function getLightweightAttemptSubjects(att: ExamAttempt): string[] {
  if (att.subjects && att.subjects.length > 0) return att.subjects;
  if (att.subjectStats && att.subjectStats.length > 0) {
    return att.subjectStats.map((s) => s.subject).filter(Boolean);
  }
  if (att.paperSnapshot?.subjects && att.paperSnapshot.subjects.length > 0) {
    return att.paperSnapshot.subjects;
  }
  return [];
}

/**
 * Computes overall and subject-wise chapter/topic analytics, trend deltas,
 * negative-marking leaks, and speed-vs-accuracy quadrants in a SINGLE pass.
 * Memoized with a bounded LRU cache keyed by lightweight attempt metadata.
 */
export function computeCrossAttemptAnalytics(
  attempts: ExamAttempt[],
  options?: { speedThresholdSeconds?: number }
): CrossAttemptAnalytics {
  const speedThreshold = options?.speedThresholdSeconds ?? DEFAULT_FAST_SLOW_THRESHOLD_SEC;

  if (attempts.length === 0) {
    return {
      attemptCount: 0,
      totalQuestionsPracticed: 0,
      avgScorePercent: 0,
      bestScorePercent: 0,
      avgAccuracy: 0,
      totalActiveTimeSeconds: 0,
      totalRightToWrong: 0,
      totalWrongToRight: 0,
      avgCorrectTimeSec: null,
      avgWrongTimeSec: null,
      subjects: [],
      subjectRows: [],
      chapterRows: [],
      topicRows: [],
      weakestChapter: null,
      weakestTopic: null,
      negativeLeak: {
        totalMarksLost: 0,
        wrongNegativeCount: 0,
        wrongTotalCount: 0,
        currentScore: 0,
        potentialScoreWithoutNegatives: 0,
        worstSubject: null,
        perSubject: [],
      },
      quadrants: createEmptyQuadrant(speedThreshold),
      quadrantsBySubject: {},
    };
  }

  const cacheKey = `${speedThreshold}::${buildAttemptsCacheKey(attempts)}`;
  const cached = analyticsCache.get(cacheKey);
  if (cached) {
    // Refresh LRU position
    analyticsCache.delete(cacheKey);
    analyticsCache.set(cacheKey, cached);
    return cached;
  }

  const chronological = [...attempts].sort((a, b) => a.submittedAt - b.submittedAt);

  const subjectOrder: string[] = [];
  const seenSubjects = new Set<string>();
  const subjectMap = new Map<
    string,
    {
      subject: string;
      score: number;
      maxMarks: number;
      correct: number;
      wrong: number;
      partial: number;
      unattempted: number;
      activeTimeSeconds: number;
      attemptsCount: number;
      negMarksLost: number;
      wrongNegCount: number;
      wrongTotalCount: number;
      trend: CrossAttemptSubjectTrendPoint[];
      quadrants: SpeedAccuracyQuadrantSummary;
    }
  >();

  const canonicalSubjectKey = (subj: string): string => {
    const lower = (subj.trim() || 'General').toLowerCase();
    if (lower === 'maths' || lower === 'math' || lower === 'mathematics') return 'mathematics';
    if (lower === 'phy' || lower === 'physics') return 'physics';
    if (lower === 'chem' || lower === 'chemistry') return 'chemistry';
    return lower;
  };

  const ensureSubjectBucket = (subj: string) => {
    const clean = subj.trim() || 'General';
    const key = canonicalSubjectKey(clean);
    if (!seenSubjects.has(key)) {
      seenSubjects.add(key);
      subjectOrder.push(clean);
    }
    let bucket = subjectMap.get(key);
    if (!bucket) {
      bucket = {
        subject: clean,
        score: 0,
        maxMarks: 0,
        correct: 0,
        wrong: 0,
        partial: 0,
        unattempted: 0,
        activeTimeSeconds: 0,
        attemptsCount: 0,
        negMarksLost: 0,
        wrongNegCount: 0,
        wrongTotalCount: 0,
        trend: [],
        quadrants: createEmptyQuadrant(speedThreshold),
      };
      subjectMap.set(key, bucket);
    }
    return bucket;
  };

  type ChapterBucket = ChapterStats & {
    normalizedKey: string;
    attemptedActiveTimeSeconds: number;
    attemptSeries: Map<number, { correct: number; attempted: number }>;
  };

  const chapterMap = new Map<string, ChapterBucket>();
  const topicMap = new Map<string, TopicStats & { normalizedChapterKey: string }>();

  let totalQuestionsPracticed = 0;
  let totalScoreSum = 0;
  let scorePctSum = 0;
  let bestScorePercent = Number.NEGATIVE_INFINITY;
  let accuracySum = 0;
  let totalActiveTimeSeconds = 0;
  let totalRightToWrong = 0;
  let totalWrongToRight = 0;
  let correctTimeSum = 0;
  let correctTimeCount = 0;
  let wrongTimeSum = 0;
  let wrongTimeCount = 0;

  let totalNegMarksLost = 0;
  let totalWrongNegCount = 0;
  let totalWrongCountFromTelemetry = 0;
  const overallQuadrants = createEmptyQuadrant(speedThreshold);

  for (let attIdx = 0; attIdx < chronological.length; attIdx += 1) {
    const att = chronological[attIdx];
    totalScoreSum += att.totalScore;
    const attPct = att.maxMarks > 0 ? (att.totalScore / att.maxMarks) * 100 : 0;
    scorePctSum += attPct;
    if (attPct > bestScorePercent) bestScorePercent = attPct;
    accuracySum += att.accuracy;

    const behavior = att.behaviorSummary;
    if (behavior) {
      totalRightToWrong += behavior.rightToWrongSwitches;
      totalWrongToRight += behavior.wrongToRightSwitches;
    }

    const attSubjects = getLightweightAttemptSubjects(att);
    const perAttemptSubjSeen = new Set<string>();
    for (const s of attSubjects) {
      const clean = s.trim();
      if (!clean) continue;
      const key = canonicalSubjectKey(clean);
      if (!seenSubjects.has(key)) {
        seenSubjects.add(key);
        subjectOrder.push(clean);
      }
    }

    for (const sStat of att.subjectStats) {
      const bucket = ensureSubjectBucket(sStat.subject);
      bucket.score = Number((bucket.score + sStat.score).toFixed(2));
      bucket.maxMarks = Number((bucket.maxMarks + sStat.maxMarks).toFixed(2));
      bucket.correct += sStat.correct;
      bucket.wrong += sStat.wrong;
      bucket.partial += sStat.partial ?? 0;
      bucket.unattempted += sStat.unattempted;
      bucket.activeTimeSeconds += sStat.activeTimeSeconds;
      if (!perAttemptSubjSeen.has(bucket.subject)) {
        perAttemptSubjSeen.add(bucket.subject);
        bucket.attemptsCount += 1;
      }
      bucket.trend.push({
        attemptId: att.attemptId,
        paperTitle: att.paperTitle,
        submittedAt: att.submittedAt,
        score: sStat.score,
        maxMarks: sStat.maxMarks,
        scorePercent:
          sStat.maxMarks > 0 ? Number(((sStat.score / sStat.maxMarks) * 100).toFixed(1)) : 0,
        accuracy: sStat.accuracy,
        correct: sStat.correct,
        wrong: sStat.wrong,
        partial: sStat.partial ?? 0,
        unattempted: sStat.unattempted,
        activeTimeSeconds: sStat.activeTimeSeconds,
      });
    }

    const telemetry = att.questionTelemetry;
    for (let qIdx = 0; qIdx < telemetry.length; qIdx += 1) {
      const row = telemetry[qIdx];
      const activeSec = Math.max(0, row.activeTimeSeconds);
      totalQuestionsPracticed += 1;
      totalActiveTimeSeconds += activeSec;

      const subject = row.subject?.trim() || 'General';
      const sBucket = ensureSubjectBucket(subject);
      const rowThreshold = getSubjectTimeSinkThresholdSec(subject);

      if (row.status === 'correct') {
        correctTimeSum += activeSec;
        correctTimeCount += 1;
        overallQuadrants.totalClassified += 1;
        sBucket.quadrants.totalClassified += 1;
        if (activeSec <= rowThreshold) {
          overallQuadrants.fastCorrect += 1;
          sBucket.quadrants.fastCorrect += 1;
        } else {
          overallQuadrants.slowCorrect += 1;
          sBucket.quadrants.slowCorrect += 1;
        }
      } else if (row.status === 'wrong') {
        wrongTimeSum += activeSec;
        wrongTimeCount += 1;
        totalWrongCountFromTelemetry += 1;
        sBucket.wrongTotalCount += 1;
        if (row.marks < 0) {
          const loss = Math.abs(row.marks);
          totalNegMarksLost += loss;
          totalWrongNegCount += 1;
          sBucket.negMarksLost += loss;
          sBucket.wrongNegCount += 1;
        }
        overallQuadrants.totalClassified += 1;
        sBucket.quadrants.totalClassified += 1;
        if (activeSec <= rowThreshold) {
          overallQuadrants.fastWrong += 1;
          sBucket.quadrants.fastWrong += 1;
        } else {
          overallQuadrants.slowWrong += 1;
          sBucket.quadrants.slowWrong += 1;
        }
      }

      const maxMarks = typeof row.maxMarks === 'number' ? row.maxMarks : 4;
      const chapRaw = row.chapter?.trim();
      const topicRaw = row.topic?.trim();
      const normChapKey = chapRaw ? normalizeChapterKey(chapRaw) : '';

      if (chapRaw && normChapKey) {
        const cKey = `${canonicalSubjectKey(subject)}::${normChapKey}`;
        let cEntry = chapterMap.get(cKey);
        if (!cEntry) {
          cEntry = {
            normalizedKey: normChapKey,
            subject,
            chapter: chapRaw,
            score: 0,
            maxMarks: 0,
            correct: 0,
            wrong: 0,
            partial: 0,
            unattempted: 0,
            accuracy: 0,
            activeTimeSeconds: 0,
            attemptedActiveTimeSeconds: 0,
            attemptSeries: new Map(),
          };
          chapterMap.set(cKey, cEntry);
        } else if (cEntry.chapter !== chapRaw) {
          cEntry.chapter = pickPreferredChapterLabel(cEntry.chapter, chapRaw);
        }
        cEntry.score = Number((cEntry.score + row.marks).toFixed(2));
        cEntry.maxMarks = Number((cEntry.maxMarks + maxMarks).toFixed(2));
        cEntry.activeTimeSeconds += activeSec;
        if (row.status === 'correct') cEntry.correct += 1;
        else if (row.status === 'partial') cEntry.partial += 1;
        else if (row.status === 'wrong') cEntry.wrong += 1;
        else cEntry.unattempted += 1;

        if (row.status === 'correct' || row.status === 'wrong' || row.status === 'partial') {
          cEntry.attemptedActiveTimeSeconds += activeSec;
          const perAtt = cEntry.attemptSeries.get(attIdx) ?? { correct: 0, attempted: 0 };
          perAtt.attempted += 1;
          if (row.status === 'correct') perAtt.correct += 1;
          cEntry.attemptSeries.set(attIdx, perAtt);
        }
      }

      if (topicRaw) {
        const normTopicKey = normalizeChapterKey(topicRaw);
        if (!normTopicKey) continue;
        const tKey = `${canonicalSubjectKey(subject)}::${normChapKey}::${normTopicKey}`;
        let tEntry = topicMap.get(tKey);
        if (!tEntry) {
          tEntry = {
            subject,
            chapter: chapRaw || '',
            normalizedChapterKey: normChapKey,
            topic: topicRaw,
            score: 0,
            maxMarks: 0,
            correct: 0,
            wrong: 0,
            partial: 0,
            unattempted: 0,
            accuracy: 0,
            activeTimeSeconds: 0,
          };
          topicMap.set(tKey, tEntry);
        } else {
          if (chapRaw && tEntry.chapter !== chapRaw) {
            tEntry.chapter = pickPreferredChapterLabel(tEntry.chapter, chapRaw);
          }
          if (tEntry.topic !== topicRaw) {
            tEntry.topic = pickPreferredChapterLabel(tEntry.topic, topicRaw);
          }
        }
        tEntry.score = Number((tEntry.score + row.marks).toFixed(2));
        tEntry.maxMarks = Number((tEntry.maxMarks + maxMarks).toFixed(2));
        tEntry.activeTimeSeconds += activeSec;
        if (row.status === 'correct') tEntry.correct += 1;
        else if (row.status === 'partial') tEntry.partial += 1;
        else if (row.status === 'wrong') tEntry.wrong += 1;
        else tEntry.unattempted += 1;
      }
    }
  }

  const subjectRows: AggregatedSubjectRow[] = [];
  const perSubjectLeak: SubjectNegativeLeakRow[] = [];
  const quadrantsBySubject: Record<string, SpeedAccuracyQuadrantSummary> = {};

  for (const subj of subjectOrder) {
    const b = subjectMap.get(canonicalSubjectKey(subj));
    if (!b) continue;
    const fin = finalizeRowsWithBand(b);
    const deltaPoints = b.trend.map((pt) => ({
      correct: pt.correct,
      attempted: pt.correct + pt.wrong + (pt.partial ?? 0),
    }));
    subjectRows.push({
      subject: b.subject,
      score: b.score,
      maxMarks: b.maxMarks,
      correct: b.correct,
      wrong: b.wrong,
      partial: b.partial > 0 ? b.partial : undefined,
      unattempted: b.unattempted,
      accuracy: fin.accuracy,
      activeTimeSeconds: b.activeTimeSeconds,
      attemptsCount: b.attemptsCount,
      scorePercent: fin.scorePercent,
      avgTimePerQuestionSec: fin.avgTimePerQuestionSec,
      totalQuestions: fin.questionsCount,
      band: fin.band,
      accuracyDelta: computeAccuracyDelta(deltaPoints),
      trend: b.trend,
    });

    const lostRounded = Number(b.negMarksLost.toFixed(2));
    perSubjectLeak.push({
      subject: b.subject,
      marksLost: lostRounded,
      wrongNegativeCount: b.wrongNegCount,
      wrongTotalCount: b.wrongTotalCount,
      currentScore: b.score,
      potentialScore: Number((b.score + lostRounded).toFixed(2)),
      maxMarks: b.maxMarks,
    });

    quadrantsBySubject[b.subject] = b.quadrants;
  }

  perSubjectLeak.sort((a, b) => b.marksLost - a.marksLost || b.wrongNegativeCount - a.wrongNegativeCount);
  const worstSubject = perSubjectLeak[0] && perSubjectLeak[0].marksLost > 0 ? perSubjectLeak[0] : null;

  const chapterRows: AggregatedChapterRow[] = Array.from(chapterMap.values())
    .map((c) => {
      const fin = finalizeRowsWithBand(c);
      const attemptedCount = c.correct + c.wrong + c.partial;
      const avgTimePerAttemptedSec =
        attemptedCount > 0 ? Math.round(c.attemptedActiveTimeSeconds / attemptedCount) : 0;
      const orderedKeys = Array.from(c.attemptSeries.keys()).sort((a, b) => a - b);
      const series = orderedKeys.map((k) => c.attemptSeries.get(k)!);
      return {
        subject: fin.subject,
        chapter: fin.chapter,
        normalizedKey: c.normalizedKey,
        score: fin.score,
        maxMarks: fin.maxMarks,
        correct: fin.correct,
        wrong: fin.wrong,
        partial: fin.partial,
        unattempted: fin.unattempted,
        accuracy: fin.accuracy,
        activeTimeSeconds: fin.activeTimeSeconds,
        questionsCount: fin.questionsCount,
        scorePercent: fin.scorePercent,
        avgTimePerQuestionSec: fin.avgTimePerQuestionSec,
        avgTimePerAttemptedSec,
        band: fin.band,
        accuracyDelta: computeAccuracyDelta(series),
      };
    })
    .sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong || b.questionsCount - a.questionsCount);

  const topicRows: AggregatedTopicRow[] = Array.from(topicMap.values())
    .map((t) => {
      const fin = finalizeRowsWithBand(t);
      return {
        subject: fin.subject,
        chapter: fin.chapter,
        normalizedChapterKey: t.normalizedChapterKey,
        topic: fin.topic,
        score: fin.score,
        maxMarks: fin.maxMarks,
        correct: fin.correct,
        wrong: fin.wrong,
        partial: fin.partial,
        unattempted: fin.unattempted,
        accuracy: fin.accuracy,
        activeTimeSeconds: fin.activeTimeSeconds,
        questionsCount: fin.questionsCount,
        scorePercent: fin.scorePercent,
        avgTimePerQuestionSec: fin.avgTimePerQuestionSec,
        band: fin.band,
      };
    })
    .sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong || b.questionsCount - a.questionsCount);

  const attemptedChapters = chapterRows.filter((c) => c.correct + c.wrong + c.partial > 0);
  const attemptedTopics = topicRows.filter((t) => t.correct + t.wrong + t.partial > 0);

  const totalLossRounded = Number(totalNegMarksLost.toFixed(2));
  const currentScoreRounded = Number(totalScoreSum.toFixed(2));

  const result: CrossAttemptAnalytics = {
    attemptCount: attempts.length,
    totalQuestionsPracticed,
    avgScorePercent: Number((scorePctSum / attempts.length).toFixed(1)),
    bestScorePercent:
      Number.isFinite(bestScorePercent) ? Number(bestScorePercent.toFixed(1)) : 0,
    avgAccuracy: Number((accuracySum / attempts.length).toFixed(1)),
    totalActiveTimeSeconds,
    totalRightToWrong,
    totalWrongToRight,
    avgCorrectTimeSec: correctTimeCount > 0 ? Math.round(correctTimeSum / correctTimeCount) : null,
    avgWrongTimeSec: wrongTimeCount > 0 ? Math.round(wrongTimeSum / wrongTimeCount) : null,
    subjects: subjectRows.map((s) => s.subject),
    subjectRows,
    chapterRows,
    topicRows,
    weakestChapter: attemptedChapters.find((c) => c.accuracy < 100) ?? null,
    weakestTopic: attemptedTopics.find((t) => t.accuracy < 100) ?? null,
    negativeLeak: {
      totalMarksLost: totalLossRounded,
      wrongNegativeCount: totalWrongNegCount,
      wrongTotalCount: totalWrongCountFromTelemetry,
      currentScore: currentScoreRounded,
      potentialScoreWithoutNegatives: Number((currentScoreRounded + totalLossRounded).toFixed(2)),
      worstSubject,
      perSubject: perSubjectLeak,
    },
    quadrants: overallQuadrants,
    quadrantsBySubject,
  };

  if (analyticsCache.size >= ANALYTICS_CACHE_MAX_ENTRIES) {
    const oldestKey = analyticsCache.keys().next().value;
    if (oldestKey !== undefined) analyticsCache.delete(oldestKey);
  }
  analyticsCache.set(cacheKey, result);
  return result;
}

export function filterRowsBySubject<T extends { subject: string }>(
  rows: T[],
  subject: 'All' | string
): T[] {
  if (subject === 'All') return rows;
  const norm = (s: string) => {
    const lower = (s.trim() || 'General').toLowerCase();
    if (lower === 'maths' || lower === 'math' || lower === 'mathematics') return 'mathematics';
    if (lower === 'phy' || lower === 'physics') return 'physics';
    if (lower === 'chem' || lower === 'chemistry') return 'chemistry';
    return lower;
  };
  const target = norm(subject);
  return rows.filter((r) => norm(r.subject) === target);
}

export type FocusRecommendationReason =
  | 'time_sink'
  | 'concept_gap'
  | 'fast_errors'
  | 'declining'
  | 'skipped_often'
  | 'needs_practice';

export interface FocusRecommendation {
  id: string;
  kind: 'chapter' | 'topic';
  subject: string;
  chapter: string;
  topic?: string;
  accuracy: number;
  correct: number;
  wrong: number;
  partial: number;
  unattempted: number;
  questionsCount: number;
  activeTimeSeconds: number;
  avgTimePerQuestionSec: number;
  score: number;
  maxMarks: number;
  accuracyDelta: number | null;
  band: MasteryBand;
  /** Higher score (0-100) indicates a higher revision priority. */
  priorityScore: number;
  reason: FocusRecommendationReason;
  reasonLabel: string;
  recommendation: string;
  /** True when row came from CBT telemetry (or combined CBT+Offline) with exact time data. */
  hasTimeData: boolean;
}

export interface WeakAreasSummary {
  weakChapters: FocusRecommendation[];
  focusTopics: FocusRecommendation[];
  totalWeakChapters: number;
  totalWeakTopics: number;
  totalTimeOnWeakChaptersSec: number;
}

function classifyFocusReason(params: {
  accuracy: number;
  wrong: number;
  unattempted: number;
  attempted: number;
  avgTimePerQuestionSec: number;
  accuracyDelta: number | null;
  hasTimeData: boolean;
}): { reason: FocusRecommendationReason; reasonLabel: string; recommendation: string } {
  const { accuracy, wrong, unattempted, attempted, avgTimePerQuestionSec, accuracyDelta, hasTimeData } = params;

  if (attempted === 0 && unattempted > 0) {
    return {
      reason: 'skipped_often',
      reasonLabel: 'Skipped often',
      recommendation: 'Build core confidence with untimed solved examples before full mocks.',
    };
  }
  if (hasTimeData && avgTimePerQuestionSec >= 150 && accuracy < 60 && wrong > 0) {
    return {
      reason: 'time_sink',
      reasonLabel: 'Time-sink',
      recommendation: 'High time spent with low accuracy — revise core concepts and cap time per Q.',
    };
  }
  if (accuracyDelta !== null && accuracyDelta <= -10) {
    return {
      reason: 'declining',
      reasonLabel: 'Declining',
      recommendation: 'Recent accuracy dropped — revisit recent mistakes to stop slide.',
    };
  }
  if (hasTimeData && avgTimePerQuestionSec > 0 && avgTimePerQuestionSec <= 60 && wrong >= 1 && accuracy < 65) {
    return {
      reason: 'fast_errors',
      reasonLabel: 'Fast errors',
      recommendation: 'Errors happened quickly — slow down and double-check signs and units.',
    };
  }
  if (accuracy < 50) {
    return {
      reason: 'concept_gap',
      reasonLabel: 'Concept gap',
      recommendation: 'Re-learn key formulas & derivations, then drill 10 targeted questions.',
    };
  }
  return {
    reason: 'needs_practice',
    reasonLabel: accuracy >= 75 ? 'Polish' : 'Needs practice',
    recommendation:
      accuracy >= 75
        ? 'Already strong accuracy — review the few missed questions to aim for 95%+.'
        : 'Close to strong mastery — review missed questions to push past 75%.',
  };
}

function scorePriority(params: {
  subject: string;
  attemptCount: number;
  accuracy: number;
  wrong: number;
  unattempted: number;
  attempted: number;
  avgTimePerQuestionSec: number;
  accuracyDelta: number | null;
  hasTimeData: boolean;
}): number {
  const {
    subject,
    attemptCount,
    accuracy,
    wrong,
    unattempted,
    attempted,
    avgTimePerQuestionSec,
    accuracyDelta,
    hasTimeData,
  } = params;
  // Base deficit (0..50)
  let score = attempted > 0 ? Math.max(0, 100 - accuracy) * 0.5 : 22;
  // Wrong-answer volume impact (0..25)
  score += Math.min(25, wrong * 7);
  // Skipped volume impact (0..12)
  score += Math.min(12, unattempted * 4);
  // Subject-aware time-sink penalty (0..15)
  const thresholdSec = getSubjectTimeSinkThresholdSec(subject);
  if (hasTimeData && avgTimePerQuestionSec >= thresholdSec && accuracy < 65) {
    score += Math.min(15, 6 + Math.round((avgTimePerQuestionSec - thresholdSec) / 30) * 3);
  }
  // Declining trend boost (0..10)
  if (accuracyDelta !== null && accuracyDelta <= -10) {
    score += 8;
  }
  // Gentle confidence weighting only once enough mock history exists so 1-mock users aren't harshly suppressed
  const totalSeen = attempted + unattempted;
  if (attemptCount >= 3) {
    if (totalSeen === 1) {
      score *= 0.72;
    } else if (totalSeen === 2) {
      score *= 0.86;
    }
  }
  return Math.max(1, Math.min(100, Math.round(score)));
}

/**
 * Ranks weak chapters and recommended focus topics from cross-attempt analytics
 * using accuracy, wrong/skipped counts, time spent per question, and accuracy trend.
 */
export function computeFocusRecommendations(
  analytics: CrossAttemptAnalytics,
  opts?: { subject?: 'All' | string; maxChapters?: number; maxTopics?: number }
): WeakAreasSummary {
  const subject = opts?.subject ?? 'All';
  const maxChapters = opts?.maxChapters ?? 6;
  const maxTopics = opts?.maxTopics ?? 8;

  const chapterPool = filterRowsBySubject(analytics.chapterRows, subject);
  const topicPool = filterRowsBySubject(analytics.topicRows, subject);

  const rankedChapters: FocusRecommendation[] = [];
  let totalTimeOnWeakChaptersSec = 0;

  for (const ch of chapterPool) {
    const attempted = ch.correct + ch.wrong + ch.partial;
    const isWeakOrFocus = ch.band === 'weak' || ch.band === 'developing' || ch.wrong > 0 || (attempted === 0 && ch.unattempted > 0);
    if (!isWeakOrFocus) continue;
    if (ch.accuracy >= 85 && ch.wrong === 0 && ch.unattempted === 0) continue;

    if (ch.band === 'weak' || (attempted === 0 && ch.unattempted > 0)) {
      totalTimeOnWeakChaptersSec += ch.activeTimeSeconds;
    }

    const paceSec = attempted > 0 ? (ch.avgTimePerAttemptedSec ?? ch.avgTimePerQuestionSec) : ch.avgTimePerQuestionSec;
    const hasTimeData = ch.activeTimeSeconds > 0;
    const info = classifyFocusReason({
      accuracy: ch.accuracy,
      wrong: ch.wrong,
      unattempted: ch.unattempted,
      attempted,
      avgTimePerQuestionSec: paceSec,
      accuracyDelta: ch.accuracyDelta,
      hasTimeData,
    });

    rankedChapters.push({
      id: `ch::${ch.subject}::${ch.normalizedKey}`,
      kind: 'chapter',
      subject: ch.subject,
      chapter: ch.chapter,
      accuracy: ch.accuracy,
      correct: ch.correct,
      wrong: ch.wrong,
      partial: ch.partial,
      unattempted: ch.unattempted,
      questionsCount: ch.questionsCount,
      activeTimeSeconds: ch.activeTimeSeconds,
      avgTimePerQuestionSec: ch.avgTimePerQuestionSec,
      score: ch.score,
      maxMarks: ch.maxMarks,
      accuracyDelta: ch.accuracyDelta,
      band: ch.band,
      priorityScore: scorePriority({
        subject: ch.subject,
        attemptCount: analytics.attemptCount,
        accuracy: ch.accuracy,
        wrong: ch.wrong,
        unattempted: ch.unattempted,
        attempted,
        avgTimePerQuestionSec: paceSec,
        accuracyDelta: ch.accuracyDelta,
        hasTimeData,
      }),
      reason: info.reason,
      reasonLabel: info.reasonLabel,
      recommendation: info.recommendation,
      hasTimeData,
    });
  }

  rankedChapters.sort(
    (a, b) =>
      b.priorityScore - a.priorityScore ||
      a.accuracy - b.accuracy ||
      b.activeTimeSeconds - a.activeTimeSeconds
  );

  const rankedTopics: FocusRecommendation[] = [];
  for (const tp of topicPool) {
    const attempted = tp.correct + tp.wrong + tp.partial;
    const isFocus = tp.band === 'weak' || tp.band === 'developing' || tp.wrong > 0 || (attempted === 0 && tp.unattempted > 0);
    if (!isFocus) continue;
    if (tp.accuracy >= 85 && tp.wrong === 0 && tp.unattempted === 0) continue;

    const hasTimeData = tp.activeTimeSeconds > 0;
    const info = classifyFocusReason({
      accuracy: tp.accuracy,
      wrong: tp.wrong,
      unattempted: tp.unattempted,
      attempted,
      avgTimePerQuestionSec: tp.avgTimePerQuestionSec,
      accuracyDelta: null,
      hasTimeData,
    });

    rankedTopics.push({
      id: `tp::${tp.subject}::${tp.normalizedChapterKey}::${normalizeChapterKey(tp.topic)}`,
      kind: 'topic',
      subject: tp.subject,
      chapter: tp.chapter,
      topic: tp.topic,
      accuracy: tp.accuracy,
      correct: tp.correct,
      wrong: tp.wrong,
      partial: tp.partial,
      unattempted: tp.unattempted,
      questionsCount: tp.questionsCount,
      activeTimeSeconds: tp.activeTimeSeconds,
      avgTimePerQuestionSec: tp.avgTimePerQuestionSec,
      score: tp.score,
      maxMarks: tp.maxMarks,
      accuracyDelta: null,
      band: tp.band,
      priorityScore: scorePriority({
        subject: tp.subject,
        attemptCount: analytics.attemptCount,
        accuracy: tp.accuracy,
        wrong: tp.wrong,
        unattempted: tp.unattempted,
        attempted,
        avgTimePerQuestionSec: tp.avgTimePerQuestionSec,
        accuracyDelta: null,
        hasTimeData,
      }),
      reason: info.reason,
      reasonLabel: info.reasonLabel,
      recommendation: info.recommendation,
      hasTimeData,
    });
  }

  rankedTopics.sort(
    (a, b) =>
      b.priorityScore - a.priorityScore ||
      a.accuracy - b.accuracy ||
      b.activeTimeSeconds - a.activeTimeSeconds
  );

  return {
    weakChapters: rankedChapters.slice(0, maxChapters),
    focusTopics: rankedTopics.slice(0, maxTopics),
    totalWeakChapters: rankedChapters.length,
    totalWeakTopics: rankedTopics.length,
    totalTimeOnWeakChaptersSec,
  };
}

