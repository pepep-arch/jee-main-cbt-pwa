import type { ExamAttempt, OfflineTestAnalysis } from '../types/exam';
import { lookupPercentileFromPaperData } from './percentile';
import { resolveAttemptBehaviorSummary } from './telemetry';

export interface SubjectComparisonRow {
  subject: string;
  aScore: number | null;
  aMaxMarks: number | null;
  aAccuracy: number | null;
  aCorrect: number | null;
  aWrong: number | null;
  aTimeSec: number | null;
  bScore: number | null;
  bMaxMarks: number | null;
  bAccuracy: number | null;
  bCorrect: number | null;
  bWrong: number | null;
  bTimeSec: number | null;
  scoreDelta: number | null;
  accuracyDelta: number | null;
}

export interface AttemptComparisonResult {
  a: {
    attemptId: string;
    title: string;
    submittedAt: number;
    score: number;
    maxMarks: number;
    scorePct: number;
    accuracy: number;
    percentile: number | null;
    correct: number;
    wrong: number;
    unattempted: number;
    negativeLeak: number;
    totalTimeSeconds: number;
    avgSecPerAttempted: number;
    focusExits: number;
    rightToWrong: number;
    wrongToRight: number;
    subjectSwitches: number;
    wastedTimeSec: number;
  };
  b: {
    attemptId: string;
    title: string;
    submittedAt: number;
    score: number;
    maxMarks: number;
    scorePct: number;
    accuracy: number;
    percentile: number | null;
    correct: number;
    wrong: number;
    unattempted: number;
    negativeLeak: number;
    totalTimeSeconds: number;
    avgSecPerAttempted: number;
    focusExits: number;
    rightToWrong: number;
    wrongToRight: number;
    subjectSwitches: number;
    wastedTimeSec: number;
  };
  deltas: {
    score: number;
    scorePct: number;
    accuracy: number;
    percentile: number | null;
    negativeLeak: number;
    totalTimeSeconds: number;
    avgSecPerAttempted: number;
    focusExits: number;
    rightToWrong: number;
    wrongToRight: number;
    wastedTimeSec: number;
  };
  subjects: SubjectComparisonRow[];
  takeaways: string[];
}

function computeNegativeLeak(attempt: ExamAttempt): number {
  let lost = 0;
  for (const q of attempt.questionTelemetry) {
    if (q.status === 'wrong' && q.marks < 0) {
      lost += Math.abs(q.marks);
    }
  }
  return Number(lost.toFixed(2));
}

function summarizeAttempt(attempt: ExamAttempt) {
  const behavior = resolveAttemptBehaviorSummary(attempt);
  const attempted = attempt.totalCorrect + attempt.totalWrong + (attempt.totalPartial ?? 0);
  const activeTime =
    attempt.totalActiveQuestionTimeSeconds && attempt.totalActiveQuestionTimeSeconds > 0
      ? attempt.totalActiveQuestionTimeSeconds
      : attempt.totalTimeSeconds;
  const pctRes = lookupPercentileFromPaperData(
    attempt.totalScore,
    attempt.paperSnapshot?.percentileData
  );

  return {
    attemptId: attempt.attemptId,
    title: attempt.paperTitle,
    submittedAt: attempt.submittedAt,
    score: attempt.totalScore,
    maxMarks: attempt.maxMarks,
    scorePct: attempt.maxMarks > 0 ? Number(((attempt.totalScore / attempt.maxMarks) * 100).toFixed(1)) : 0,
    accuracy: Number(attempt.accuracy.toFixed(1)),
    percentile: pctRes ? pctRes.percentile : null,
    correct: attempt.totalCorrect,
    wrong: attempt.totalWrong,
    unattempted: attempt.totalUnattempted,
    negativeLeak: computeNegativeLeak(attempt),
    totalTimeSeconds: Math.round(attempt.totalTimeSeconds),
    avgSecPerAttempted: attempted > 0 ? Math.round(activeTime / attempted) : 0,
    focusExits: attempt.focusExitCount,
    rightToWrong: behavior.rightToWrongSwitches,
    wrongToRight: behavior.wrongToRightSwitches,
    subjectSwitches: behavior.subjectSwitchCount,
    wastedTimeSec: Math.round(behavior.wastedTimeSec),
  };
}

