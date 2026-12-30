import type {
  CustomFolder,
  CustomFolderItem,
  CustomFolderQuestionSnapshot,
  FolderColorKey,
  OfflineAnalysisQuestion,
  Question,
  QuestionOption,
  TestPaper,
} from '../types/exam';
import { computePaperMaxMarks } from './testParser';

export const FOLDER_COLOR_KEYS: readonly FolderColorKey[] = [
  'indigo',
  'amber',
  'rose',
  'emerald',
  'slate',
] as const;

export interface FolderColorStyle {
  key: FolderColorKey;
  label: string;
  dot: string;
  softBg: string;
  iconText: string;
  ring: string;
  badgeBg: string;
  badgeText: string;
}

export const FOLDER_COLOR_META: Record<FolderColorKey, FolderColorStyle> = {
  indigo: {
    key: 'indigo',
    label: 'Indigo',
    dot: 'bg-[#4F46E5]',
    softBg: 'bg-[#EEF2FF]',
    iconText: 'text-[#4F46E5]',
    ring: 'ring-[#4F46E5]',
    badgeBg: 'bg-[#EEF2FF]',
    badgeText: 'text-[#4338CA]',
  },
  amber: {
    key: 'amber',
    label: 'Amber',
    dot: 'bg-[#D97706]',
    softBg: 'bg-[#FEF3C7]',
    iconText: 'text-[#D97706]',
    ring: 'ring-[#D97706]',
    badgeBg: 'bg-[#FEF3C7]',
    badgeText: 'text-[#92400E]',
  },
  rose: {
    key: 'rose',
    label: 'Rose',
    dot: 'bg-[#E11D48]',
    softBg: 'bg-[#FFE4E6]',
    iconText: 'text-[#E11D48]',
    ring: 'ring-[#E11D48]',
    badgeBg: 'bg-[#FFE4E6]',
    badgeText: 'text-[#9F1239]',
  },
  emerald: {
    key: 'emerald',
    label: 'Emerald',
    dot: 'bg-[#059669]',
    softBg: 'bg-[#D1FAE5]',
    iconText: 'text-[#059669]',
    ring: 'ring-[#059669]',
    badgeBg: 'bg-[#D1FAE5]',
    badgeText: 'text-[#065F46]',
  },
  slate: {
    key: 'slate',
    label: 'Slate',
    dot: 'bg-[#475569]',
    softBg: 'bg-[#F1F5F9]',
    iconText: 'text-[#475569]',
    ring: 'ring-[#475569]',
    badgeBg: 'bg-[#F1F5F9]',
    badgeText: 'text-[#334155]',
  },
};

export function normalizeFolderColor(value: unknown): FolderColorKey {
  if (
    value === 'indigo' ||
    value === 'amber' ||
    value === 'rose' ||
    value === 'emerald' ||
    value === 'slate'
  ) {
    return value;
  }
  return 'indigo';
}

export const MAX_CUSTOM_FOLDER_ITEMS = 500;
const MAX_FOLDER_ID_BYTES = 200;
const MAX_FOLDER_NAME_BYTES = 80;
const MAX_FOLDER_SUBJECT_BYTES = 120;
const MAX_FOLDER_CHAPTER_BYTES = 200;
const MAX_FOLDER_SOURCE_TITLE_BYTES = 300;
const MAX_FOLDER_QUESTION_NUMBER = 10_000;
const MAX_SNAPSHOT_TEXT_BYTES = 500_000;
const MAX_SNAPSHOT_OPTIONS = 20;
const MAX_SNAPSHOT_IMAGES = 50;
const MAX_SNAPSHOT_ANSWER_LIST = 20;
const MAX_SNAPSHOT_ANSWER_STR_BYTES = 500;
const MAX_SNAPSHOT_SECTION_BYTES = 120;
const MAX_SNAPSHOT_TOPIC_BYTES = 200;

const utf8Encoder = new TextEncoder();

function clampUtf8String(value: string, maxBytes: number): string {
  // Fast path: UTF-8 encodes each UTF-16 code unit into at most 3 bytes.
  if (value.length * 3 <= maxBytes) return value;
  if (utf8Encoder.encode(value).length <= maxBytes) return value;
  let bytes = 0;
  let out = '';
  for (const ch of value) {
    const chBytes = utf8Encoder.encode(ch).length;
    if (bytes + chBytes > maxBytes) break;
    out += ch;
    bytes += chBytes;
  }
  return out;
}

export function normalizeSafeFolderId(rawId: string): string {
  const safe = rawId
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 128);
  return safe || generateCustomFolderId();
}

