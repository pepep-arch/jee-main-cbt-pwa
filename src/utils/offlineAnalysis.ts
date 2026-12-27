import type {
  AttemptCategory,
  ExamAttempt,
  OfflineAnalysisChapter,
  OfflineAnalysisQuestion,
  OfflineAnalysisSubject,
  OfflineAnalysisTopic,
  OfflineTestAnalysis,
  QuestionOption,
  QuestionResultStatus,
  QuestionType,
} from '../types/exam';
import {
  type SpeedAccuracyQuadrantSummary,
  type SubjectNegativeLeakRow,
  buildAttemptsCacheKey,
  computeCrossAttemptAnalytics,
  getLightweightRefId,
  normalizeChapterKey,
  pickPreferredChapterLabel,
} from './analytics';
import { computeStudyStreak } from './appPrefs';
import { type ImportedMetaPatch, normalizeMistakeReasonTag, normalizeStarRating } from './mistakeNotebook';

const DAY_MS = 86_400_000;
const OFFLINE_CACHE_MAX_ENTRIES = 24;

export interface CombinedTrendPoint {
  id: string;
  source: 'cbt' | 'offline';
  category?: AttemptCategory;
  title: string;
  dateMs: number;
  score: number;
  maxMarks: number;
  scorePercent: number;
  accuracy: number;
}

export interface CombinedDashboardMetrics {
  totalAttempts: number;
  cbtAttempts: number;
  offlineAttempts: number;
  avgScore: number | null;
  avgMaxMarks: number;
  avgScorePercent: number;
  avgAccuracy: number;
  bestScore: number | null;
  bestMaxMarks: number;
  bestScorePercent: number;
  meanFocusExits: number;
  studyStreak: number;
}

export interface CombinedMasteryBar {
  label: string;
  subject: string;
  chapter?: string;
  accuracy: number;
  attempted: number;
  score?: number;
  maxMarks?: number;
  band: 'strong' | 'moderate' | 'weak';
  accuracyDelta?: number | null;
}

export interface CombinedSubjectView {
  subject: string;
  score: number;
  maxMarks: number;
  accuracy: number;
  attempted: number;
  totalQuestions: number;
  wrongCount: number;
  unattemptedCount: number;
  missedCount: number;
  accuracyDelta: number | null;
  negativeLeak: SubjectNegativeLeakRow | null;
  quadrants: SpeedAccuracyQuadrantSummary | null;
  chapters: CombinedMasteryBar[];
  topics: CombinedMasteryBar[];
  weakTopics: string[];
}

function classifyBarBand(accuracy: number): 'strong' | 'moderate' | 'weak' {
  if (accuracy >= 75) return 'strong';
  if (accuracy >= 50) return 'moderate';
  return 'weak';
}

function clampPercent(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Number(Math.max(0, Math.min(100, val)).toFixed(1));
}

function toFiniteNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function buildOfflineCacheKey(offlineAnalyses: OfflineTestAnalysis[]): string {
  if (offlineAnalyses.length === 0) return 'empty';
  let key = '';
  for (let i = 0; i < offlineAnalyses.length; i += 1) {
    const o = offlineAnalyses[i];
    if (i > 0) key += '|';
    key += `${getLightweightRefId(o)}:${o.testDate}:${o.totalScore}:${o.accuracy}`;
  }
  return key;
}

const dashboardMetricsCache = new Map<string, CombinedDashboardMetrics>();
const subjectBreakdownCache = new Map<string, CombinedSubjectView[]>();

function lruSet<T>(cache: Map<string, T>, key: string, value: T): void {
  if (cache.size >= OFFLINE_CACHE_MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, value);
}

/**
 * Validates and normalizes an uploaded Offline Test Analysis (.json) file
 * from coaching / pen-and-paper mock tests.
 */