const PREFERRED_SUBJECT_ORDER = ['Physics', 'Chemistry', 'Mathematics', 'Maths', 'Biology'];

function sortSubjects(names: string[]): string[] {
  return [...names].sort((x, y) => {
    const ix = PREFERRED_SUBJECT_ORDER.findIndex((p) => p.toLowerCase() === x.toLowerCase());
    const iy = PREFERRED_SUBJECT_ORDER.findIndex((p) => p.toLowerCase() === y.toLowerCase());
    if (ix !== -1 && iy !== -1) return ix - iy;
    if (ix !== -1) return -1;
    if (iy !== -1) return 1;
    return x.localeCompare(y);
  });
}

/**
 * Compares baseline attempt A against target attempt B.
 * Deltas are computed as (B - A).
 */
export function buildAttemptComparison(
  baselineAttempt: ExamAttempt,
  targetAttempt: ExamAttempt
): AttemptComparisonResult {
  const a = summarizeAttempt(baselineAttempt);
  const b = summarizeAttempt(targetAttempt);

  const normSubj = (s: string) => {
    const clean = s.trim() || 'General';
    const lower = clean.toLowerCase();
    if (lower === 'maths' || lower === 'math' || lower === 'mathematics') return 'Mathematics';
    return clean;
  };
  const aMap = new Map(baselineAttempt.subjectStats.map((s) => [normSubj(s.subject).toLowerCase(), { ...s, subject: normSubj(s.subject) }]));
  const bMap = new Map(targetAttempt.subjectStats.map((s) => [normSubj(s.subject).toLowerCase(), { ...s, subject: normSubj(s.subject) }]));
  const labelByKey = new Map<string, string>();
  for (const [k, v] of aMap.entries()) labelByKey.set(k, v.subject);
  for (const [k, v] of bMap.entries()) if (!labelByKey.has(k)) labelByKey.set(k, v.subject);
  const allSubjects = sortSubjects(Array.from(labelByKey.values()));

  const subjects: SubjectComparisonRow[] = allSubjects.map((subject) => {
    const key = subject.toLowerCase();
    const sa = aMap.get(key) ?? null;
    const sb = bMap.get(key) ?? null;
    return {
      subject,
      aScore: sa ? sa.score : null,
      aMaxMarks: sa ? sa.maxMarks : null,
      aAccuracy: sa ? Number(sa.accuracy.toFixed(1)) : null,
      aCorrect: sa ? sa.correct : null,
      aWrong: sa ? sa.wrong : null,
      aTimeSec: sa ? Math.round(sa.activeTimeSeconds) : null,
      bScore: sb ? sb.score : null,
      bMaxMarks: sb ? sb.maxMarks : null,
      bAccuracy: sb ? Number(sb.accuracy.toFixed(1)) : null,
      bCorrect: sb ? sb.correct : null,
      bWrong: sb ? sb.wrong : null,
      bTimeSec: sb ? Math.round(sb.activeTimeSeconds) : null,
      scoreDelta: sa && sb ? Number((sb.score - sa.score).toFixed(2)) : null,
      accuracyDelta: sa && sb ? Number((sb.accuracy - sa.accuracy).toFixed(1)) : null,
    };
  });

  const deltas = {
    score: Number((b.score - a.score).toFixed(2)),
    scorePct: Number((b.scorePct - a.scorePct).toFixed(1)),
    accuracy: Number((b.accuracy - a.accuracy).toFixed(1)),
    percentile:
      a.percentile !== null && b.percentile !== null
        ? Number((b.percentile - a.percentile).toFixed(2))
        : null,
    negativeLeak: Number((b.negativeLeak - a.negativeLeak).toFixed(2)),
    totalTimeSeconds: b.totalTimeSeconds - a.totalTimeSeconds,
    avgSecPerAttempted: b.avgSecPerAttempted - a.avgSecPerAttempted,
    focusExits: b.focusExits - a.focusExits,
    rightToWrong: b.rightToWrong - a.rightToWrong,
    wrongToRight: b.wrongToRight - a.wrongToRight,
    wastedTimeSec: b.wastedTimeSec - a.wastedTimeSec,
  };

  const takeaways: string[] = [];
  if (deltas.score > 0) {
    takeaways.push(`Score rose by +${deltas.score} marks (${deltas.scorePct >= 0 ? '+' : ''}${deltas.scorePct}%).`);
  } else if (deltas.score < 0) {
    takeaways.push(`Score dropped by ${Math.abs(deltas.score)} marks (${deltas.scorePct}%).`);
  } else {
    takeaways.push('Overall score stayed identical between the two attempts.');
  }

  const comparableSubjects = subjects.filter((s) => s.scoreDelta !== null);
  if (comparableSubjects.length > 0) {
    const best = [...comparableSubjects].sort((x, y) => (y.scoreDelta ?? 0) - (x.scoreDelta ?? 0))[0];
    const worst = [...comparableSubjects].sort((x, y) => (x.scoreDelta ?? 0) - (y.scoreDelta ?? 0))[0];
    if (best.scoreDelta !== null && best.scoreDelta > 0) {
      takeaways.push(`Biggest gain: ${best.subject} (+${best.scoreDelta} marks).`);
    }
    if (worst.scoreDelta !== null && worst.scoreDelta < 0) {
      takeaways.push(`Biggest dip: ${worst.subject} (${worst.scoreDelta} marks).`);
    }
  }

  if (deltas.negativeLeak < 0) {
    takeaways.push(`Negative-marking leak improved by saving ${Math.abs(deltas.negativeLeak)} marks.`);
  } else if (deltas.negativeLeak > 0) {
    takeaways.push(`Lost ${deltas.negativeLeak} extra marks to wrong guesses.`);
  }

  if (deltas.avgSecPerAttempted <= -10) {
    takeaways.push(`Faster pace: ${Math.abs(deltas.avgSecPerAttempted)}s quicker per attempted Q.`);
  } else if (deltas.avgSecPerAttempted >= 10) {
    takeaways.push(`Slower pace: +${deltas.avgSecPerAttempted}s longer per attempted Q.`);
  }

  return { a, b, deltas, subjects, takeaways: takeaways.slice(0, 4) };
}

