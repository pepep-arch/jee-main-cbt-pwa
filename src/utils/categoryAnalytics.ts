import type {
  AttemptCategory,
  ExamAttempt,
  MistakeMeta,
  MistakeReasonTag,
  OfflineTestAnalysis,
} from '../types/exam';
import { MISTAKE_REASON_TAGS } from '../types/exam';
import { buildMistakeNotebook, computeReasonMarksCost } from './mistakeNotebook';
import { filterAttemptsForOverallAnalysis } from './insights';
import {
  canonicalSubjectNameForMatch,
  filterStandard300MarkOffline,
  isStandard300MarkExam,
  resolveAttemptCategory,
} from './scoring';
import type { CombinedTrendPoint } from './offlineAnalysis';
import { resolveAttemptBehaviorSummary } from './telemetry';

export type FullTestCategoryFilter = 'all' | 'gtm_official' | 'gtm_igtm' | 'pyq';
export type TrendCategoryFilter = 'all' | 'gtm_official' | 'gtm_igtm' | 'pyq';

export const CANONICAL_PCM_SUBJECTS = ['Physics', 'Chemistry', 'Mathematics'] as const;
export type PcmSubject = (typeof CANONICAL_PCM_SUBJECTS)[number];

export interface SubjectScoreSnapshot {
  score: number;
  maxMarks: number;
  accuracy: number;
  correct: number;
  wrong: number;
  unattempted: number;
  negativeLoss: number;
  sec1Score: number | null;
  sec2Score: number | null;
}

export interface UnifiedFullTestRecord {
  id: string;
  kind: 'cbt' | 'offline';
  title: string;
  dateMs: number;
  category: AttemptCategory;
  score: number;
  maxMarks: number;
  scorePercent: number;
  accuracy: number;
  correct: number;
  wrong: number;
  unattempted: number;
  totalQuestions: number;
  attemptRatePct: number;
  negativeLoss: number;
  swingLoss: number;
  classRank: string | null;
  classTopperScore: number | null;
  gapToTopper: number | null;
  subjects: Record<PcmSubject, SubjectScoreSnapshot | null>;
  rawAttempt?: ExamAttempt;
  rawOffline?: OfflineTestAnalysis;
}

export interface CategoryKpiSummary {
  testCount: number;
  cbtCount: number;
  offlineCount: number;
  avgScore: number | null;
  bestScore: number | null;
  latestScore: number | null;
  scoreDeltaVsPrev: number | null;
  avgAccuracy: number | null;
  bestAccuracy: number | null;
  avgAttemptRatePct: number | null;
  avgNegCost: number | null;
  avgSwingCost: number | null;
  latestClassRank: string | null;
  latestClassTopperScore: number | null;
  avgGapToTopper: number | null;
  benchmarkTestCount: number;
}

export interface CategorySubjectDeepRow {
  subject: PcmSubject;
  testCount: number;
  avgScore: number | null;
  bestScore: number | null;
  lowestScore: number | null;
  avgAccuracy: number | null;
  avgCorrect: number | null;
  avgWrong: number | null;
  avgUnattempted: number | null;
  avgNegLoss: number | null;
  scoreSharePct: number | null;
  sec1ScoreAvg: number | null;
  sec2ScoreAvg: number | null;
  hasSectionSplit: boolean;
}

export interface CategoryTelemetrySummary {
  hasTelemetry: boolean;
  cbtWithTelemetryCount: number;
  avgTimeCorrectSec: number | null;
  avgTimeWrongSec: number | null;
  avgTimeSkippedSec: number | null;
  rightToWrongCount: number;
  wrongToRightCount: number;
  avgFocusExits: number | null;
  totalAwayTimeSec: number;
  avgAwayTimeSec: number | null;
  timeSinkCount: number;
  wastedTimeSec: number;
}

export interface CategoryChapterInsightRow {
  subject: string;
  chapter: string;
  correct: number;
  wrong: number;
  unattempted: number;
  accuracy: number;
}

export interface CategoryReasonRow {
  tag: MistakeReasonTag;
  count: number;
  marksLost: number;
}

export interface CategoryAnalyticsResult {
  category: FullTestCategoryFilter;
  records: UnifiedFullTestRecord[];
  kpis: CategoryKpiSummary;
  trendPoints: CombinedTrendPoint[];
  subjects: CategorySubjectDeepRow[];
  telemetry: CategoryTelemetrySummary;
  weakestChapters: CategoryChapterInsightRow[];
  strongestChapters: CategoryChapterInsightRow[];
  mistakeReasons: CategoryReasonRow[];
}

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Number(n.toFixed(1))));
}