export function normalizeOfflineTestAnalysis(raw: unknown, nowMs: number = Date.now()): OfflineTestAnalysis {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Offline analysis JSON must be a valid object.');
  }
  const data = raw as Record<string, unknown>;

  const title =
    typeof data.title === 'string' && data.title.trim()
      ? data.title.trim()
      : typeof data.testTitle === 'string' && data.testTitle.trim()
        ? data.testTitle.trim()
        : '';

  if (!title) {
    throw new Error('Offline analysis JSON requires a "title" field.');
  }

  const maxMarks = toFiniteNumber(data.maxMarks) ?? toFiniteNumber(data.totalMarks) ?? 300;
  const totalScore = toFiniteNumber(data.totalScore) ?? toFiniteNumber(data.score);
  if (totalScore === undefined) {
    throw new Error('Offline analysis JSON requires a numeric "score" or "totalScore" field.');
  }
  if (maxMarks <= 0) {
    throw new Error('Offline analysis "maxMarks" must be greater than 0.');
  }

  let testDate = nowMs;
  if (typeof data.date === 'string' && data.date.trim()) {
    const parsed = Date.parse(data.date);
    if (Number.isFinite(parsed)) testDate = parsed;
  } else if (typeof data.testDate === 'number' && Number.isFinite(data.testDate)) {
    testDate = data.testDate;
  } else if (typeof data.testDate === 'string' && data.testDate.trim()) {
    const parsed = Date.parse(data.testDate);
    if (Number.isFinite(parsed)) testDate = parsed;
  }

  const totalCorrect = toFiniteNumber(data.totalCorrect ?? data.correct);
  const totalWrong = toFiniteNumber(data.totalWrong ?? data.wrong);
  const totalUnattempted = toFiniteNumber(data.totalUnattempted ?? data.unattempted);

  const rawAccuracy = toFiniteNumber(data.accuracy);
  const derivedAccuracy =
    rawAccuracy !== undefined
      ? rawAccuracy
      : totalCorrect !== undefined && totalWrong !== undefined && totalCorrect + totalWrong > 0
        ? (totalCorrect / (totalCorrect + totalWrong)) * 100
        : (totalScore / maxMarks) * 100;

  const subjects: OfflineAnalysisSubject[] = [];
  if (Array.isArray(data.subjects)) {
    for (const entry of data.subjects) {
      if (!entry || typeof entry !== 'object') continue;
      const s = entry as Record<string, unknown>;
      const subjName = String(s.subject ?? s.name ?? '').trim();
      if (!subjName) continue;
      const sScore = toFiniteNumber(s.score) ?? 0;
      const sMax = toFiniteNumber(s.maxMarks ?? s.totalMarks) ?? 100;
      const sCorrect = toFiniteNumber(s.correct);
      const sWrong = toFiniteNumber(s.wrong);
      const sUnattempted = toFiniteNumber(s.unattempted ?? s.skipped);
      const sAcc =
        toFiniteNumber(s.accuracy) ??
        (sCorrect !== undefined && sWrong !== undefined && sCorrect + sWrong > 0
          ? (sCorrect / (sCorrect + sWrong)) * 100
          : sMax > 0
            ? (sScore / sMax) * 100
            : 0);
      const missedCount =
        toFiniteNumber(s.missedCount ?? s.missed) ??
        ((sWrong ?? 0) + (sUnattempted ?? 0) || undefined);
      subjects.push({
        subject: subjName,
        score: Number(sScore.toFixed(2)),
        maxMarks: Number(sMax.toFixed(2)),
        ...(sCorrect !== undefined ? { correct: sCorrect } : {}),
        ...(sWrong !== undefined ? { wrong: sWrong } : {}),
        ...(sUnattempted !== undefined ? { unattempted: sUnattempted } : {}),
        accuracy: clampPercent(sAcc),
        ...(missedCount !== undefined ? { missedCount } : {}),
      });
    }
  }

  const chapters: OfflineAnalysisChapter[] = [];
  if (Array.isArray(data.chapters)) {
    for (const entry of data.chapters) {
      if (!entry || typeof entry !== 'object') continue;
      const c = entry as Record<string, unknown>;
      const chapterName = String(c.chapter ?? c.name ?? '').trim();
      if (!chapterName) continue;
      const subjectName = String(c.subject ?? 'General').trim() || 'General';
      const cCorrect = toFiniteNumber(c.correct);
      const cWrong = toFiniteNumber(c.wrong);
      const cUnattempted = toFiniteNumber(c.unattempted);
      const cAcc =
        toFiniteNumber(c.accuracy) ??
        (cCorrect !== undefined && cWrong !== undefined && cCorrect + cWrong > 0
          ? (cCorrect / (cCorrect + cWrong)) * 100
          : 0);
      chapters.push({
        subject: subjectName,
        chapter: chapterName,
        ...(toFiniteNumber(c.score) !== undefined ? { score: toFiniteNumber(c.score) } : {}),
        ...(toFiniteNumber(c.maxMarks) !== undefined ? { maxMarks: toFiniteNumber(c.maxMarks) } : {}),
        ...(cCorrect !== undefined ? { correct: cCorrect } : {}),
        ...(cWrong !== undefined ? { wrong: cWrong } : {}),
        ...(cUnattempted !== undefined ? { unattempted: cUnattempted } : {}),
        accuracy: clampPercent(cAcc),
      });
    }
  }

  const topics: OfflineAnalysisTopic[] = [];
  if (Array.isArray(data.topics)) {
    for (const entry of data.topics) {
      if (!entry || typeof entry !== 'object') continue;
      const t = entry as Record<string, unknown>;
      const topicName = String(t.topic ?? t.name ?? '').trim();
      if (!topicName) continue;
      const subjectName = String(t.subject ?? 'General').trim() || 'General';
      topics.push({
        subject: subjectName,
        ...(typeof t.chapter === 'string' && t.chapter.trim() ? { chapter: t.chapter.trim() } : {}),
        topic: topicName,
        accuracy: clampPercent(toFiniteNumber(t.accuracy) ?? 0),
        ...(typeof t.missed === 'boolean' ? { missed: t.missed } : {}),
      });
    }
  }

  const missedTopics: Array<{ subject: string; topic: string }> = [];
  if (Array.isArray(data.missedTopics)) {
    for (const item of data.missedTopics) {
      if (typeof item === 'string' && item.trim()) {
        missedTopics.push({ subject: 'General', topic: item.trim() });
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const topic = String(obj.topic ?? obj.name ?? '').trim();
        if (topic) {
          missedTopics.push({
            subject: String(obj.subject ?? 'General').trim() || 'General',
            topic,
          });
        }
      }
    }
  }

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28);
  const id =
    typeof data.id === 'string' && data.id.trim()
      ? data.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96)
      : `OFF-${slug}-${nowMs}`;

  const rawQuestionsSource = Array.isArray(data.questions)
    ? data.questions
    : Array.isArray(data.questionBreakdown)
      ? data.questionBreakdown
      : [];

  const questions: OfflineAnalysisQuestion[] = [];
  for (let i = 0; i < rawQuestionsSource.length; i += 1) {
    const entry = rawQuestionsSource[i];
    if (!entry || typeof entry !== 'object') continue;
    const q = entry as Record<string, unknown>;
    const qNo = toFiniteNumber(q.qNo ?? q.questionNo ?? q.number) ?? i + 1;
    const rawId =
      typeof q.questionId === 'string' && q.questionId.trim()
        ? q.questionId.trim()
        : typeof q.id === 'string' && q.id.trim()
          ? q.id.trim()
          : `Q${qNo}`;
    const rawStatus = String(q.status ?? '').trim().toLowerCase();
    let status: QuestionResultStatus = 'unattempted';
    if (rawStatus === 'correct' || rawStatus === 'right') status = 'correct';
    else if (rawStatus === 'partial') {
      status = 'partial';
    } else if (
      rawStatus === 'wrong' ||
      rawStatus === 'incorrect' ||
      rawStatus === 'negative'
    ) {
      status = 'wrong';
    } else if (
      rawStatus === 'unattempted' ||
      rawStatus === 'unanswered' ||
      rawStatus === 'not answered' ||
      rawStatus === 'not_answered' ||
      rawStatus === 'not_attempted' ||
      rawStatus === 'left' ||
      rawStatus === 'skipped' ||
      rawStatus === 'blank' ||
      rawStatus === 'omitted' ||
      rawStatus === 'na' ||
      rawStatus === 'n/a' ||
      rawStatus === ''
    ) {
      status = 'unattempted';
    }
    const rawType = String(q.type ?? '').trim().toUpperCase();
    const type: QuestionType =
      rawType === 'MSQ' || rawType === 'NUMERICAL' || rawType === 'TEXT' ? rawType : 'MCQ';

    const subjectName = String(q.subject ?? 'General').trim() || 'General';
    const chapterName = String(q.chapter ?? '').trim() || 'Uncategorized';
    const topicName = typeof q.topic === 'string' && q.topic.trim() ? q.topic.trim() : undefined;
    const rawNote =
      [q.remark, q.note, q.notes, q.formulaNote, q.mistakeNote].find(
        (v): v is string => typeof v === 'string' && v.trim().length > 0
      ) ?? '';
    const remark = rawNote ? rawNote.trim().slice(0, 4000) : undefined;
    const reasonTag = normalizeMistakeReasonTag(q.reasonTag ?? q.errorReason ?? q.reason);
    const rawBookmark = q.bookmarked ?? q.starred ?? q.isStarred;
    const starRating = normalizeStarRating(q.starRating ?? q.priorityRating ?? q.stars);
    const bookmarked =
      starRating !== undefined
        ? starRating > 0
        : typeof rawBookmark === 'boolean'
          ? rawBookmark
          : undefined;
    const rawToRevise = q.toRevise ?? q.revise ?? q.needsRevision ?? q.srsDue;
    const toRevise = typeof rawToRevise === 'boolean' ? rawToRevise : undefined;
    const options: QuestionOption[] | undefined = Array.isArray(q.options)
      ? q.options
          .map((opt, oi) => {
            if (!opt || typeof opt !== 'object') return null;
            const o = opt as Record<string, unknown>;
            const key = String(o.key ?? o.id ?? String.fromCharCode(65 + oi));
            const html = String(o.html ?? o.text ?? '');
            return { id: String(o.id ?? key), key, html };
          })
          .filter((o): o is QuestionOption => Boolean(o))
      : undefined;

    questions.push({
      questionId: rawId,
      ...(typeof q.testId === 'string' && q.testId.trim() ? { testId: q.testId.trim() } : {}),
      qNo,
      subject: subjectName,
      ...(typeof q.section === 'string' && q.section.trim() ? { section: q.section.trim() } : {}),
      chapter: chapterName,
      ...(topicName ? { topic: topicName } : {}),
      type,
      status,
      ...(q.selectedAnswer !== undefined && q.selectedAnswer !== null
        ? { selectedAnswer: String(q.selectedAnswer) }
        : {}),
      ...(q.correctAnswer !== undefined && q.correctAnswer !== null
        ? { correctAnswer: String(q.correctAnswer) }
        : {}),
      ...(typeof q.questionHtml === 'string' && q.questionHtml.trim()
        ? { questionHtml: q.questionHtml }
        : {}),
      ...(options && options.length > 0 ? { options } : {}),
      ...(typeof q.solutionHtml === 'string' ? { solutionHtml: q.solutionHtml } : {}),
      ...(reasonTag ? { reasonTag } : {}),
      ...(remark ? { remark } : {}),
      ...(bookmarked !== undefined ? { bookmarked } : {}),
      ...(starRating !== undefined ? { starRating } : {}),
      ...(toRevise !== undefined ? { toRevise } : {}),
    });
  }

  const className =
    typeof data.className === 'string' && data.className.trim()
      ? data.className.trim()
      : typeof data.class === 'string' && data.class.trim()
        ? data.class.trim()
        : undefined;
  const batch =
    typeof data.batch === 'string' && data.batch.trim() ? data.batch.trim() : undefined;
  const rank =
    typeof data.rank === 'number' || (typeof data.rank === 'string' && data.rank.trim())
      ? data.rank
      : undefined;
  const percentile =
    typeof data.percentile === 'number' ||
    (typeof data.percentile === 'string' && data.percentile.trim())
      ? data.percentile
      : typeof data.predictedPercentile === 'string' && data.predictedPercentile.trim()
        ? data.predictedPercentile.trim()
        : undefined;
  const teacherNote =
    typeof data.teacherNote === 'string' && data.teacherNote.trim()
      ? data.teacherNote.trim()
      : undefined;
  const overallSummary =
    typeof data.overallSummary === 'string' && data.overallSummary.trim()
      ? data.overallSummary.trim()
      : typeof data.summary === 'string' && data.summary.trim()
        ? data.summary.trim()
        : undefined;

  return {
    id,
    source: 'offline',
    title,
    testDate,
    importedAt: nowMs,
    examType: typeof data.examType === 'string' && data.examType.trim() ? data.examType.trim() : 'Offline Test',
    ...(className ? { className } : {}),
    ...(batch ? { batch } : {}),
    ...(rank !== undefined ? { rank } : {}),
    ...(percentile !== undefined ? { percentile } : {}),
    ...(teacherNote ? { teacherNote } : {}),
    ...(overallSummary ? { overallSummary } : {}),
    totalScore: Number(totalScore.toFixed(2)),
    maxMarks: Number(maxMarks.toFixed(2)),
    accuracy: clampPercent(derivedAccuracy),
    ...(totalCorrect !== undefined ? { totalCorrect } : {}),
    ...(totalWrong !== undefined ? { totalWrong } : {}),
    ...(totalUnattempted !== undefined ? { totalUnattempted } : {}),
    ...(typeof data.notes === 'string' && data.notes.trim() ? { notes: data.notes.trim() } : {}),
    subjects,
    chapters,
    topics,
    missedTopics,
    ...(questions.length > 0 ? { questions } : {}),
    rawData: data,
  };
}

