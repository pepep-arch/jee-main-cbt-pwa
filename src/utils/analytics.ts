import type {
  ChapterStats,
  ExamAttempt,
  SubjectStats,
  TopicStats,
} from '../types/exam';
import { getPaperSubjects } from './testParser';

export type MasteryBand = 'weak' | 'developing' | 'strong' | 'unattempted';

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
  unattempted: number;
  activeTimeSeconds: number;
}

export interface AggregatedSubjectRow extends SubjectStats {
  attemptsCount: number;
  scorePercent: number;
  avgTimePerQuestionSec: number;
  totalQuestions: number;
  band: MasteryBand;
  trend: CrossAttemptSubjectTrendPoint[];
}

export interface AggregatedChapterRow extends ChapterStats {
  questionsCount: number;
  scorePercent: number;
  avgTimePerQuestionSec: number;
  band: MasteryBand;
}

export interface AggregatedTopicRow extends TopicStats {
  questionsCount: number;
  scorePercent: number;
  avgTimePerQuestionSec: number;
  band: MasteryBand;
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

/**
 * Computes overall and subject-wise chapter/topic analytics across one or more exam attempts.
 * Works identically for a single attempt (AttemptReview Analysis tab) or full history (Dashboard).
 */
export function computeCrossAttemptAnalytics(attempts: ExamAttempt[]): CrossAttemptAnalytics {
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
    };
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
      trend: CrossAttemptSubjectTrendPoint[];
    }
  >();

  const chapterMap = new Map<string, ChapterStats>();
  const topicMap = new Map<string, TopicStats>();

  let totalQuestionsPracticed = 0;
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

  for (const att of chronological) {
    const attPct = att.maxMarks > 0 ? (att.totalScore / att.maxMarks) * 100 : 0;
    scorePctSum += attPct;
    if (attPct > bestScorePercent) bestScorePercent = attPct;
    accuracySum += att.accuracy;

    const behavior = att.behaviorSummary;
    if (behavior) {
      totalRightToWrong += behavior.rightToWrongSwitches;
      totalWrongToRight += behavior.wrongToRightSwitches;
    }

    const attSubjects =
      att.subjects && att.subjects.length > 0
        ? att.subjects
        : getPaperSubjects(att.paperSnapshot);

    const perAttemptSubjSeen = new Set<string>();
    for (const s of attSubjects) {
      if (!seenSubjects.has(s)) {
        seenSubjects.add(s);
        subjectOrder.push(s);
      }
    }

    for (const sStat of att.subjectStats) {
      if (!seenSubjects.has(sStat.subject)) {
        seenSubjects.add(sStat.subject);
        subjectOrder.push(sStat.subject);
      }
      let bucket = subjectMap.get(sStat.subject);
      if (!bucket) {
        bucket = {
          subject: sStat.subject,
          score: 0,
          maxMarks: 0,
          correct: 0,
          wrong: 0,
          partial: 0,
          unattempted: 0,
          activeTimeSeconds: 0,
          attemptsCount: 0,
          trend: [],
        };
        subjectMap.set(sStat.subject, bucket);
      }
      bucket.score = Number((bucket.score + sStat.score).toFixed(2));
      bucket.maxMarks = Number((bucket.maxMarks + sStat.maxMarks).toFixed(2));
      bucket.correct += sStat.correct;
      bucket.wrong += sStat.wrong;
      bucket.partial += sStat.partial ?? 0;
      bucket.unattempted += sStat.unattempted;
      bucket.activeTimeSeconds += sStat.activeTimeSeconds;
      if (!perAttemptSubjSeen.has(sStat.subject)) {
        perAttemptSubjSeen.add(sStat.subject);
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
        unattempted: sStat.unattempted,
        activeTimeSeconds: sStat.activeTimeSeconds,
      });
    }

    for (const row of att.questionTelemetry) {
      totalQuestionsPracticed += 1;
      totalActiveTimeSeconds += Math.max(0, row.activeTimeSeconds);

      if (row.status === 'correct') {
        correctTimeSum += Math.max(0, row.activeTimeSeconds);
        correctTimeCount += 1;
      } else if (row.status === 'wrong') {
        wrongTimeSum += Math.max(0, row.activeTimeSeconds);
        wrongTimeCount += 1;
      }

      const subject = row.subject?.trim() || 'General';
      const maxMarks = typeof row.maxMarks === 'number' ? row.maxMarks : 4;
      const chap = row.chapter?.trim();
      const topic = row.topic?.trim();

      if (chap) {
        const cKey = `${subject}::${chap}`;
        let cEntry = chapterMap.get(cKey);
        if (!cEntry) {
          cEntry = {
            subject,
            chapter: chap,
            score: 0,
            maxMarks: 0,
            correct: 0,
            wrong: 0,
            partial: 0,
            unattempted: 0,
            accuracy: 0,
            activeTimeSeconds: 0,
          };
          chapterMap.set(cKey, cEntry);
        }
        cEntry.score = Number((cEntry.score + row.marks).toFixed(2));
        cEntry.maxMarks = Number((cEntry.maxMarks + maxMarks).toFixed(2));
        cEntry.activeTimeSeconds += Math.max(0, row.activeTimeSeconds);
        if (row.status === 'correct') cEntry.correct += 1;
        else if (row.status === 'partial') cEntry.partial += 1;
        else if (row.status === 'wrong') cEntry.wrong += 1;
        else cEntry.unattempted += 1;
      }

      if (topic) {
        const tChap = chap || '';
        const tKey = `${subject}::${tChap}::${topic}`;
        let tEntry = topicMap.get(tKey);
        if (!tEntry) {
          tEntry = {
            subject,
            chapter: tChap,
            topic,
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
        }
        tEntry.score = Number((tEntry.score + row.marks).toFixed(2));
        tEntry.maxMarks = Number((tEntry.maxMarks + maxMarks).toFixed(2));
        tEntry.activeTimeSeconds += Math.max(0, row.activeTimeSeconds);
        if (row.status === 'correct') tEntry.correct += 1;
        else if (row.status === 'partial') tEntry.partial += 1;
        else if (row.status === 'wrong') tEntry.wrong += 1;
        else tEntry.unattempted += 1;
      }
    }
  }

  const subjectRows: AggregatedSubjectRow[] = subjectOrder
    .map((subj) => subjectMap.get(subj))
    .filter((b): b is NonNullable<typeof b> => Boolean(b))
    .map((b) => {
      const fin = finalizeRowsWithBand(b);
      return {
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
        trend: b.trend,
      };
    });

  const chapterRows: AggregatedChapterRow[] = Array.from(chapterMap.values())
    .map((c) => finalizeRowsWithBand(c))
    .sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong || b.questionsCount - a.questionsCount);

  const topicRows: AggregatedTopicRow[] = Array.from(topicMap.values())
    .map((t) => finalizeRowsWithBand(t))
    .sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong || b.questionsCount - a.questionsCount);

  const attemptedChapters = chapterRows.filter((c) => c.correct + c.wrong + c.partial > 0);
  const attemptedTopics = topicRows.filter((t) => t.correct + t.wrong + t.partial > 0);

  return {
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
    weakestChapter: attemptedChapters[0] ?? null,
    weakestTopic: attemptedTopics[0] ?? null,
  };
}

export function filterRowsBySubject<T extends { subject: string }>(
  rows: T[],
  subject: 'All' | string
): T[] {
  if (subject === 'All') return rows;
  return rows.filter((r) => r.subject === subject);
}