export function generateCustomFolderId(nowMs: number = Date.now()): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `FLD-${nowMs.toString(36)}-${rand}`;
}

export function createCustomFolder(params: {
  name: string;
  color?: FolderColorKey;
  folderId?: string;
  nowMs?: number;
}): CustomFolder {
  const nowMs = params.nowMs ?? Date.now();
  const cleanName = clampUtf8String(params.name.trim(), MAX_FOLDER_NAME_BYTES).trim();
  if (!cleanName) {
    throw new Error('Folder name cannot be empty.');
  }
  return {
    folderId: params.folderId?.trim()
      ? normalizeSafeFolderId(params.folderId)
      : generateCustomFolderId(nowMs),
    name: cleanName,
    color: normalizeFolderColor(params.color),
    items: [],
    createdAt: Math.max(0, nowMs),
    updatedAt: Math.max(0, nowMs),
  };
}

export function sanitizeCustomFolderItem(raw: unknown): CustomFolderItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const metaId =
    typeof obj.metaId === 'string'
      ? clampUtf8String(obj.metaId.trim(), MAX_FOLDER_ID_BYTES).trim()
      : '';
  const testId =
    typeof obj.testId === 'string'
      ? clampUtf8String(obj.testId.trim(), MAX_FOLDER_ID_BYTES).trim()
      : '';
  const questionId =
    typeof obj.questionId === 'string'
      ? clampUtf8String(obj.questionId.trim(), MAX_FOLDER_ID_BYTES).trim()
      : '';
  if (!metaId || !testId || !questionId) return null;

  let questionSnapshot: CustomFolderQuestionSnapshot | undefined;
  if (obj.questionSnapshot && typeof obj.questionSnapshot === 'object') {
    const snap = obj.questionSnapshot as Record<string, unknown>;
    const text =
      typeof snap.text === 'string' ? clampUtf8String(snap.text, MAX_SNAPSHOT_TEXT_BYTES) : '';
    const options = Array.isArray(snap.options)
      ? snap.options
          .map((opt) => {
            if (!opt || typeof opt !== 'object') return null;
            const o = opt as Record<string, unknown>;
            const optText = typeof o.text === 'string' ? o.text : '';
            return {
              ...(typeof o.id === 'string' ? { id: o.id } : {}),
              ...(typeof o.label === 'string' ? { label: o.label } : {}),
              text: optText,
            };
          })
          .filter((o): o is { id?: string; label?: string; text: string } => o !== null)
          .slice(0, MAX_SNAPSHOT_OPTIONS)
      : undefined;
    const correctAnswer =
      typeof snap.correctAnswer === 'string'
        ? clampUtf8String(snap.correctAnswer, MAX_SNAPSHOT_ANSWER_STR_BYTES)
        : typeof snap.correctAnswer === 'number' && Number.isFinite(snap.correctAnswer)
          ? snap.correctAnswer
          : undefined;
    const correctAnswers = Array.isArray(snap.correctAnswers)
      ? snap.correctAnswers
          .filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
          .slice(0, MAX_SNAPSHOT_ANSWER_LIST)
          .map((a) => clampUtf8String(a, MAX_SNAPSHOT_ANSWER_STR_BYTES))
      : undefined;
    const acceptedNumericalValues = Array.isArray(snap.acceptedNumericalValues)
      ? snap.acceptedNumericalValues
          .filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
          .slice(0, MAX_SNAPSHOT_ANSWER_LIST)
      : undefined;
    const nr = snap.numericalRange;
    const numericalRange =
      nr &&
      typeof nr === 'object' &&
      typeof (nr as { min?: unknown }).min === 'number' &&
      Number.isFinite((nr as { min: number }).min) &&
      typeof (nr as { max?: unknown }).max === 'number' &&
      Number.isFinite((nr as { max: number }).max)
        ? {
            min: (nr as { min: number }).min,
            max: (nr as { max: number }).max,
          }
        : undefined;
    const acceptedTextAnswers = Array.isArray(snap.acceptedTextAnswers)
      ? snap.acceptedTextAnswers
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .slice(0, MAX_SNAPSHOT_ANSWER_LIST)
          .map((t) => clampUtf8String(t, MAX_SNAPSHOT_ANSWER_STR_BYTES))
      : undefined;
    const solution =
      typeof snap.solution === 'string'
        ? clampUtf8String(snap.solution, MAX_SNAPSHOT_TEXT_BYTES)
        : undefined;
    const images = Array.isArray(snap.images)
      ? snap.images
          .filter((img): img is string => typeof img === 'string')
          .slice(0, MAX_SNAPSHOT_IMAGES)
      : undefined;
    const type =
      snap.type === 'MCQ' || snap.type === 'MSQ' || snap.type === 'NUMERICAL' || snap.type === 'TEXT'
        ? snap.type
        : undefined;
    const section =
      typeof snap.section === 'string'
        ? clampUtf8String(snap.section, MAX_SNAPSHOT_SECTION_BYTES)
        : undefined;
    const topic =
      typeof snap.topic === 'string'
        ? clampUtf8String(snap.topic, MAX_SNAPSHOT_TOPIC_BYTES)
        : undefined;
    questionSnapshot = {
      text,
      ...(options && options.length > 0 ? { options } : {}),
      ...(correctAnswer !== undefined ? { correctAnswer } : {}),
      ...(correctAnswers && correctAnswers.length > 0 ? { correctAnswers } : {}),
      ...(acceptedNumericalValues && acceptedNumericalValues.length > 0
        ? { acceptedNumericalValues }
        : {}),
      ...(numericalRange ? { numericalRange } : {}),
      ...(acceptedTextAnswers && acceptedTextAnswers.length > 0 ? { acceptedTextAnswers } : {}),
      ...(solution !== undefined ? { solution } : {}),
      ...(images && images.length > 0 ? { images } : {}),
      ...(type ? { type } : {}),
      ...(section !== undefined ? { section } : {}),
      ...(topic !== undefined ? { topic } : {}),
    };
  }

  const subjectRaw =
    typeof obj.subject === 'string' && obj.subject.trim()
      ? clampUtf8String(obj.subject.trim(), MAX_FOLDER_SUBJECT_BYTES).trim()
      : 'General';
  const chapterRaw =
    typeof obj.chapter === 'string' && obj.chapter.trim()
      ? clampUtf8String(obj.chapter.trim(), MAX_FOLDER_CHAPTER_BYTES).trim()
      : '';
  const sourceTitleRaw =
    typeof obj.sourceTitle === 'string' && obj.sourceTitle.trim()
      ? clampUtf8String(obj.sourceTitle.trim(), MAX_FOLDER_SOURCE_TITLE_BYTES).trim()
      : 'Saved Question';

  return {
    metaId,
    testId,
    questionId,
    questionNumber:
      typeof obj.questionNumber === 'number' && Number.isFinite(obj.questionNumber)
        ? Math.min(MAX_FOLDER_QUESTION_NUMBER, Math.max(1, Math.round(obj.questionNumber)))
        : 1,
    subject: subjectRaw || 'General',
    ...(chapterRaw ? { chapter: chapterRaw } : {}),
    sourceTitle: sourceTitleRaw || 'Saved Question',
    sourceKind: obj.sourceKind === 'offline' ? 'offline' : 'cbt',
    addedAt:
      typeof obj.addedAt === 'number' && Number.isFinite(obj.addedAt)
        ? Math.max(0, obj.addedAt)
        : Date.now(),
    ...(questionSnapshot ? { questionSnapshot } : {}),
  };
}