/**
 * Extracts MistakeMeta upsert patches from an imported OfflineTestAnalysis's question remarks/tags/bookmarks/toRevise.
 */
export function extractMetaPatchesFromOfflineAnalysis(
  analysis: OfflineTestAnalysis
): ImportedMetaPatch[] {
  const patches: ImportedMetaPatch[] = [];
  if (!Array.isArray(analysis.questions)) return patches;
  for (const q of analysis.questions) {
    const normalizedReason = normalizeMistakeReasonTag(q.reasonTag);
    const starRating = normalizeStarRating(q.starRating);
    const hasPositiveStar = starRating !== undefined && starRating > 0;
    if (!q.remark?.trim() && !normalizedReason && !q.bookmarked && !hasPositiveStar && !q.toRevise) {
      continue;
    }
    patches.push({
      testId: q.testId?.trim() || analysis.id,
      questionId: q.questionId,
      ...(normalizedReason ? { reasonTag: normalizedReason } : {}),
      ...(q.remark?.trim() ? { remark: q.remark.trim() } : {}),
      ...(q.bookmarked || hasPositiveStar ? { bookmarked: true } : {}),
      ...(starRating !== undefined ? { starRating } : {}),
      ...(q.toRevise ? { toRevise: true } : {}),
    });
  }
  return patches;
}

