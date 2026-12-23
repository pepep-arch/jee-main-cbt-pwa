import type { ExamAttempt } from '../types/exam';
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