function parseNumericScore(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const cleaned = raw.trim().split('/')[0]?.trim() ?? '';
    const num = Number(cleaned);
    if (cleaned && Number.isFinite(num)) return num;
  }
  return null;
}

function parseRankLabel(raw: unknown): string | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return null;
}

function toPcmSubject(raw: string): PcmSubject | null {
  const canon = canonicalSubjectNameForMatch(raw);
  if (canon === 'physics') return 'Physics';
  if (canon === 'chemistry') return 'Chemistry';
  if (canon === 'mathematics') return 'Mathematics';
  return null;
}

function classifySectionBucket(section: string | undefined): 1 | 2 | null {
  if (!section) return null;
  const s = section.trim().toLowerCase();
  if (!s) return null;
  if (/\b(?:sec|section)\s*[-_.]?\s*(?:b|ii|2)\b/.test(s)) return 2;
  if (/\b(?:sec|section)\s*[-_.]?\s*(?:a|i|1)\b/.test(s)) return 1;
  if (/^(?:b|ii|2)\b/.test(s)) return 2;
  if (/^(?:a|i|1)\b/.test(s)) return 1;
  return null;
}

export function resolveOfflineCategory(off: OfflineTestAnalysis): AttemptCategory {
  if (!isStandard300MarkExam(off)) return 'misc';
  return resolveAttemptCategory({
    paperTitle: off.title,
    maxMarks: off.maxMarks,
    examType: off.examType,
  });
}

export function matchesTrendCategory(
  cat: AttemptCategory,
  filter: TrendCategoryFilter
): boolean {
  if (filter === 'all') return true;
  return cat === filter;
}

export function buildCategoryTrendPoints(
  attempts: ExamAttempt[],
  offlineAnalyses: OfflineTestAnalysis[],
  filter: TrendCategoryFilter = 'all'
): CombinedTrendPoint[] {
  const points: CombinedTrendPoint[] = [];

  for (const a of attempts) {
    const cat = resolveAttemptCategory(a);
    if (!matchesTrendCategory(cat, filter)) continue;
    const pct =
      a.maxMarks > 0
        ? Math.max(-100, Math.min(100, Number(((a.totalScore / a.maxMarks) * 100).toFixed(1))))
        : 0;
    points.push({
      id: a.attemptId,
      source: 'cbt',
      category: cat,
      title: a.paperTitle,
      dateMs: a.submittedAt,
      score: a.totalScore,
      maxMarks: a.maxMarks,
      scorePercent: pct,
      accuracy: clampPct(a.accuracy),
    });
  }

  for (const o of offlineAnalyses) {
    const cat = resolveOfflineCategory(o);
    if (!matchesTrendCategory(cat, filter)) continue;
    const pct =
      o.maxMarks > 0
        ? Math.max(-100, Math.min(100, Number(((o.totalScore / o.maxMarks) * 100).toFixed(1))))
        : 0;
    points.push({
      id: o.id,
      source: 'offline',
      category: cat,
      title: o.title,
      dateMs: o.testDate,
      score: o.totalScore,
      maxMarks: o.maxMarks,
      scorePercent: pct,
      accuracy: clampPct(o.accuracy),
    });
  }

  return points.sort((a, b) => a.dateMs - b.dateMs);
}