/**
 * Extracts MistakeMeta upsert patches from a post-attempt analysis JSON payload if it contains question remarks/tags/bookmarks/toRevise.
 */
export function extractMetaPatchesFromAttemptAnalysis(
  rawData: Record<string, unknown>,
  fallbackTestId?: string
): ImportedMetaPatch[] {
  const list = Array.isArray(rawData.questions)
    ? rawData.questions
    : Array.isArray(rawData.questionBreakdown)
      ? rawData.questionBreakdown
      : [];
  const defaultTestId =
    (typeof rawData.testId === 'string' && rawData.testId.trim()) || fallbackTestId?.trim() || '';
  const patches: ImportedMetaPatch[] = [];

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const q = entry as Record<string, unknown>;
    const testId = (typeof q.testId === 'string' && q.testId.trim()) || defaultTestId;
    const questionId =
      (typeof q.questionId === 'string' && q.questionId.trim()) ||
      (typeof q.id === 'string' && q.id.trim()) ||
      '';
    if (!testId || !questionId) continue;
    const rawNote =
      [q.remark, q.note, q.notes, q.formulaNote, q.mistakeNote].find(
        (v): v is string => typeof v === 'string' && v.trim().length > 0
      ) ?? '';
    const remark = rawNote ? rawNote.trim().slice(0, 4000) : undefined;
    const reasonTag = normalizeMistakeReasonTag(q.reasonTag ?? q.errorReason ?? q.reason);
    const rawBookmark = q.bookmarked ?? q.starred ?? q.isStarred;
    const starRating = normalizeStarRating(q.starRating ?? q.priorityRating ?? q.stars);
    const hasPositiveStar = starRating !== undefined && starRating > 0;
    const bookmarked =
      hasPositiveStar || (typeof rawBookmark === 'boolean' && rawBookmark) ? true : undefined;
    const rawToRevise = q.toRevise ?? q.revise ?? q.needsRevision ?? q.srsDue;
    const toRevise = typeof rawToRevise === 'boolean' && rawToRevise ? true : undefined;
    if (!remark && !reasonTag && !bookmarked && !toRevise) continue;
    patches.push({
      testId,
      questionId,
      ...(reasonTag ? { reasonTag } : {}),
      ...(remark ? { remark } : {}),
      ...(bookmarked ? { bookmarked: true } : {}),
      ...(starRating !== undefined ? { starRating } : {}),
      ...(toRevise ? { toRevise: true } : {}),
    });
  }
  return patches;
}

