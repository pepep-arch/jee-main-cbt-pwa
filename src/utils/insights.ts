import type { ExamAttempt, QuestionResultStatus } from '../types/exam';
import { isStandard300MarkExam } from './scoring';

export const DEFAULT_TIME_SINK_THRESHOLD_SEC = 150;

export interface TimeSinkTrapItem {
  attemptId: string;
  paperTitle: string;
  submittedAt: number;
  testId: string;
  questionId: string;
  qNo: number;
  subject: string;
  chapter: string;
  topic: string;
  status: Extract<QuestionResultStatus, 'wrong' | 'unattempted'>;
  activeTimeSeconds: number;
  maxMarks: number;
  marksLost: number;
}

export interface TimeSinkTrapSummary {
  thresholdSeconds: number;
  trapCount: number;
  totalSecondsLost: number;
  totalMinutesLost: number;
  estimatedRecoverableMarks: number;
  items: TimeSinkTrapItem[];
}

export interface SubjectOrderComparisonRow {
  sequenceKey: string;
  label: string;
  attemptCount: number;
  avgScore: number;
  avgMaxMarks: number;
  avgScorePercent: number;
  avgAccuracy: number;
}

export interface SubjectOrderInsightResult {
  totalIncludedAttempts: number;
  hasEnoughData: boolean;
  rows: SubjectOrderComparisonRow[];
  bestRow: SubjectOrderComparisonRow | null;
}

/**
 * Pure helper to split a serialized JSON string into bounded chunks.
 */
export function splitStringIntoChunks(text: string, chunkChars: number): string[] {
  const size = Math.max(1, Math.floor(chunkChars));
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) {
    out.push(text.slice(i, i + size));
  }
  return out;
}

/**
 * Excludes casual/demo/drill runs where `includeInAnalysis === false` (legacy helper).
 * Missing/undefined defaults to `true` for 100% backward compatibility.
 */
export function filterAttemptsForAnalysis(attempts: ExamAttempt[]): ExamAttempt[] {
  return filterAttemptsForSubjectAnalysis(attempts);
}

/**
 * Returns attempts included in Subject-wise, Chapter/Topic-wise, Syllabus & Mistake analytics.
 * Includes partial-subject and non-300-mark tests unless explicitly turned OFF.
 */
export function filterAttemptsForSubjectAnalysis(attempts: ExamAttempt[]): ExamAttempt[] {
  return attempts.filter((attempt) => {
    if (attempt.includeInSubjectAnalysis !== undefined) {
      return attempt.includeInSubjectAnalysis;
    }
    return attempt.includeInAnalysis !== false;
  });
}

/**
 * Returns attempts included in Overall 300-mark KPIs, averages, trends, and percentile stats.
 * Strictly excludes partial-subject attempts and non-300-mark exams.
 */
export function filterAttemptsForOverallAnalysis(attempts: ExamAttempt[]): ExamAttempt[] {
  return attempts.filter((attempt) => {
    if (attempt.isPartialSubjectAttempt) return false;
    if (!isStandard300MarkExam(attempt)) return false;
    if (attempt.includeInOverallAnalysis !== undefined) {
      return attempt.includeInOverallAnalysis;
    }
    return attempt.includeInAnalysis !== false;
  });
}

function canonicalInsightSubject(raw: string): string {
  const low = raw.trim().toLowerCase();
  if (low === 'maths' || low === 'math' || low === 'mathematics') return 'mathematics';
  if (low === 'phy' || low === 'physics') return 'physics';
  if (low === 'chem' || low === 'chemistry') return 'chemistry';
  return low;
}

/**
 * Returns realistic JEE Main per-question time-sink thresholds by subject.
 */
export function getSubjectTimeSinkThresholdSec(subject: string): number {
  const key = canonicalInsightSubject(subject || '');
  if (key === 'chemistry') return 90;
  if (key === 'mathematics') return 210;
  if (key === 'physics') return 150;
  return DEFAULT_TIME_SINK_THRESHOLD_SEC;
}

/**
 * Finds questions where more than `thresholdSeconds` (or subject-aware threshold when enabled)
 * was spent, yet the outcome was `wrong` or `unattempted`.
 */