function buildCbtRecord(attempt: ExamAttempt): UnifiedFullTestRecord {
  const cat = resolveAttemptCategory(attempt);
  const subjects: Record<PcmSubject, SubjectScoreSnapshot | null> = {
    Physics: null,
    Chemistry: null,
    Mathematics: null,
  };

  let totalNegLoss = 0;
  let totalSwingLoss = 0;

  for (const row of attempt.questionTelemetry) {
    if (row.status === 'wrong') {
      const neg = row.marks < 0 ? Math.abs(row.marks) : 0;
      totalNegLoss += neg;
      totalSwingLoss += neg + 4;
    }
  }

  for (const st of attempt.subjectStats) {
    const pcm = toPcmSubject(st.subject);
    if (!pcm) continue;
    const subjRows = attempt.questionTelemetry.filter((r) => toPcmSubject(r.subject) === pcm);
    let subjNeg = 0;
    let sec1Sum = 0;
    let sec2Sum = 0;
    let hasSec1 = false;
    let hasSec2 = false;
    for (const r of subjRows) {
      if (r.status === 'wrong' && r.marks < 0) subjNeg += Math.abs(r.marks);
      const bucket = classifySectionBucket(r.section);
      if (bucket === 1) {
        hasSec1 = true;
        sec1Sum += r.marks;
      } else if (bucket === 2) {
        hasSec2 = true;
        sec2Sum += r.marks;
      }
    }
    subjects[pcm] = {
      score: st.score,
      maxMarks: st.maxMarks,
      accuracy: clampPct(st.accuracy),
      correct: st.correct,
      wrong: st.wrong,
      unattempted: st.unattempted,
      negativeLoss: Number(subjNeg.toFixed(2)),
      sec1Score: hasSec1 ? Number(sec1Sum.toFixed(2)) : null,
      sec2Score: hasSec2 ? Number(sec2Sum.toFixed(2)) : null,
    };
  }

  const totalQuestions =
    attempt.questionTelemetry.length > 0
      ? attempt.questionTelemetry.length
      : attempt.totalCorrect + attempt.totalWrong + attempt.totalUnattempted + (attempt.totalPartial ?? 0);
  const attempted = attempt.totalCorrect + attempt.totalWrong + (attempt.totalPartial ?? 0);
  const denom = totalQuestions > 0 ? totalQuestions : 75;
  const pct =
    attempt.maxMarks > 0
      ? Math.max(-100, Math.min(100, Number(((attempt.totalScore / attempt.maxMarks) * 100).toFixed(1))))
      : 0;

  return {
    id: attempt.attemptId,
    kind: 'cbt',
    title: attempt.paperTitle,
    dateMs: attempt.submittedAt,
    category: cat,
    score: attempt.totalScore,
    maxMarks: attempt.maxMarks,
    scorePercent: pct,
    accuracy: clampPct(attempt.accuracy),
    correct: attempt.totalCorrect,
    wrong: attempt.totalWrong,
    unattempted: attempt.totalUnattempted,
    totalQuestions,
    attemptRatePct: clampPct((attempted / denom) * 100),
    negativeLoss: Number(totalNegLoss.toFixed(2)),
    swingLoss: Number(totalSwingLoss.toFixed(2)),
    classRank: null,
    classTopperScore: null,
    gapToTopper: null,
    subjects,
    rawAttempt: attempt,
  };
}

function buildOfflineRecord(off: OfflineTestAnalysis): UnifiedFullTestRecord {
  const cat = resolveOfflineCategory(off);
  const subjects: Record<PcmSubject, SubjectScoreSnapshot | null> = {
    Physics: null,
    Chemistry: null,
    Mathematics: null,
  };

  let derivedCorrect = 0;
  let derivedWrong = 0;
  let derivedUnattempted = 0;

  for (const s of off.subjects) {
    const pcm = toPcmSubject(s.subject);
    if (!pcm) continue;
    const correct = s.correct ?? 0;
    const wrong = s.wrong ?? 0;
    const unattempted = s.unattempted ?? 0;
    derivedCorrect += correct;
    derivedWrong += wrong;
    derivedUnattempted += unattempted;

    const qRows = (off.questions ?? []).filter((q) => toPcmSubject(q.subject) === pcm);
    let sec1Sum = 0;
    let sec2Sum = 0;
    let hasSec1 = false;
    let hasSec2 = false;
    for (const q of qRows) {
      const b = classifySectionBucket(q.section);
      const qMarks = q.status === 'correct' ? 4 : q.status === 'wrong' ? -1 : 0;
      if (b === 1) {
        hasSec1 = true;
        sec1Sum += qMarks;
      } else if (b === 2) {
        hasSec2 = true;
        sec2Sum += qMarks;
      }
    }

    subjects[pcm] = {
      score: s.score,
      maxMarks: s.maxMarks,
      accuracy: clampPct(s.accuracy),
      correct,
      wrong,
      unattempted,
      negativeLoss: wrong,
      sec1Score: hasSec1 ? sec1Sum : null,
      sec2Score: hasSec2 ? sec2Sum : null,
    };
  }

  const derivedTotal = derivedCorrect + derivedWrong + derivedUnattempted;
  const hasQuestions = Array.isArray(off.questions) && off.questions.length > 0;
  const useQuestionCounts = hasQuestions && (derivedTotal === 0 || off.questions!.length >= derivedTotal);
  const totalCorrect =
    off.totalCorrect ??
    (useQuestionCounts ? off.questions!.filter((q) => q.status === 'correct').length : derivedCorrect);
  const totalWrong =
    off.totalWrong ??
    (useQuestionCounts ? off.questions!.filter((q) => q.status === 'wrong').length : derivedWrong);
  const totalUnattempted =
    off.totalUnattempted ??
    (useQuestionCounts
      ? off.questions!.filter((q) => q.status === 'unattempted').length
      : derivedUnattempted);
  const totalQuestions = totalCorrect + totalWrong + totalUnattempted;
  const denom = totalQuestions > 0 ? totalQuestions : 75;
  const attempted = totalCorrect + totalWrong;
  const pct =
    off.maxMarks > 0
      ? Math.max(-100, Math.min(100, Number(((off.totalScore / off.maxMarks) * 100).toFixed(1))))
      : 0;

  const classRank = parseRankLabel(off.rank ?? off.rawData?.classRank);
  const classTopperScore = parseNumericScore(off.rawData?.classTopperScore);
  const gapToTopper =
    classTopperScore !== null ? Number((classTopperScore - off.totalScore).toFixed(1)) : null;

  return {
    id: off.id,
    kind: 'offline',
    title: off.title,
    dateMs: off.testDate,
    category: cat,
    score: off.totalScore,
    maxMarks: off.maxMarks,
    scorePercent: pct,
    accuracy: clampPct(off.accuracy),
    correct: totalCorrect,
    wrong: totalWrong,
    unattempted: totalUnattempted,
    totalQuestions: denom,
    attemptRatePct: clampPct((attempted / denom) * 100),
    negativeLoss: totalWrong,
    swingLoss: totalWrong * 5,
    classRank,
    classTopperScore,
    gapToTopper,
    subjects,
    rawOffline: off,
  };
}