export function sanitizeCustomFolder(raw: unknown): CustomFolder | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawFolderId = typeof obj.folderId === 'string' ? obj.folderId.trim() : '';
  const name =
    typeof obj.name === 'string'
      ? clampUtf8String(obj.name.trim(), MAX_FOLDER_NAME_BYTES).trim()
      : '';
  if (!rawFolderId || !name) return null;
  const folderId = normalizeSafeFolderId(rawFolderId);

  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const seen = new Set<string>();
  const items: CustomFolderItem[] = [];
  for (const entry of rawItems) {
    const clean = sanitizeCustomFolderItem(entry);
    if (clean && !seen.has(clean.metaId)) {
      seen.add(clean.metaId);
      items.push(clean);
    }
  }
  const nowMs = Date.now();
  const createdAt =
    typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
      ? Math.max(0, obj.createdAt)
      : nowMs;
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
      ? Math.max(0, obj.updatedAt)
      : createdAt;

  return {
    folderId,
    name,
    color: normalizeFolderColor(obj.color),
    items: items.slice(0, MAX_CUSTOM_FOLDER_ITEMS),
    createdAt,
    updatedAt,
  };
}

/**
 * Pure membership update across all folders for a single question item.
 * Returns only the folders whose membership actually changed (with updated timestamps).
 * Enforces the 500-item per-folder cap so local state never diverges from cloud sync.
 */