export function computeTimeSinkTraps(
  attempts: ExamAttempt[],
  options?: {
    thresholdSeconds?: number;
    subject?: string;
    subjectAware?: boolean;
  }
): TimeSinkTrapSummary {
  const explicitThreshold = options?.thresholdSeconds;
  const useSubjectAware = Boolean(options?.subjectAware && explicitThreshold === undefined);
  const thresholdSeconds = explicitThreshold ?? DEFAULT_TIME_SINK_THRESHOLD_SEC;
  const subjectFilter = options?.subject?.trim();
  const subjectFilterKey =
    subjectFilter && subjectFilter !== 'All' ? canonicalInsightSubject(subjectFilter) : null;
  const included = filterAttemptsForAnalysis(attempts);

  const items: TimeSinkTrapItem[] = [];
  let totalSecondsLost = 0;
  let estimatedRecoverableMarks = 0;

  for (const attempt of included) {
    for (const row of attempt.questionTelemetry) {
      if (row.status !== 'wrong' && row.status !== 'unattempted') continue;
      if (subjectFilterKey && canonicalInsightSubject(row.subject || '') !== subjectFilterKey) {
        continue;
      }
      const rowThreshold = useSubjectAware
        ? getSubjectTimeSinkThresholdSec(row.subject || '')
        : thresholdSeconds;
      if (row.activeTimeSeconds <= rowThreshold) continue;

      const maxMarks = typeof row.maxMarks === 'number' && row.maxMarks > 0 ? row.maxMarks : 4;
      // Recoverable marks: full marks if unattempted, or full marks + negated penalty if wrong
      const marksLost =
        row.status === 'wrong'
          ? Math.max(maxMarks, maxMarks - Math.min(0, row.marks))
          : maxMarks;

      items.push({
        attemptId: attempt.attemptId,
        paperTitle: attempt.paperTitle,
        submittedAt: attempt.submittedAt,
        testId: attempt.testId,
        questionId: row.questionId,
        qNo: row.qNo,
        subject: row.subject || 'General',
        chapter: row.chapter || '',
        topic: row.topic || '',
        status: row.status,
        activeTimeSeconds: Math.round(row.activeTimeSeconds),
        maxMarks,
        marksLost,
      });

      totalSecondsLost += Math.round(row.activeTimeSeconds);
      estimatedRecoverableMarks += marksLost;
    }
  }

  items.sort(
    (a, b) =>
      b.activeTimeSeconds - a.activeTimeSeconds ||
      b.marksLost - a.marksLost ||
      b.submittedAt - a.submittedAt
  );

  return {
    thresholdSeconds,
    trapCount: items.length,
    totalSecondsLost,
    totalMinutesLost: Number((totalSecondsLost / 60).toFixed(1)),
    estimatedRecoverableMarks,
    items,
  };
}

/**
 * Compact label for common JEE/NEET subjects while keeping arbitrary custom names readable.
 */
export function abbreviateSubject(subject: string): string {
  const clean = subject.trim();
  const lower = clean.toLowerCase();
  if (lower.startsWith('chem')) return 'Chem';
  if (lower.startsWith('phys')) return 'Phy';
  if (lower.startsWith('math')) return 'Math';
  if (lower.startsWith('biol')) return 'Bio';
  if (lower.startsWith('bot')) return 'Bot';
  if (lower.startsWith('zoo')) return 'Zoo';
  return clean.length > 6 ? clean.slice(0, 6) : clean;
}

/**
 * Derives the order in which a student first tackled each subject during an attempt.
 * Priority:
 *  1. `behaviorSummary.subjectSequence` (recorded live during exam)
 *  2. Earliest `visitTelemetry.visits[].enteredAtSec` or `globalVisitSteps[0]`
 *  3. Fallback to first appearance in `questionTelemetry` with active time / visits > 0
 */