export type ComparableSourceKind = 'cbt' | 'offline';

export interface ComparableSubjectSummary {
  subject: string;
  score: number;
  maxMarks: number;
  correct: number | null;
  wrong: number | null;
  unattempted: number | null;
  accuracy: number;
  activeTimeSeconds: number | null;
}

export interface ComparableChapterSummary {
  subject: string;
  chapter: string;
  correct: number;
  wrong: number;
  unattempted: number;
  accuracy: number;
}

export interface ComparableTestRecord {
  id: string;
  rawId: string;
  source: ComparableSourceKind;
  title: string;
  dateMs: number;
  score: number;
  maxMarks: number;
  scorePct: number;
  accuracy: number;
  percentile: number | null;
  correct: number | null;
  wrong: number | null;
  unattempted: number | null;
  attempted: number | null;
  negativeLeak: number | null;
  totalTimeSeconds: number | null;
  avgSecPerAttempted: number | null;
  focusExits: number | null;
  rightToWrong: number | null;
  wrongToRight: number | null;
  subjectSwitches: number | null;
  wastedTimeSec: number | null;
  subjects: ComparableSubjectSummary[];
  chapters: ComparableChapterSummary[];
  categoryLabel?: string;
  isPartial?: boolean;
  excluded?: boolean;
}

export interface ChapterComparisonRow {
  subject: string;
  chapter: string;
  aAccuracy: number;
  bAccuracy: number;
  accuracyDelta: number;
  aWrong: number;
  bWrong: number;
}

export interface UnifiedComparisonResult {
  a: ComparableTestRecord;
  b: ComparableTestRecord;
  deltas: {
    score: number;
    scorePct: number;
    accuracy: number;
    percentile: number | null;
    attempted: number | null;
    correct: number | null;
    wrong: number | null;
    unattempted: number | null;
    negativeLeak: number | null;
    totalTimeSeconds: number | null;
    avgSecPerAttempted: number | null;
    focusExits: number | null;
    rightToWrong: number | null;
    wrongToRight: number | null;
    wastedTimeSec: number | null;
  };
  subjects: SubjectComparisonRow[];
  improvedChapters: ChapterComparisonRow[];
  recurringWeakChapters: ChapterComparisonRow[];
  takeaways: string[];
}

