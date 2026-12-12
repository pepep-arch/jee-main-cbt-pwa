import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  BackupArchive,
  BugReport,
  ExamAttempt,
  ImportedAnalysis,
  InProgressExam,
  RestoreBackupResult,
  SkippedBackupPaper,
  StorageSummary,
  TestPaper,
} from '../types/exam';
import { validateAndNormalizePaper } from './scoring';

const DB_NAME = 'jee-main-cbt-db';
const DB_VERSION = 2;
const STRICT_EXIT_LS_KEY = 'jee_cbt_strict_exit_started_at';
const STRICT_SESSION_LS_KEY = 'jee_cbt_strict_session_id';

interface JEECbtDB extends DBSchema {
  papers: {
    key: string;
    value: TestPaper;
  };
  inProgress: {
    key: string;
    value: InProgressExam;
  };
  attempts: {
    key: string;
    value: ExamAttempt;
  };
  analyses: {
    key: string;
    value: ImportedAnalysis;
    indexes: { 'by-attempt': string };
  };
  bugReports: {
    key: string;
    value: BugReport;
  };
}

let dbPromise: Promise<IDBPDatabase<JEECbtDB>> | null = null;

function getDB(): Promise<IDBPDatabase<JEECbtDB>> {
  if (!dbPromise) {
    dbPromise = openDB<JEECbtDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('papers')) {
          db.createObjectStore('papers', { keyPath: 'testId' });
        }
        if (!db.objectStoreNames.contains('inProgress')) {
          db.createObjectStore('inProgress', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('attempts')) {
          db.createObjectStore('attempts', { keyPath: 'attemptId' });
        }
        if (!db.objectStoreNames.contains('analyses')) {
          const store = db.createObjectStore('analyses', { keyPath: 'analysisId' });
          store.createIndex('by-attempt', 'attemptId');
        }
        if (!db.objectStoreNames.contains('bugReports')) {
          db.createObjectStore('bugReports', { keyPath: 'reportId' });
        }
      },
    });
  }
  return dbPromise;
}

