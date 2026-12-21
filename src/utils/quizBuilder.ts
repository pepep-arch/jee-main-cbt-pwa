import type { ExamAttempt, Question, QuestionType, TestPaper } from '../types/exam';
import { normalizeChapterKey } from './analytics';
import { computePaperMaxMarks } from './testParser';

export interface QuestionBankItem {
  key: string;
  paperTestId: string;
  paperTitle: string;
  question: Question;
  sourcePaper: TestPaper;
  subject: string;
  chapter: string;
  chapterKey: string;
  topic: string;
  type: QuestionType;
  /** Accuracy ratio 0..1 across recorded attempts, or null if never attempted. */
  historicalAccuracy: number | null;
  timesAttempted: number;
  timesMissed: number;
  isWeak: boolean;
}

export interface CustomQuizFilter {
  mode: 'all' | 'weak_only' | 'unseen_only';
  subjects: string[];
  chapterKeys: string[];
  types: QuestionType[];
  count: number;
  durationMinutes: number | null;
  shuffle?: boolean;
  seed?: number;
  title?: string;
}

/**
 * Deterministic PRNG (Mulberry32) so quiz shuffling is repeatable in unit tests.
 */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Collects a deduplicated question bank across all local imported papers (and attempt snapshots
 * for papers no longer stored locally), enriched with weak-topic telemetry from past attempts.
 */