function normalizeSubjectLabel(s: string): string {
  const clean = s.trim() || 'General';
  const lower = clean.toLowerCase();
  if (lower === 'maths' || lower === 'math' || lower === 'mathematics') return 'Mathematics';
  if (lower === 'phy' || lower === 'physics') return 'Physics';
  if (lower === 'chem' || lower === 'chemistry') return 'Chemistry';
  return clean;
}

function parseNumericPercentile(value: string | number | undefined): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Number(value.toFixed(2));
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/%/g, '').trim();
    const parsed = Number.parseFloat(cleaned);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
      return Number(parsed.toFixed(2));
    }
  }
  return null;
}

function diffOrNull(b: number | null, a: number | null, decimals = 0): number | null {
  if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  const raw = b - a;
  return decimals > 0 ? Number(raw.toFixed(decimals)) : Math.round(raw);
}

function aggregateChaptersFromItems(
  items: Array<{ subject: string; chapter?: string; status: string }>
): ComparableChapterSummary[] {
  const buckets = new Map<
    string,
    { subject: string; chapter: string; correct: number; wrong: number; unattempted: number }
  >();
  for (const item of items) {
    const rawChapter = (item.chapter ?? '').trim();
    if (!rawChapter || rawChapter.toLowerCase() === 'unknown') continue;
    const subject = normalizeSubjectLabel(item.subject);
    const key = `${subject.toLowerCase()}::${rawChapter.toLowerCase()}`;
    const existing = buckets.get(key) ?? {
      subject,
      chapter: rawChapter,
      correct: 0,
      wrong: 0,
      unattempted: 0,
    };
    if (item.status === 'correct') existing.correct += 1;
    else if (item.status === 'wrong') existing.wrong += 1;
    else if (item.status === 'unattempted') existing.unattempted += 1;
    buckets.set(key, existing);
  }
  return Array.from(buckets.values()).map((row) => {
    const denom = row.correct + row.wrong;
    const accuracy = denom > 0 ? Number(((row.correct / denom) * 100).toFixed(1)) : 0;
    return { ...row, accuracy };
  });
}

export function toComparableFromAttempt(attempt: ExamAttempt): ComparableTestRecord {
  const summarized = summarizeAttempt(attempt);
  const partialCount = attempt.totalPartial ?? 0;
  const attempted = attempt.totalCorrect + attempt.totalWrong + partialCount;
  return {
    id: `cbt::${attempt.attemptId}`,
    rawId: attempt.attemptId,
    source: 'cbt',
    title: attempt.paperTitle,
    dateMs: attempt.submittedAt,
    score: summarized.score,
    maxMarks: summarized.maxMarks,
    scorePct: summarized.scorePct,
    accuracy: summarized.accuracy,
    percentile: summarized.percentile,
    correct: attempt.totalCorrect,
    wrong: attempt.totalWrong,
    unattempted: attempt.totalUnattempted,
    attempted,
    negativeLeak: summarized.negativeLeak,
    totalTimeSeconds: summarized.totalTimeSeconds,
    avgSecPerAttempted: summarized.avgSecPerAttempted,
    focusExits: summarized.focusExits,
    rightToWrong: summarized.rightToWrong,
    wrongToRight: summarized.wrongToRight,
    subjectSwitches: summarized.subjectSwitches,
    wastedTimeSec: summarized.wastedTimeSec,
    subjects: attempt.subjectStats.map((s) => ({
      subject: normalizeSubjectLabel(s.subject),
      score: s.score,
      maxMarks: s.maxMarks,
      correct: s.correct,
      wrong: s.wrong,
      unattempted: s.unattempted,
      accuracy: Number(s.accuracy.toFixed(1)),
      activeTimeSeconds: Math.round(s.activeTimeSeconds),
    })),
    chapters: aggregateChaptersFromItems(attempt.questionTelemetry),
    isPartial: Boolean(attempt.isPartialSubjectAttempt),
    excluded:
      attempt.includeInSubjectAnalysis === false || attempt.includeInAnalysis === false,
  };
}

