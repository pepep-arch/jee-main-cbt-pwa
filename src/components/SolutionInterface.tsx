import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Flag,
  HelpCircle,
  LayoutGrid,
  NotebookPen,
  PenTool,
  Star,
  Tag,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CustomFolder,
  CustomFolderItem,
  ExamAttempt,
  ExamFontScale,
  FolderColorKey,
  MistakeMeta,
  MistakeReasonTag,
  NumericalRange,
  OfflineTestAnalysis,
  Question,
  QuestionOption,
  QuestionResultStatus,
  QuestionType,
  StarRating,
} from '../types/exam';
import {
  buildFolderCountByMetaId,
  buildFolderItemFromOfflineQuestion,
  buildFolderItemFromQuestion,
} from '../utils/customFolders';
import {
  FONT_SCALE_META,
  loadExamFontScale,
  saveExamFontScale,
  stepExamFontScale,
} from '../utils/examPrefs';
import { registerOverlayBackHandler } from '../utils/historyNav';
import {
  buildMistakeMetaId,
  normalizeMistakeReasonTag,
  resolveQuestionMetaTarget,
  resolveStarRating,
} from '../utils/mistakeNotebook';
import { formatDurationShort } from '../utils/scoring';
import {
  formatSectionLabel,
  getPaperSubjects,
  resolveQuestionMarkingScheme,
} from '../utils/testParser';
import { AddToFolderSheet } from './AddToFolderSheet';
import { FolderIconButton } from './FolderCardWrapper';
import { MarkdownNoteEditor, MarkdownNoteView } from './MarkdownNoteEditor';
import { MathContent } from './MathContent';
import { SolutionPaletteSymbol, type SolutionPaletteStatus } from './PaletteSymbol';
import { ScratchpadOverlay } from './ScratchpadOverlay';
import { StarRatingPicker } from './StarRatingPicker';

/** Unified breakpoint matching src/index.css (.palette-docked-sidebar). */
const DOCKED_PALETTE_MEDIA_QUERY =
  '(min-width: 960px), (min-width: 768px) and (orientation: landscape)';
const WIDE_DESKTOP_MEDIA_QUERY = '(min-width: 1400px)';

export type SolutionFilter =
  | 'all'
  | 'correct'
  | 'wrong'
  | 'partial'
  | 'unattempted'
  | 'marked'
  | 'starred';

export type SolutionViewerSource =
  | { kind: 'cbt'; attempt: ExamAttempt }
  | { kind: 'offline'; offline: OfflineTestAnalysis };

export interface SolutionViewerItem {
  index: number;
  questionId: string;
  metaId: string;
  testId: string;
  qNo: number;
  subject: string;
  section?: string;
  type: QuestionType;
  chapter?: string;
  topic?: string;
  sourceTag?: string;
  passageTitle?: string;
  passageHtml?: string;
  questionHtml?: string;
  options: QuestionOption[];
  selectedAnswer: string;
  correctAnswer: string;
  correctAnswers?: string[];
  acceptedNumericalValues?: number[];
  numericalRange?: NumericalRange;
  acceptedTextAnswers?: string[];
  solutionHtml?: string;
  status: QuestionResultStatus;
  hasTelemetry: boolean;
  marks?: number;
  maxMarks?: number;
  schemePositive?: number;
  schemeNegative?: number;
  activeTimeSeconds?: number;
  visitCount?: number;
  markedForReview: boolean;
  selectionSequence?: Array<string | null>;
  initialReasonTag?: MistakeReasonTag;
  initialRemark?: string;
  initialStarRating?: StarRating;
  folderItem: CustomFolderItem;
}

export interface SolutionInterfaceProps {
  source: SolutionViewerSource;
  initialQuestionIndex?: number;
  initialFilter?: SolutionFilter;
  onBack: () => void;
  mistakeMeta?: MistakeMeta[];
  onSaveMistakeMeta?: (meta: MistakeMeta) => Promise<void> | void;
  onSaveNote?: (params: {
    metaId: string;
    testId: string;
    questionId: string;
    note: string;
  }) => Promise<void> | void;
  customFolders?: CustomFolder[];
  onCreateCustomFolder?: (params: { name: string; color: FolderColorKey }) => Promise<CustomFolder>;
  onSaveQuestionToFolders?: (item: CustomFolderItem, selectedFolderIds: string[]) => Promise<void>;
  onAddToFolder?: (item: CustomFolderItem) => void;
  onReportBug?: (ctx: {
    testId: string;
    paperTitle: string;
    qNo?: number;
    questionId?: string;
  }) => void;
}

function hasRichSolution(html: string | undefined): boolean {
  if (!html) return false;
  const trimmed = html.trim();
  if (!trimmed) return false;
  return !/^solution not provided\.?$/i.test(trimmed);
}

function normalizeAnswerTokens(val: string | undefined, isMulti: boolean): Set<string> {
  if (!val) return new Set();
  const parts = isMulti ? val.split(',') : [val];
  return new Set(parts.map((s) => s.trim().toUpperCase()).filter(Boolean));
}

function formatAnswerTrail(seq?: Array<string | null>): string | null {
  if (!seq || seq.length <= 1) return null;
  return seq.map((item) => (item === null || item === '' ? 'Cleared' : item)).join(' → ');
}

function toPaletteStatus(status: QuestionResultStatus, marked: boolean): SolutionPaletteStatus {
  if (marked) {
    if (status === 'correct') return 'marked_correct';
    if (status === 'wrong') return 'marked_wrong';
    if (status === 'partial') return 'marked_partial';
    return 'marked_unattempted';
  }
  return status;
}

function formatMarksLabel(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  if (value > 0) return `+${value}`;
  return String(value);
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches);
    setMatches(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, [query]);

  return matches;
}