export function collectQuestionBank(
  papers: TestPaper[],
  attempts: ExamAttempt[]
): QuestionBankItem[] {
  // 1. Aggregate per-question & per-chapter accuracy from analysis-included attempts
  const qStats = new Map<string, { correct: number; total: number; missed: number }>();
  const chStats = new Map<string, { correct: number; total: number }>();

  for (const att of attempts) {
    if (att.includeInAnalysis === false) continue;
    for (const row of att.questionTelemetry) {
      const qKey = `${att.testId}::${row.questionId}`;
      const curQ = qStats.get(qKey) ?? { correct: 0, total: 0, missed: 0 };
      const isAttempted = row.status !== 'unattempted';
      if (isAttempted) {
        curQ.total += 1;
        if (row.status === 'correct') curQ.correct += 1;
      }
      if (row.status === 'wrong' || row.status === 'partial') {
        curQ.missed += 1;
      }
      qStats.set(qKey, curQ);

      if (row.chapter) {
        const cKey = normalizeChapterKey(row.chapter);
        if (cKey) {
          const curC = chStats.get(cKey) ?? { correct: 0, total: 0 };
          if (isAttempted) {
            curC.total += 1;
            if (row.status === 'correct') curC.correct += 1;
          }
          chStats.set(cKey, curC);
        }
      }
    }
  }

  // 2. Collect unique questions from local papers first, then attempt snapshots
  const seen = new Set<string>();
  const out: QuestionBankItem[] = [];

  const addPaper = (paper: TestPaper) => {
    for (const q of paper.questions) {
      const key = `${paper.testId}::${q.id}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const subject = (q.subject || 'General').trim();
      const chapter = (q.chapter || '').trim();
      const chapterKey = chapter ? normalizeChapterKey(chapter) : '';
      const qStat = qStats.get(key);
      const chStat = chapterKey ? chStats.get(chapterKey) : undefined;

      const historicalAccuracy =
        qStat && qStat.total > 0
          ? qStat.correct / qStat.total
          : chStat && chStat.total > 0
            ? chStat.correct / chStat.total
            : null;
      const isWeak =
        (qStat?.missed ?? 0) > 0 ||
        (qStat && qStat.total > 0 && qStat.correct / qStat.total < 0.7) ||
        (chStat && chStat.total >= 2 && chStat.correct / chStat.total < 0.65) ||
        false;

      out.push({
        key,
        paperTestId: paper.testId,
        paperTitle: paper.title,
        question: q,
        sourcePaper: paper,
        subject,
        chapter,
        chapterKey,
        topic: (q.topic || '').trim(),
        type: q.type,
        historicalAccuracy,
        timesAttempted: qStat?.total ?? 0,
        timesMissed: qStat?.missed ?? 0,
        isWeak,
      });
    }
  };

  for (const paper of papers) {
    // Skip ephemeral re-attempt/custom drill snapshots so the bank stays clean
    if (paper.testId.startsWith('REATTEMPT-') || paper.testId.startsWith('CUSTOMQUIZ-')) {
      continue;
    }
    addPaper(paper);
  }
  for (const att of attempts) {
    if (att.testId.startsWith('REATTEMPT-') || att.testId.startsWith('CUSTOMQUIZ-')) {
      continue;
    }
    if (att.paperSnapshot) {
      addPaper(att.paperSnapshot);
    }
  }

  return out;
}

export function filterQuestionBank(
  bank: QuestionBankItem[],
  filter: Pick<CustomQuizFilter, 'mode' | 'subjects' | 'chapterKeys' | 'types'>
): QuestionBankItem[] {
  const subjSet = new Set(filter.subjects);
  const chSet = new Set(filter.chapterKeys);
  const typeSet = new Set(filter.types);

  return bank.filter((item) => {
    if (filter.mode === 'weak_only' && !item.isWeak) return false;
    if (filter.mode === 'unseen_only' && item.timesAttempted > 0) return false;
    if (subjSet.size > 0 && !subjSet.has(item.subject)) return false;
    if (chSet.size > 0 && !chSet.has(item.chapterKey)) return false;
    if (typeSet.size > 0 && !typeSet.has(item.type)) return false;
    return true;
  });
}

export function buildCustomPracticePaper(
  bank: QuestionBankItem[],
  filter: CustomQuizFilter,
  nowMs: number = Date.now()
): TestPaper {
  const matched = filterQuestionBank(bank, filter);
  if (matched.length === 0) {
    throw new Error('No questions match your selected filters. Try widening chapters or types.');
  }

  const pool = [...matched];
  if (filter.shuffle !== false) {
    const rng = filter.seed !== undefined ? seededRandom(filter.seed) : Math.random;
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  }

  const targetCount =
    filter.count > 0 ? Math.min(Math.round(filter.count), pool.length) : pool.length;
  const chosen = pool.slice(0, targetCount);

  const subjects: string[] = [];
  const seenSubjects = new Set<string>();
  const questions: Question[] = [];
  let mcqCount = 0;
  let msqCount = 0;
  let numericalCount = 0;
  let textCount = 0;

  for (let i = 0; i < chosen.length; i += 1) {
    const item = chosen[i];
    const srcQ = item.question;
    const subject = item.subject || 'General';
    if (!seenSubjects.has(subject)) {
      seenSubjects.add(subject);
      subjects.push(subject);
    }

    const passageFromPaper =
      srcQ.passageHtml ||
      (srcQ.passageId && item.sourcePaper.passages?.[srcQ.passageId]?.html) ||
      undefined;

    const cloned: Question = {
      ...srcQ,
      id: `CQ_${i + 1}_${srcQ.id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
      qNo: i + 1,
      subject,
      section: srcQ.section || 'A',
      sourceTag: item.paperTitle,
      ...(passageFromPaper ? { passageHtml: passageFromPaper, passageId: undefined } : {}),
    };

    if (cloned.type === 'MCQ') mcqCount += 1;
    else if (cloned.type === 'MSQ') msqCount += 1;
    else if (cloned.type === 'NUMERICAL') numericalCount += 1;
    else if (cloned.type === 'TEXT') textCount += 1;

    questions.push(cloned);
  }

  const baseScheme = chosen[0].sourcePaper.markingScheme;
  const maxMarks = computePaperMaxMarks(questions, undefined, baseScheme);
  const modeLabel =
    filter.mode === 'weak_only'
      ? 'Weak Topics'
      : filter.mode === 'unseen_only'
        ? 'Unseen Qs'
        : 'Custom Quiz';

  const defaultTitle =
    subjects.length === 1
      ? `${modeLabel}: ${subjects[0]} (${questions.length} Qs)`
      : `${modeLabel} (${questions.length} Qs)`;

  return {
    testId: `CUSTOMQUIZ-${nowMs}`,
    title: filter.title?.trim() || defaultTitle,
    subtitle: `Built from ${new Set(chosen.map((c) => c.paperTestId)).size} saved paper${new Set(chosen.map((c) => c.paperTestId)).size === 1 ? '' : 's'}`,
    examType: 'Custom Quiz',
    tags: ['Custom Quiz', ...(filter.mode === 'weak_only' ? ['Weak Topics'] : [])],
    durationMinutes:
      filter.durationMinutes && filter.durationMinutes > 0
        ? Math.round(filter.durationMinutes)
        : null,
    subjects,
    hasSubjects: subjects.length > 0 && !(subjects.length === 1 && subjects[0] === 'General'),
    markingScheme: baseScheme,
    allowCalculator: chosen.some((c) => Boolean(c.sourcePaper.allowCalculator)),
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