export function toComparableFromOffline(offline: OfflineTestAnalysis): ComparableTestRecord {
  const subjects: ComparableSubjectSummary[] = (offline.subjects ?? []).map((s) => ({
    subject: normalizeSubjectLabel(s.subject),
    score: s.score,
    maxMarks: s.maxMarks,
    correct: typeof s.correct === 'number' ? s.correct : null,
    wrong: typeof s.wrong === 'number' ? s.wrong : null,
    unattempted: typeof s.unattempted === 'number' ? s.unattempted : null,
    accuracy: Number((s.accuracy ?? 0).toFixed(1)),
    activeTimeSeconds: null,
  }));

  let correct: number | null =
    typeof offline.totalCorrect === 'number' ? offline.totalCorrect : null;
  let wrong: number | null =
    typeof offline.totalWrong === 'number' ? offline.totalWrong : null;
  let unattempted: number | null =
    typeof offline.totalUnattempted === 'number' ? offline.totalUnattempted : null;

  if (correct === null && subjects.length > 0 && subjects.every((s) => s.correct !== null)) {
    correct = subjects.reduce((sum, s) => sum + (s.correct ?? 0), 0);
  }
  if (wrong === null && subjects.length > 0 && subjects.every((s) => s.wrong !== null)) {
    wrong = subjects.reduce((sum, s) => sum + (s.wrong ?? 0), 0);
  }
  if (unattempted === null && subjects.length > 0 && subjects.every((s) => s.unattempted !== null)) {
    unattempted = subjects.reduce((sum, s) => sum + (s.unattempted ?? 0), 0);
  }

  if (
    (correct === null || wrong === null || unattempted === null) &&
    Array.isArray(offline.questions) &&
    offline.questions.length > 0
  ) {
    let qCorrect = 0;
    let qWrong = 0;
    let qUnattempted = 0;
    for (const q of offline.questions) {
      if (q.status === 'correct') qCorrect += 1;
      else if (q.status === 'wrong') qWrong += 1;
      else if (q.status === 'unattempted') qUnattempted += 1;
    }
    if (correct === null) correct = qCorrect;
    if (wrong === null) wrong = qWrong;
    if (unattempted === null) unattempted = qUnattempted;
  }

  const attempted =
    correct !== null && wrong !== null ? correct + wrong : null;

  let chapters: ComparableChapterSummary[] = [];
  if (Array.isArray(offline.chapters) && offline.chapters.length > 0) {
    chapters = offline.chapters
      .filter((ch) => ch.chapter && ch.chapter.trim())
      .map((ch) => ({
        subject: normalizeSubjectLabel(ch.subject),
        chapter: ch.chapter.trim(),
        correct: typeof ch.correct === 'number' ? ch.correct : 0,
        wrong: typeof ch.wrong === 'number' ? ch.wrong : 0,
        unattempted: typeof ch.unattempted === 'number' ? ch.unattempted : 0,
        accuracy: Number((ch.accuracy ?? 0).toFixed(1)),
      }));
  } else if (Array.isArray(offline.questions) && offline.questions.length > 0) {
    chapters = aggregateChaptersFromItems(offline.questions);
  }

  return {
    id: `offline::${offline.id}`,
    rawId: offline.id,
    source: 'offline',
    title: offline.title,
    dateMs: offline.testDate || offline.importedAt,
    score: offline.totalScore,
    maxMarks: offline.maxMarks,
    scorePct:
      offline.maxMarks > 0
        ? Number(((offline.totalScore / offline.maxMarks) * 100).toFixed(1))
        : 0,
    accuracy: Number((offline.accuracy ?? 0).toFixed(1)),
    percentile: parseNumericPercentile(offline.percentile),
    correct,
    wrong,
    unattempted,
    attempted,
    negativeLeak: null,
    totalTimeSeconds: null,
    avgSecPerAttempted: null,
    focusExits: null,
    rightToWrong: null,
    wrongToRight: null,
    subjectSwitches: null,
    wastedTimeSec: null,
    subjects,
    chapters,
    categoryLabel: offline.examType,
  };
}