export function deriveAttemptSubjectOrder(attempt: ExamAttempt): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const push = (subj: string | undefined) => {
    const clean = (subj ?? '').trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    ordered.push(clean);
  };

  // 1. Live subjectSequence blocks
  const seqBlocks = attempt.behaviorSummary?.subjectSequence;
  if (seqBlocks && seqBlocks.length > 0) {
    const sorted = [...seqBlocks].sort((a, b) => a.enteredAtSec - b.enteredAtSec);
    for (const block of sorted) {
      push(block.subject);
    }
    if (ordered.length >= 2) return ordered;
  }

  // 2. Per-question visit telemetry (earliest enteredAtSec / globalVisitStep)
  const visitedCandidates: Array<{ subject: string; sortKey: number }> = [];
  for (const row of attempt.questionTelemetry) {
    const visits = row.visitTelemetry?.visits;
    const steps = row.visitTelemetry?.globalVisitSteps;
    if (visits && visits.length > 0) {
      const finiteEntered = visits.map((v) => v.enteredAtSec).filter(Number.isFinite);
      if (finiteEntered.length > 0) {
        visitedCandidates.push({ subject: row.subject, sortKey: Math.min(...finiteEntered) });
      }
    } else if (steps && steps.length > 0) {
      const finiteSteps = steps.filter(Number.isFinite);
      if (finiteSteps.length > 0) {
        visitedCandidates.push({ subject: row.subject, sortKey: Math.min(...finiteSteps) });
      }
    }
  }
  if (visitedCandidates.length > 0) {
    visitedCandidates.sort((a, b) => a.sortKey - b.sortKey);
    for (const cand of visitedCandidates) {
      push(cand.subject);
    }
    if (ordered.length >= 2) return ordered;
  }

  // 3. Fallback for legacy attempts without visitTelemetry: subjects touched in question order
  for (const row of attempt.questionTelemetry) {
    if (row.activeTimeSeconds > 0 || row.visitCount > 0 || row.selectedAnswer) {
      push(row.subject);
    }
  }
  return ordered;
}

/**
 * Compares average score and accuracy across subject attempt-order sequences
 * (e.g., `Chem → Phy → Math` vs `Phy → Chem → Math`).
 * Displayed once 2 or more analysis-included attempts exist with 2+ subjects.
 */
export function computeSubjectOrderInsights(
  attempts: ExamAttempt[]
): SubjectOrderInsightResult {
  const included = filterAttemptsForAnalysis(attempts);
  const buckets = new Map<
    string,
    {
      label: string;
      count: number;
      scoreSum: number;
      maxMarksSum: number;
      scorePctSum: number;
      accSum: number;
    }
  >();

  let multiSubjectAttempts = 0;

  for (const attempt of included) {
    const order = deriveAttemptSubjectOrder(attempt);
    if (order.length < 2) continue;
    multiSubjectAttempts += 1;

    const label = order.map(abbreviateSubject).join(' → ');
    const key = order.map((s) => s.toLowerCase()).join('>');
    const existing = buckets.get(key) ?? {
      label,
      count: 0,
      scoreSum: 0,
      maxMarksSum: 0,
      scorePctSum: 0,
      accSum: 0,
    };

    existing.count += 1;
    existing.scoreSum += attempt.totalScore;
    existing.maxMarksSum += attempt.maxMarks;
    existing.scorePctSum += attempt.maxMarks > 0 ? (attempt.totalScore / attempt.maxMarks) * 100 : 0;
    existing.accSum += attempt.accuracy;
    buckets.set(key, existing);
  }

  const rows: SubjectOrderComparisonRow[] = Array.from(buckets.entries())
    .map(([sequenceKey, b]) => ({
      sequenceKey,
      label: b.label,
      attemptCount: b.count,
      avgScore: Math.round(b.scoreSum / b.count),
      avgMaxMarks: Math.round(b.maxMarksSum / b.count),
      avgScorePercent: Number((b.scorePctSum / b.count).toFixed(1)),
      avgAccuracy: Number((b.accSum / b.count).toFixed(1)),
    }))
    .sort(
      (a, b) =>
        b.avgScorePercent - a.avgScorePercent ||
        b.avgAccuracy - a.avgAccuracy ||
        b.attemptCount - a.attemptCount
    );

  const hasEnoughData = multiSubjectAttempts >= 2 && rows.length > 0;

  return {
    totalIncludedAttempts: included.length,
    hasEnoughData,
    rows,
    bestRow: hasEnoughData ? rows[0] ?? null : null,
  };
}