function avgOrNull(values: number[]): number | null {
  if (values.length === 0) return null;
  return Number((values.reduce((s, v) => s + v, 0) / values.length).toFixed(1));
}

export function computeCategoryAnalytics(
  attempts: ExamAttempt[],
  offlineAnalyses: OfflineTestAnalysis[],
  mistakeMeta: MistakeMeta[],
  category: FullTestCategoryFilter = 'all'
): CategoryAnalyticsResult {
  const fullCbt = filterAttemptsForOverallAnalysis(attempts).filter((a) => {
    const cat = resolveAttemptCategory(a);
    if (cat === 'misc') return false;
    return category === 'all' ? true : cat === category;
  });

  const fullOffline = filterStandard300MarkOffline(offlineAnalyses).filter((o) => {
    const cat = resolveOfflineCategory(o);
    if (cat === 'misc') return false;
    return category === 'all' ? true : cat === category;
  });

  const records = [
    ...fullCbt.map(buildCbtRecord),
    ...fullOffline.map(buildOfflineRecord),
  ].sort((a, b) => a.dateMs - b.dateMs);

  const testCount = records.length;
  const scores = records.map((r) => r.score);
  const accs = records.map((r) => r.accuracy);
  const latest = testCount > 0 ? records[testCount - 1] : null;
  const prev = testCount >= 2 ? records[testCount - 2] : null;

  const benchmarkRecords = records.filter(
    (r) => r.classRank !== null || r.classTopperScore !== null
  );
  const latestBenchmark =
    benchmarkRecords.length > 0 ? benchmarkRecords[benchmarkRecords.length - 1] : null;
  const gaps = records
    .map((r) => r.gapToTopper)
    .filter((g): g is number => g !== null && Number.isFinite(g));

  const kpis: CategoryKpiSummary = {
    testCount,
    cbtCount: fullCbt.length,
    offlineCount: fullOffline.length,
    avgScore: avgOrNull(scores),
    bestScore: scores.length > 0 ? Math.max(...scores) : null,
    latestScore: latest ? latest.score : null,
    scoreDeltaVsPrev:
      latest && prev ? Number((latest.score - prev.score).toFixed(1)) : null,
    avgAccuracy: avgOrNull(accs),
    bestAccuracy: accs.length > 0 ? Math.max(...accs) : null,
    avgAttemptRatePct: avgOrNull(records.map((r) => r.attemptRatePct)),
    avgNegCost: avgOrNull(records.map((r) => r.negativeLoss)),
    avgSwingCost: avgOrNull(records.map((r) => r.swingLoss)),
    latestClassRank: latestBenchmark?.classRank ?? null,
    latestClassTopperScore: latestBenchmark?.classTopperScore ?? null,
    avgGapToTopper: avgOrNull(gaps),
    benchmarkTestCount: benchmarkRecords.length,
  };

  const trendPoints: CombinedTrendPoint[] = records.map((r) => ({
    id: r.id,
    source: r.kind,
    category: r.category,
    title: r.title,
    dateMs: r.dateMs,
    score: r.score,
    maxMarks: r.maxMarks,
    scorePercent: r.scorePercent,
    accuracy: r.accuracy,
  }));

  // Subject-wise deep comparison across Physics, Chemistry, Mathematics
  const totalAvgScoreSum = CANONICAL_PCM_SUBJECTS.reduce((sum, subj) => {
    const vals = records
      .map((r) => r.subjects[subj]?.score)
      .filter((v): v is number => typeof v === 'number');
    return sum + (vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0);
  }, 0);

  const subjects: CategorySubjectDeepRow[] = CANONICAL_PCM_SUBJECTS.map((subj) => {
    const snaps = records
      .map((r) => r.subjects[subj])
      .filter((s): s is SubjectScoreSnapshot => s !== null);
    const subjScores = snaps.map((s) => s.score);
    const avgScore = avgOrNull(subjScores);
    const sec1Vals = snaps.map((s) => s.sec1Score).filter((v): v is number => v !== null);
    const sec2Vals = snaps.map((s) => s.sec2Score).filter((v): v is number => v !== null);
    const scoreSharePct =
      avgScore !== null && totalAvgScoreSum > 0
        ? Number(((avgScore / totalAvgScoreSum) * 100).toFixed(1))
        : null;

    return {
      subject: subj,
      testCount: snaps.length,
      avgScore,
      bestScore: subjScores.length > 0 ? Math.max(...subjScores) : null,
      lowestScore: subjScores.length > 0 ? Math.min(...subjScores) : null,
      avgAccuracy: avgOrNull(snaps.map((s) => s.accuracy)),
      avgCorrect: avgOrNull(snaps.map((s) => s.correct)),
      avgWrong: avgOrNull(snaps.map((s) => s.wrong)),
      avgUnattempted: avgOrNull(snaps.map((s) => s.unattempted)),
      avgNegLoss: avgOrNull(snaps.map((s) => s.negativeLoss)),
      scoreSharePct,
      sec1ScoreAvg: avgOrNull(sec1Vals),
      sec2ScoreAvg: avgOrNull(sec2Vals),
      hasSectionSplit: sec1Vals.length > 0 || sec2Vals.length > 0,
    };
  });

  // Behavior & Time Telemetry (strictly real CBT telemetry)
  let correctTimeSum = 0;
  let correctTimeCnt = 0;
  let wrongTimeSum = 0;
  let wrongTimeCnt = 0;
  let skippedTimeSum = 0;
  let skippedTimeCnt = 0;
  let rightToWrongCount = 0;
  let wrongToRightCount = 0;
  let focusExitSum = 0;
  let totalAwayTimeSec = 0;
  let timeSinkCount = 0;
  let wastedTimeSec = 0;
  let cbtWithTelemetryCount = 0;

  for (const a of fullCbt) {
    const hasTiming = a.questionTelemetry.some((q) => q.activeTimeSeconds > 0);
    if (!hasTiming) continue;
    cbtWithTelemetryCount += 1;
    focusExitSum += a.focusExitCount || 0;
    totalAwayTimeSec += a.totalAwayTimeSeconds || 0;

    const behavior = resolveAttemptBehaviorSummary(a);
    rightToWrongCount += behavior.rightToWrongSwitches;
    wrongToRightCount += behavior.wrongToRightSwitches;

    for (const q of a.questionTelemetry) {
      const sec = Math.max(0, q.activeTimeSeconds || 0);
      if (q.status === 'correct') {
        correctTimeSum += sec;
        correctTimeCnt += 1;
      } else if (q.status === 'wrong') {
        wrongTimeSum += sec;
        wrongTimeCnt += 1;
        if (sec > 180) {
          timeSinkCount += 1;
          wastedTimeSec += sec;
        }
      } else if (q.status === 'unattempted') {
        skippedTimeSum += sec;
        skippedTimeCnt += 1;
        if (sec > 180) {
          timeSinkCount += 1;
          wastedTimeSec += sec;
        }
      }
    }
  }

  const telemetry: CategoryTelemetrySummary = {
    hasTelemetry: cbtWithTelemetryCount > 0,
    cbtWithTelemetryCount,
    avgTimeCorrectSec:
      correctTimeCnt > 0 ? Math.round(correctTimeSum / correctTimeCnt) : null,
    avgTimeWrongSec: wrongTimeCnt > 0 ? Math.round(wrongTimeSum / wrongTimeCnt) : null,
    avgTimeSkippedSec:
      skippedTimeCnt > 0 ? Math.round(skippedTimeSum / skippedTimeCnt) : null,
    rightToWrongCount,
    wrongToRightCount,
    avgFocusExits:
      cbtWithTelemetryCount > 0
        ? Number((focusExitSum / cbtWithTelemetryCount).toFixed(1))
        : null,
    totalAwayTimeSec: Math.round(totalAwayTimeSec),
    avgAwayTimeSec:
      cbtWithTelemetryCount > 0 ? Math.round(totalAwayTimeSec / cbtWithTelemetryCount) : null,
    timeSinkCount,
    wastedTimeSec: Math.round(wastedTimeSec),
  };

  // Chapter Intelligence across CBT + Offline
  const chapterMap = new Map<
    string,
    { subject: string; chapter: string; correct: number; wrong: number; unattempted: number }
  >();
  const addChapterCounts = (
    subject: string,
    chapter: string,
    correct: number,
    wrong: number,
    unattempted: number
  ) => {
    const cleanSubj = toPcmSubject(subject) ?? (subject.trim() || 'General');
    const cleanChap = chapter.trim();
    if (!cleanChap) return;
    const key = `${cleanSubj.toLowerCase()}::${cleanChap.toLowerCase()}`;
    const cur = chapterMap.get(key) ?? {
      subject: cleanSubj,
      chapter: cleanChap,
      correct: 0,
      wrong: 0,
      unattempted: 0,
    };
    cur.correct += correct;
    cur.wrong += wrong;
    cur.unattempted += unattempted;
    chapterMap.set(key, cur);
  };

  for (const a of fullCbt) {
    for (const q of a.questionTelemetry) {
      addChapterCounts(
        q.subject,
        q.chapter,
        q.status === 'correct' ? 1 : 0,
        q.status === 'wrong' ? 1 : 0,
        q.status === 'unattempted' ? 1 : 0
      );
    }
  }

  for (const o of fullOffline) {
    if (Array.isArray(o.questions) && o.questions.length > 0) {
      for (const q of o.questions) {
        addChapterCounts(
          q.subject,
          q.chapter,
          q.status === 'correct' ? 1 : 0,
          q.status === 'wrong' ? 1 : 0,
          q.status === 'unattempted' ? 1 : 0
        );
      }
    } else if (Array.isArray(o.chapters) && o.chapters.length > 0) {
      for (const ch of o.chapters) {
        addChapterCounts(
          ch.subject,
          ch.chapter,
          ch.correct ?? 0,
          ch.wrong ?? 0,
          ch.unattempted ?? 0
        );
      }
    }
  }

  const chapterRows: CategoryChapterInsightRow[] = Array.from(chapterMap.values())
    .filter((c) => c.correct + c.wrong > 0)
    .map((c) => ({
      ...c,
      accuracy: clampPct((c.correct / (c.correct + c.wrong)) * 100),
    }));

  const weakestChapters = [...chapterRows]
    .sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong || a.chapter.localeCompare(b.chapter))
    .slice(0, 5);

  const strongestChapters = [...chapterRows]
    .filter((c) => c.correct > 0)
    .sort(
      (a, b) =>
        b.accuracy - a.accuracy || b.correct - a.correct || a.chapter.localeCompare(b.chapter)
    )
    .slice(0, 5);

  // Mistake Reason Breakdown across all 9 tags scoped strictly to tests in this category
  const notebookItems = buildMistakeNotebook(fullCbt, mistakeMeta, fullOffline);
  const costList = computeReasonMarksCost(notebookItems);
  const costMap = new Map(costList.map((row) => [row.tag, row]));
  const rawCounts = new Map<MistakeReasonTag, number>();
  for (const item of notebookItems) {
    if (item.mastered || !item.reasonTag) continue;
    rawCounts.set(item.reasonTag, (rawCounts.get(item.reasonTag) ?? 0) + 1);
  }
  const mistakeReasons: CategoryReasonRow[] = MISTAKE_REASON_TAGS.map((tag) => ({
    tag,
    count: rawCounts.get(tag) ?? costMap.get(tag)?.count ?? 0,
    marksLost: costMap.get(tag)?.marksLost ?? 0,
  })).sort((a, b) => b.marksLost - a.marksLost || b.count - a.count);

  return {
    category,
    records,
    kpis,
    trendPoints,
    subjects,
    telemetry,
    weakestChapters,
    strongestChapters,
    mistakeReasons,
  };
}
