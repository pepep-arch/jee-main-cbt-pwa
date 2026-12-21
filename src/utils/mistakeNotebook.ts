import type {
  ExamAttempt,
  MistakeMeta,
  Question,
  QuestionResultStatus,
  TestPaper,
} from '../types/exam';
import { computePaperMaxMarks } from './testParser';

export interface MistakeNotebookItem {
  metaId: string;
  testId: string;
  paperTitle: string;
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
  timesMissed: number;
  timesWrong: number;
  timesSkipped: number;
  timesPartial: number;
  timesCorrectAfterMiss: number;
  avgTimeSeconds: number;
  bookmarked: boolean;
  mastered: boolean;
  note: string;
  question: Question;
  sourcePaper: TestPaper;
}

export interface MistakeFilterOptions {
  status?: 'all' | 'wrong' | 'unattempted' | 'partial' | 'bookmarked' | 'mastered';
  subject?: string;
  chapter?: string;
  topic?: string;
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
  totalNotes: number;
}

/**
 * Generates a Firestore- and IndexedDB-safe deterministic ID for a question across attempts.
 */
export function buildMistakeMetaId(testId: string, questionId: string): string {
  const safe = `${testId}__${questionId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  return safe.slice(0, 120);
}

/**
 * Aggregates wrong, skipped, partial, and bookmarked/noted questions across all saved attempts.
 * Sorted newest-missed first with unmastered questions prioritized.
 */
export function buildMistakeNotebook(
  attempts: ExamAttempt[],
  metaList: MistakeMeta[]
): MistakeNotebookItem[] {
  const metaMap = new Map<string, MistakeMeta>();
  for (const m of metaList) {
    metaMap.set(m.metaId, m);
  }

  // Process chronologically (oldest -> newest) so latestStatus reflects most recent attempt
  const chronological = [...attempts].sort((a, b) => a.submittedAt - b.submittedAt);

  type Accumulator = {
    metaId: string;
    testId: string;
    paperTitle: string;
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
    timesWrong: number;
    timesSkipped: number;
    timesPartial: number;
    timesSeen: number;
    timesCorrectAfterMiss: number;
    everMissed: boolean;
    totalTimeSeconds: number;
    question: Question;
    sourcePaper: TestPaper;
  };

  const map = new Map<string, Accumulator>();

  for (const attempt of chronological) {
    const qLookup = new Map(attempt.paperSnapshot.questions.map((q) => [q.id, q]));
    for (const row of attempt.questionTelemetry) {
      const fullQ = qLookup.get(row.questionId);
      if (!fullQ) continue;

      const metaId = buildMistakeMetaId(attempt.testId, row.questionId);
      const savedMeta = metaMap.get(metaId);
      const isMiss =
        row.status === 'wrong' || row.status === 'unattempted' || row.status === 'partial';
      const hasUserMeta = Boolean(
        savedMeta && (savedMeta.bookmarked || savedMeta.note.trim().length > 0 || savedMeta.mastered)
      );

      let acc = map.get(metaId);
      if (!acc) {
        if (!isMiss && !hasUserMeta) continue;
        acc = {
          metaId,
          testId: attempt.testId,
          paperTitle: attempt.paperTitle,
          questionId: row.questionId,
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
      acc.question = fullQ;
      acc.sourcePaper = attempt.paperSnapshot;
      acc.paperTitle = attempt.paperTitle;
      acc.qNo = row.qNo;
      acc.chapter = row.chapter || fullQ.chapter || acc.chapter;
      acc.topic = row.topic || fullQ.topic || acc.topic;

      if (row.status === 'wrong') {
        acc.timesWrong += 1;
        acc.everMissed = true;
      } else if (row.status === 'unattempted') {
        acc.timesSkipped += 1;
        acc.everMissed = true;
      } else if (row.status === 'partial') {
        acc.timesPartial += 1;
        acc.everMissed = true;
      } else if (row.status === 'correct' && acc.everMissed) {
        acc.timesCorrectAfterMiss += 1;
      }
    }
  }

  const items: MistakeNotebookItem[] = [];
  for (const acc of map.values()) {
    const saved = metaMap.get(acc.metaId);
    const timesMissed = acc.timesWrong + acc.timesSkipped + acc.timesPartial;
    items.push({
      metaId: acc.metaId,
      testId: acc.testId,
      paperTitle: acc.paperTitle,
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
      timesMissed,
      timesWrong: acc.timesWrong,
      timesSkipped: acc.timesSkipped,
      timesPartial: acc.timesPartial,
      timesCorrectAfterMiss: acc.timesCorrectAfterMiss,
      avgTimeSeconds: acc.timesSeen > 0 ? Math.round(acc.totalTimeSeconds / acc.timesSeen) : 0,
      bookmarked: Boolean(saved?.bookmarked),
      mastered: Boolean(saved?.mastered),
      note: saved?.note ?? '',
      question: acc.question,
      sourcePaper: acc.sourcePaper,
    });
  }

  return items.sort((a, b) => {
    if (a.mastered !== b.mastered) return a.mastered ? 1 : -1;
    if (a.bookmarked !== b.bookmarked) return a.bookmarked ? -1 : 1;
    if (b.lastAttemptAt !== a.lastAttemptAt) return b.lastAttemptAt - a.lastAttemptAt;
    return a.qNo - b.qNo;
  });
}

export function computeMistakeSummary(items: MistakeNotebookItem[]): MistakeSummary {
  let wrongCount = 0;
  let skippedCount = 0;
  let partialCount = 0;
  let bookmarkedCount = 0;
  let masteredCount = 0;
  let totalNotes = 0;

  for (const item of items) {
    if (item.bookmarked) bookmarkedCount += 1;
    if (item.note.trim().length > 0) totalNotes += 1;
    if (item.mastered) {
      masteredCount += 1;
      continue;
    }
    if (item.latestStatus === 'wrong') wrongCount += 1;
    else if (item.latestStatus === 'unattempted') skippedCount += 1;
    else if (item.latestStatus === 'partial') partialCount += 1;
  }

  return {
    totalActive: items.filter((i) => !i.mastered).length,
    wrongCount,
    skippedCount,
    partialCount,
    bookmarkedCount,
    masteredCount,
    totalNotes,
  };
}

export function filterMistakeItems(
  items: MistakeNotebookItem[],
  filters: MistakeFilterOptions
): MistakeNotebookItem[] {
  const status = filters.status ?? 'all';
  const subject = filters.subject ?? 'All';
  const chapter = filters.chapter ?? 'All';
  const topic = filters.topic ?? 'All';
  const query = (filters.search ?? '').trim().toLowerCase();

  return items.filter((item) => {
    if (status === 'mastered') {
      if (!item.mastered) return false;
    } else if (status === 'bookmarked') {
      if (!item.bookmarked) return false;
    } else {
      if (filters.hideMastered && item.mastered) return false;
      if (status !== 'all' && item.latestStatus !== status) return false;
    }

    if (subject !== 'All' && item.subject !== subject) return false;
    if (chapter !== 'All' && item.chapter !== chapter) return false;
    if (topic !== 'All' && item.topic !== topic) return false;

    if (query) {
      const hay = [
        item.paperTitle,
        item.subject,
        item.chapter,
        item.topic,
        item.note,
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

    const clonedQ: Question = {
      ...srcQ,
      id: `${item.metaId}__r${i + 1}`,
      qNo: i + 1,
      subject,
      section: srcQ.section || 'A',
      sourceTag: item.paperTitle,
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

const DAY_MS = 86_400_000;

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
    if (item.mastered) continue;

    const daysSince = Math.max(0, (nowMs - item.lastAttemptAt) / DAY_MS);
    let score = 0;

    if (item.latestStatus === 'wrong') score += 40;
    else if (item.latestStatus === 'partial') score += 28;
    else if (item.latestStatus === 'unattempted') score += 16;
    else score += 6; // previously missed, resolved once

    if (item.timesMissed >= 2) {
      score += Math.min(36, (item.timesMissed - 1) * 14);
      repeatMissCount += 1;
    }
    if (item.bookmarked) {
      score += 20;
      starredDueCount += 1;
    }

    // Spaced-repetition staleness boost (climbs at 1d, 3d, 7d+ so forgotten items resurface)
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