export function buildCombinedTrendPoints(
  attempts: ExamAttempt[],
  offlineAnalyses: OfflineTestAnalysis[],
  filter: 'all' | 'cbt' | 'offline' = 'all'
): CombinedTrendPoint[] {
  const points: CombinedTrendPoint[] = [];

  if (filter === 'all' || filter === 'cbt') {
    for (const a of attempts) {
      const pct =
        a.maxMarks > 0
          ? Math.max(-100, Math.min(100, Number(((a.totalScore / a.maxMarks) * 100).toFixed(1))))
          : 0;
      points.push({
        id: a.attemptId,
        source: 'cbt',
        title: a.paperTitle,
        dateMs: a.submittedAt,
        score: a.totalScore,
        maxMarks: a.maxMarks,
        scorePercent: pct,
        accuracy: clampPercent(a.accuracy),
      });
    }
  }

  if (filter === 'all' || filter === 'offline') {
    for (const o of offlineAnalyses) {
      const pct =
        o.maxMarks > 0
          ? Math.max(-100, Math.min(100, Number(((o.totalScore / o.maxMarks) * 100).toFixed(1))))
          : 0;
      points.push({
        id: o.id,
        source: 'offline',
        title: o.title,
        dateMs: o.testDate,
        score: o.totalScore,
        maxMarks: o.maxMarks,
        scorePercent: pct,
        accuracy: clampPercent(o.accuracy),
      });
    }
  }

  return points.sort((a, b) => a.dateMs - b.dateMs);
}

/**
 * Memoized dashboard KPI calculation across CBT attempts + offline coaching analyses.
 */
export function computeCombinedDashboardMetrics(
  attempts: ExamAttempt[],
  offlineAnalyses: OfflineTestAnalysis[],
  nowMs: number = Date.now()
): CombinedDashboardMetrics {
  const totalAttempts = attempts.length + offlineAnalyses.length;
  if (totalAttempts === 0) {
    return {
      totalAttempts: 0,
      cbtAttempts: 0,
      offlineAttempts: 0,
      avgScore: null,
      avgMaxMarks: 300,
      avgScorePercent: 0,
      avgAccuracy: 0,
      bestScore: null,
      bestMaxMarks: 300,
      bestScorePercent: 0,
      meanFocusExits: 0,
      studyStreak: 0,
    };
  }

  const dayBucket = Math.floor(nowMs / DAY_MS);
  const cacheKey = `${dayBucket}::${buildAttemptsCacheKey(attempts)}::${buildOfflineCacheKey(offlineAnalyses)}`;
  const cached = dashboardMetricsCache.get(cacheKey);
  if (cached) {
    dashboardMetricsCache.delete(cacheKey);
    dashboardMetricsCache.set(cacheKey, cached);
    return cached;
  }

  let sumScore = 0;
  let sumMax = 0;
  let sumAcc = 0;
  let sumPct = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  let bestMaxMarks = 300;
  let bestPct = Number.NEGATIVE_INFINITY;
  let focusExitSum = 0;
  const timestamps: number[] = [];

  for (let i = 0; i < attempts.length; i += 1) {
    const a = attempts[i];
    const pct = a.maxMarks > 0 ? (a.totalScore / a.maxMarks) * 100 : 0;
    sumScore += a.totalScore;
    sumMax += a.maxMarks;
    sumAcc += a.accuracy;
    sumPct += pct;
    focusExitSum += a.focusExitCount;
    timestamps.push(a.submittedAt);
    if (pct > bestPct || (pct === bestPct && a.totalScore > bestScore)) {
      bestScore = a.totalScore;
      bestMaxMarks = a.maxMarks;
      bestPct = pct;
    }
  }

  for (let i = 0; i < offlineAnalyses.length; i += 1) {
    const o = offlineAnalyses[i];
    const pct = o.maxMarks > 0 ? (o.totalScore / o.maxMarks) * 100 : 0;
    sumScore += o.totalScore;
    sumMax += o.maxMarks;
    sumAcc += o.accuracy;
    sumPct += pct;
    timestamps.push(o.testDate);
    if (pct > bestPct || (pct === bestPct && o.totalScore > bestScore)) {
      bestScore = o.totalScore;
      bestMaxMarks = o.maxMarks;
      bestPct = pct;
    }
  }

  const result: CombinedDashboardMetrics = {
    totalAttempts,
    cbtAttempts: attempts.length,
    offlineAttempts: offlineAnalyses.length,
    avgScore: Math.round(sumScore / totalAttempts),
    avgMaxMarks: Math.round(sumMax / totalAttempts),
    avgScorePercent: clampPercent(sumPct / totalAttempts),
    avgAccuracy: clampPercent(sumAcc / totalAttempts),
    bestScore: Math.round(bestScore),
    bestMaxMarks: Math.round(bestMaxMarks),
    bestScorePercent: clampPercent(bestPct),
    meanFocusExits:
      attempts.length > 0 ? Number((focusExitSum / attempts.length).toFixed(1)) : 0,
    studyStreak: computeStudyStreak(timestamps, nowMs),
  };

  lruSet(dashboardMetricsCache, cacheKey, result);
  return result;
}