export function computeFolderMembershipUpdates(
  folders: CustomFolder[],
  item: CustomFolderItem,
  selectedFolderIds: Iterable<string>,
  nowMs: number = Date.now()
): { updatedFolders: CustomFolder[]; changedFolders: CustomFolder[]; savedCount: number } {
  const selectedSet = new Set(selectedFolderIds);
  const changedFolders: CustomFolder[] = [];
  const updatedFolders = folders.map((folder) => {
    const currentlyHas = folder.items.some((entry) => entry.metaId === item.metaId);
    const shouldHave = selectedSet.has(folder.folderId);
    if (currentlyHas === shouldHave) {
      return folder;
    }
    if (shouldHave && folder.items.length >= MAX_CUSTOM_FOLDER_ITEMS) {
      throw new Error(
        `Folder "${folder.name}" has reached the maximum of ${MAX_CUSTOM_FOLDER_ITEMS} questions.`
      );
    }
    const nextItems = shouldHave
      ? [{ ...item, addedAt: nowMs }, ...folder.items.filter((e) => e.metaId !== item.metaId)]
      : folder.items.filter((e) => e.metaId !== item.metaId);
    const nextFolder: CustomFolder = {
      ...folder,
      items: nextItems,
      updatedAt: nowMs,
    };
    changedFolders.push(nextFolder);
    return nextFolder;
  });

  const savedCount = updatedFolders.filter((f) => selectedSet.has(f.folderId)).length;
  return { updatedFolders, changedFolders, savedCount };
}

export function getFolderIdsContainingMeta(folders: CustomFolder[], metaId: string): string[] {
  return folders.filter((f) => f.items.some((i) => i.metaId === metaId)).map((f) => f.folderId);
}

export function buildFolderCountByMetaId(folders: CustomFolder[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const folder of folders) {
    for (const item of folder.items) {
      counts.set(item.metaId, (counts.get(item.metaId) ?? 0) + 1);
    }
  }
  return counts;
}

export function countDistinctChaptersInFolder(folder: CustomFolder): number {
  const set = new Set<string>();
  for (const item of folder.items) {
    const chap = item.chapter?.trim();
    if (chap) set.add(chap.toLowerCase());
  }
  return set.size;
}

export function countSavedQuestionsAcrossFolders(folders: CustomFolder[]): number {
  let total = 0;
  for (const f of folders) total += f.items.length;
  return total;
}

export function buildFolderItemFromQuestion(params: {
  metaId: string;
  testId: string;
  question: Question;
  sourceTitle: string;
  sourceKind: 'cbt' | 'offline';
  nowMs?: number;
}): CustomFolderItem {
  const { metaId, testId, question, sourceTitle, sourceKind, nowMs = Date.now() } = params;
  const item: CustomFolderItem = {
    metaId,
    testId,
    questionId: question.id,
    questionNumber: question.qNo,
    subject: question.subject || 'General',
    ...(question.chapter?.trim() ? { chapter: question.chapter.trim() } : {}),
    sourceTitle,
    sourceKind,
    addedAt: nowMs,
    questionSnapshot: {
      text: question.questionHtml || '',
      options: (question.options ?? []).map((o) => ({
        id: o.id,
        label: o.key,
        text: o.html,
      })),
      correctAnswer: question.correctAnswer,
      ...(question.correctAnswers && question.correctAnswers.length > 0
        ? { correctAnswers: question.correctAnswers }
        : {}),
      ...(question.acceptedNumericalValues && question.acceptedNumericalValues.length > 0
        ? { acceptedNumericalValues: question.acceptedNumericalValues }
        : {}),
      ...(question.numericalRange ? { numericalRange: question.numericalRange } : {}),
      ...(question.acceptedTextAnswers && question.acceptedTextAnswers.length > 0
        ? { acceptedTextAnswers: question.acceptedTextAnswers }
        : {}),
      ...(question.solutionHtml ? { solution: question.solutionHtml } : {}),
      type: question.type,
      ...(question.section ? { section: question.section } : {}),
      ...(question.topic ? { topic: question.topic } : {}),
    },
  };
  return sanitizeCustomFolderItem(item) ?? item;
}