// LocalStorage mirror for crash-safe Strict Mode exit timestamp (synchronous on pagehide/blur)
export function setStrictExitTimestamp(sessionId: string, timestamp: number | null): void {
  try {
    if (timestamp === null) {
      localStorage.removeItem(STRICT_EXIT_LS_KEY);
      localStorage.removeItem(STRICT_SESSION_LS_KEY);
    } else {
      localStorage.setItem(STRICT_EXIT_LS_KEY, String(timestamp));
      localStorage.setItem(STRICT_SESSION_LS_KEY, sessionId);
    }
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export function getStrictExitTimestamp(sessionId: string): number | null {
  try {
    const storedSession = localStorage.getItem(STRICT_SESSION_LS_KEY);
    const raw = localStorage.getItem(STRICT_EXIT_LS_KEY);
    if (storedSession !== sessionId || !raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function getAllPapers(): Promise<TestPaper[]> {
  const db = await getDB();
  const papers = await db.getAll('papers');
  return papers.sort((a, b) => b.importedAt - a.importedAt);
}

export async function savePaper(paper: TestPaper): Promise<void> {
  const db = await getDB();
  await db.put('papers', paper);
}

export async function deletePaper(testId: string): Promise<void> {
  const db = await getDB();
  await db.delete('papers', testId);
}

export async function getInProgressExam(): Promise<InProgressExam | null> {
  const db = await getDB();
  const active = await db.get('inProgress', 'active');
  return active ?? null;
}

export async function saveInProgressExam(session: InProgressExam): Promise<void> {
  const db = await getDB();
  await db.put('inProgress', session);
}

export async function clearInProgressExam(): Promise<void> {
  const db = await getDB();
  await db.delete('inProgress', 'active');
  setStrictExitTimestamp('', null);
}

export async function getAllAttempts(): Promise<ExamAttempt[]> {
  const db = await getDB();
  const attempts = await db.getAll('attempts');
  return attempts.sort((a, b) => b.submittedAt - a.submittedAt);
}

export async function saveAttempt(attempt: ExamAttempt): Promise<void> {
  const db = await getDB();
  await db.put('attempts', attempt);
}

export async function deleteAttempt(attemptId: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['attempts', 'analyses'], 'readwrite');
  await tx.objectStore('attempts').delete(attemptId);
  const analysisIndex = tx.objectStore('analyses').index('by-attempt');
  const linked = await analysisIndex.getAll(attemptId);
  for (const item of linked) {
    await tx.objectStore('analyses').delete(item.analysisId);
  }
  await tx.done;
}

export async function getAllAnalyses(): Promise<ImportedAnalysis[]> {
  const db = await getDB();
  const list = await db.getAll('analyses');
  return list.sort((a, b) => b.importedAt - a.importedAt);
}

export async function saveAnalysis(analysis: ImportedAnalysis): Promise<void> {
  const db = await getDB();
  await db.put('analyses', analysis);
}

export async function getAllBugReports(): Promise<BugReport[]> {
  const db = await getDB();
  const reports = await db.getAll('bugReports');
  return reports.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveBugReport(report: BugReport): Promise<void> {
  const db = await getDB();
  await db.put('bugReports', report);
}

export async function deleteBugReport(reportId: string): Promise<void> {
  const db = await getDB();
  await db.delete('bugReports', reportId);
}

export async function clearAllBugReports(): Promise<void> {
  const db = await getDB();
  await db.clear('bugReports');
}

export async function getStorageSummary(): Promise<StorageSummary> {
  const db = await getDB();
  const [paperCount, attemptCount, analysisCount, bugReportCount, active] = await Promise.all([
    db.count('papers'),
    db.count('attempts'),
    db.count('analyses'),
    db.count('bugReports'),
    db.get('inProgress', 'active'),
  ]);
  return {
    paperCount,
    attemptCount,
    analysisCount,
    bugReportCount,
    hasInProgress: Boolean(active),
  };
}

export async function exportFullBackup(): Promise<BackupArchive> {
  const db = await getDB();
  const [papers, attempts, analyses, bugReports, inProgress] = await Promise.all([
    db.getAll('papers'),
    db.getAll('attempts'),
    db.getAll('analyses'),
    db.getAll('bugReports'),
    db.get('inProgress', 'active'),
  ]);
  return {
    schemaVersion: 1,
    app: 'JEE Main CBT',
    exportedAt: new Date().toISOString(),
    papers,
    attempts,
    analyses,
    bugReports,
    inProgress: inProgress ?? null,
  };
}

export interface PreparedBackupRestore {
  papers: TestPaper[];
  attempts: ExamAttempt[];
  analyses: ImportedAnalysis[];
  bugReports: BugReport[];
  inProgress: InProgressExam | null;
  skippedPapers: SkippedBackupPaper[];
}

/**
 * Validates a backup archive completely before any IndexedDB data is cleared.
 * Invalid legacy papers are skipped (with warning metadata) while keeping all valid
 * papers, attempts (including attempts linked to skipped papers), analyses, and bug reports.
 */
export function prepareBackupRestore(raw: unknown): PreparedBackupRestore {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid backup archive format.');
  }
  const archive = raw as Partial<BackupArchive>;
  if (!Array.isArray(archive.papers) || !Array.isArray(archive.attempts)) {
    throw new Error('Backup JSON must contain "papers" and "attempts" arrays.');
  }
  if (archive.analyses !== undefined && !Array.isArray(archive.analyses)) {
    throw new Error('Backup JSON "analyses" field must be an array.');
  }
  if (archive.bugReports !== undefined && !Array.isArray(archive.bugReports)) {
    throw new Error('Backup JSON "bugReports" field must be an array.');
  }
  if (
    archive.inProgress !== undefined &&
    archive.inProgress !== null &&
    typeof archive.inProgress !== 'object'
  ) {
    throw new Error('Backup JSON "inProgress" field is invalid.');
  }

  const papers: TestPaper[] = [];
  const skippedPapers: SkippedBackupPaper[] = [];

  for (let i = 0; i < archive.papers.length; i += 1) {
    const rawPaper = archive.papers[i] as Partial<TestPaper> | null | undefined;
    try {
      const normalized = validateAndNormalizePaper(rawPaper);
      papers.push({
        ...normalized,
        importedAt:
          rawPaper && typeof rawPaper.importedAt === 'number'
            ? rawPaper.importedAt
            : Date.now(),
      });
    } catch (err) {
      skippedPapers.push({
        testId:
          rawPaper && typeof rawPaper.testId === 'string' && rawPaper.testId.trim()
            ? rawPaper.testId.trim()
            : undefined,
        title:
          rawPaper && typeof rawPaper.title === 'string' && rawPaper.title.trim()
            ? rawPaper.title.trim()
            : undefined,
        reason: err instanceof Error ? err.message : 'Invalid paper format.',
      });
    }
  }

  const attempts = archive.attempts.filter(
    (attempt): attempt is ExamAttempt =>
      Boolean(
        attempt &&
          typeof attempt === 'object' &&
          typeof attempt.attemptId === 'string' &&
          attempt.attemptId.trim()
      )
  );

  const analyses = Array.isArray(archive.analyses)
    ? archive.analyses.filter(
        (analysis): analysis is ImportedAnalysis =>
          Boolean(
            analysis &&
              typeof analysis === 'object' &&
              typeof analysis.analysisId === 'string' &&
              analysis.analysisId.trim()
          )
      )
    : [];

  const bugReports = Array.isArray(archive.bugReports)
    ? archive.bugReports.filter(
        (report): report is BugReport =>
          Boolean(
            report &&
              typeof report === 'object' &&
              typeof report.reportId === 'string' &&
              report.reportId.trim()
          )
      )
    : [];

  const inProgress =
    archive.inProgress && archive.inProgress.id === 'active' ? archive.inProgress : null;

  return {
    papers,
    attempts,
    analyses,
    bugReports,
    inProgress,
    skippedPapers,
  };
}

export async function restoreFullBackup(raw: unknown): Promise<RestoreBackupResult> {
  // Validate and prepare everything before opening or clearing any IndexedDB object stores.
  const prepared = prepareBackupRestore(raw);

  const db = await getDB();
  const tx = db.transaction(
    ['papers', 'attempts', 'analyses', 'bugReports', 'inProgress'],
    'readwrite'
  );
  await Promise.all([
    tx.objectStore('papers').clear(),
    tx.objectStore('attempts').clear(),
    tx.objectStore('analyses').clear(),
    tx.objectStore('bugReports').clear(),
    tx.objectStore('inProgress').clear(),
  ]);

  for (const paper of prepared.papers) {
    await tx.objectStore('papers').put(paper);
  }
  for (const attempt of prepared.attempts) {
    await tx.objectStore('attempts').put(attempt);
  }
  for (const analysis of prepared.analyses) {
    await tx.objectStore('analyses').put(analysis);
  }
  for (const report of prepared.bugReports) {
    await tx.objectStore('bugReports').put(report);
  }
  if (prepared.inProgress) {
    await tx.objectStore('inProgress').put(prepared.inProgress);
  }
  await tx.done;

  const summary = await getStorageSummary();
  return {
    ...summary,
    skippedPapers: prepared.skippedPapers,
  };
}

export function normalizeImportedAnalysis(
  raw: unknown,
  attemptId: string
): ImportedAnalysis {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Analysis JSON must be a valid object.');
  }
  const data = raw as Record<string, unknown>;
  const title =
    typeof data.title === 'string' && data.title.trim()
      ? data.title.trim()
      : `Analysis Report (${new Date().toLocaleDateString()})`;

  return {
    analysisId: `ANL-${attemptId}-${Date.now()}`,
    attemptId,
    testId: typeof data.testId === 'string' ? data.testId : undefined,
    title,
    importedAt: Date.now(),
    summary: typeof data.summary === 'string' ? data.summary : undefined,
    predictedPercentile:
      typeof data.predictedPercentile === 'string' || typeof data.predictedPercentile === 'number'
        ? String(data.predictedPercentile)
        : undefined,
    strengths: Array.isArray(data.strengths)
      ? data.strengths.map((s) => String(s))
      : undefined,
    weaknesses: Array.isArray(data.weaknesses)
      ? data.weaknesses.map((w) => String(w))
      : undefined,
    actionPlan: Array.isArray(data.actionPlan)
      ? data.actionPlan.map((item) => {
          if (typeof item === 'string') return { recommendation: item };
          const obj = item as Record<string, unknown>;
          return {
            priority: typeof obj.priority === 'string' ? obj.priority : undefined,
            subject: typeof obj.subject === 'string' ? obj.subject : undefined,
            chapter: typeof obj.chapter === 'string' ? obj.chapter : undefined,
            recommendation: String(obj.recommendation ?? obj.action ?? ''),
          };
        })
      : undefined,
    chapterBreakdown: Array.isArray(data.chapterBreakdown)
      ? data.chapterBreakdown.map((item) => {
          const obj = item as Record<string, unknown>;
          return {
            subject: String(obj.subject ?? 'General'),
            chapter: String(obj.chapter ?? 'Chapter'),
            accuracy: typeof obj.accuracy === 'number' ? obj.accuracy : undefined,
            avgTimeSeconds:
              typeof obj.avgTimeSeconds === 'number' ? obj.avgTimeSeconds : undefined,
            note: typeof obj.note === 'string' ? obj.note : undefined,
          };
        })
      : undefined,
    rawData: data,
  };
}
