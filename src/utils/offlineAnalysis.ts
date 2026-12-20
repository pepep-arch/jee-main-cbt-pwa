import type {
  ExamAttempt,
  OfflineAnalysisChapter,
  OfflineAnalysisSubject,
  OfflineAnalysisTopic,
  OfflineTestAnalysis,
} from '../types/exam';
import { computeCrossAttemptAnalytics } from './analytics';
import { computeStudyStreak } from './appPrefs';

export interface CombinedTrendPoint {
  id: string;
  source: 'cbt' | 'offline';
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
}

export interface CombinedSubjectView {
  subject: string;
  score: number;
  maxMarks: number;
  accuracy: number;
  attempted: number;
  totalQuestions: number;
  missedCount: number;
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

  return {
    id,
    source: 'offline',
    title,
    testDate,
    importedAt: nowMs,
    examType: typeof data.examType === 'string' && data.examType.trim() ? data.examType.trim() : 'Offline Test',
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
    rawData: data,
  };
}

export function buildCombinedTrendPoints(
  attempts: ExamAttempt[],
  offlineAnalyses: OfflineTestAnalysis[],
  filter: 'all' | 'cbt' | 'offline' = 'all'
): CombinedTrendPoint[] {
  const points: CombinedTrendPoint[] = [];

  if (filter === 'all' || filter === 'cbt') {
    for (const a of attempts) {
      const pct = a.maxMarks > 0 ? clampPercent((a.totalScore / a.maxMarks) * 100) : 0;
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
      const pct = o.maxMarks > 0 ? clampPercent((o.totalScore / o.maxMarks) * 100) : 0;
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

  const allItems = [
    ...attempts.map((a) => ({ score: a.totalScore, maxMarks: a.maxMarks, accuracy: a.accuracy, ts: a.submittedAt })),
    ...offlineAnalyses.map((o) => ({ score: o.totalScore, maxMarks: o.maxMarks, accuracy: o.accuracy, ts: o.testDate })),
  ];

  const sumScore = allItems.reduce((acc, x) => acc + x.score, 0);
  const sumMax = allItems.reduce((acc, x) => acc + x.maxMarks, 0);
  const sumAcc = allItems.reduce((acc, x) => acc + x.accuracy, 0);
  const sumPct = allItems.reduce(
    (acc, x) => acc + (x.maxMarks > 0 ? (x.score / x.maxMarks) * 100 : 0),
    0
  );

  let best = allItems[0];
  let bestPct = best.maxMarks > 0 ? (best.score / best.maxMarks) * 100 : 0;
  for (const item of allItems.slice(1)) {
    const pct = item.maxMarks > 0 ? (item.score / item.maxMarks) * 100 : 0;
    if (pct > bestPct || (pct === bestPct && item.score > best.score)) {
      best = item;
      bestPct = pct;
    }
  }

  const meanFocusExits =
    attempts.length > 0
      ? Number((attempts.reduce((sum, a) => sum + a.focusExitCount, 0) / attempts.length).toFixed(1))
      : 0;

  return {
    totalAttempts,
    cbtAttempts: attempts.length,
    offlineAttempts: offlineAnalyses.length,
    avgScore: Math.round(sumScore / totalAttempts),
    avgMaxMarks: Math.round(sumMax / totalAttempts),
    avgScorePercent: clampPercent(sumPct / totalAttempts),
    avgAccuracy: clampPercent(sumAcc / totalAttempts),
    bestScore: Math.round(best.score),
    bestMaxMarks: Math.round(best.maxMarks),
    bestScorePercent: clampPercent(bestPct),
    meanFocusExits,
    studyStreak: computeStudyStreak(
      allItems.map((i) => i.ts),
      nowMs
    ),
  };
}

export function buildCombinedSubjectBreakdown(
  attempts: ExamAttempt[],
  offlineAnalyses: OfflineTestAnalysis[]
): CombinedSubjectView[] {
  const cbt = computeCrossAttemptAnalytics(attempts);

  type SubjectAcc = {
    subject: string;
    score: number;
    maxMarks: number;
    accWeightedSum: number;
    accCount: number;
    attempted: number;
    totalQuestions: number;
    missedCount: number;
    chapters: Map<string, { label: string; accSum: number; count: number; attempted: number; score: number; maxMarks: number }>;
    topics: Map<string, { label: string; chapter?: string; accSum: number; count: number; attempted: number }>;
    weakTopics: Set<string>;
  };

  const map = new Map<string, SubjectAcc>();
  const ensure = (subject: string): SubjectAcc => {
    const key = subject.trim() || 'General';
    let entry = map.get(key);
    if (!entry) {
      entry = {
        subject: key,
        score: 0,
        maxMarks: 0,
        accWeightedSum: 0,
        accCount: 0,
        attempted: 0,
        totalQuestions: 0,
        missedCount: 0,
        chapters: new Map(),
        topics: new Map(),
        weakTopics: new Set(),
      };
      map.set(key, entry);
    }
    return entry;
  };

  for (const s of cbt.subjectRows) {
    const e = ensure(s.subject);
    e.score += s.score;
    e.maxMarks += s.maxMarks;
    const att = s.correct + s.wrong + (s.partial ?? 0);
    e.attempted += att;
    e.totalQuestions += s.totalQuestions;
    e.missedCount += s.wrong + s.unattempted;
    e.accWeightedSum += s.accuracy;
    e.accCount += 1;
  }

  for (const ch of cbt.chapterRows) {
    const e = ensure(ch.subject);
    const k = ch.chapter.toLowerCase();
    const cur = e.chapters.get(k) ?? { label: ch.chapter, accSum: 0, count: 0, attempted: 0, score: 0, maxMarks: 0 };
    cur.accSum += ch.accuracy;
    cur.count += 1;
    cur.attempted += ch.correct + ch.wrong + ch.partial;
    cur.score += ch.score;
    cur.maxMarks += ch.maxMarks;
    e.chapters.set(k, cur);
  }

  for (const tp of cbt.topicRows) {
    const e = ensure(tp.subject);
    const k = tp.topic.toLowerCase();
    const cur = e.topics.get(k) ?? { label: tp.topic, chapter: tp.chapter, accSum: 0, count: 0, attempted: 0 };
    cur.accSum += tp.accuracy;
    cur.count += 1;
    cur.attempted += tp.correct + tp.wrong + tp.partial;
    e.topics.set(k, cur);
    if (tp.accuracy < 65 && (tp.wrong > 0 || tp.unattempted > 0)) {
      e.weakTopics.add(tp.topic);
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
      e.missedCount += s.missedCount ?? (s.wrong ?? 0) + (s.unattempted ?? 0);
      e.accWeightedSum += s.accuracy;
      e.accCount += 1;
    }

    for (const ch of off.chapters) {
      const e = ensure(ch.subject);
      const k = ch.chapter.toLowerCase();
      const cur = e.chapters.get(k) ?? { label: ch.chapter, accSum: 0, count: 0, attempted: 0, score: 0, maxMarks: 0 };
      cur.accSum += ch.accuracy;
      cur.count += 1;
      cur.attempted += (ch.correct ?? 0) + (ch.wrong ?? 0);
      cur.score += ch.score ?? 0;
      cur.maxMarks += ch.maxMarks ?? 0;
      e.chapters.set(k, cur);
    }

    for (const tp of off.topics) {
      const e = ensure(tp.subject);
      const k = tp.topic.toLowerCase();
      const cur = e.topics.get(k) ?? { label: tp.topic, chapter: tp.chapter, accSum: 0, count: 0, attempted: 0 };
      cur.accSum += tp.accuracy;
      cur.count += 1;
      cur.attempted += 1;
      e.topics.set(k, cur);
      if (tp.missed || tp.accuracy < 65) {
        e.weakTopics.add(tp.topic);
      }
    }

    for (const mt of off.missedTopics) {
      const e = ensure(mt.subject);
      e.weakTopics.add(mt.topic);
    }
  }

  return Array.from(map.values()).map((e) => {
    const accuracy = e.accCount > 0 ? clampPercent(e.accWeightedSum / e.accCount) : 0;
    const chapters: CombinedMasteryBar[] = Array.from(e.chapters.values())
      .map((c) => {
        const avgAcc = clampPercent(c.accSum / c.count);
        return {
          label: c.label,
          subject: e.subject,
          accuracy: avgAcc,
          attempted: c.attempted,
          ...(c.maxMarks > 0 ? { score: Number(c.score.toFixed(1)), maxMarks: Number(c.maxMarks.toFixed(1)) } : {}),
          band: classifyBarBand(avgAcc),
        };
      })
      .sort((a, b) => b.accuracy - a.accuracy);

    const topics: CombinedMasteryBar[] = Array.from(e.topics.values())
      .map((t) => {
        const avgAcc = clampPercent(t.accSum / t.count);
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

    return {
      subject: e.subject,
      score: Math.round(e.score),
      maxMarks: Math.round(e.maxMarks),
      accuracy,
      attempted: e.attempted,
      totalQuestions: e.totalQuestions,
      missedCount: e.missedCount,
      chapters,
      topics,
      weakTopics: Array.from(e.weakTopics).slice(0, 8),
    };
  });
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
};