export function buildFolderItemFromOfflineQuestion(params: {
  metaId: string;
  testId: string;
  question: OfflineAnalysisQuestion;
  questionNumber: number;
  sourceTitle: string;
  nowMs?: number;
}): CustomFolderItem {
  const { metaId, testId, question, questionNumber, sourceTitle, nowMs = Date.now() } = params;
  const item: CustomFolderItem = {
    metaId,
    testId,
    questionId: question.questionId,
    questionNumber,
    subject: question.subject || 'General',
    ...(question.chapter?.trim() ? { chapter: question.chapter.trim() } : {}),
    sourceTitle,
    sourceKind: 'offline',
    addedAt: nowMs,
    questionSnapshot: {
      text: question.questionHtml || `${sourceTitle} — Q.${questionNumber}`,
      ...(Array.isArray(question.options) && question.options.length > 0
        ? {
            options: question.options.map((o) => ({
              id: o.id,
              label: o.key,
              text: o.html,
            })),
          }
        : {}),
      ...(question.correctAnswer !== undefined ? { correctAnswer: question.correctAnswer } : {}),
      ...(question.solutionHtml ? { solution: question.solutionHtml } : {}),
      ...(question.type ? { type: question.type } : {}),
      ...(question.section ? { section: question.section } : {}),
      ...(question.topic ? { topic: question.topic } : {}),
    },
  };
  return sanitizeCustomFolderItem(item) ?? item;
}

/**
 * Builds a runnable TestPaper for practicing all drillable questions inside a custom folder.
 */
export function buildCustomFolderPracticePaper(
  folder: CustomFolder,
  nowMs: number = Date.now()
): TestPaper {
  const questions: Question[] = [];
  const subjects: string[] = [];
  const seenSubjects = new Set<string>();
  let mcqCount = 0;
  let msqCount = 0;
  let numericalCount = 0;
  let textCount = 0;

  for (let i = 0; i < folder.items.length; i += 1) {
    const item = folder.items[i];
    const snap = item.questionSnapshot;
    const text = snap?.text?.trim();
    const rawCorrect = snap?.correctAnswer !== undefined ? String(snap.correctAnswer).trim() : '';
    if (!text || !rawCorrect) continue;

    const options: QuestionOption[] = (snap?.options ?? []).map((opt, idx) => {
      const key = (opt.label || opt.id || String.fromCharCode(65 + idx)).trim();
      return {
        id: (opt.id || key).trim(),
        key,
        html: opt.text,
      };
    });

    const inferredType: Question['type'] =
      snap?.type ?? (options.length >= 2 ? 'MCQ' : 'NUMERICAL');

    if ((inferredType === 'MCQ' || inferredType === 'MSQ') && options.length < 2) {
      continue;
    }

    const subject = item.subject || 'General';
    if (!seenSubjects.has(subject)) {
      seenSubjects.add(subject);
      subjects.push(subject);
    }

    const q: Question = {
      id: `${item.metaId}__f${questions.length + 1}`,
      qNo: questions.length + 1,
      subject,
      section: snap?.section || 'A',
      type: inferredType,
      chapter: item.chapter || 'General',
      topic: snap?.topic || '',
      sourceTag: item.sourceTitle,
      questionHtml: text,
      options,
      correctAnswer: rawCorrect,
      ...(snap?.correctAnswers && snap.correctAnswers.length > 0
        ? { correctAnswers: snap.correctAnswers }
        : {}),
      ...(snap?.acceptedNumericalValues && snap.acceptedNumericalValues.length > 0
        ? { acceptedNumericalValues: snap.acceptedNumericalValues }
        : {}),
      ...(snap?.numericalRange ? { numericalRange: snap.numericalRange } : {}),
      ...(snap?.acceptedTextAnswers && snap.acceptedTextAnswers.length > 0
        ? { acceptedTextAnswers: snap.acceptedTextAnswers }
        : {}),
      solutionHtml: snap?.solution || '',
      originMetaId: item.metaId,
      originTestId: item.testId,
      originQuestionId: item.questionId,
      marks: 4,
      negativeMarks: inferredType === 'NUMERICAL' ? 0 : -1,
    };

    if (q.type === 'MCQ') mcqCount += 1;
    else if (q.type === 'MSQ') msqCount += 1;
    else if (q.type === 'NUMERICAL') numericalCount += 1;
    else textCount += 1;

    questions.push(q);
  }

  if (questions.length === 0) {
    throw new Error('No practiceable questions with saved answer keys in this folder yet.');
  }

  const baseScheme = {
    mcq: { correct: 4, wrong: -1 },
    numerical: { correct: 4, wrong: -1 },
  };
  const maxMarks = computePaperMaxMarks(questions, undefined, baseScheme);

  return {
    testId: `FOLDER-${folder.folderId}-${nowMs}`,
    title: `${folder.name} (${questions.length} Qs)`,
    subtitle: `Custom folder practice from "${folder.name}"`,
    examType: 'Folder Practice',
    tags: ['Folder', folder.name],
    durationMinutes: null,
    subjects: subjects.length > 0 ? subjects : ['General'],
    hasSubjects: subjects.length > 0 && !(subjects.length === 1 && subjects[0] === 'General'),
    markingScheme: baseScheme,
    allowCalculator: false,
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