/**
 * Memoized combined subject breakdown merging CBT cross-attempt stats and Offline analyses.
 * Uses `normalizeChapterKey` so chapter/topic aliases merge into one accurate mastery bar.
 */
export function buildCombinedSubjectBreakdown(
  attempts: ExamAttempt[],
  offlineAnalyses: OfflineTestAnalysis[]
): CombinedSubjectView[] {
  const cacheKey = `${buildAttemptsCacheKey(attempts)}::${buildOfflineCacheKey(offlineAnalyses)}`;
  const cached = subjectBreakdownCache.get(cacheKey);
  if (cached) {
    subjectBreakdownCache.delete(cacheKey);
    subjectBreakdownCache.set(cacheKey, cached);
    return cached;
  }

  const cbt = computeCrossAttemptAnalytics(attempts);

  const leakBySubject = new Map<string, SubjectNegativeLeakRow>();
  for (const row of cbt.negativeLeak.perSubject) {
    leakBySubject.set(row.subject.toLowerCase(), row);
  }

  const deltaBySubject = new Map<string, number | null>();
  for (const row of cbt.subjectRows) {
    deltaBySubject.set(row.subject.toLowerCase(), row.accuracyDelta);
  }

  type SubjectAcc = {
    subject: string;
    score: number;
    maxMarks: number;
    accWeightedSum: number;
    accCount: number;
    attempted: number;
    totalQuestions: number;
    wrongCount: number;
    unattemptedCount: number;
    missedCount: number;
    chapters: Map<
      string,
      {
        label: string;
        accSum: number;
        count: number;
        attempted: number;
        score: number;
        maxMarks: number;
        accuracyDelta: number | null;
      }
    >;
    topics: Map<string, { label: string; chapter?: string; accSum: number; count: number; attempted: number }>;
    weakTopics: Map<string, string>;
  };

  const normalizeSubjectDisplay = (raw: string): string => {
    const clean = raw.trim() || 'General';
    const lower = clean.toLowerCase();
    if (lower === 'phy' || lower === 'physics') return 'Physics';
    if (lower === 'chem' || lower === 'chemistry') return 'Chemistry';
    if (lower === 'maths' || lower === 'math' || lower === 'mathematics') return 'Mathematics';
    return clean;
  };

  const map = new Map<string, SubjectAcc>();
  const ensure = (subject: string): SubjectAcc => {
    const clean = normalizeSubjectDisplay(subject);
    const key = clean.toLowerCase();
    let entry = map.get(key);
    if (!entry) {
      entry = {
        subject: clean,
        score: 0,
        maxMarks: 0,
        accWeightedSum: 0,
        accCount: 0,
        attempted: 0,
        totalQuestions: 0,
        wrongCount: 0,
        unattemptedCount: 0,
        missedCount: 0,
        chapters: new Map(),
        topics: new Map(),
        weakTopics: new Map(),
      };
      map.set(key, entry);
    }
    return entry;
  };

  const addWeakTopic = (entry: SubjectAcc, rawTopic: string) => {
    const k = normalizeChapterKey(rawTopic);
    const prev = entry.weakTopics.get(k);
    entry.weakTopics.set(k, prev ? pickPreferredChapterLabel(prev, rawTopic) : rawTopic);
  };

  for (const s of cbt.subjectRows) {
    const e = ensure(s.subject);
    e.score += s.score;
    e.maxMarks += s.maxMarks;
    const att = s.correct + s.wrong + (s.partial ?? 0);
    e.attempted += att;
    e.totalQuestions += s.totalQuestions;
    e.wrongCount += s.wrong;
    e.unattemptedCount += s.unattempted;
    e.missedCount += s.wrong + s.unattempted;
    if (att > 0) {
      e.accWeightedSum += s.accuracy * att;
      e.accCount += att;
    }
  }

  for (const ch of cbt.chapterRows) {
    const e = ensure(ch.subject);
    const k = ch.normalizedKey || normalizeChapterKey(ch.chapter);
    const att = ch.correct + ch.wrong + ch.partial;
    const w = att > 0 ? att : 0;
    const existing = e.chapters.get(k);
    if (existing) {
      existing.label = pickPreferredChapterLabel(existing.label, ch.chapter);
      if (w > 0) {
        existing.accSum += ch.accuracy * w;
        existing.count += w;
      }
      existing.attempted += att;
      existing.score += ch.score;
      existing.maxMarks += ch.maxMarks;
      if (existing.accuracyDelta === null && ch.accuracyDelta !== null) {
        existing.accuracyDelta = ch.accuracyDelta;
      }
    } else {
      e.chapters.set(k, {
        label: ch.chapter,
        accSum: w > 0 ? ch.accuracy * w : 0,
        count: w,
        attempted: att,
        score: ch.score,
        maxMarks: ch.maxMarks,
        accuracyDelta: ch.accuracyDelta,
      });
    }
  }

  for (const tp of cbt.topicRows) {
    const e = ensure(tp.subject);
    const k = normalizeChapterKey(tp.topic);
    const att = tp.correct + tp.wrong + tp.partial;
    const w = att > 0 ? att : 0;
    const existing = e.topics.get(k);
    if (existing) {
      existing.label = pickPreferredChapterLabel(existing.label, tp.topic);
      if (w > 0) {
        existing.accSum += tp.accuracy * w;
        existing.count += w;
      }
      existing.attempted += att;
    } else {
      e.topics.set(k, {
        label: tp.topic,
        chapter: tp.chapter,
        accSum: w > 0 ? tp.accuracy * w : 0,
        count: w,
        attempted: att,
      });
    }
    if (tp.accuracy < 65 && (tp.wrong > 0 || tp.unattempted > 0)) {
      addWeakTopic(e, tp.topic);
    }
  }

  for (const off of offlineAnalyses) {
    for (const s of off.subjects) {
      const e = ensure(s.subject);
      e.score += s.score;
      e.maxMarks += s.maxMarks;
      const att = (s.correct ?? 0) + (s.wrong ?? 0);
      e.attempted += att;
      e.totalQuestions += att + (s.unattempted ?? 0);
      e.wrongCount += s.wrong ?? 0;
      e.unattemptedCount += s.unattempted ?? 0;
      e.missedCount += s.missedCount ?? (s.wrong ?? 0) + (s.unattempted ?? 0);
      if (att > 0) {
        e.accWeightedSum += s.accuracy * att;
        e.accCount += att;
      } else if (Number.isFinite(s.accuracy) && (s.accuracy > 0 || s.score !== 0)) {
        e.accWeightedSum += s.accuracy;
        e.accCount += 1;
      }
    }

    for (const ch of off.chapters) {
      const e = ensure(ch.subject);
      const k = normalizeChapterKey(ch.chapter);
      const att = (ch.correct ?? 0) + (ch.wrong ?? 0);
      const w = att > 0 ? att : 1;
      const existing = e.chapters.get(k);
      if (existing) {
        existing.label = pickPreferredChapterLabel(existing.label, ch.chapter);
        existing.accSum += ch.accuracy * w;
        existing.count += w;
        existing.attempted += att;
        existing.score += ch.score ?? 0;
        existing.maxMarks += ch.maxMarks ?? 0;
      } else {
        e.chapters.set(k, {
          label: ch.chapter,
          accSum: ch.accuracy * w,
          count: w,
          attempted: att,
          score: ch.score ?? 0,
          maxMarks: ch.maxMarks ?? 0,
          accuracyDelta: null,
        });
      }
    }

    for (const tp of off.topics) {
      const e = ensure(tp.subject);
      const k = normalizeChapterKey(tp.topic);
      const existing = e.topics.get(k);
      if (existing) {
        existing.label = pickPreferredChapterLabel(existing.label, tp.topic);
        existing.accSum += tp.accuracy;
        existing.count += 1;
        existing.attempted += 1;
      } else {
        e.topics.set(k, {
          label: tp.topic,
          chapter: tp.chapter,
          accSum: tp.accuracy,
          count: 1,
          attempted: 1,
        });
      }
      if (tp.missed || tp.accuracy < 65) {
        addWeakTopic(e, tp.topic);
      }
    }

    for (const mt of off.missedTopics) {
      const e = ensure(mt.subject);
      addWeakTopic(e, mt.topic);
    }
  }

  const quadrantsLower = new Map(
    Object.entries(cbt.quadrantsBySubject).map(([k, v]) => [normalizeSubjectDisplay(k).toLowerCase(), v])
  );

  const result = Array.from(map.values()).map((e) => {
    const accuracy = e.accCount > 0 ? clampPercent(e.accWeightedSum / e.accCount) : 0;
    const chapters: CombinedMasteryBar[] = Array.from(e.chapters.values())
      .map((c) => {
        const avgAcc = c.count > 0 ? clampPercent(c.accSum / c.count) : 0;
        return {
          label: c.label,
          subject: e.subject,
          accuracy: avgAcc,
          attempted: c.attempted,
          ...(c.maxMarks > 0 ? { score: Number(c.score.toFixed(1)), maxMarks: Number(c.maxMarks.toFixed(1)) } : {}),
          band: classifyBarBand(avgAcc),
          accuracyDelta: c.accuracyDelta,
        };
      })
      .sort((a, b) => b.accuracy - a.accuracy);

    const topics: CombinedMasteryBar[] = Array.from(e.topics.values())
      .map((t) => {
        const avgAcc = t.count > 0 ? clampPercent(t.accSum / t.count) : 0;
        return {
          label: t.label,
          subject: e.subject,
          chapter: t.chapter,
          accuracy: avgAcc,
          attempted: t.attempted,
          band: classifyBarBand(avgAcc),
        };
      })
      .sort((a, b) => a.accuracy - b.accuracy);

    const subjLower = e.subject.toLowerCase();
    return {
      subject: e.subject,
      score: Math.round(e.score),
      maxMarks: Math.round(e.maxMarks),
      accuracy,
      attempted: e.attempted,
      totalQuestions: e.totalQuestions,
      wrongCount: e.wrongCount,
      unattemptedCount: Math.max(0, e.totalQuestions - e.attempted),
      missedCount: e.missedCount,
      accuracyDelta: deltaBySubject.get(subjLower) ?? null,
      negativeLeak: leakBySubject.get(subjLower) ?? null,
      quadrants: quadrantsLower.get(subjLower) ?? cbt.quadrantsBySubject[e.subject] ?? null,
      chapters,
      topics,
      weakTopics: Array.from(e.weakTopics.values()).slice(0, 8),
    };
  });

  lruSet(subjectBreakdownCache, cacheKey, result);
  return result;
}