function buildNormalizedData(source: SolutionViewerSource): {
  title: string;
  testId: string;
  totalScore: number;
  maxMarks: number;
  accuracy: number;
  hasTelemetry: boolean;
  subjects: string[];
  items: SolutionViewerItem[];
} {
  if (source.kind === 'cbt') {
    const { attempt } = source;
    const paper = attempt.paperSnapshot;
    const questionMap = new Map<string, Question>();
    for (const q of paper.questions ?? []) {
      questionMap.set(q.id, q);
    }
    const passages = paper.passages ?? {};
    const orderedTelemetry =
      attempt.questionTelemetry.length > 0
        ? attempt.questionTelemetry
        : [];

    const items: SolutionViewerItem[] = orderedTelemetry.map((row, idx) => {
      const fullQ = questionMap.get(row.questionId);
      const target = resolveQuestionMetaTarget(attempt.testId, row.questionId, fullQ);
      const passage = fullQ?.passageId ? passages[fullQ.passageId] : undefined;
      const scheme = fullQ
        ? resolveQuestionMarkingScheme(fullQ, paper)
        : undefined;
      const folderItem = fullQ
        ? buildFolderItemFromQuestion({
            metaId: target.metaId,
            testId: target.testId,
            question: fullQ,
            sourceTitle: attempt.paperTitle,
            sourceKind: 'cbt',
          })
        : {
            metaId: target.metaId,
            testId: target.testId,
            questionId: row.questionId,
            questionNumber: row.qNo,
            subject: row.subject || 'General',
            ...(row.chapter ? { chapter: row.chapter } : {}),
            sourceTitle: attempt.paperTitle,
            sourceKind: 'cbt' as const,
            addedAt: attempt.submittedAt,
          };

      return {
        index: idx,
        questionId: row.questionId,
        metaId: target.metaId,
        testId: target.testId,
        qNo: row.qNo,
        subject: row.subject || fullQ?.subject || 'General',
        section: row.section || fullQ?.section,
        type: row.type || fullQ?.type || 'MCQ',
        chapter: row.chapter || fullQ?.chapter,
        topic: row.topic || fullQ?.topic,
        sourceTag: fullQ?.sourceTag?.trim() || undefined,
        passageTitle: passage?.title,
        passageHtml: passage?.html || fullQ?.passageHtml,
        questionHtml: fullQ?.questionHtml,
        options: fullQ?.options ?? [],
        selectedAnswer: row.selectedAnswer ?? '',
        correctAnswer: row.correctAnswer || fullQ?.correctAnswer || '',
        correctAnswers: fullQ?.correctAnswers,
        acceptedNumericalValues: fullQ?.acceptedNumericalValues,
        numericalRange: fullQ?.numericalRange,
        acceptedTextAnswers: fullQ?.acceptedTextAnswers,
        solutionHtml: fullQ?.solutionHtml,
        status: row.status,
        hasTelemetry: true,
        marks: row.marks,
        maxMarks: row.maxMarks ?? scheme?.correct,
        schemePositive: scheme?.correct,
        schemeNegative: scheme?.wrong,
        activeTimeSeconds: row.activeTimeSeconds,
        visitCount: Math.max(row.visitCount ?? 0, row.visitTelemetry?.visits.length ?? 0),
        markedForReview: Boolean(row.markedForReview),
        selectionSequence: row.answerTelemetry?.selectionSequence,
        folderItem,
      };
    });

    const detectedSubjects =
      attempt.subjects && attempt.subjects.length > 0
        ? attempt.subjects
        : paper
          ? getPaperSubjects(paper)
          : [];
    const subjects =
      detectedSubjects.length > 0
        ? detectedSubjects
        : Array.from(new Set(items.map((i) => i.subject).filter(Boolean)));

    return {
      title: attempt.paperTitle,
      testId: attempt.testId,
      totalScore: attempt.totalScore,
      maxMarks: attempt.maxMarks,
      accuracy: Number.isFinite(attempt.accuracy) ? attempt.accuracy : 0,
      hasTelemetry: true,
      subjects,
      items,
    };
  }

  // OfflineTestAnalysis adapter
  const { offline } = source;
  const rawQuestions = offline.questions ?? [];
  const items: SolutionViewerItem[] = rawQuestions.map((oq, idx) => {
    const qNo = oq.qNo ?? idx + 1;
    const testId = oq.testId?.trim() || offline.id;
    const metaId = buildMistakeMetaId(testId, oq.questionId);
    const hasOptions = Array.isArray(oq.options) && oq.options.length > 0;
    const type: QuestionType = oq.type ?? (hasOptions ? 'MCQ' : 'TEXT');
    return {
      index: idx,
      questionId: oq.questionId,
      metaId,
      testId,
      qNo,
      subject: (oq.subject || 'General').trim(),
      section: oq.section,
      type,
      chapter: oq.chapter || undefined,
      topic: oq.topic || undefined,
      questionHtml: oq.questionHtml,
      options: oq.options ?? [],
      selectedAnswer: oq.selectedAnswer ?? '',
      correctAnswer: oq.correctAnswer ?? '',
      solutionHtml: oq.solutionHtml,
      status: oq.status,
      hasTelemetry: false,
      markedForReview: false,
      initialReasonTag: oq.reasonTag,
      initialRemark: oq.remark,
      initialStarRating: resolveStarRating(oq),
      folderItem: buildFolderItemFromOfflineQuestion({
        metaId,
        testId,
        question: oq,
        questionNumber: qNo,
        sourceTitle: offline.title,
      }),
    };
  });

  const subjectSet: string[] = [];
  for (const s of offline.subjects ?? []) {
    const name = s.subject?.trim();
    if (name && !subjectSet.some((existing) => existing.toLowerCase() === name.toLowerCase())) {
      subjectSet.push(name);
    }
  }
  for (const item of items) {
    if (item.subject && !subjectSet.some((existing) => existing.toLowerCase() === item.subject.toLowerCase())) {
      subjectSet.push(item.subject);
    }
  }

  return {
    title: offline.title,
    testId: offline.id,
    totalScore: offline.totalScore,
    maxMarks: offline.maxMarks,
    accuracy: Number.isFinite(offline.accuracy) ? offline.accuracy : 0,
    hasTelemetry: false,
    subjects: subjectSet,
    items,
  };
}

