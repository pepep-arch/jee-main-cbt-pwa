import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import type {
  ExamAttempt,
  ImportedAnalysis,
  MistakeMeta,
  TestPaper,
} from '../types/exam';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';

const MAX_DOC_BYTES = 900_000; // Leave headroom beneath Firestore's 1 MiB document cap
const LIST_LIMIT = 200;

export interface CloudBackupSummary {
  paperCount: number;
  attemptCount: number;
  mistakeMetaCount: number;
  analysisCount: number;
  updatedAtMs: number | null;
}

export interface CloudPushResult {
  papersSynced: number;
  attemptsSynced: number;
  mistakeMetaSynced: number;
  analysesSynced: number;
  skippedOversized: string[];
}

export interface CloudPullResult {
  papers: TestPaper[];
  attempts: ExamAttempt[];
  mistakeMeta: MistakeMeta[];
  analyses: ImportedAnalysis[];
}

function toSafeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
  return (cleaned || 'record').slice(0, 128);
}

/**
 * Recursively strips `undefined` object keys so Firestore receives clean native Maps/Lists.
 */
function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function estimateByteSize(obj: unknown): number {
  try {
    return new Blob([JSON.stringify(obj)]).size;
  } catch {
    return JSON.stringify(obj).length;
  }
}

export async function signInWithGoogleForBackup(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutFromBackup(): Promise<void> {
  await signOut(auth);
}

export async function fetchCloudBackupSummary(userId: string): Promise<CloudBackupSummary | null> {
  const path = `users/${userId}`;
  try {
    const snap = await getDoc(doc(db, 'users', userId));
    if (!snap.exists()) return null;
    const data = snap.data();
    const updatedAtVal = data.updatedAt as { toMillis?: () => number } | undefined;
    return {
      paperCount: typeof data.paperCount === 'number' ? data.paperCount : 0,
      attemptCount: typeof data.attemptCount === 'number' ? data.attemptCount : 0,
      mistakeMetaCount: typeof data.mistakeMetaCount === 'number' ? data.mistakeMetaCount : 0,
      analysisCount: typeof data.analysisCount === 'number' ? data.analysisCount : 0,
      updatedAtMs:
        updatedAtVal && typeof updatedAtVal.toMillis === 'function' ? updatedAtVal.toMillis() : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function pushLocalBackupToCloud(params: {
  user: User;
  papers: TestPaper[];
  attempts: ExamAttempt[];
  mistakeMeta: MistakeMeta[];
  analyses: ImportedAnalysis[];
  onProgress?: (label: string) => void;
}): Promise<CloudPushResult> {
  const { user, papers, attempts, mistakeMeta, analyses, onProgress } = params;
  const uid = user.uid;
  const skippedOversized: string[] = [];

  let papersSynced = 0;
  let attemptsSynced = 0;
  let mistakeMetaSynced = 0;
  let analysesSynced = 0;

  onProgress?.('Syncing papers...');
  for (const paper of papers) {
    const docId = toSafeDocId(paper.testId);
    const cleanPayload = stripUndefinedDeep(paper);
    if (estimateByteSize(cleanPayload) > MAX_DOC_BYTES) {
      skippedOversized.push(`Paper: ${paper.title}`);
      continue;
    }
    const path = `users/${uid}/papers/${docId}`;
    try {
      const ref = doc(db, 'users', uid, 'papers', docId);
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await setDoc(
          ref,
          {
            title: paper.title.slice(0, 240),
            questionCount: Math.max(1, paper.questions.length),
            importedAt: paper.importedAt,
            payload: cleanPayload,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        await setDoc(ref, {
          ownerId: uid,
          recordId: docId,
          title: paper.title.slice(0, 240),
          questionCount: Math.max(1, paper.questions.length),
          importedAt: paper.importedAt,
          payload: cleanPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      papersSynced += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  onProgress?.('Syncing exam attempts...');
  for (const attempt of attempts) {
    const docId = toSafeDocId(attempt.attemptId);
    const cleanPayload = stripUndefinedDeep(attempt);
    if (estimateByteSize(cleanPayload) > MAX_DOC_BYTES) {
      skippedOversized.push(`Attempt: ${attempt.paperTitle}`);
      continue;
    }
    const path = `users/${uid}/attempts/${docId}`;
    try {
      const ref = doc(db, 'users', uid, 'attempts', docId);
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await setDoc(
          ref,
          {
            paperTitle: attempt.paperTitle.slice(0, 240),
            submittedAt: attempt.submittedAt,
            totalScore: attempt.totalScore,
            maxMarks: Math.max(0, attempt.maxMarks),
            payload: cleanPayload,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        await setDoc(ref, {
          ownerId: uid,
          recordId: docId,
          paperTitle: attempt.paperTitle.slice(0, 240),
          submittedAt: attempt.submittedAt,
          totalScore: attempt.totalScore,
          maxMarks: Math.max(0, attempt.maxMarks),
          payload: cleanPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      attemptsSynced += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  onProgress?.('Syncing mistake notebook notes...');
  for (const meta of mistakeMeta) {
    const docId = toSafeDocId(meta.metaId);
    const path = `users/${uid}/mistakeMeta/${docId}`;
    try {
      const ref = doc(db, 'users', uid, 'mistakeMeta', docId);
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await setDoc(
          ref,
          {
            testId: meta.testId.slice(0, 128),
            questionId: meta.questionId.slice(0, 128),
            bookmarked: Boolean(meta.bookmarked),
            mastered: Boolean(meta.mastered),
            note: (meta.note ?? '').slice(0, 4000),
            updatedAtMs: meta.updatedAt,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        await setDoc(ref, {
          ownerId: uid,
          metaId: docId,
          testId: meta.testId.slice(0, 128),
          questionId: meta.questionId.slice(0, 128),
          bookmarked: Boolean(meta.bookmarked),
          mastered: Boolean(meta.mastered),
          note: (meta.note ?? '').slice(0, 4000),
          updatedAtMs: meta.updatedAt,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      mistakeMetaSynced += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  onProgress?.('Syncing imported analyses...');
  for (const analysis of analyses) {
    const docId = toSafeDocId(analysis.analysisId);
    const cleanPayload = stripUndefinedDeep(analysis);
    if (estimateByteSize(cleanPayload) > MAX_DOC_BYTES) {
      skippedOversized.push(`Analysis: ${analysis.title}`);
      continue;
    }
    const path = `users/${uid}/analyses/${docId}`;
    try {
      const ref = doc(db, 'users', uid, 'analyses', docId);
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await setDoc(
          ref,
          {
            attemptId: analysis.attemptId.slice(0, 160),
            title: analysis.title.slice(0, 240),
            importedAt: analysis.importedAt,
            payload: cleanPayload,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        await setDoc(ref, {
          ownerId: uid,
          recordId: docId,
          attemptId: analysis.attemptId.slice(0, 160),
          title: analysis.title.slice(0, 240),
          importedAt: analysis.importedAt,
          payload: cleanPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      analysesSynced += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  onProgress?.('Updating backup profile...');
  const profilePath = `users/${uid}`;
  try {
    const profileRef = doc(db, 'users', uid);
    const profileSnap = await getDoc(profileRef);
    const profileUpdate = {
      ...(user.displayName ? { displayName: user.displayName.slice(0, 120) } : {}),
      ...(user.email ? { email: user.email.slice(0, 200) } : {}),
      paperCount: papersSynced,
      attemptCount: attemptsSynced,
      mistakeMetaCount: mistakeMetaSynced,
      analysisCount: analysesSynced,
      updatedAt: serverTimestamp(),
    };
    if (profileSnap.exists()) {
      await setDoc(profileRef, profileUpdate, { merge: true });
    } else {
      await setDoc(profileRef, {
        ownerId: uid,
        ...profileUpdate,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }

  return {
    papersSynced,
    attemptsSynced,
    mistakeMetaSynced,
    analysesSynced,
    skippedOversized,
  };
}

export async function pullCloudBackupRecords(userId: string): Promise<CloudPullResult> {
  const papersPath = `users/${userId}/papers`;
  const attemptsPath = `users/${userId}/attempts`;
  const metaPath = `users/${userId}/mistakeMeta`;
  const analysesPath = `users/${userId}/analyses`;

  try {
    const [papersSnap, attemptsSnap, metaSnap, analysesSnap] = await Promise.all([
      getDocs(query(collection(db, papersPath), where('ownerId', '==', userId), limit(LIST_LIMIT))),
      getDocs(
        query(collection(db, attemptsPath), where('ownerId', '==', userId), limit(LIST_LIMIT))
      ),
      getDocs(query(collection(db, metaPath), where('ownerId', '==', userId), limit(500))),
      getDocs(
        query(collection(db, analysesPath), where('ownerId', '==', userId), limit(LIST_LIMIT))
      ),
    ]);

    const papers = papersSnap.docs
      .map((d) => d.data().payload as TestPaper | undefined)
      .filter((p): p is TestPaper => Boolean(p && typeof p.testId === 'string'));

    const attempts = attemptsSnap.docs
      .map((d) => d.data().payload as ExamAttempt | undefined)
      .filter((a): a is ExamAttempt => Boolean(a && typeof a.attemptId === 'string'));

    const mistakeMeta: MistakeMeta[] = metaSnap.docs.map((d) => {
      const data = d.data();
      return {
        metaId: String(data.metaId ?? d.id),
        testId: String(data.testId ?? ''),
        questionId: String(data.questionId ?? ''),
        bookmarked: Boolean(data.bookmarked),
        mastered: Boolean(data.mastered),
        note: typeof data.note === 'string' ? data.note : '',
        updatedAt: typeof data.updatedAtMs === 'number' ? data.updatedAtMs : 0,
      };
    });

    const analyses = analysesSnap.docs
      .map((d) => d.data().payload as ImportedAnalysis | undefined)
      .filter((an): an is ImportedAnalysis => Boolean(an && typeof an.analysisId === 'string'));

    return { papers, attempts, mistakeMeta, analyses };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${userId}`);
  }
}