export const SAMPLE_OFFLINE_ANALYSIS_TEMPLATE = {
  title: 'Allen / Coaching Full Test 04 (Offline)',
  date: '2026-12-18',
  examType: 'Offline Test',
  score: 196,
  maxMarks: 300,
  correct: 54,
  wrong: 20,
  unattempted: 1,
  accuracy: 73.0,
  notes: 'Time pressure in the last 20 minutes of Mathematics.',
  subjects: [
    { subject: 'Physics', score: 74, maxMarks: 100, correct: 19, wrong: 2, unattempted: 4, accuracy: 90.5 },
    { subject: 'Chemistry', score: 68, maxMarks: 100, correct: 19, wrong: 8, unattempted: 0, accuracy: 70.4 },
    { subject: 'Mathematics', score: 54, maxMarks: 100, correct: 16, wrong: 10, unattempted: 0, accuracy: 61.5 },
  ],
  chapters: [
    { subject: 'Physics', chapter: 'Electrostatics', accuracy: 88, correct: 4, wrong: 1 },
    { subject: 'Physics', chapter: 'Ray Optics', accuracy: 64, correct: 2, wrong: 1 },
    { subject: 'Physics', chapter: 'Rotational Motion', accuracy: 42, correct: 1, wrong: 2 },
    { subject: 'Chemistry', chapter: 'Coordination Compounds', accuracy: 84, correct: 3, wrong: 1 },
    { subject: 'Chemistry', chapter: 'Electrochemistry', accuracy: 48, correct: 1, wrong: 2 },
    { subject: 'Mathematics', chapter: 'Definite Integration', accuracy: 62, correct: 2, wrong: 1 },
  ],
  topics: [
    { subject: 'Physics', chapter: 'Electrostatics', topic: 'Gauss Law', accuracy: 45, missed: true },
    { subject: 'Physics', chapter: 'Rotational Motion', topic: 'Rolling Friction', accuracy: 40, missed: true },
    { subject: 'Chemistry', chapter: 'Electrochemistry', topic: 'Nernst Equation', accuracy: 48, missed: true },
  ],
  missedTopics: [
    { subject: 'Physics', topic: 'Gauss Law' },
    { subject: 'Physics', topic: 'Rolling Friction' },
    { subject: 'Chemistry', topic: 'Nernst Equation' },
  ],
  questions: [
    {
      questionId: 'PHY-12',
      qNo: 12,
      subject: 'Physics',
      chapter: 'Electrostatics',
      topic: 'Gauss Law',
      status: 'wrong',
      selectedAnswer: 'B',
      correctAnswer: 'C',
      questionHtml: 'Find the electric flux through one face of a cube when a charge q sits at a corner.',
      reasonTag: 'Silly Mistake',
      remark: 'Used q/6ε₀ instead of q/24ε₀ for a corner charge.',
      bookmarked: true,
    },
    {
      questionId: 'CHM-19',
      qNo: 19,
      subject: 'Chemistry',
      chapter: 'Electrochemistry',
      topic: 'Nernst Equation',
      status: 'unattempted',
      correctAnswer: '2',
      questionHtml: 'Calculate cell EMF at 298 K using the Nernst equation.',
      reasonTag: 'Time Shortage',
      remark: 'Left for the end and ran out of time before substituting log terms.',
      bookmarked: false,
    },
  ],
};