export const SolutionInterface: React.FC<SolutionInterfaceProps> = ({
  source,
  initialQuestionIndex = 0,
  initialFilter = 'all',
  onBack,
  mistakeMeta = [],
  onSaveMistakeMeta,
  onSaveNote,
  customFolders = [],
  onCreateCustomFolder,
  onSaveQuestionToFolders,
  onAddToFolder,
  onReportBug,
}) => {
  const data = useMemo(() => buildNormalizedData(source), [source]);
  const { items, subjects, title, testId, totalScore, maxMarks, hasTelemetry } = data;
  const scorePercent = maxMarks > 0 ? Math.round((totalScore / maxMarks) * 100) : 0;

  const isDockedLayout = useMediaQuery(DOCKED_PALETTE_MEDIA_QUERY);
  const isWideDesktop = useMediaQuery(WIDE_DESKTOP_MEDIA_QUERY);

  const [currentIndex, setCurrentIndex] = useState<number>(() => {
    if (items.length === 0) return 0;
    return Math.max(0, Math.min(items.length - 1, initialQuestionIndex));
  });
  const [activeFilter, setActiveFilter] = useState<SolutionFilter>(initialFilter);
  const [showSolution, setShowSolution] = useState<boolean>(true);
  const [notesOpen, setNotesOpen] = useState<boolean>(false);
  const [editingNote, setEditingNote] = useState<boolean>(false);
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [noteSaving, setNoteSaving] = useState<boolean>(false);

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState<boolean>(false);
  const [scratchpadOpen, setScratchpadOpen] = useState<boolean>(false);
  const [scratchpadDocked, setScratchpadDocked] = useState<boolean>(false);
  const [helpOpen, setHelpOpen] = useState<boolean>(false);
  const [fontScale, setFontScale] = useState<ExamFontScale>(() => loadExamFontScale());
  const [folderSheetItem, setFolderSheetItem] = useState<CustomFolderItem | null>(null);

  const mainScrollRef = useRef<HTMLElement>(null);
  const notesSectionRef = useRef<HTMLDivElement>(null);
  const dockedPaletteScrollRef = useRef<HTMLDivElement>(null);
  const drawerPaletteScrollRef = useRef<HTMLDivElement>(null);

  // Sync currentIndex if source changes or initialQuestionIndex changes
  useEffect(() => {
    if (items.length === 0) {
      setCurrentIndex(0);
      return;
    }
    setCurrentIndex(Math.max(0, Math.min(items.length - 1, initialQuestionIndex)));
    setEditingNote(false);
  }, [testId, initialQuestionIndex, items.length]);

  useEffect(() => {
    setActiveFilter(initialFilter);
  }, [initialFilter, testId]);

  // Reset note edit state on question change and scroll card to top
  useEffect(() => {
    setEditingNote(false);
    setNoteDraft('');
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [currentIndex]);

  // Auto-scroll active palette tile into view when active question changes or palette opens
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const selector = `[data-qindex="${currentIndex}"]`;
      if (sidebarOpen && dockedPaletteScrollRef.current) {
        dockedPaletteScrollRef.current
          .querySelector<HTMLElement>(selector)
          ?.scrollIntoView({ block: 'nearest' });
      }
      if (mobileDrawerOpen && drawerPaletteScrollRef.current) {
        drawerPaletteScrollRef.current
          .querySelector<HTMLElement>(selector)
          ?.scrollIntoView({ block: 'nearest' });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [currentIndex, sidebarOpen, mobileDrawerOpen]);

  // Close mobile drawer when switching to docked layout
  useEffect(() => {
    if (isDockedLayout && mobileDrawerOpen) {
      setMobileDrawerOpen(false);
    }
  }, [isDockedLayout, mobileDrawerOpen]);

  // History Back support for overlays
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    return registerOverlayBackHandler('solution-palette-drawer', () => setMobileDrawerOpen(false));
  }, [mobileDrawerOpen]);

  useEffect(() => {
    if (!helpOpen) return;
    return registerOverlayBackHandler('solution-help-modal', () => setHelpOpen(false));
  }, [helpOpen]);

  const mistakeMetaMap = useMemo(() => {
    const map = new Map<string, MistakeMeta>();
    for (const m of mistakeMeta) {
      map.set(m.metaId, m);
    }
    return map;
  }, [mistakeMeta]);

  const folderCounts = useMemo(() => buildFolderCountByMetaId(customFolders), [customFolders]);
  const canUseInternalFolderSheet = Boolean(onCreateCustomFolder && onSaveQuestionToFolders);
  const canShowFolderButton = Boolean(onAddToFolder || canUseInternalFolderSheet);
  const canEditNotes = Boolean(onSaveNote || onSaveMistakeMeta);

  const getItemStarRating = useCallback(
    (item: SolutionViewerItem): StarRating => {
      const saved = mistakeMetaMap.get(item.metaId);
      if (saved) return resolveStarRating(saved);
      return item.initialStarRating ?? 0;
    },
    [mistakeMetaMap]
  );

  const counts = useMemo(() => {
    let correct = 0;
    let wrong = 0;
    let partial = 0;
    let unattempted = 0;
    let marked = 0;
    let starred = 0;
    for (const item of items) {
      if (item.status === 'correct') correct += 1;
      else if (item.status === 'wrong') wrong += 1;
      else if (item.status === 'partial') partial += 1;
      else unattempted += 1;
      if (item.markedForReview) marked += 1;
      if (getItemStarRating(item) > 0) starred += 1;
    }
    return { correct, wrong, partial, unattempted, marked, starred };
  }, [items, getItemStarRating]);

  const filterOptions = useMemo(() => {
    const opts: Array<{ id: SolutionFilter; label: string; count: number }> = [
      { id: 'all', label: 'All', count: items.length },
      { id: 'correct', label: 'Correct', count: counts.correct },
      { id: 'wrong', label: 'Incorrect', count: counts.wrong },
    ];
    if (counts.partial > 0) {
      opts.push({ id: 'partial', label: 'Partial', count: counts.partial });
    }
    opts.push({ id: 'unattempted', label: 'Unattempted', count: counts.unattempted });
    if (hasTelemetry && counts.marked > 0) {
      opts.push({ id: 'marked', label: 'Marked', count: counts.marked });
    }
    opts.push({ id: 'starred', label: 'Starred', count: counts.starred });
    return opts;
  }, [items.length, counts, hasTelemetry]);

  const matchesFilter = useCallback(
    (item: SolutionViewerItem, filter: SolutionFilter): boolean => {
      switch (filter) {
        case 'all':
          return true;
        case 'correct':
          return item.status === 'correct';
        case 'wrong':
          return item.status === 'wrong';
        case 'partial':
          return item.status === 'partial';
        case 'unattempted':
          return item.status === 'unattempted';
        case 'marked':
          return item.markedForReview;
        case 'starred':
          return getItemStarRating(item) > 0;
      }
    },
    [getItemStarRating]
  );

  const matchingIndices = useMemo(() => {
    const indices: number[] = [];
    for (let i = 0; i < items.length; i += 1) {
      if (matchesFilter(items[i], activeFilter)) {
        indices.push(i);
      }
    }
    return indices;
  }, [items, activeFilter, matchesFilter]);

  const subjectSummary = useMemo(() => {
    const groups = new Map<
      string,
      { subject: string; correctCount: number; total: number; firstIndex: number; subItems: SolutionViewerItem[] }
    >();
    for (const item of items) {
      const key = (item.subject || 'General').toLowerCase();
      let group = groups.get(key);
      if (!group) {
        const displayLabel =
          subjects.find((s) => s.toLowerCase() === key) ?? (item.subject || 'General');
        group = {
          subject: displayLabel,
          correctCount: 0,
          total: 0,
          firstIndex: item.index,
          subItems: [],
        };
        groups.set(key, group);
      }
      group.subItems.push(item);
      group.total += 1;
      if (item.status === 'correct') group.correctCount += 1;
    }
    return Array.from(groups.values());
  }, [subjects, items]);

  const currentItem = items[currentIndex] ?? null;
  const currentMeta = currentItem ? mistakeMetaMap.get(currentItem.metaId) : undefined;
  const currentStarRating: StarRating = currentItem ? getItemStarRating(currentItem) : 0;
  const currentNote = currentMeta?.note ?? (currentItem?.initialRemark ?? '');
  const currentReasonTag = normalizeMistakeReasonTag(
    currentMeta ? currentMeta.reasonTag : currentItem?.initialReasonTag
  );
  const scaleMeta = FONT_SCALE_META[fontScale];

  const handleStepFontScale = useCallback((delta: -1 | 1) => {
    setFontScale((prev) => {
      const next = stepExamFontScale(prev, delta);
      saveExamFontScale(next);
      return next;
    });
  }, []);

  const handleSetStarRating = useCallback(
    (item: SolutionViewerItem, nextRating: StarRating) => {
      if (!onSaveMistakeMeta) return;
      const existing = mistakeMetaMap.get(item.metaId);
      const nextReasonTag = existing ? existing.reasonTag : item.initialReasonTag;
      const nextRemark = existing ? existing.remark : item.initialRemark;
      const nextNote = existing ? existing.note : (item.initialRemark ?? '');
      void Promise.resolve(
        onSaveMistakeMeta({
          metaId: item.metaId,
          testId: item.testId,
          questionId: item.questionId,
          bookmarked: nextRating > 0,
          starRating: nextRating,
          ...(typeof existing?.syllabusPending === 'boolean'
            ? { syllabusPending: existing.syllabusPending }
            : {}),
          mastered: existing?.mastered ?? false,
          note: nextNote,
          ...(nextReasonTag ? { reasonTag: nextReasonTag } : {}),
          ...(nextRemark !== undefined ? { remark: nextRemark } : {}),
          ...(existing?.srs ? { srs: existing.srs } : {}),
          updatedAt: Date.now(),
        })
      ).catch(() => {
        // Parent handles storage error notifications
      });
    },
    [mistakeMetaMap, onSaveMistakeMeta]
  );

  const handleToggleQuickStar = useCallback(() => {
    if (!currentItem || !onSaveMistakeMeta) return;
    handleSetStarRating(currentItem, currentStarRating > 0 ? 0 : 3);
  }, [currentItem, currentStarRating, handleSetStarRating, onSaveMistakeMeta]);

  const handleSaveCurrentNote = useCallback(async () => {
    if (!currentItem || noteSaving) return;
    setNoteSaving(true);
    try {
      if (onSaveNote) {
        await onSaveNote({
          metaId: currentItem.metaId,
          testId: currentItem.testId,
          questionId: currentItem.questionId,
          note: noteDraft,
        });
      } else if (onSaveMistakeMeta) {
        const existing = mistakeMetaMap.get(currentItem.metaId);
        const existingStar = existing
          ? resolveStarRating(existing)
          : (currentItem.initialStarRating ?? 0);
        const nextReasonTag = existing ? existing.reasonTag : currentItem.initialReasonTag;
        const nextRemark = existing ? existing.remark : currentItem.initialRemark;
        await onSaveMistakeMeta({
          metaId: currentItem.metaId,
          testId: currentItem.testId,
          questionId: currentItem.questionId,
          bookmarked: existingStar > 0,
          starRating: existingStar,
          ...(typeof existing?.syllabusPending === 'boolean'
            ? { syllabusPending: existing.syllabusPending }
            : {}),
          mastered: existing?.mastered ?? false,
          note: noteDraft,
          ...(nextReasonTag ? { reasonTag: nextReasonTag } : {}),
          ...(nextRemark !== undefined ? { remark: nextRemark } : {}),
          ...(existing?.srs ? { srs: existing.srs } : {}),
          updatedAt: Date.now(),
        });
      }
      setEditingNote(false);
    } finally {
      setNoteSaving(false);
    }
  }, [currentItem, noteDraft, noteSaving, onSaveNote, onSaveMistakeMeta, mistakeMetaMap]);

  const handleOpenFolder = useCallback(
    (item: SolutionViewerItem) => {
      if (onAddToFolder) {
        onAddToFolder(item.folderItem);
      } else if (canUseInternalFolderSheet) {
        setFolderSheetItem(item.folderItem);
      }
    },
    [onAddToFolder, canUseInternalFolderSheet]
  );

  // Navigate respecting active filter subset
  const navPool = activeFilter === 'all' ? items.map((i) => i.index) : matchingIndices;
  const hasPrev = useMemo(() => {
    if (navPool.length === 0) return false;
    return navPool.some((idx) => idx < currentIndex);
  }, [navPool, currentIndex]);
  const hasNext = useMemo(() => {
    if (navPool.length === 0) return false;
    return navPool.some((idx) => idx > currentIndex);
  }, [navPool, currentIndex]);

  const goPrev = useCallback(() => {
    for (let i = navPool.length - 1; i >= 0; i -= 1) {
      if (navPool[i] < currentIndex) {
        setCurrentIndex(navPool[i]);
        return;
      }
    }
  }, [navPool, currentIndex]);

  const goNext = useCallback(() => {
    for (let i = 0; i < navPool.length; i += 1) {
      if (navPool[i] > currentIndex) {
        setCurrentIndex(navPool[i]);
        return;
      }
    }
  }, [navPool, currentIndex]);

  const cycleFilter = useCallback(() => {
    if (filterOptions.length === 0) return;
    const curPos = filterOptions.findIndex((o) => o.id === activeFilter);
    const nextOpt = filterOptions[(curPos + 1) % filterOptions.length];
    setActiveFilter(nextOpt.id);
  }, [filterOptions, activeFilter]);

  const handleSwitchSubject = useCallback(
    (subject: string) => {
      const target = subjectSummary.find(
        (s) => s.subject.toLowerCase() === subject.toLowerCase()
      );
      if (!target || target.subItems.length === 0) return;
      const filteredMatch = target.subItems.find((i) => matchesFilter(i, activeFilter));
      setCurrentIndex(filteredMatch ? filteredMatch.index : target.firstIndex);
    },
    [subjectSummary, matchesFilter, activeFilter]
  );

  const handleTogglePalette = useCallback(() => {
    if (isDockedLayout) {
      setSidebarOpen((prev) => !prev);
    } else {
      setMobileDrawerOpen((prev) => !prev);
    }
  }, [isDockedLayout]);

  const handleOpenNotesFromBar = useCallback(() => {
    setNotesOpen((prev) => {
      const next = !prev;
      if (next) {
        requestAnimationFrame(() => {
          notesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
      return next;
    });
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (folderSheetItem) {
          setFolderSheetItem(null);
          return;
        }
        if (helpOpen) {
          setHelpOpen(false);
          return;
        }
        if (mobileDrawerOpen) {
          setMobileDrawerOpen(false);
          return;
        }
        if (scratchpadOpen) {
          setScratchpadOpen(false);
          return;
        }
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const tag = (el?.tagName ?? '').toUpperCase();
      const isTyping =
        Boolean(el?.isContentEditable) ||
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT';

      if (e.key === '?' && !isTyping) {
        e.preventDefault();
        setHelpOpen((prev) => !prev);
        return;
      }

      if (isTyping || helpOpen || folderSheetItem || mobileDrawerOpen) return;

      const lower = e.key.toLowerCase();
      if (lower === 'arrowleft' || lower === 'p') {
        e.preventDefault();
        goPrev();
      } else if (lower === 'arrowright' || lower === 'n') {
        e.preventDefault();
        goNext();
      } else if (lower === 's') {
        e.preventDefault();
        setShowSolution((prev) => !prev);
      } else if (lower === 'f') {
        e.preventDefault();
        cycleFilter();
      } else if (lower === 'b' && onSaveMistakeMeta) {
        e.preventDefault();
        handleToggleQuickStar();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    goPrev,
    goNext,
    cycleFilter,
    handleToggleQuickStar,
    onSaveMistakeMeta,
    helpOpen,
    folderSheetItem,
    mobileDrawerOpen,
    scratchpadOpen,
  ]);

  const effectiveScratchpadDocked = scratchpadOpen && scratchpadDocked && isDockedLayout;

  const renderPaletteBody = (variant: 'docked' | 'drawer') => {
    const isDrawer = variant === 'drawer';
    return (
      <div className="flex h-full flex-col">
        {/* Filter Pills */}
        <div className="border-b border-[#E2E8F0] px-3 py-2.5">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter palette questions">
            {filterOptions.map((opt) => {
              const active = activeFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveFilter(opt.id)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                      : 'border-[#E2E8F0] bg-[#F1F5F9] text-[#475569] hover:border-[#CBD5E1]'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span
                    className={`font-mono text-[10px] tabular-nums ${
                      active ? 'text-indigo-100' : 'text-[#64748B]'
                    }`}
                  >
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>
          {activeFilter !== 'all' && matchingIndices.length === 0 && (
            <p className="mt-2 text-[11px] text-[#64748B]">
              No questions match this filter.
            </p>
          )}
        </div>

        {/* Compact Legend */}
        <div className="border-b border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-medium text-[#475569]">
            <div className="inline-flex items-center gap-1">
              <span
                aria-hidden="true"
                className="inline-block h-3.5 w-3.5 shrink-0 rounded-[4px] border border-[#15803D] bg-[#16A34A]"
              />
              <span className="whitespace-nowrap">Correct ({counts.correct})</span>
            </div>
            <div className="inline-flex items-center gap-1">
              <span
                aria-hidden="true"
                className="inline-block h-3.5 w-3.5 shrink-0 rounded-[4px] border border-[#B91C1C] bg-[#DC2626]"
              />
              <span className="whitespace-nowrap">Wrong ({counts.wrong})</span>
            </div>
            <div className="inline-flex items-center gap-1">
              <span
                aria-hidden="true"
                className="inline-block h-3.5 w-3.5 shrink-0 rounded-[4px] border border-[#CBD5E1] bg-[#F1F5F9]"
              />
              <span className="whitespace-nowrap">Skipped ({counts.unattempted})</span>
            </div>
            {counts.partial > 0 ? (
              <div className="inline-flex items-center gap-1">
                <span
                  aria-hidden="true"
                  className="inline-block h-3.5 w-3.5 shrink-0 rounded-[4px] border border-[#B45309] bg-[#D97706]"
                />
                <span className="whitespace-nowrap">Partial ({counts.partial})</span>
              </div>
            ) : hasTelemetry ? (
              <div className="inline-flex items-center gap-1">
                <span
                  aria-hidden="true"
                  className="inline-block h-3.5 w-3.5 shrink-0 rounded-[4px] border border-[#6D28D9] bg-[#7C3AED]"
                />
                <span className="whitespace-nowrap">Marked ({counts.marked})</span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Question Tile Grid */}
        <div
          ref={isDrawer ? drawerPaletteScrollRef : dockedPaletteScrollRef}
          className="flex-1 overflow-y-auto px-3 py-2.5"
        >
          {subjectSummary.length >= 2 ? (
            <div className="space-y-3.5">
              {subjectSummary.map(({ subject, subItems }) => (
                <div key={subject}>
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                    {subject}
                  </p>
                  <div className={`grid grid-cols-5 ${isDrawer ? 'gap-2' : 'gap-1.5'}`}>
                    {subItems.map((item) => {
                      const matches = matchesFilter(item, activeFilter);
                      return (
                        <div
                          key={item.questionId}
                          data-qindex={item.index}
                          className="flex justify-center"
                        >
                          <SolutionPaletteSymbol
                            status={toPaletteStatus(item.status, item.markedForReview)}
                            label={item.qNo}
                            isCurrent={item.index === currentIndex}
                            size={isDrawer ? 'md' : 'tablet'}
                            dimmed={!matches}
                            selectIndex={item.index}
                            onSelectIndex={(idx) => {
                              setCurrentIndex(idx);
                              if (isDrawer) setMobileDrawerOpen(false);
                            }}
                            ariaLabel={`Question ${item.qNo}, ${item.status}${item.markedForReview ? ', marked for review' : ''}`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className={`grid grid-cols-5 ${isDrawer ? 'gap-2' : 'gap-1.5'}`}>
              {items.map((item) => {
                const matches = matchesFilter(item, activeFilter);
                return (
                  <div
                    key={item.questionId}
                    data-qindex={item.index}
                    className="flex justify-center"
                  >
                    <SolutionPaletteSymbol
                      status={toPaletteStatus(item.status, item.markedForReview)}
                      label={item.qNo}
                      isCurrent={item.index === currentIndex}
                      size={isDrawer ? 'md' : 'tablet'}
                      dimmed={!matches}
                      selectIndex={item.index}
                      onSelectIndex={(idx) => {
                        setCurrentIndex(idx);
                        if (isDrawer) setMobileDrawerOpen(false);
                      }}
                      ariaLabel={`Question ${item.qNo}, ${item.status}${item.markedForReview ? ', marked for review' : ''}`}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Summary Footer */}
        <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 space-y-2">
          <div className="flex items-center justify-between font-mono text-[11px] font-semibold tabular-nums text-[#334155]">
            <span>
              <span className="text-[#16A34A]">{counts.correct}C</span>
              <span className="mx-1 text-[#94A3B8]">/</span>
              <span className="text-[#DC2626]">{counts.wrong}W</span>
              {counts.partial > 0 && (
                <>
                  <span className="mx-1 text-[#94A3B8]">/</span>
                  <span className="text-[#D97706]">{counts.partial}P</span>
                </>
              )}
              <span className="mx-1 text-[#94A3B8]">/</span>
              <span className="text-[#64748B]">{counts.unattempted}U</span>
            </span>
            <span className="text-[#1E3A8A]">
              {totalScore}/{maxMarks}
            </span>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-semibold text-[#334155] transition-colors hover:bg-[#F1F5F9]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Scorecard
          </button>
        </div>
      </div>
    );
  };

  if (items.length === 0 || !currentItem) {
    return (
      <div className="flex h-screen supports-[height:100dvh]:h-dvh flex-col bg-[#F4F7FC]">
        <header className="border-b border-white/10 bg-[var(--bg-obsidian)] pt-[var(--safe-top)] text-white">
          <div className="flex min-h-[48px] items-center justify-between gap-2 px-3 sm:px-5">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Scorecard
            </button>
            <span className="rounded-full bg-[#4F46E5] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
              Solutions
            </span>
          </div>
        </header>
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="max-w-md rounded-xl border border-[#E2E8F0] bg-white p-6 text-center shadow-xs">
            <p className="text-sm font-bold text-[#0F172A]">No questions available</p>
            <p className="mt-1 text-xs text-[#64748B]">
              This test record does not contain question-level items to browse in solution view.
            </p>
            <button
              type="button"
              onClick={onBack}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#172D6E]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Return to Scorecard
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isMulti = currentItem.type === 'MSQ';
  const hasOptionCards =
    (currentItem.type === 'MCQ' || currentItem.type === 'MSQ') && currentItem.options.length > 0;
  const correctSet = normalizeAnswerTokens(
    currentItem.correctAnswers && currentItem.correctAnswers.length > 0
      ? currentItem.correctAnswers.join(',')
      : currentItem.correctAnswer,
    isMulti
  );
  const chosenSet = normalizeAnswerTokens(currentItem.selectedAnswer, isMulti);
  const answerTrail = formatAnswerTrail(currentItem.selectionSequence);

  const verdictConfig =
    currentItem.status === 'correct'
      ? {
          label: 'Correct',
          cls: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#15803D]',
          icon: CheckCircle2,
        }
      : currentItem.status === 'wrong'
        ? {
            label: 'Incorrect',
            cls: 'border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]',
            icon: XCircle,
          }
        : currentItem.status === 'partial'
          ? {
              label: 'Partial',
              cls: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
              icon: CheckCircle2,
            }
          : {
              label: 'Unattempted',
              cls: 'border-[#CBD5E1] bg-[#F1F5F9] text-[#475569]',
              icon: null,
            };

  const VerdictIcon = verdictConfig.icon;
  const currentFolderCount = folderCounts.get(currentItem.metaId) ?? 0;

  return (
    <div className="solution-workspace flex h-screen supports-[height:100dvh]:h-dvh flex-col overflow-hidden overscroll-y-none bg-[#F4F7FC]">
      {/* Top Header (#111318 obsidian, single row >=768px, 48px) */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[var(--bg-obsidian)] pt-[var(--safe-top)] text-white">
        <div className="flex min-h-[48px] items-center justify-between gap-2 pl-[max(0.5rem,var(--safe-left))] pr-[max(0.5rem,var(--safe-right))] sm:pl-[max(1rem,var(--safe-left))] sm:pr-[max(1rem,var(--safe-right))] md:h-12">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-white/20 whitespace-nowrap"
              aria-label="Back to Scorecard"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Back to Scorecard</span>
              <span className="sm:hidden">Scorecard</span>
            </button>

            <h1 className="hidden min-w-0 truncate text-sm font-bold text-white md:block">
              {title}
            </h1>

            <span className="inline-flex shrink-0 items-center rounded-full bg-[#4F46E5] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white ring-1 ring-white/15">
              Solutions
            </span>

            <span
              className="hidden shrink-0 items-center rounded-md bg-white/10 px-2 py-1 font-mono text-[11px] font-semibold text-blue-100 tabular-nums sm:inline-flex"
              title="Total Score and Percentage"
            >
              {totalScore}/{maxMarks} · {scorePercent}%
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={handleTogglePalette}
              aria-label="Toggle Question Palette"
              title="Toggle Question Palette"
              className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                (isDockedLayout ? sidebarOpen : mobileDrawerOpen)
                  ? 'bg-white/20 text-white'
                  : 'bg-white/10 text-slate-200 hover:bg-white/20'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden lg:inline">Palette</span>
            </button>

            <button
              type="button"
              onClick={() => setScratchpadOpen((prev) => !prev)}
              aria-label="Toggle Rough Scratchpad"
              title="Rough Scratchpad"
              className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                scratchpadOpen
                  ? 'bg-[#4F46E5] text-white'
                  : 'bg-white/10 text-slate-200 hover:bg-white/20'
              }`}
            >
              <PenTool className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden lg:inline">Scratchpad</span>
            </button>

            {onReportBug && (
              <button
                type="button"
                onClick={() =>
                  onReportBug({
                    testId,
                    paperTitle: title,
                    qNo: currentItem.qNo,
                    questionId: currentItem.questionId,
                  })
                }
                aria-label="Report Question Issue"
                title="Report Question Issue"
                className="inline-flex min-h-[34px] items-center justify-center rounded-lg bg-white/10 px-2 py-1 text-slate-200 transition-colors hover:bg-white/20"
              >
                <Bug className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setHelpOpen((prev) => !prev)}
              aria-label="Keyboard Shortcuts"
              title="Keyboard Shortcuts (?)"
              className={`inline-flex min-h-[34px] items-center justify-center rounded-lg px-2 py-1 transition-colors ${
                helpOpen
                  ? 'bg-[#4F46E5] text-white'
                  : 'bg-white/10 text-slate-200 hover:bg-white/20'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Subject Bar */}
      {subjectSummary.length >= 2 ? (
        <nav
          aria-label="Solution subjects"
          className="border-b border-[#E2E8F0] bg-white px-3 py-1.5 sm:px-4"
        >
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {subjectSummary.map(({ subject, correctCount, total }) => {
              const isActive = currentItem.subject.toLowerCase() === subject.toLowerCase();
              return (
                <button
                  key={subject}
                  type="button"
                  onClick={() => handleSwitchSubject(subject)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#1E3A8A] text-white'
                      : 'bg-[#F1F5F9] text-[#334155] hover:bg-slate-200'
                  }`}
                >
                  <span>{subject}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      isActive ? 'text-blue-100' : 'text-[#64748B]'
                    }`}
                  >
                    {correctCount}/{total}
                  </span>
                </button>
              );
            })}
            <span className="ml-auto inline-flex shrink-0 items-center rounded-md bg-[#F1F5F9] px-2 py-1 font-mono text-[11px] font-semibold text-[#334155] tabular-nums sm:hidden">
              {totalScore}/{maxMarks} · {scorePercent}%
            </span>
          </div>
        </nav>
      ) : subjectSummary.length === 1 ? (
        <div className="border-b border-[#E2E8F0] bg-white px-3 py-1.5 sm:px-4">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-semibold text-[#1E3A8A]">
              {subjectSummary[0].subject}
              {currentItem.chapter ? (
                <span className="font-normal text-[#64748B]"> · {currentItem.chapter}</span>
              ) : null}
            </span>
            <span className="shrink-0 font-mono text-[11px] font-semibold text-[#475569] tabular-nums">
              {subjectSummary[0].correctCount}/{subjectSummary[0].total} Correct
            </span>
          </div>
        </div>
      ) : null}

      {/* Main Split Workspace */}
      <div className="flex flex-1 overflow-hidden">
        <main
          ref={mainScrollRef}
          className="flex min-w-0 flex-1 flex-col overflow-y-auto overscroll-y-none"
        >
          <div className="mx-auto w-full max-w-4xl flex-1 space-y-2.5 px-3 py-2.5 sm:space-y-3 sm:px-4 md:py-3">
            {/* Quick Analysis Banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 shadow-2xs">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold tabular-nums ${verdictConfig.cls}`}
                >
                  {VerdictIcon && <VerdictIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  <span>{verdictConfig.label}</span>
                  {hasTelemetry && typeof currentItem.marks === 'number' && (
                    <span className="font-mono">{formatMarksLabel(currentItem.marks)}</span>
                  )}
                </span>

                {hasTelemetry && typeof currentItem.activeTimeSeconds === 'number' && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#F1F5F9] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#475569] tabular-nums">
                    <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                    {formatDurationShort(currentItem.activeTimeSeconds)}
                  </span>
                )}

                {hasTelemetry && typeof currentItem.visitCount === 'number' && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#F1F5F9] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#475569] tabular-nums">
                    <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
                    {currentItem.visitCount} {currentItem.visitCount === 1 ? 'visit' : 'visits'}
                  </span>
                )}

                {hasTelemetry && answerTrail && (
                  <span
                    className="inline-flex items-center rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1E3A8A]"
                    title="Answer change trail"
                  >
                    {answerTrail}
                  </span>
                )}

                {hasTelemetry && currentItem.markedForReview && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#7C3AED] px-2 py-0.5 text-[10px] font-bold text-white">
                    <Flag className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                    Marked
                  </span>
                )}

                {currentReasonTag && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-[#EEF2FF] px-2 py-0.5 text-[11px] font-semibold text-[#4F46E5]">
                    <Tag className="h-3 w-3 shrink-0" aria-hidden="true" />
                    {currentReasonTag}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 ml-auto">
                {canShowFolderButton && (
                  <FolderIconButton
                    folderCount={currentFolderCount}
                    onClick={() => handleOpenFolder(currentItem)}
                    ariaLabel={`Add Q.${currentItem.qNo} to folder`}
                  />
                )}
                {onSaveMistakeMeta && (
                  <StarRatingPicker
                    value={currentStarRating}
                    onChange={(next) => handleSetStarRating(currentItem, next)}
                    size="sm"
                    showLabel={false}
                    ariaLabel={`Revision priority for Question ${currentItem.qNo}`}
                  />
                )}
              </div>
            </div>

            {/* Question Card */}
            <article className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-xs sm:p-4">
              {/* Metadata Header */}
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E2E8F0] pb-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                    Q.{currentItem.qNo}
                  </span>
                  {currentItem.section && (
                    <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#475569]">
                      {formatSectionLabel(currentItem.section, true)}
                    </span>
                  )}
                  <span className="rounded bg-[#EFF6FF] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#1E3A8A]">
                    {currentItem.type}
                  </span>
                  {(currentItem.chapter || currentItem.topic) && (
                    <span className="rounded bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                      {currentItem.chapter || 'General'}
                      {currentItem.topic ? ` · ${currentItem.topic}` : ''}
                    </span>
                  )}
                  {currentItem.sourceTag && (
                    <span className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
                      {currentItem.sourceTag}
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {/* Font Scale Stepper */}
                  <div
                    className="inline-flex items-center overflow-hidden rounded-lg border border-[#CBD5E1] bg-[#F8FAFC]"
                    role="group"
                    aria-label="Adjust question font size"
                  >
                    <button
                      type="button"
                      onClick={() => handleStepFontScale(-1)}
                      disabled={fontScale === 'sm'}
                      aria-label="Decrease font size"
                      className="px-2 py-1 text-[11px] font-bold text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-40"
                    >
                      A−
                    </button>
                    <span className="border-x border-[#CBD5E1] px-1.5 py-1 font-mono text-[10px] font-semibold text-[#475569] tabular-nums">
                      {scaleMeta.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleStepFontScale(1)}
                      disabled={fontScale === 'xl'}
                      aria-label="Increase font size"
                      className="px-2 py-1 text-[11px] font-bold text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-40"
                    >
                      A+
                    </button>
                  </div>

                  {typeof currentItem.schemePositive === 'number' && (
                    <span
                      className="rounded-md bg-[#F1F5F9] px-2 py-1 font-mono text-[11px] font-semibold text-[#334155] tabular-nums"
                      title="Marking scheme"
                    >
                      +{currentItem.schemePositive}
                      {typeof currentItem.schemeNegative === 'number' &&
                      currentItem.schemeNegative !== 0
                        ? `/${currentItem.schemeNegative}`
                        : '/0'}
                    </span>
                  )}
                </div>
              </div>

              {/* Optional Reference Passage */}
              {currentItem.passageHtml && (
                <div className="mt-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <p className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold text-[#1E3A8A]">
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    {currentItem.passageTitle || 'Reference Passage'}
                  </p>
                  <MathContent html={currentItem.passageHtml} className={scaleMeta.passageClass} />
                </div>
              )}

              {/* Question Stem */}
              <div className="mt-3 min-w-0">
                {currentItem.questionHtml && currentItem.questionHtml.trim() ? (
                  <MathContent html={currentItem.questionHtml} className={scaleMeta.stemClass} />
                ) : (
                  <p className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm italic text-[#64748B]">
                    Question text not included in this offline import. You can still review your
                    selected answer, correct key, notes, and solution below.
                  </p>
                )}
              </div>

              {/* Read-Only Answer Comparison */}
              {hasOptionCards ? (
                <div className="mt-3.5 space-y-2" aria-label="Answer options comparison">
                  {currentItem.options.map((opt) => {
                    const optId = opt.id || opt.key;
                    const optKey = optId.toUpperCase();
                    const isKey = correctSet.has(optKey);
                    const isChosen = chosenSet.has(optKey);

                    let containerCls = 'border-[#E2E8F0] bg-[#F8FAFC] opacity-85';
                    let badgeCls = 'border-[#CBD5E1] bg-white text-[#475569]';
                    let statusTag: React.ReactNode = null;

                    if (isKey && isChosen) {
                      containerCls = 'border-[#16A34A] bg-[#ECFDF5] opacity-100';
                      badgeCls = 'border-[#16A34A] bg-[#16A34A] text-white';
                      statusTag = (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#16A34A] px-2 py-0.5 text-[10px] font-bold text-white whitespace-nowrap">
                          <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          Your Answer
                        </span>
                      );
                    } else if (isKey) {
                      containerCls = 'border-[#16A34A] bg-[#ECFDF5] opacity-100';
                      badgeCls = 'border-[#16A34A] bg-[#16A34A] text-white';
                      statusTag = (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#16A34A] px-2 py-0.5 text-[10px] font-bold text-white whitespace-nowrap">
                          <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          Correct Answer
                        </span>
                      );
                    } else if (isChosen) {
                      containerCls = 'border-[#DC2626] bg-[#FEF2F2] opacity-100';
                      badgeCls = 'border-[#DC2626] bg-[#DC2626] text-white';
                      statusTag = (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#DC2626] px-2 py-0.5 text-[10px] font-bold text-white whitespace-nowrap">
                          <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                          Your Answer
                        </span>
                      );
                    }

                    return (
                      <div
                        key={optId}
                        className={`flex min-w-0 items-start gap-2.5 rounded-xl border p-2.5 sm:p-3 transition-colors ${containerCls}`}
                      >
                        <span
                          className={`mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-bold ${badgeCls}`}
                        >
                          {optId}
                        </span>
                        <div className="min-w-0 flex-1">
                          <MathContent html={opt.html} className={scaleMeta.optionClass} />
                        </div>
                        {statusTag && <div className="shrink-0 pt-0.5">{statusTag}</div>}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div
                    className={`rounded-xl border p-3 ${
                      currentItem.status === 'correct'
                        ? 'border-[#16A34A] bg-[#ECFDF5]'
                        : currentItem.status === 'wrong'
                          ? 'border-[#DC2626] bg-[#FEF2F2]'
                          : currentItem.status === 'partial'
                            ? 'border-[#D97706] bg-[#FFFBEB]'
                            : 'border-[#CBD5E1] bg-[#F8FAFC]'
                    }`}
                  >
                    <p className="text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                      Your Answer
                    </p>
                    <p
                      className={`mt-1 font-mono text-base font-bold tabular-nums break-all ${
                        currentItem.status === 'correct'
                          ? 'text-[#15803D]'
                          : currentItem.status === 'wrong'
                            ? 'text-[#DC2626]'
                            : currentItem.status === 'partial'
                              ? 'text-[#B45309]'
                              : 'text-[#475569]'
                      }`}
                    >
                      {currentItem.selectedAnswer.trim() || 'Not Attempted'}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#16A34A] bg-[#ECFDF5] p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-[#15803D]">
                      Correct Key
                    </p>
                    <p className="mt-1 font-mono text-base font-bold text-[#15803D] tabular-nums break-all">
                      {currentItem.correctAnswer.trim() || 'N/A'}
                    </p>
                    {currentItem.numericalRange && (
                      <p className="mt-0.5 font-mono text-[11px] text-[#15803D]/90">
                        Accepted range: {currentItem.numericalRange.min} to{' '}
                        {currentItem.numericalRange.max}
                      </p>
                    )}
                    {currentItem.acceptedNumericalValues &&
                      currentItem.acceptedNumericalValues.length > 1 && (
                        <p className="mt-0.5 font-mono text-[11px] text-[#15803D]/90">
                          Accepted values: {currentItem.acceptedNumericalValues.join(', ')}
                        </p>
                      )}
                  </div>
                </div>
              )}
            </article>

            {/* Step-by-Step Solution Box */}
            <section className="overflow-hidden rounded-xl border border-[#BFDBFE] bg-[#F8FBFF]">
              <button
                type="button"
                onClick={() => setShowSolution((prev) => !prev)}
                aria-expanded={showSolution}
                className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-[#EFF6FF]"
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-xs font-bold text-[#1E3A8A]">
                    Step-by-Step Solution
                  </span>
                  {currentItem.correctAnswer.trim() && (
                    <span className="rounded-md bg-[#ECFDF5] border border-[#A7F3D0] px-2 py-0.5 font-mono text-[11px] font-bold text-[#15803D] tabular-nums">
                      Key: {currentItem.correctAnswer.trim()}
                    </span>
                  )}
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#1E3A8A]">
                  {showSolution ? 'Hide' : 'Show'}
                  {showSolution ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </span>
              </button>

              {showSolution && (
                <div className="border-t border-[#BFDBFE] px-3.5 py-3">
                  {hasRichSolution(currentItem.solutionHtml) ? (
                    <MathContent
                      html={currentItem.solutionHtml!}
                      className={scaleMeta.stemClass}
                    />
                  ) : (
                    <p className="rounded-lg bg-white/80 border border-[#E2E8F0] px-3 py-2.5 text-sm text-[#475569]">
                      Detailed solution is not attached for this question. Correct key:{' '}
                      <span className="font-mono font-bold text-[#1E3A8A]">
                        {currentItem.correctAnswer.trim() || 'N/A'}
                      </span>
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Collapsible Private Study Notes */}
            {(canEditNotes || Boolean(currentNote.trim())) && (
              <section
                ref={notesSectionRef}
                className="overflow-hidden rounded-xl border border-amber-200/80 bg-[#FFFBEB]"
              >
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => setNotesOpen((prev) => !prev)}
                    aria-expanded={notesOpen}
                    className="flex flex-1 items-center gap-2 text-left"
                  >
                    <NotebookPen className="h-3.5 w-3.5 shrink-0 text-[#92400E]" aria-hidden="true" />
                    <span className="text-xs font-bold text-[#92400E]">
                      Private Study Notes
                      {currentNote.trim() ? ' (Saved)' : ''}
                    </span>
                    {notesOpen ? (
                      <ChevronUp className="h-3.5 w-3.5 text-[#92400E]" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-[#92400E]" aria-hidden="true" />
                    )}
                  </button>

                  {canEditNotes && !editingNote && (
                    <button
                      type="button"
                      onClick={() => {
                        setNotesOpen(true);
                        setNoteDraft(currentNote);
                        setEditingNote(true);
                      }}
                      className="shrink-0 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#92400E] hover:bg-amber-50 whitespace-nowrap"
                    >
                      {currentNote.trim() ? 'Edit Note' : 'Add Note'}
                    </button>
                  )}
                </div>

                {notesOpen && (
                  <div className="border-t border-amber-200/70 px-3.5 py-3">
                    {editingNote ? (
                      <MarkdownNoteEditor
                        value={noteDraft}
                        onChange={setNoteDraft}
                        onSave={handleSaveCurrentNote}
                        onCancel={() => {
                          setEditingNote(false);
                          setNoteDraft('');
                        }}
                        saving={noteSaving}
                        ariaLabel={`Study note for Question ${currentItem.qNo}`}
                      />
                    ) : currentNote.trim() ? (
                      <MarkdownNoteView note={currentNote} />
                    ) : (
                      <p className="text-xs text-[#92400E]/80">
                        Record key formulas, shortcuts, or mistake traps in Markdown or LaTeX.
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}
          </div>

          {/* Sticky Bottom Navigation Bar */}
          <div className="sticky bottom-0 z-20 border-t border-[#E2E8F0] bg-white pt-1.5 pb-[calc(0.45rem+env(safe-area-inset-bottom))] pl-[max(0.5rem,var(--safe-left))] pr-[max(0.5rem,var(--safe-right))] md:pt-1.5 md:pb-[calc(0.45rem+env(safe-area-inset-bottom))]">
            <div className="mx-auto flex max-w-4xl items-center justify-between gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={goPrev}
                disabled={!hasPrev}
                className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#334155] transition-colors hover:bg-[#F1F5F9] disabled:opacity-40 md:min-h-[36px] md:px-3 whitespace-nowrap"
              >
                <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Previous</span>
                <span className="sm:hidden">Prev</span>
              </button>

              <div className="flex items-center gap-1 sm:gap-1.5">
                {onSaveMistakeMeta && (
                  <button
                    type="button"
                    onClick={handleToggleQuickStar}
                    aria-pressed={currentStarRating > 0}
                    title={currentStarRating > 0 ? 'Remove star (B)' : 'Star question (B)'}
                    className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors md:min-h-[36px] whitespace-nowrap ${
                      currentStarRating > 0
                        ? 'border-amber-300 bg-[#FFFBEB] text-amber-800'
                        : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    <Star
                      className={`h-3.5 w-3.5 shrink-0 ${
                        currentStarRating > 0 ? 'fill-amber-400 text-amber-500' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span className="hidden sm:inline">
                      {currentStarRating > 0 ? `${currentStarRating}★` : 'Star'}
                    </span>
                  </button>
                )}

                {(canEditNotes || Boolean(currentNote.trim())) && (
                  <button
                    type="button"
                    onClick={handleOpenNotesFromBar}
                    aria-pressed={notesOpen}
                    className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors md:min-h-[36px] whitespace-nowrap ${
                      notesOpen
                        ? 'border-amber-300 bg-[#FFFBEB] text-[#92400E]'
                        : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    <NotebookPen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">Notes</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowSolution((prev) => !prev)}
                  aria-pressed={showSolution}
                  title="Toggle Solution (S)"
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors md:min-h-[36px] whitespace-nowrap ${
                    showSolution
                      ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]'
                      : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F1F5F9]'
                  }`}
                >
                  {showSolution ? (
                    <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="hidden sm:inline">
                    {showSolution ? 'Hide Solution' : 'Show Solution'}
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={goNext}
                disabled={!hasNext}
                className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg bg-[#4F46E5] px-3 text-xs font-bold text-white transition-colors hover:bg-[#4338CA] disabled:opacity-40 md:min-h-[36px] md:px-3.5 whitespace-nowrap"
              >
                <span>Next</span>
                <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </div>
        </main>

        {/* Rough Scratchpad */}
        <ScratchpadOverlay
          isOpen={scratchpadOpen}
          questionKey={currentItem.questionId}
          questionLabel={`Q.${currentItem.qNo}`}
          docked={scratchpadDocked}
          onDockedChange={setScratchpadDocked}
          onClose={() => setScratchpadOpen(false)}
        />

        {/* Docked Right Palette Sidebar (landscape tablets >=768px & desktops >=960px) */}
        {sidebarOpen && (!effectiveScratchpadDocked || isWideDesktop) && (
          <aside
            aria-label="Solution Question Palette"
            className="palette-docked-sidebar w-[272px] shrink-0 border-l border-[#E2E8F0] bg-white"
          >
            {renderPaletteBody('docked')}
          </aside>
        )}
      </div>

      {/* Mobile & Portrait Tablet Slide-Over Palette Drawer */}
      {mobileDrawerOpen && (
        <div
          className="palette-drawer-backdrop fixed inset-0 z-[80] justify-end bg-slate-900/50"
          role="dialog"
          aria-modal="true"
          aria-label="Solution Question Palette Drawer"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="flex h-[100dvh] w-[300px] max-w-[88vw] flex-col bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[var(--bg-obsidian)] px-4 py-3 text-white">
              <span className="text-sm font-bold">Question Palette</span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close Question Palette"
                className="rounded p-1 hover:bg-white/15"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{renderPaletteBody('drawer')}</div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Help Popover */}
      {helpOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard Shortcuts"
          onClick={() => setHelpOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5">
              <h2 className="text-sm font-bold text-[#0F172A]">Keyboard Shortcuts</h2>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                aria-label="Close shortcuts"
                className="rounded p-1 text-[#64748B] hover:bg-[#F1F5F9]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <ul className="mt-3 space-y-2 text-xs text-[#334155]">
              <li className="flex items-center justify-between">
                <span>Previous question</span>
                <span className="font-mono text-[11px] font-semibold">
                  <kbd className="rounded border border-[#CBD5E1] bg-[#F1F5F9] px-1.5 py-0.5">←</kbd>{' '}
                  <kbd className="rounded border border-[#CBD5E1] bg-[#F1F5F9] px-1.5 py-0.5">P</kbd>
                </span>
              </li>
              <li className="flex items-center justify-between">
                <span>Next question</span>
                <span className="font-mono text-[11px] font-semibold">
                  <kbd className="rounded border border-[#CBD5E1] bg-[#F1F5F9] px-1.5 py-0.5">→</kbd>{' '}
                  <kbd className="rounded border border-[#CBD5E1] bg-[#F1F5F9] px-1.5 py-0.5">N</kbd>
                </span>
              </li>
              <li className="flex items-center justify-between">
                <span>Show / Hide solution</span>
                <kbd className="rounded border border-[#CBD5E1] bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[11px] font-semibold">S</kbd>
              </li>
              <li className="flex items-center justify-between">
                <span>Cycle palette filter</span>
                <kbd className="rounded border border-[#CBD5E1] bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[11px] font-semibold">F</kbd>
              </li>
              {onSaveMistakeMeta && (
                <li className="flex items-center justify-between">
                  <span>Bookmark / star toggle</span>
                  <kbd className="rounded border border-[#CBD5E1] bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[11px] font-semibold">B</kbd>
                </li>
              )}
              <li className="flex items-center justify-between">
                <span>Toggle this help</span>
                <kbd className="rounded border border-[#CBD5E1] bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[11px] font-semibold">?</kbd>
              </li>
              <li className="flex items-center justify-between">
                <span>Close drawer / modal</span>
                <kbd className="rounded border border-[#CBD5E1] bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[11px] font-semibold">Esc</kbd>
              </li>
            </ul>
          </div>
        </div>
      )}

      {/* Optional Add to Folder Sheet */}
      {folderSheetItem && canUseInternalFolderSheet && onCreateCustomFolder && onSaveQuestionToFolders && (
        <AddToFolderSheet
          item={folderSheetItem}
          folders={customFolders}
          onCreateFolder={onCreateCustomFolder}
          onSaveMembership={onSaveQuestionToFolders}
          onClose={() => setFolderSheetItem(null)}
        />
      )}
    </div>
  );
};