export function buildUnifiedComparison(
  a: ComparableTestRecord,
  b: ComparableTestRecord
): UnifiedComparisonResult {
  const mergeSubjectRow = (
    map: Map<string, ComparableSubjectSummary>,
    row: ComparableSubjectSummary
  ) => {
    const normalizedLabel = normalizeSubjectLabel(row.subject);
    const key = normalizedLabel.toLowerCase();
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { ...row, subject: normalizedLabel });
      return;
    }
    const correct =
      prev.correct !== null || row.correct !== null
        ? (prev.correct ?? 0) + (row.correct ?? 0)
        : null;
    const wrong =
      prev.wrong !== null || row.wrong !== null
        ? (prev.wrong ?? 0) + (row.wrong ?? 0)
        : null;
    const denom = (correct ?? 0) + (wrong ?? 0);
    map.set(key, {
      ...prev,
      subject: normalizedLabel,
      score: Number((prev.score + row.score).toFixed(2)),
      maxMarks: prev.maxMarks + row.maxMarks,
      correct,
      wrong,
      accuracy:
        denom > 0 && correct !== null
          ? Number(((correct / denom) * 100).toFixed(1))
          : Number(((prev.accuracy + row.accuracy) / 2).toFixed(1)),
      activeTimeSeconds:
        prev.activeTimeSeconds !== null || row.activeTimeSeconds !== null
          ? (prev.activeTimeSeconds ?? 0) + (row.activeTimeSeconds ?? 0)
          : null,
    });
  };

  const aMap = new Map<string, ComparableSubjectSummary>();
  for (const s of a.subjects) mergeSubjectRow(aMap, s);
  const bMap = new Map<string, ComparableSubjectSummary>();
  for (const s of b.subjects) mergeSubjectRow(bMap, s);

  const labelByKey = new Map<string, string>();
  for (const [k, v] of aMap.entries()) labelByKey.set(k, v.subject);
  for (const [k, v] of bMap.entries()) if (!labelByKey.has(k)) labelByKey.set(k, v.subject);
  const allSubjects = sortSubjects(Array.from(labelByKey.values()));

  const subjects: SubjectComparisonRow[] = allSubjects.map((subject) => {
    const key = subject.toLowerCase();
    const sa = aMap.get(key) ?? null;
    const sb = bMap.get(key) ?? null;
    return {
      subject,
      aScore: sa ? sa.score : null,
      aMaxMarks: sa ? sa.maxMarks : null,
      aAccuracy: sa ? sa.accuracy : null,
      aCorrect: sa ? sa.correct : null,
      aWrong: sa ? sa.wrong : null,
      aTimeSec: sa ? sa.activeTimeSeconds : null,
      bScore: sb ? sb.score : null,
      bMaxMarks: sb ? sb.maxMarks : null,
      bAccuracy: sb ? sb.accuracy : null,
      bCorrect: sb ? sb.correct : null,
      bWrong: sb ? sb.wrong : null,
      bTimeSec: sb ? sb.activeTimeSeconds : null,
      scoreDelta: sa && sb ? Number((sb.score - sa.score).toFixed(2)) : null,
      accuracyDelta: sa && sb ? Number((sb.accuracy - sa.accuracy).toFixed(1)) : null,
    };
  });

  // Chapter-wise overlaps (only compare chapters that were actually attempted so skipped chapters
  // never appear as fake "+100%" gains or "Recurring Weak Chapters").
  const aChapMap = new Map<string, ComparableChapterSummary>();
  for (const ch of a.chapters) {
    aChapMap.set(`${ch.subject.toLowerCase()}::${ch.chapter.toLowerCase()}`, ch);
  }
  const overlappingChapters: ChapterComparisonRow[] = [];
  for (const chB of b.chapters) {
    const key = `${chB.subject.toLowerCase()}::${chB.chapter.toLowerCase()}`;
    const chA = aChapMap.get(key);
    if (!chA) continue;
    const aAttempted = chA.correct + chA.wrong > 0;
    const bAttempted = chB.correct + chB.wrong > 0;
    if (!aAttempted || !bAttempted) continue;
    overlappingChapters.push({
      subject: chB.subject,
      chapter: chB.chapter,
      aAccuracy: chA.accuracy,
      bAccuracy: chB.accuracy,
      accuracyDelta: Number((chB.accuracy - chA.accuracy).toFixed(1)),
      aWrong: chA.wrong,
      bWrong: chB.wrong,
    });
  }

  const improvedChapters = overlappingChapters
    .filter((c) => c.accuracyDelta > 0)
    .sort((x, y) => y.accuracyDelta - x.accuracyDelta)
    .slice(0, 5);

  const recurringWeakChapters = overlappingChapters
    .filter(
      (c) =>
        (c.aAccuracy < 70 && c.bAccuracy < 70) ||
        (c.aWrong > 0 && c.bWrong > 0 && c.bAccuracy < 75)
    )
    .sort((x, y) => x.bAccuracy - y.bAccuracy || y.bWrong - x.bWrong)
    .slice(0, 5);

  const deltas = {
    score: Number((b.score - a.score).toFixed(2)),
    scorePct: Number((b.scorePct - a.scorePct).toFixed(1)),
    accuracy: Number((b.accuracy - a.accuracy).toFixed(1)),
    percentile: diffOrNull(b.percentile, a.percentile, 2),
    attempted: diffOrNull(b.attempted, a.attempted),
    correct: diffOrNull(b.correct, a.correct),
    wrong: diffOrNull(b.wrong, a.wrong),
    unattempted: diffOrNull(b.unattempted, a.unattempted),
    negativeLeak: diffOrNull(b.negativeLeak, a.negativeLeak, 2),
    totalTimeSeconds: diffOrNull(b.totalTimeSeconds, a.totalTimeSeconds),
    avgSecPerAttempted: diffOrNull(b.avgSecPerAttempted, a.avgSecPerAttempted),
    focusExits: diffOrNull(b.focusExits, a.focusExits),
    rightToWrong: diffOrNull(b.rightToWrong, a.rightToWrong),
    wrongToRight: diffOrNull(b.wrongToRight, a.wrongToRight),
    wastedTimeSec: diffOrNull(b.wastedTimeSec, a.wastedTimeSec),
  };

  const takeaways: string[] = [];
  if (deltas.score > 0) {
    takeaways.push(
      `Score rose by +${deltas.score} marks (${deltas.scorePct >= 0 ? '+' : ''}${deltas.scorePct}%).`
    );
  } else if (deltas.score < 0) {
    takeaways.push(`Score dropped by ${Math.abs(deltas.score)} marks (${deltas.scorePct}%).`);
  } else {
    takeaways.push('Overall score stayed identical between the two tests.');
  }

  const comparableSubjects = subjects.filter((s) => s.scoreDelta !== null);
  if (comparableSubjects.length > 0) {
    const best = [...comparableSubjects].sort(
      (x, y) => (y.scoreDelta ?? 0) - (x.scoreDelta ?? 0)
    )[0];
    const worst = [...comparableSubjects].sort(
      (x, y) => (x.scoreDelta ?? 0) - (y.scoreDelta ?? 0)
    )[0];
    if (best.scoreDelta !== null && best.scoreDelta > 0) {
      takeaways.push(`Biggest gain: ${best.subject} (+${best.scoreDelta} marks).`);
    }
    if (worst.scoreDelta !== null && worst.scoreDelta < 0) {
      takeaways.push(`Biggest dip: ${worst.subject} (${worst.scoreDelta} marks).`);
    }
  }

  if (deltas.negativeLeak !== null) {
    if (deltas.negativeLeak < 0) {
      takeaways.push(
        `Negative-marking leak improved by saving ${Math.abs(deltas.negativeLeak)} marks.`
      );
    } else if (deltas.negativeLeak > 0) {
      takeaways.push(`Lost ${deltas.negativeLeak} extra marks to wrong guesses.`);
    }
  }

  if (deltas.avgSecPerAttempted !== null) {
    if (deltas.avgSecPerAttempted <= -10) {
      takeaways.push(`Faster pace: ${Math.abs(deltas.avgSecPerAttempted)}s quicker per attempted Q.`);
    } else if (deltas.avgSecPerAttempted >= 10) {
      takeaways.push(`Slower pace: +${deltas.avgSecPerAttempted}s longer per attempted Q.`);
    }
  }

  if (improvedChapters.length > 0 && takeaways.length < 4) {
    const top = improvedChapters[0];
    takeaways.push(`Top chapter jump: ${top.chapter} (+${top.accuracyDelta}% accuracy).`);
  }

  return {
    a,
    b,
    deltas,
    subjects,
    improvedChapters,
    recurringWeakChapters,
    takeaways: takeaways.slice(0, 4),
  };
}
