import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eye,
  FileDown,
  HelpCircle,
  Lightbulb,
  Loader2,
  Lock,
  NotebookPen,
  Pencil,
  Play,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Unlock,
  X,
} from 'lucide-react';
import type {
  CustomFolder,
  CustomFolderItem,
  ExamAttempt,
  FolderColorKey,
  MistakeMeta,
  MistakeReasonTag,
  MistakeSrsRating,
  OfflineTestAnalysis,
  SrsDailyLimit,
  SrsScope,
  StarRating,
  TestPaper,
} from '../types/exam';
import { MISTAKE_REASON_TAGS } from '../types/exam';
import {
  buildDailyRetryQueue,
  buildMistakeNotebook,
  buildReattemptPaper,
  classifyChapterUnit,
  computeMistakeSummary,
  computeNextSrsState,
  computeReasonBreakdown,
  computeReasonMarksCost,
  computeWeeklyMistakeReasonTrend,
  filterItemsBySrsScope,
  filterMistakeItems,
  formatSrsIntervalLabel,
  groupMistakesBySubjectChapter,
  isDrillableMistakeItem,
  isDueForSrs,
  matchesStarRatingFilter,
  normalizeMistakeChapterName,
  requeueItemOnAgain,
  shouldAutoMasterSrs,
  sortAndCapDueQueue,
  type MistakeNotebookItem,
  type StarRatingFilter,
} from '../utils/mistakeNotebook';
import { SRS_DAILY_LIMIT_OPTIONS } from '../utils/appPrefs';
import { formatDurationShort } from '../utils/scoring';
import { registerOverlayBackHandler } from '../utils/historyNav';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { markdownToSafeHtml } from '../utils/studyNotes';
import { buildFolderCountByMetaId, buildFolderItemFromQuestion } from '../utils/customFolders';
import { AddToFolderSheet } from './AddToFolderSheet';
import { FolderIconButton, LongPressQuestionCard } from './FolderCardWrapper';
import { MarkdownNoteView } from './MarkdownNoteEditor';
import { MathContent } from './MathContent';
import { StarRatingPicker } from './StarRatingPicker';

interface MistakeNotebookProps {
  attempts: ExamAttempt[];
  mistakeMeta: MistakeMeta[];
  offlineAnalyses?: OfflineTestAnalysis[];
  papers?: TestPaper[];
  precomputedItems?: MistakeNotebookItem[];
  srsEnabled?: boolean;
  onToggleSrs?: (enabled: boolean) => void;
  srsDailyLimit?: SrsDailyLimit;
  onChangeSrsDailyLimit?: (limit: SrsDailyLimit) => void;
  srsScope?: SrsScope;
  onChangeSrsScope?: (scope: SrsScope) => void;
  srsIntroDismissed?: boolean;
  onDismissSrsIntro?: (dismissed: boolean) => void;
  targetExamDate?: string;
  initialSubject?: string;
  initialChapter?: string;
  initialStatus?: 'all' | 'wrong' | 'unattempted' | 'partial' | 'bookmarked' | 'mastered';
  initialReasonFilter?: MistakeReasonTag | 'All';
  initialSearch?: string;
  studentName?: string;
  autoStartDailyRetryNonce?: number;
  onConsumeDailyRetryNonce?: () => void;
  dailyRetryGoal?: number;
  onSaveMeta: (meta: MistakeMeta) => Promise<void>;
  onLaunchReattempt: (paper: TestPaper) => void;
  customFolders?: CustomFolder[];
  onCreateCustomFolder?: (params: { name: string; color: FolderColorKey }) => Promise<CustomFolder>;
  onSaveQuestionToFolders?: (item: CustomFolderItem, selectedFolderIds: string[]) => Promise<void>;
}

type NotebookViewMode = 'mistakes' | 'marked' | 'notes' | 'pending';
type MiniTestSource = 'all' | 'starred' | 'wrong' | 'unattempted';
type MiniTestCount = 10 | 15 | 20 | 30;
type MiniTestTimer = 'untimed' | '2min';

interface SrsSessionState {
  title: string;
  items: MistakeNotebookItem[];
  index: number;
  selectedOption: string;
  hintRevealed: boolean;
  revealed: boolean;
  reviewedCount: number;
  requeuedMetaIds: string[];
}

function buildMetaPayload(
  item: MistakeNotebookItem,
  patch: Partial<
    Pick<
      MistakeMeta,
      | 'bookmarked'
      | 'starRating'
      | 'syllabusPending'
      | 'mastered'
      | 'note'
      | 'reasonTag'
      | 'remark'
      | 'srs'
    >
  >
): MistakeMeta {
  const nextRemark = patch.remark !== undefined ? patch.remark : item.remark;
  const nextNote =
    patch.note !== undefined
      ? patch.note
      : patch.remark !== undefined
        ? patch.remark
        : nextRemark || item.note;
  const nextReason = 'reasonTag' in patch ? patch.reasonTag : item.reasonTag;
  const nextSrs = 'srs' in patch ? patch.srs : item.srs;
  const nextSyllabusPending =
    'syllabusPending' in patch ? patch.syllabusPending : item.syllabusPending;
  const nextStarRating: StarRating =
    patch.starRating !== undefined
      ? patch.starRating
      : patch.bookmarked !== undefined
        ? patch.bookmarked
          ? (Math.max(1, item.starRating || 3) as StarRating)
          : 0
        : item.starRating;

  return {
    metaId: item.metaId,
    testId: item.testId,
    questionId: item.questionId,
    bookmarked: nextStarRating > 0,
    starRating: nextStarRating,
    ...(typeof nextSyllabusPending === 'boolean'
      ? { syllabusPending: nextSyllabusPending }
      : {}),
    mastered: patch.mastered ?? item.mastered,
    note: nextNote,
    ...(nextReason ? { reasonTag: nextReason } : {}),
    ...(nextRemark ? { remark: nextRemark } : {}),
    ...(nextSrs ? { srs: nextSrs } : {}),
    updatedAt: Date.now(),
  };
}

function formatDueLabel(item: MistakeNotebookItem, nowMs: number): string | null {
  if (item.mastered) return 'Mastered';
  if (!item.srs || !item.srs.enabled) return null;
  const diffDays = Math.ceil((item.srs.dueAt - nowMs) / 86_400_000);
  if (diffDays <= 0) return 'Due today';
  if (diffDays === 1) return 'Due tomorrow';
  return `Due in ${diffDays}d`;
}

function formatClampedSrsButtonInterval(
  state: { intervalDays: number; dueAt: number },
  previewNow: number
): string {
  const diffMs = state.dueAt - previewNow;
  if (diffMs <= 0) return 'Due';
  if (diffMs < 86_400_000) {
    const hours = Math.max(1, Math.round(diffMs / 3_600_000));
    return `${hours}h`;
  }
  const actualDays = Math.ceil(diffMs / 86_400_000);
  return formatSrsIntervalLabel(Math.min(state.intervalDays, actualDays));
}

export const MistakeNotebook: React.FC<MistakeNotebookProps> = ({
  attempts,
  mistakeMeta,
  offlineAnalyses = [],
  papers = [],
  precomputedItems,
  srsEnabled = false,
  onToggleSrs,
  srsDailyLimit = 20,
  onChangeSrsDailyLimit,
  srsScope = 'starred',
  onChangeSrsScope,
  srsIntroDismissed = false,
  onDismissSrsIntro,
  targetExamDate,
  initialSubject = 'All',
  initialChapter = 'All',
  initialStatus = 'all',
  initialReasonFilter = 'All',
  initialSearch = '',
  studentName,
  autoStartDailyRetryNonce = 0,
  onConsumeDailyRetryNonce,
  dailyRetryGoal = 10,
  onSaveMeta,
  onLaunchReattempt,
  customFolders = [],
  onCreateCustomFolder,
  onSaveQuestionToFolders,
}) => {
  const [folderSheetItem, setFolderSheetItem] = useState<CustomFolderItem | null>(null);
  const canUseFolders = Boolean(onCreateCustomFolder && onSaveQuestionToFolders);
  const folderCounts = useMemo(
    () => buildFolderCountByMetaId(customFolders),
    [customFolders]
  );
  const openFolderForItem = (item: MistakeNotebookItem) => {
    setFolderSheetItem(
      buildFolderItemFromQuestion({
        metaId: item.metaId,
        testId: item.testId,
        question: item.question,
        sourceTitle: item.paperTitle,
        sourceKind: item.source === 'offline' ? 'offline' : 'cbt',
      })
    );
  };
  const [viewMode, setViewMode] = useState<NotebookViewMode>(
    initialStatus === 'bookmarked' ? 'marked' : 'mistakes'
  );
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'wrong' | 'unattempted' | 'partial' | 'mastered'
  >(
    initialStatus === 'bookmarked' ? 'all' : initialStatus
  );
  const [subjectFilter, setSubjectFilter] = useState<string>(initialSubject);
  const [chapterFilter, setChapterFilter] = useState<string>(initialChapter);
  const [reasonFilter, setReasonFilter] = useState<MistakeReasonTag | 'All'>(initialReasonFilter);
  const [reasonsExpanded, setReasonsExpanded] = useState(false);
  const [starFilter, setStarFilter] = useState<StarRatingFilter>('all');
  const [dueOnly, setDueOnly] = useState(false);
  const [search, setSearch] = useState<string>(initialSearch);
  const deferredSearch = useDeferredValue(search);
  const [hideMastered, setHideMastered] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedChapters, setExpandedChapters] = useState<Set<string>>(new Set());
  const [expandedUnits, setExpandedUnits] = useState<Set<string>>(() => new Set());
  const [activeChapter, setActiveChapter] = useState<{ subject: string; chapter: string } | null>(
    null
  );
  const [activeChapterTab, setActiveChapterTab] = useState<
    'all' | 'wrong' | 'left' | 'starred' | 'notes'
  >('all');
  const [chapterVisibleCount, setChapterVisibleCount] = useState(25);
  useEffect(() => {
    setChapterVisibleCount(25);
  }, [activeChapter?.subject, activeChapter?.chapter, activeChapterTab]);
  useBodyScrollLock(Boolean(activeChapter));
  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});
  const [editingRemarkIds, setEditingRemarkIds] = useState<Record<string, boolean>>({});
  const [savingMetaId, setSavingMetaId] = useState<string | null>(null);
  const [savedToastId, setSavedToastId] = useState<string | null>(null);
  const [masteredUndoItem, setMasteredUndoItem] = useState<MistakeNotebookItem | null>(null);
  const masteredUndoTimerRef = useRef<number | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);

  // Smart Retry intro confirmation & scope choice modals
  const [srsIntroOpen, setSrsIntroOpen] = useState(false);
  const [srsScopeModalOpen, setSrsScopeModalOpen] = useState(false);
  const [srsScopeDraft, setSrsScopeDraft] = useState<SrsScope>(srsScope);
  const [srsIntroPendingEnable, setSrsIntroPendingEnable] = useState(false);
  const [srsDontShowAgain, setSrsDontShowAgain] = useState(false);
  const [srsMasteredToast, setSrsMasteredToast] = useState<string | null>(null);
  const [srsRequeuedToast, setSrsRequeuedToast] = useState<string | null>(null);
  useBodyScrollLock(srsIntroOpen || srsScopeModalOpen);

  // Interactive SRS Retry modal
  const [srsSession, setSrsSession] = useState<SrsSessionState | null>(null);
  const [srsRatingBusy, setSrsRatingBusy] = useState(false);
  const srsBodyRef = useRef<HTMLDivElement | null>(null);
  useBodyScrollLock(Boolean(srsSession));

  // Custom Mini-Test Generator Modal
  const [miniOpen, setMiniOpen] = useState(false);
  useBodyScrollLock(miniOpen);
  const [miniSource, setMiniSource] = useState<MiniTestSource>('all');
  const [miniSubject, setMiniSubject] = useState<string>('All');
  const [miniChapter, setMiniChapter] = useState<string>('All');
  const [miniCount, setMiniCount] = useState<MiniTestCount>(15);
  const [miniTimer, setMiniTimer] = useState<MiniTestTimer>('untimed');

  useEffect(() => {
    setSubjectFilter(initialSubject);
  }, [initialSubject]);

  useEffect(() => {
    setChapterFilter(initialChapter);
  }, [initialChapter]);

  useEffect(() => {
    if (initialStatus === 'bookmarked') {
      setViewMode('marked');
    } else {
      setViewMode('mistakes');
      setStatusFilter(initialStatus);
    }
  }, [initialStatus]);

  useEffect(() => {
    if (initialSearch) setSearch(initialSearch);
  }, [initialSearch]);

  useEffect(() => {
    if (!miniOpen) return;
    const unregister = registerOverlayBackHandler('mini-test-modal', () => setMiniOpen(false));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMiniOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKey);
    };
  }, [miniOpen]);

  useEffect(() => {
    if (!srsSession) return;
    const unregister = registerOverlayBackHandler('srs-retry-modal', () => setSrsSession(null));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSrsSession(null);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKey);
    };
  }, [srsSession]);

  useEffect(() => {
    if (!srsIntroOpen) return;
    const unregister = registerOverlayBackHandler('srs-intro-modal', () => setSrsIntroOpen(false));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSrsIntroOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKey);
    };
  }, [srsIntroOpen]);

  useEffect(() => {
    if (!srsScopeModalOpen) return;
    const unregister = registerOverlayBackHandler('srs-scope-modal', () =>
      setSrsScopeModalOpen(false)
    );
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSrsScopeModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKey);
    };
  }, [srsScopeModalOpen]);

  const [dayTick, setDayTick] = useState(0);

  useEffect(() => {
    const refreshIfNewDay = () => setDayTick((t) => t + 1);
    const now = new Date();
    const nextMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      0,
      0,
      5
    );
    const msUntilMidnight = Math.max(1000, nextMidnight.getTime() - now.getTime());
    const timer = window.setTimeout(refreshIfNewDay, msUntilMidnight);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshIfNewDay();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [dayTick]);

  const nowMs = useMemo(() => {
    void dayTick;
    void mistakeMeta;
    void attempts.length;
    void offlineAnalyses.length;
    return Date.now();
  }, [dayTick, mistakeMeta, attempts.length, offlineAnalyses.length]);

  const allItems = useMemo(
    () =>
      precomputedItems ?? buildMistakeNotebook(attempts, mistakeMeta, offlineAnalyses, papers),
    [precomputedItems, attempts, mistakeMeta, offlineAnalyses, papers]
  );

  const summary = useMemo(() => computeMistakeSummary(allItems, nowMs), [allItems, nowMs]);
  const reasonBreakdown = useMemo(() => computeReasonBreakdown(allItems), [allItems]);
  const reasonMarksCost = useMemo(() => computeReasonMarksCost(allItems), [allItems]);
  const reasonMarksCostMap = useMemo(() => {
    const map = new Map<MistakeReasonTag, { count: number; marksLost: number }>();
    for (const row of reasonMarksCost) map.set(row.tag, { count: row.count, marksLost: row.marksLost });
    return map;
  }, [reasonMarksCost]);

  const notesItems = useMemo(
    () =>
      allItems.filter(
        (i) => Boolean((i.remark && i.remark.trim()) || (i.note && i.note.trim()))
      ),
    [allItems]
  );

  const pendingItems = useMemo(
    () => allItems.filter((i) => !i.mastered && Boolean(i.syllabusPending)),
    [allItems]
  );

  const weeklyTrend = useMemo(() => computeWeeklyMistakeReasonTrend(allItems, 6), [allItems]);

  // Base items scoped by view mode ('marked' | 'notes' | 'pending' | 'mistakes')
  const modeScopedItems = useMemo(() => {
    if (viewMode === 'marked') {
      return allItems.filter((i) => i.bookmarked);
    }
    if (viewMode === 'notes') {
      return notesItems;
    }
    if (viewMode === 'pending') {
      return pendingItems;
    }
    return allItems.filter(
      (i) => i.timesMissed > 0 || i.latestStatus !== 'correct' || i.mastered
    );
  }, [allItems, notesItems, pendingItems, viewMode]);

  const srsPoolItems = useMemo(
    () => filterItemsBySrsScope(allItems, srsScope),
    [allItems, srsScope]
  );

  const allDueItems = useMemo(
    () => srsPoolItems.filter((i) => isDueForSrs(i, nowMs)),
    [srsPoolItems, nowMs]
  );

  useEffect(() => {
    setReasonFilter(initialReasonFilter);
  }, [initialReasonFilter]);

  const lastDailyRetryNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!autoStartDailyRetryNonce || autoStartDailyRetryNonce === lastDailyRetryNonceRef.current) {
      return;
    }
    lastDailyRetryNonceRef.current = autoStartDailyRetryNonce;
    const { queue } = buildDailyRetryQueue(allItems, Date.now(), dailyRetryGoal);
    onConsumeDailyRetryNonce?.();
    if (queue.length > 0) {
      setSrsMasteredToast(null);
      setSrsRequeuedToast(null);
      setSrsSession({
        title: `Daily Retry (${queue.length} Q${queue.length === 1 ? '' : 's'})`,
        items: queue,
        index: 0,
        selectedOption: '',
        hintRevealed: false,
        revealed: false,
        reviewedCount: 0,
        requeuedMetaIds: [],
      });
    }
  }, [autoStartDailyRetryNonce, allItems, dailyRetryGoal, onConsumeDailyRetryNonce]);

  const dueQueueItems = useMemo(
    () => sortAndCapDueQueue(srsPoolItems, srsDailyLimit, nowMs),
    [srsPoolItems, srsDailyLimit, nowMs]
  );

  const subjectOrder = useMemo(() => {
    const map = new Map<string, number>();
    const defaults = ['Physics', 'Chemistry', 'Mathematics'];
    defaults.forEach((s, idx) => map.set(s.toLowerCase(), idx));
    return map;
  }, []);

  const subjectTabs = useMemo(() => {
    const map = new Map<string, number>();
    const filteredForCounts = filterMistakeItems(modeScopedItems, {
      status:
        viewMode === 'marked'
          ? 'bookmarked'
          : viewMode === 'notes' || viewMode === 'pending'
            ? 'all'
            : statusFilter,
      starFilter: viewMode === 'marked' ? starFilter : undefined,
      chapter: chapterFilter,
      reasonTag: reasonFilter,
      dueOnly: srsEnabled && viewMode === 'mistakes' && dueOnly,
      srsScope: srsEnabled && viewMode === 'mistakes' && dueOnly ? srsScope : undefined,
      nowMs,
      search: deferredSearch,
      hideMastered: viewMode === 'mistakes' ? hideMastered : false,
    });
    for (const item of filteredForCounts) {
      const key = item.subject.trim() || 'General';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    const entries = Array.from(map.entries()).sort((a, b) => {
      const ra = subjectOrder.get(a[0].toLowerCase()) ?? 99;
      const rb = subjectOrder.get(b[0].toLowerCase()) ?? 99;
      if (ra !== rb) return ra - rb;
      return a[0].localeCompare(b[0]);
    });
    return { total: filteredForCounts.length, entries };
  }, [
    modeScopedItems,
    viewMode,
    statusFilter,
    starFilter,
    chapterFilter,
    reasonFilter,
    srsEnabled,
    dueOnly,
    srsScope,
    nowMs,
    deferredSearch,
    hideMastered,
    subjectOrder,
  ]);

  const allSubjects = useMemo(() => {
    const set = new Set<string>();
    for (const i of allItems) {
      if (i.subject) set.add(i.subject);
    }
    return Array.from(set).sort();
  }, [allItems]);

  const filteredItems = useMemo(() => {
    const res = filterMistakeItems(modeScopedItems, {
      status:
        viewMode === 'marked'
          ? 'bookmarked'
          : viewMode === 'notes' || viewMode === 'pending'
            ? 'all'
            : statusFilter,
      starFilter: viewMode === 'marked' ? starFilter : undefined,
      subject: subjectFilter,
      chapter: chapterFilter,
      reasonTag: reasonFilter,
      dueOnly: srsEnabled && viewMode === 'mistakes' && dueOnly,
      srsScope: srsEnabled && viewMode === 'mistakes' && dueOnly ? srsScope : undefined,
      nowMs,
      search: deferredSearch,
      hideMastered: viewMode === 'mistakes' ? hideMastered : false,
    });
    if (viewMode === 'marked') {
      return [...res].sort(
        (a, b) =>
          b.starRating - a.starRating || b.lastAttemptAt - a.lastAttemptAt || a.qNo - b.qNo
      );
    }
    return res;
  }, [
    modeScopedItems,
    viewMode,
    statusFilter,
    starFilter,
    subjectFilter,
    chapterFilter,
    reasonFilter,
    srsEnabled,
    dueOnly,
    srsScope,
    nowMs,
    deferredSearch,
    hideMastered,
  ]);

  const subjectGroups = useMemo(
    () => groupMistakesBySubjectChapter(filteredItems, nowMs, srsScope),
    [filteredItems, nowMs, srsScope]
  );

  // Chapters stay collapsed by default for crisp 60fps scrolling (UI-05).
  // Tapping any chapter header row toggles it cleanly via toggleChapter.

  const toggleChapter = (key: string) => {
    setExpandedChapters((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  useEffect(() => {
    if (!activeChapter) return;
    const unregister = registerOverlayBackHandler('mistake-chapter-window', () =>
      setActiveChapter(null)
    );
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !srsSession &&
        !miniOpen &&
        !folderSheetItem &&
        !srsIntroOpen &&
        !srsScopeModalOpen
      ) {
        setActiveChapter(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKey);
    };
  }, [activeChapter, srsSession, miniOpen, folderSheetItem, srsIntroOpen, srsScopeModalOpen]);

  const openChapterWindow = (
    subject: string,
    chapter: string,
    initialTab: 'all' | 'wrong' | 'left' | 'starred' | 'notes' = 'all'
  ) => {
    setActiveChapter({ subject, chapter });
    setActiveChapterTab(initialTab);
  };

  const activeChapterData = useMemo(() => {
    if (!activeChapter) return null;
    const normSubj = activeChapter.subject.trim().toLowerCase();
    const normChap = normalizeMistakeChapterName(activeChapter.chapter).toLowerCase();
    const items = allItems.filter(
      (item) =>
        (item.subject || 'General').trim().toLowerCase() === normSubj &&
        normalizeMistakeChapterName(item.chapter).toLowerCase() === normChap
    );
    const wrong = items.filter(
      (item) => item.latestStatus === 'wrong' || item.latestStatus === 'partial'
    );
    const left = items.filter((item) => item.latestStatus === 'unattempted');
    const starred = items
      .filter((item) => item.starRating > 0)
      .sort((a, b) => b.starRating - a.starRating || b.lastAttemptAt - a.lastAttemptAt || a.qNo - b.qNo);
    const notes = items.filter((item) => Boolean(item.remark && item.remark.trim().length > 0));
    return { items, wrong, left, starred, notes };
  }, [activeChapter, allItems]);

  // Mini-test pool calculation
  const miniAvailableChapters = useMemo(() => {
    const set = new Set<string>();
    for (const i of allItems) {
      if (miniSubject !== 'All' && i.subject !== miniSubject) continue;
      if (i.chapter?.trim()) set.add(i.chapter.trim());
    }
    return Array.from(set).sort();
  }, [allItems, miniSubject]);

  const miniPool = useMemo(() => {
    return allItems.filter((i) => {
      if (!isDrillableMistakeItem(i)) return false;
      if (miniSource === 'starred') {
        if (!i.bookmarked) return false;
      } else {
        if (i.mastered) return false;
        if (miniSource === 'wrong' && i.latestStatus !== 'wrong') return false;
        if (miniSource === 'unattempted' && i.latestStatus !== 'unattempted') return false;
      }
      if (miniSubject !== 'All' && i.subject !== miniSubject) return false;
      if (miniChapter !== 'All' && (i.chapter?.trim() || '') !== miniChapter) return false;
      return true;
    });
  }, [allItems, miniSource, miniSubject, miniChapter]);

  const clearRemarkDraft = (metaId: string) => {
    setRemarkDrafts((prev) => {
      if (!(metaId in prev)) return prev;
      const next = { ...prev };
      delete next[metaId];
      return next;
    });
  };

  const getDraftRemarkPatch = (item: MistakeNotebookItem) => {
    const draft = remarkDrafts[item.metaId];
    if (draft === undefined) return {};
    const cleaned = draft.trim();
    if (cleaned === item.remark.trim()) return {};
    return { remark: cleaned, note: cleaned };
  };

  const saveMetaWithFeedback = async (item: MistakeNotebookItem, next: MistakeMeta) => {
    setSavingMetaId(item.metaId);
    try {
      await onSaveMeta(next);
      setSavedToastId(item.metaId);
      window.setTimeout(() => {
        setSavedToastId((curr) => (curr === item.metaId ? null : curr));
      }, 1500);
    } finally {
      setSavingMetaId((curr) => (curr === item.metaId ? null : curr));
    }
  };

  const handleSetStarRating = (item: MistakeNotebookItem, nextRating: StarRating) => {
    const draftPatch = getDraftRemarkPatch(item);
    void saveMetaWithFeedback(
      item,
      buildMetaPayload(item, { starRating: nextRating, bookmarked: nextRating > 0, ...draftPatch })
    )
      .then(() => {
        if ('remark' in draftPatch) clearRemarkDraft(item.metaId);
      })
      .catch(() => {});
  };

  const handleToggleSyllabusPending = (item: MistakeNotebookItem) => {
    const draftPatch = getDraftRemarkPatch(item);
    const nextPending = !Boolean(item.syllabusPending);
    void saveMetaWithFeedback(
      item,
      buildMetaPayload(item, { syllabusPending: nextPending, ...draftPatch })
    )
      .then(() => {
        if ('remark' in draftPatch) clearRemarkDraft(item.metaId);
      })
      .catch(() => {});
  };

  const handleToggleMastered = (item: MistakeNotebookItem) => {
    const draftPatch = getDraftRemarkPatch(item);
    const nextMastered = !item.mastered;
    void saveMetaWithFeedback(
      item,
      buildMetaPayload(item, { mastered: nextMastered, ...draftPatch })
    )
      .then(() => {
        if ('remark' in draftPatch) clearRemarkDraft(item.metaId);
        if (nextMastered && hideMastered && viewMode === 'mistakes' && statusFilter !== 'mastered') {
          if (masteredUndoTimerRef.current !== null) {
            window.clearTimeout(masteredUndoTimerRef.current);
          }
          setMasteredUndoItem({ ...item, mastered: true });
          masteredUndoTimerRef.current = window.setTimeout(() => {
            setMasteredUndoItem(null);
            masteredUndoTimerRef.current = null;
          }, 4500);
        } else if (!nextMastered && masteredUndoItem?.metaId === item.metaId) {
          if (masteredUndoTimerRef.current !== null) {
            window.clearTimeout(masteredUndoTimerRef.current);
            masteredUndoTimerRef.current = null;
          }
          setMasteredUndoItem(null);
        }
      })
      .catch(() => {});
  };

  const handleSelectReasonTag = (item: MistakeNotebookItem, tag: MistakeReasonTag) => {
    const nextTag = item.reasonTag === tag ? undefined : tag;
    const draftPatch = getDraftRemarkPatch(item);
    void saveMetaWithFeedback(
      item,
      buildMetaPayload(item, { reasonTag: nextTag, ...draftPatch })
    )
      .then(() => {
        if ('remark' in draftPatch) clearRemarkDraft(item.metaId);
      })
      .catch(() => {});
  };

  const handleSaveRemark = async (item: MistakeNotebookItem) => {
    const draft = remarkDrafts[item.metaId];
    if (draft === undefined) {
      setEditingRemarkIds((prev) => ({ ...prev, [item.metaId]: false }));
      return;
    }
    const cleaned = draft.trim();
    if (cleaned === item.remark.trim()) {
      clearRemarkDraft(item.metaId);
      setEditingRemarkIds((prev) => ({ ...prev, [item.metaId]: false }));
      return;
    }
    try {
      await saveMetaWithFeedback(item, buildMetaPayload(item, { remark: cleaned, note: cleaned }));
      clearRemarkDraft(item.metaId);
      setEditingRemarkIds((prev) => ({ ...prev, [item.metaId]: false }));
    } catch {
      // Keep draft open; saveMetaWithFeedback already surfaces the error toast.
    }
  };

  const handleSrsToggleClick = () => {
    if (!onToggleSrs) return;
    if (srsEnabled) {
      onToggleSrs(false);
      return;
    }
    setSrsScopeDraft(srsScope);
    if (srsIntroDismissed) {
      setSrsScopeModalOpen(true);
      return;
    }
    setSrsIntroPendingEnable(true);
    setSrsDontShowAgain(false);
    setSrsIntroOpen(true);
  };

  const handleOpenSrsInfo = () => {
    setSrsScopeDraft(srsScope);
    setSrsIntroPendingEnable(!srsEnabled);
    setSrsDontShowAgain(srsIntroDismissed);
    setSrsIntroOpen(true);
  };

  const handleConfirmEnableSrs = () => {
    if (srsDontShowAgain) {
      onDismissSrsIntro?.(true);
    }
    onChangeSrsScope?.(srsScopeDraft);
    if (onToggleSrs && !srsEnabled) {
      onToggleSrs(true);
    }
    setSrsIntroOpen(false);
    setSrsScopeModalOpen(false);
    setSrsIntroPendingEnable(false);
  };

  const handleRateSrs = async (rating: MistakeSrsRating) => {
    if (!srsSession || srsRatingBusy) return;
    const current = srsSession.items[srsSession.index];
    if (!current) return;

    setSrsRatingBusy(true);
    try {
      const nextSrs = computeNextSrsState(
        current.srs,
        rating,
        Date.now(),
        targetExamDate,
        current.starRating
      );
      const autoMastered = shouldAutoMasterSrs(rating, nextSrs);
      await onSaveMeta(
        buildMetaPayload(current, {
          srs: nextSrs,
          ...(autoMastered ? { mastered: true } : {}),
        })
      );

      if (autoMastered) {
        setSrsMasteredToast(`Q.${current.qNo} marked mastered after 3 solid reviews.`);
        window.setTimeout(() => setSrsMasteredToast(null), 2600);
      }

      let nextItems = srsSession.items;
      let nextRequeuedIds = srsSession.requeuedMetaIds;
      if (rating === 'again') {
        const itemsWithUpdatedCurrent = srsSession.items.map((it, i) =>
          i === srsSession.index ? { ...it, srs: nextSrs } : it
        );
        const res = requeueItemOnAgain(
          itemsWithUpdatedCurrent,
          srsSession.index,
          srsSession.requeuedMetaIds
        );
        nextItems = res.items;
        nextRequeuedIds = res.requeuedMetaIds;
        if (res.requeued) {
          setSrsRequeuedToast('Re-queued at the end of this session for one more try.');
          window.setTimeout(() => setSrsRequeuedToast(null), 2400);
        }
      }

      const nextIndex = srsSession.index + 1;
      setSrsSession({
        ...srsSession,
        items: nextItems,
        index: nextIndex,
        hintRevealed: false,
        revealed: false,
        selectedOption: '',
        reviewedCount: srsSession.reviewedCount + 1,
        requeuedMetaIds: nextRequeuedIds,
      });
      if (srsBodyRef.current) {
        srsBodyRef.current.scrollTop = 0;
      }
    } finally {
      setSrsRatingBusy(false);
    }
  };

  const startSrsFlow = (items: MistakeNotebookItem[], title: string) => {
    if (items.length === 0) return;
    setSrsMasteredToast(null);
    setSrsRequeuedToast(null);
    setSrsSession({
      title,
      items,
      index: 0,
      selectedOption: '',
      hintRevealed: false,
      revealed: false,
      reviewedCount: 0,
      requeuedMetaIds: [],
    });
  };

  const startDrill = (
    items: MistakeNotebookItem[],
    title: string,
    overrideTimer?: 'untimed' | '2min'
  ) => {
    if (items.length === 0) return;
    const timed = overrideTimer === '2min';
    const durationMinutes = timed ? Math.max(5, items.length * 2) : null;
    const drillPaper = buildReattemptPaper({
      items,
      title,
      durationMinutes,
      tags: ['Re-attempt'],
    });
    onLaunchReattempt(drillPaper);
  };

  const handleStartMiniTest = () => {
    if (miniPool.length === 0) return;
    const selected = miniPool.slice(0, miniCount);
    const labelSource =
      miniSource === 'starred'
        ? 'Starred'
        : miniSource === 'wrong'
          ? 'Wrong'
          : miniSource === 'unattempted'
            ? 'Left'
            : 'Mistakes';
    const scope =
      miniChapter !== 'All' ? miniChapter : miniSubject !== 'All' ? miniSubject : 'All Subjects';
    setMiniOpen(false);
    startDrill(selected, `Mini-Test: ${labelSource} · ${scope} (${selected.length} Qs)`, miniTimer);
  };

  const handleExportFilteredPdf = async () => {
    if (exportingPdf || filteredItems.length === 0) return;
    setExportingPdf(true);
    setPdfNotice(null);
    try {
      const scopeParts: string[] = [];
      scopeParts.push(viewMode === 'marked' ? 'Starred Questions' : 'Errors & Left');
      if (subjectFilter !== 'All') scopeParts.push(subjectFilter);
      if (chapterFilter !== 'All') scopeParts.push(chapterFilter);
      if (viewMode === 'mistakes' && statusFilter !== 'all') {
        scopeParts.push(statusFilter === 'unattempted' ? 'Left' : statusFilter);
      }
      if (reasonFilter !== 'All') scopeParts.push(reasonFilter);
      if (srsEnabled && viewMode === 'mistakes' && dueOnly) scopeParts.push('Due Today');
      if (search.trim()) scopeParts.push(`"${search.trim()}"`);

      const title =
        viewMode === 'marked'
          ? subjectFilter !== 'All'
            ? `Starred Questions - ${subjectFilter}`
            : 'Starred Questions'
          : subjectFilter !== 'All'
            ? chapterFilter !== 'All'
              ? `${subjectFilter} - ${chapterFilter}`
              : `${subjectFilter} Mistakes`
            : 'Mistake Notebook';

      const { exportMistakesPdfReport } = await import('../utils/pdfReport');
      const outcome = await exportMistakesPdfReport({
        items: filteredItems,
        title,
        filterSummary: scopeParts.join(' · '),
        studentName,
      });
      setPdfNotice(outcome === 'shared' ? 'PDF ready' : 'PDF downloaded');
      window.setTimeout(() => setPdfNotice(null), 2500);
    } catch {
      setPdfNotice('Export failed');
      window.setTimeout(() => setPdfNotice(null), 2500);
    } finally {
      setExportingPdf(false);
    }
  };

  if (allItems.length === 0) {
    return (
      <section className="app-card rounded-3xl p-8 text-center">
        <NotebookPen className="mx-auto h-7 w-7 text-[#64748B]" aria-hidden="true" />
        <h2 className="mt-3 font-display text-base font-bold text-[#0F172A]">
          Your Mistake Notebook is empty
        </h2>
        <p className="mt-1 text-xs text-[#64748B]">
          Every wrong answer, left question, and bookmarked question from mock tests or imported
          analyses collects here automatically by Subject and Chapter.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4 ui-fade-in">
      {/* Header Card with Mode Tabs (Mistakes vs Marked) + Optional Spaced Repetition Toggle */}
      {/* Top Title Row (UI-05) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
          Mistake Notebook
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingPdf || filteredItems.length === 0}
            onClick={() => void handleExportFilteredPdf()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            {exportingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <FileDown className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
            )}
            <span>{pdfNotice || (exportingPdf ? 'Exporting...' : 'PDF')}</span>
          </button>

          {onToggleSrs && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                role="switch"
                aria-checked={srsEnabled}
                onClick={handleSrsToggleClick}
                className={`inline-flex min-h-[38px] items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap ${
                  srsEnabled
                    ? 'border-[var(--accent-indigo-bd)] bg-[var(--accent-indigo-bg)] text-[var(--accent-indigo)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                <span>Smart Retry</span>
                <span
                  className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                    srsEnabled ? 'bg-[var(--accent-indigo)] justify-end' : 'bg-[var(--border-strong)] justify-start'
                  }`}
                >
                  <span className="h-4 w-4 rounded-full bg-white" />
                </span>
              </button>
              <button
                type="button"
                onClick={handleOpenSrsInfo}
                aria-label="Learn how Smart Retry works"
                title="About Smart Retry"
                className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--accent-indigo)]"
              >
                <HelpCircle className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Obsidian Summary Hero Card (UI-05) */}
      <section className="card-hero-dark rounded-[20px] px-4 py-4 sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="grid grid-cols-3 gap-5 sm:gap-8">
            <div>
              <p className="font-display text-2xl font-bold text-white tabular-nums sm:text-3xl">
                {summary.wrongCount}
              </p>
              <p className="mt-0.5 text-[11px] font-semibold text-[#A0A6B3]">Wrong</p>
            </div>
            <div>
              <p className="font-display text-2xl font-bold text-white tabular-nums sm:text-3xl">
                {summary.skippedCount}
              </p>
              <p className="mt-0.5 text-[11px] font-semibold text-[#A0A6B3]">Left</p>
            </div>
            <div>
              <p className="font-display text-2xl font-bold text-white tabular-nums sm:text-3xl">
                {summary.bookmarkedCount}
              </p>
              <p className="mt-0.5 text-[11px] font-semibold text-[#A0A6B3]">Starred</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setMiniSubject(subjectFilter);
              setMiniChapter(chapterFilter);
              setMiniOpen(true);
            }}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent-indigo)] px-5 py-2 text-xs font-bold text-white hover:bg-[var(--accent-indigo-hv)] whitespace-nowrap sm:text-sm"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            Mini-Test →
          </button>
        </div>
      </section>

      {/* Main Filter & Section Card */}
      <section className="app-card rounded-2xl p-4 space-y-3.5 sm:p-5">
        {/* Dedicated View Switch: Errors | Starred | Notes */}
        <div
          className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-1"
          role="tablist"
          aria-label="Mistake Notebook sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'mistakes'}
            onClick={() => setViewMode('mistakes')}
            className={`min-h-[38px] rounded-lg px-2 py-1.5 text-[11px] font-bold sm:px-3 sm:text-sm whitespace-nowrap ${
              viewMode === 'mistakes'
                ? 'bg-[var(--accent-indigo)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Errors ({summary.totalActive})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'marked'}
            onClick={() => setViewMode('marked')}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold sm:px-3 sm:text-sm whitespace-nowrap ${
              viewMode === 'marked'
                ? 'bg-[var(--accent-indigo)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Starred ({summary.bookmarkedCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'notes'}
            onClick={() => setViewMode('notes')}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold sm:px-3 sm:text-sm whitespace-nowrap ${
              viewMode === 'notes'
                ? 'bg-[var(--accent-indigo)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="truncate">Notes ({notesItems.length})</span>
          </button>
        </div>

        {/* Dedicated Syllabus Pending Bucket Pill */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            aria-pressed={viewMode === 'pending'}
            onClick={() => setViewMode(viewMode === 'pending' ? 'mistakes' : 'pending')}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
              viewMode === 'pending'
                ? 'border-[#D97706] bg-[#FEF3C7] text-[#92400E]'
                : 'border-[#DCE5F2] bg-[#F8FAFC] text-[#475569] hover:border-amber-300 hover:bg-amber-50/60'
            }`}
          >
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Syllabus Pending ({summary.syllabusPendingCount})</span>
          </button>
          {viewMode === 'pending' && (
            <span className="text-[11px] font-medium text-[#64748B]">
              Excluded from Smart Retry until unlocked
            </span>
          )}
        </div>

        {/* Compact Weekly Mistake Trend (shown when mistakes span 2+ weeks) */}
        {viewMode === 'mistakes' && weeklyTrend.length >= 2 && (
          <div className="space-y-2 rounded-2xl border border-[#EEF2F8] bg-[#F8FAFC] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                Weekly Mistake Trend
              </p>
              <div className="flex flex-wrap items-center gap-2.5 text-[10px] font-semibold text-[#64748B]">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#F59E0B]" /> Silly
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#E11D48]" /> Concept
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#2563EB]" /> Time
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#94A3B8]" /> Other
                </span>
              </div>
            </div>
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${weeklyTrend.length}, minmax(0, 1fr))` }}>
              {weeklyTrend.map((wk) => {
                const maxTotal = Math.max(1, ...weeklyTrend.map((b) => b.total));
                const barH = Math.max(10, Math.round((wk.total / maxTotal) * 52));
                const sPct = (wk.silly / Math.max(1, wk.total)) * 100;
                const cPct = (wk.concept / Math.max(1, wk.total)) * 100;
                const tPct = (wk.time / Math.max(1, wk.total)) * 100;
                const oPct = Math.max(0, 100 - sPct - cPct - tPct);
                return (
                  <div
                    key={wk.weekKey}
                    className="flex flex-col items-center gap-1"
                    title={`${wk.label}: ${wk.total} total (${wk.silly} silly, ${wk.concept} concept, ${wk.time} time)`}
                  >
                    <span className="font-mono text-[10px] font-bold text-[#334155] tabular-nums">
                      {wk.total}
                    </span>
                    <div className="flex h-[52px] w-full max-w-[34px] items-end justify-center">
                      <div
                        className="flex w-full flex-col overflow-hidden rounded-t-md"
                        style={{ height: `${barH}px` }}
                      >
                        {oPct > 0 && <div className="bg-[#94A3B8]" style={{ height: `${oPct}%` }} />}
                        {tPct > 0 && <div className="bg-[#2563EB]" style={{ height: `${tPct}%` }} />}
                        {cPct > 0 && <div className="bg-[#E11D48]" style={{ height: `${cPct}%` }} />}
                        {sPct > 0 && <div className="bg-[#F59E0B]" style={{ height: `${sPct}%` }} />}
                      </div>
                    </div>
                    <span className="truncate text-[10px] font-medium text-[#64748B]">
                      {wk.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Smart Retry (Spaced Repetition) Due Today Banner */}
        {srsEnabled && viewMode === 'mistakes' && (
          <div className="space-y-3 rounded-2xl border border-[#BFDBFE] bg-[#F8FBFF] p-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="space-y-0.5">
                <p className="font-display text-sm font-bold text-[#1E3A8A]">
                  Smart Retry · Due Today: {dueQueueItems.length}
                  {allDueItems.length > dueQueueItems.length
                    ? ` of ${allDueItems.length}`
                    : ''}{' '}
                  question{dueQueueItems.length === 1 ? '' : 's'}
                </p>
                <p className="text-xs text-[#475569]">
                  Spaced Repetition prioritizes overdue, Concept Gap, and Wrong items first.
                  {targetExamDate ? ` Capped 3 days before ${targetExamDate}.` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-pressed={dueOnly}
                  onClick={() => setDueOnly((v) => !v)}
                  className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    dueOnly
                      ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                      : 'border-[#DCE5F2] bg-white text-[#334155] hover:bg-[#F8FAFC]'
                  }`}
                >
                  {dueOnly ? 'Showing Due Only' : 'Filter Due Only'}
                </button>
                <button
                  type="button"
                  disabled={dueQueueItems.length === 0}
                  onClick={() => startSrsFlow(dueQueueItems, 'Smart Retry · Due Questions')}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-50 whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Retry Due ({dueQueueItems.length})
                </button>
              </div>
            </div>

            {srsScope === 'starred' && allDueItems.length === 0 && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
                No starred questions due right now. Star questions you want in Smart Retry, or
                switch to All Mistakes.
              </p>
            )}

            {(onChangeSrsScope || onChangeSrsDailyLimit) && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DBEAFE] pt-2.5">
                {onChangeSrsScope && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-[#475569]">Review scope:</span>
                    <div
                      className="inline-flex items-center gap-1 rounded-xl border border-[#DCE5F2] bg-white p-0.5"
                      role="group"
                      aria-label="Smart Retry question scope"
                    >
                      <button
                        type="button"
                        aria-pressed={srsScope === 'starred'}
                        onClick={() => onChangeSrsScope('starred')}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap ${
                          srsScope === 'starred'
                            ? 'bg-[#2563EB] text-white'
                            : 'text-[#475569] hover:bg-[#EFF6FF] hover:text-[#1E3A8A]'
                        }`}
                      >
                        Starred Only
                      </button>
                      <button
                        type="button"
                        aria-pressed={srsScope === 'all'}
                        onClick={() => onChangeSrsScope('all')}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap ${
                          srsScope === 'all'
                            ? 'bg-[#2563EB] text-white'
                            : 'text-[#475569] hover:bg-[#EFF6FF] hover:text-[#1E3A8A]'
                        }`}
                      >
                        All Mistakes
                      </button>
                    </div>
                  </div>
                )}

                {onChangeSrsDailyLimit && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-[#475569]">
                      Daily Smart Retry limit:
                    </span>
                    <div
                      className="inline-flex items-center gap-1 rounded-xl bg-white p-0.5 border border-[#DCE5F2]"
                      role="group"
                      aria-label="Daily Smart Retry review limit"
                    >
                      {SRS_DAILY_LIMIT_OPTIONS.map((limitOpt) => {
                        const active = srsDailyLimit === limitOpt;
                        return (
                          <button
                            key={String(limitOpt)}
                            type="button"
                            aria-pressed={active}
                            onClick={() => onChangeSrsDailyLimit(limitOpt)}
                            className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition-colors ${
                              active
                                ? 'bg-[#2563EB] text-white'
                                : 'text-[#475569] hover:bg-[#EFF6FF] hover:text-[#1E3A8A]'
                            }`}
                          >
                            {limitOpt === 'all' ? 'All' : limitOpt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Collapsible Mistake Reason Breakdown Strip (with Marks Cost) */}
        {(reasonBreakdown.length > 0 || reasonFilter !== 'All') && (() => {
          const sortedReasons = [...reasonBreakdown].sort(
            (a, b) =>
              (reasonMarksCostMap.get(b.tag)?.marksLost ?? 0) -
                (reasonMarksCostMap.get(a.tag)?.marksLost ?? 0) ||
              b.count - a.count
          );
          const topReason = sortedReasons[0];
          const topLost = topReason ? (reasonMarksCostMap.get(topReason.tag)?.marksLost ?? 0) : 0;
          return (
            <div className="border-t border-[#EEF2F8] pt-2.5">
              <button
                type="button"
                aria-expanded={reasonsExpanded}
                onClick={() => setReasonsExpanded((v) => !v)}
                className="flex w-full items-center justify-between gap-2 rounded-xl px-1 py-1.5 text-left transition-colors hover:bg-[#F8FAFC]"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-[#64748B] whitespace-nowrap">
                    Top Mistake Reasons · Marks Cost
                  </span>
                  {!reasonsExpanded && reasonFilter !== 'All' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#2563EB] px-2.5 py-0.5 text-[10px] font-bold text-white whitespace-nowrap">
                      {reasonFilter}
                    </span>
                  )}
                  {!reasonsExpanded && reasonFilter === 'All' && topReason && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#DCE5F2] bg-[#F8FAFC] px-2.5 py-0.5 text-[10px] font-semibold text-[#334155] whitespace-nowrap">
                      Top: {topReason.tag}
                      {topLost > 0 && (
                        <span className="font-mono font-bold text-[#DC2626] tabular-nums">
                          (−{topLost}m)
                        </span>
                      )}
                    </span>
                  )}
                </div>
                {reasonsExpanded ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true" />
                )}
              </button>

              {reasonsExpanded && (
                <div className="ui-fade-in overflow-hidden">
                  <div className="space-y-2 pt-2">
                      {reasonFilter !== 'All' && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => setReasonFilter('All')}
                            className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                          >
                            Clear reason filter
                          </button>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {sortedReasons.map(({ tag, count }) => {
                          const active = reasonFilter === tag;
                          const lost = reasonMarksCostMap.get(tag)?.marksLost ?? 0;
                          return (
                            <button
                              key={tag}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setReasonFilter(active ? 'All' : tag)}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                                active
                                  ? 'border-[#2563EB] bg-[#2563EB] text-white'
                                  : 'border-[#DCE5F2] bg-[#F8FAFC] text-[#334155] hover:border-[#93C5FD] hover:bg-[#EFF6FF]'
                              }`}
                            >
                              <span>{tag}</span>
                              <span className="font-mono tabular-nums opacity-80">({count})</span>
                              {lost > 0 && (
                                <span
                                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                                    active
                                      ? 'bg-white/20 text-white'
                                      : 'bg-[#FEF2F2] text-[#DC2626]'
                                  }`}
                                >
                                  −{lost}m
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
            </div>
          );
        })()}

        {/* 3-Column Equal-Width Subject Bar (Phy / Chem / Math) */}
        {(() => {
          const coreSubjects = [
            { label: 'Phy', value: 'Physics', match: (s: string) => s.toLowerCase().startsWith('phys') },
            { label: 'Chem', value: 'Chemistry', match: (s: string) => s.toLowerCase().startsWith('chem') },
            { label: 'Math', value: 'Mathematics', match: (s: string) => s.toLowerCase().startsWith('math') },
          ].map((def) => {
            const matched = subjectTabs.entries.filter(([name]) => def.match(name));
            return {
              shortLabel: def.label,
              value: matched.length > 0 ? matched[0][0] : def.value,
              count: matched.reduce((sum, [, cnt]) => sum + cnt, 0),
            };
          });
          const extraSubjects = subjectTabs.entries.filter(
            ([name]) => !/^(phys|chem|math)/i.test(name)
          );
          return (
            <div className="space-y-2">
              <div
                className="grid grid-cols-3 gap-2"
                role="tablist"
                aria-label="Filter mistakes by subject"
              >
                {coreSubjects.map(({ shortLabel, value, count }) => {
                  const active = subjectFilter.toLowerCase() === value.toLowerCase();
                  return (
                    <button
                      key={shortLabel}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setSubjectFilter(active ? 'All' : value);
                        setChapterFilter('All');
                        setExpandedChapters(new Set());
                      }}
                      className={`inline-flex min-h-[38px] w-full items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                        active
                          ? 'border-[#0F172A] bg-[#0F172A] text-white'
                          : 'border-[#DCE5F2] bg-[#EEF2F8] text-[#334155] hover:bg-[#E2E8F0]'
                      }`}
                    >
                      <span>{shortLabel}</span>
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          active ? 'text-white/85' : 'text-[#64748B]'
                        }`}
                      >
                        ({count})
                      </span>
                    </button>
                  );
                })}
              </div>
              {(subjectFilter !== 'All' || extraSubjects.length > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {extraSubjects.map(([subj, count]) => {
                      const active = subjectFilter === subj;
                      return (
                        <button
                          key={subj}
                          type="button"
                          onClick={() => {
                            setSubjectFilter(active ? 'All' : subj);
                            setChapterFilter('All');
                          }}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            active
                              ? 'bg-[#0F172A] text-white'
                              : 'bg-[#EEF2F8] text-[#334155] hover:bg-[#E2E8F0]'
                          }`}
                        >
                          {subj} ({count})
                        </button>
                      );
                    })}
                  </div>
                  {subjectFilter !== 'All' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSubjectFilter('All');
                        setChapterFilter('All');
                      }}
                      className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                    >
                      All Subjects ({subjectTabs.total})
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {chapterFilter !== 'All' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setChapterFilter('All')}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-1 text-xs font-semibold text-[#1E3A8A] transition-colors hover:bg-[#DBEAFE]"
            >
              <span>Chapter: {chapterFilter}</span>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {masteredUndoItem && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2 text-xs text-[#065F46]"
          >
            <span className="font-semibold">
              Marked Q.{masteredUndoItem.qNo} as mastered.
            </span>
            <button
              type="button"
              onClick={() => handleToggleMastered(masteredUndoItem)}
              className="rounded-lg bg-white px-2.5 py-1 font-bold text-[#059669] border border-[#A7F3D0] hover:bg-[#F8FAFC]"
            >
              Undo
            </button>
          </div>
        )}

        {/* Status Pills & Search */}
        <div className="flex flex-col gap-3 border-t border-[#EEF2F8] pt-3 md:flex-row md:items-center md:justify-between">
          {viewMode === 'mistakes' ? (
            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[#EEF2F8] p-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'wrong', label: 'Wrong' },
                  { id: 'unattempted', label: 'Left' },
                  ...(summary.partialCount > 0 || statusFilter === 'partial'
                    ? [{ id: 'partial' as const, label: 'Partial' }]
                    : []),
                  { id: 'mastered', label: 'Mastered' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === opt.id
                      ? 'bg-white text-[#2563EB] shadow-2xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : viewMode === 'notes' ? (
            <p className="text-xs font-medium text-[#64748B]">
              All your saved formulas, shortcuts &amp; revision notes in one quick-read sheet.
            </p>
          ) : viewMode === 'pending' ? (
            <p className="text-xs font-medium text-[#64748B]">
              Parked until you finish each chapter. Tap Unlock to send a question to Smart Retry.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter starred questions by rating">
              {(
                [
                  { id: 'all', label: 'All Starred (1–5★)' },
                  { id: '5', label: '5★' },
                  { id: '4plus', label: '4★+' },
                  { id: '3plus', label: '3★+' },
                ] as const
              ).map((opt) => {
                const active = starFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStarFilter(opt.id)}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'border-amber-400 bg-amber-100 text-amber-900'
                        : 'border-[#DCE5F2] bg-white text-[#475569] hover:border-amber-300 hover:bg-amber-50/50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 md:w-56 md:flex-initial">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search chapter..."
                aria-label="Search mistakes"
                className="min-h-[40px] w-full rounded-xl border border-[#DCE5F2] bg-white py-1.5 pl-8 pr-2.5 text-base sm:text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            {viewMode === 'mistakes' && statusFilter !== 'mastered' && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#475569] whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={hideMastered}
                  onChange={(e) => setHideMastered(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#2563EB]"
                />
                Hide mastered
              </label>
            )}
          </div>
        </div>
      </section>

      {/* Syllabus Pending Bucket List */}
      {viewMode === 'pending' ? (
        filteredItems.length === 0 ? (
          <section className="app-card rounded-3xl p-8 text-center">
            <p className="text-sm font-semibold text-[#0F172A]">No syllabus-pending questions</p>
            <p className="mt-1 text-xs text-[#64748B]">
              Mark any question from an uncovered chapter as Pending (or start its note with{' '}
              <span className="font-mono text-[11px]">[To Be Reviewed After Finishing Syllabus]</span>
              ) to park it outside Smart Retry until you are ready.
            </p>
          </section>
        ) : (
          <section className="grid grid-cols-1 min-w-0 gap-3 md:grid-cols-2">
            {filteredItems.map((item) => {
              const savedFolderCount = folderCounts.get(item.metaId) ?? 0;
              const openFolderSheet = canUseFolders
                ? () => openFolderForItem(item)
                : undefined;
              return (
              <LongPressQuestionCard
                key={item.metaId}
                onLongPress={openFolderSheet}
                active={folderSheetItem?.metaId === item.metaId}
                className="app-card flex flex-col gap-2.5 rounded-2xl border border-amber-200 bg-white p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[10px] font-bold text-[#1E3A8A]">
                        {item.subject}
                      </span>
                      {item.chapter && (
                        <span className="truncate text-[11px] font-semibold text-[#475569]">
                          {item.chapter}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold text-[#92400E]">
                        <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                        Pending
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] font-medium text-[#64748B]">
                      {item.paperTitle} · Q.{item.qNo}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {openFolderSheet && (
                      <FolderIconButton
                        folderCount={savedFolderCount}
                        onClick={openFolderSheet}
                        ariaLabel={`Add Question ${item.qNo} to folder`}
                      />
                    )}
                    <StarRatingPicker
                      value={item.starRating}
                      onChange={(next) => handleSetStarRating(item, next)}
                      showLabel={false}
                      ariaLabel={`Revision priority for Question ${item.qNo}`}
                      className="shrink-0"
                    />
                  </div>
                </div>
                {(item.remark.trim() || item.note.trim()) && (
                  <div className="rounded-xl border border-amber-200 bg-[#FFFBEB] px-3 py-2">
                    <MathContent
                      html={markdownToSafeHtml(item.remark || item.note)}
                      className="min-w-0 break-words text-xs leading-relaxed text-[#78350F]"
                    />
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleSyllabusPending(item)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1 text-[11px] font-bold text-[#059669] transition-colors hover:bg-[#D1FAE5]"
                  >
                    <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                    Unlock
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      openChapterWindow(
                        item.subject.trim() || 'General',
                        item.chapter.trim() || 'Uncategorized',
                        'all'
                      );
                      setExpandedId(item.metaId);
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[#DCE5F2] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-semibold text-[#1E3A8A] transition-colors hover:bg-[#EFF6FF]"
                  >
                    <Eye className="h-3 w-3" aria-hidden="true" />
                    View
                  </button>
                </div>
              </LongPressQuestionCard>
              );
            })}
          </section>
        )
      ) : /* Formula & Notes Only Revision Sheet */
      viewMode === 'notes' ? (
        filteredItems.length === 0 ? (
          <section className="app-card rounded-3xl p-8 text-center">
            <p className="text-sm font-semibold text-[#0F172A]">No notes or formulas saved yet</p>
            <p className="mt-1 text-xs text-[#64748B]">
              Write a shortcut, trap reminder, or key formula on any question in Review or Mistakes and it will show up here for fast last-week revision.
            </p>
          </section>
        ) : (
          <section className="grid grid-cols-1 min-w-0 gap-3 md:grid-cols-2">
            {filteredItems.map((item) => {
              const savedFolderCount = folderCounts.get(item.metaId) ?? 0;
              const openFolderSheet = canUseFolders
                ? () => openFolderForItem(item)
                : undefined;
              return (
              <LongPressQuestionCard
                key={item.metaId}
                onLongPress={openFolderSheet}
                active={folderSheetItem?.metaId === item.metaId}
                className="app-card flex flex-col gap-2.5 rounded-2xl border border-[#DCE5F2] bg-white p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[10px] font-bold text-[#1E3A8A]">
                        {item.subject}
                      </span>
                      {item.chapter && (
                        <span className="truncate text-[11px] font-semibold text-[#475569]">
                          {item.chapter}
                        </span>
                      )}
                      {item.reasonTag && (
                        <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold text-[#92400E]">
                          {item.reasonTag}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[10px] font-medium text-[#64748B]">
                      {item.paperTitle} · Q.{item.qNo}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {openFolderSheet && (
                      <FolderIconButton
                        folderCount={savedFolderCount}
                        onClick={openFolderSheet}
                        ariaLabel={`Add Question ${item.qNo} to folder`}
                      />
                    )}
                    <StarRatingPicker
                      value={item.starRating}
                      onChange={(next) => handleSetStarRating(item, next)}
                      showLabel={false}
                      ariaLabel={`Revision priority for Question ${item.qNo}`}
                      className="shrink-0"
                    />
                  </div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-[#FFFBEB] px-3 py-2.5">
                  <MarkdownNoteView note={item.remark || item.note} />
                </div>
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const isMistake =
                        item.timesMissed > 0 || item.latestStatus !== 'correct' || item.mastered;
                      const nextMode: NotebookViewMode = isMistake ? 'mistakes' : 'marked';
                      if (nextMode === 'mistakes' && item.mastered) {
                        setHideMastered(false);
                      }
                      openChapterWindow(
                        item.subject.trim() || 'General',
                        item.chapter.trim() || 'Uncategorized',
                        'notes'
                      );
                      setExpandedId(item.metaId);
                    }}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-xl border border-[#DCE5F2] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-semibold text-[#1E3A8A] transition-colors hover:bg-[#EFF6FF]"
                  >
                    <Eye className="h-3 w-3" aria-hidden="true" />
                    View / Edit
                  </button>
                </div>
              </LongPressQuestionCard>
              );
            })}
          </section>
        )
      ) : /* Subject -> Chapter Hierarchy */
      subjectGroups.length === 0 ? (
        <section className="app-card rounded-3xl p-8 text-center">
          <p className="text-sm font-semibold text-[#0F172A]">
            {viewMode === 'marked' ? 'No starred questions yet' : 'No matching questions'}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            {viewMode === 'marked'
              ? 'Tap "Bookmark for Revision" during an exam, review, or inside Mistakes to save questions here.'
              : 'Adjust your subject, reason, or status filters to see more saved items.'}
          </p>
        </section>
      ) : (() => {
        const searchActive = search.trim().length > 0;
        const allVisibleUnitKeys: string[] = [];
        for (const sg of subjectGroups) {
          const seenUnits = new Set<string>();
          for (const cg of sg.chapters) {
            const unit = classifyChapterUnit(sg.subject, cg.chapter);
            if (!seenUnits.has(unit)) {
              seenUnits.add(unit);
              allVisibleUnitKeys.push(`${sg.subject}::${unit}`);
            }
          }
        }
        const allUnitsExpanded =
          allVisibleUnitKeys.length > 0 &&
          (searchActive || allVisibleUnitKeys.every((k) => expandedUnits.has(k)));
        return (
        <div className="space-y-6">
          {allVisibleUnitKeys.length > 0 && !searchActive && (
            <div className="flex items-center justify-end px-1">
              <button
                type="button"
                onClick={() =>
                  setExpandedUnits(
                    allUnitsExpanded ? new Set() : new Set(allVisibleUnitKeys)
                  )
                }
                className="inline-flex items-center gap-1 rounded-full border border-[#DCE5F2] bg-white px-3 py-1 text-[11px] font-semibold text-[#475569] transition-colors hover:border-[#93C5FD] hover:text-[#1E3A8A]"
              >
                {allUnitsExpanded ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    Collapse All
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    Expand All
                  </>
                )}
              </button>
            </div>
          )}

          {subjectGroups.map((subjGroup) => (
            <section key={subjGroup.subject} className="space-y-3">
              {/* Subject Section Header (UI-05 uppercase kicker) */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <h2 className="section-kicker !text-xs">
                  {subjGroup.subject}
                </h2>
                <p className="font-mono text-[11px] font-semibold text-[var(--text-muted)] tabular-nums">
                  {subjGroup.wrongCount}W · {subjGroup.leftCount}L
                  {srsEnabled ? ` · ${subjGroup.dueCount} Due` : ''}
                </p>
              </div>

              {/* Chapters grouped by collapsible broad JEE unit accordions */}
              {(() => {
                const unitMap = new Map<string, typeof subjGroup.chapters>();
                for (const cg of subjGroup.chapters) {
                  const unit = classifyChapterUnit(subjGroup.subject, cg.chapter);
                  const arr = unitMap.get(unit);
                  if (arr) arr.push(cg);
                  else unitMap.set(unit, [cg]);
                }
                const unitEntries = Array.from(unitMap.entries());
                return (
                  <div className="space-y-2.5">
                    {unitEntries.map(([unitName, unitChapters]) => {
                      const unitKey = `${subjGroup.subject}::${unitName}`;
                      const isUnitExpanded = searchActive || expandedUnits.has(unitKey);
                      const unitTotalQs = unitChapters.reduce((acc, c) => acc + c.items.length, 0);
                      const unitDueCount = unitChapters.reduce((acc, c) => acc + c.dueCount, 0);
                      return (
                      <div key={unitName} className="app-card overflow-hidden rounded-2xl">
                        <button
                          type="button"
                          aria-expanded={isUnitExpanded}
                          onClick={() =>
                            setExpandedUnits((prev) => {
                              const next = new Set(prev);
                              if (next.has(unitKey)) next.delete(unitKey);
                              else next.add(unitKey);
                              return next;
                            })
                          }
                          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
                        >
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <h3 className="truncate text-[11px] font-bold uppercase tracking-wide text-[var(--accent-indigo)]">
                              {unitName}
                            </h3>
                            <span className="font-mono text-[10px] font-semibold text-[var(--text-muted)] tabular-nums">
                              {unitChapters.length} ch · {unitTotalQs} Qs
                            </span>
                            {srsEnabled && unitDueCount > 0 && (
                              <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 font-mono text-[10px] font-bold text-[#2563EB] tabular-nums">
                                {unitDueCount} due
                              </span>
                            )}
                          </div>
                          {isUnitExpanded ? (
                            <ChevronUp className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true" />
                          )}
                        </button>
                        {isUnitExpanded && (
                        <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] md:grid md:grid-cols-2 md:divide-y-0">
                          {unitChapters.map((chapGroup) => {
                            const key = `${subjGroup.subject}::${chapGroup.chapter}`;
                            const drillableChapterItems = chapGroup.items.filter(
                              isDrillableMistakeItem
                            );
                            return (
                              <div
                                key={key}
                                className="cv-auto-row flex items-center justify-between gap-3 px-4 py-3.5 md:border-b md:border-r md:border-[var(--border-subtle)] sm:px-5 sm:py-4"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    openChapterWindow(
                                      subjGroup.subject,
                                      chapGroup.chapter,
                                      viewMode === 'marked' ? 'starred' : 'all'
                                    )
                                  }
                                  className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 text-left"
                                >
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate font-display text-sm font-bold text-[var(--text-primary)] sm:text-base">
                                      {chapGroup.chapter}
                                    </span>
                                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                                      <span>{chapGroup.wrongCount}W</span>
                                      <span aria-hidden="true">·</span>
                                      <span>{chapGroup.leftCount}L</span>
                                      {chapGroup.bookmarkedCount > 0 && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="inline-flex items-center gap-0.5 text-[#D97706]">
                                            {chapGroup.bookmarkedCount}★
                                          </span>
                                        </>
                                      )}
                                      {srsEnabled && chapGroup.dueCount > 0 && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="font-bold text-[var(--accent-indigo)]">
                                            {chapGroup.dueCount} due
                                          </span>
                                        </>
                                      )}
                                    </span>
                                  </span>
                                </button>

                                <div className="flex shrink-0 items-center gap-2">
                                  {drillableChapterItems.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        startDrill(
                                          drillableChapterItems,
                                          `Chapter Practice: ${chapGroup.chapter} (${drillableChapterItems.length} Qs)`
                                        )
                                      }
                                      className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[var(--accent-indigo)] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[var(--accent-indigo-hv)] whitespace-nowrap"
                                    >
                                      Practice ({drillableChapterItems.length})
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    aria-label={`Open ${chapGroup.chapter}`}
                                    onClick={() =>
                                      openChapterWindow(
                                        subjGroup.subject,
                                        chapGroup.chapter,
                                        viewMode === 'marked' ? 'starred' : 'all'
                                      )
                                    }
                                    className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]"
                                  >
                                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        )}
                      </div>
                      );
                    })}
                  </div>
                );
              })()}
            </section>
          ))}
        </div>
        );
      })()}

      {/* Dedicated Full-Screen Chapter Window (replaces inline dropdown) */}
      {activeChapter &&
        activeChapterData &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${activeChapter.chapter} questions`}
            className="fixed inset-0 z-[75] flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]"
          >
            {/* Sticky Chapter Header */}
            <header className="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] pt-[var(--safe-top)]">
              <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 py-3 pl-[max(1rem,var(--safe-left))] pr-[max(1rem,var(--safe-right))] sm:pl-[max(1.5rem,var(--safe-left))] sm:pr-[max(1.5rem,var(--safe-right))]">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setActiveChapter(null)}
                    aria-label="Back to Mistake Notebook"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <div className="min-w-0">
                    <p className="section-kicker truncate">{activeChapter.subject}</p>
                    <h2 className="truncate font-display text-base font-bold text-[var(--text-primary)] sm:text-lg">
                      {activeChapter.chapter}
                    </h2>
                  </div>
                </div>

                {(() => {
                  const pool =
                    activeChapterTab === 'wrong'
                      ? activeChapterData.wrong
                      : activeChapterTab === 'left'
                        ? activeChapterData.left
                        : activeChapterTab === 'starred'
                          ? activeChapterData.starred
                          : activeChapterTab === 'notes'
                            ? activeChapterData.notes
                            : activeChapterData.items;
                  const drillable = pool.filter(isDrillableMistakeItem);
                  return (
                    <div className="flex shrink-0 items-center gap-2">
                      {drillable.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveChapter(null);
                            startDrill(
                              drillable,
                              `Chapter Practice: ${activeChapter.chapter} (${drillable.length} Qs)`
                            );
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-[var(--accent-indigo)] px-4 py-1.5 text-xs font-bold text-white hover:bg-[var(--accent-indigo-hv)] whitespace-nowrap"
                        >
                          <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                          Practice ({drillable.length})
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Separated Tabs: All | Wrong | Left | Starred | Notes */}
              <div className="mx-auto max-w-5xl pb-3 pl-[max(1rem,var(--safe-left))] pr-[max(1rem,var(--safe-right))] sm:pl-[max(1.5rem,var(--safe-left))] sm:pr-[max(1.5rem,var(--safe-right))]">
                <div
                  role="tablist"
                  aria-label="Filter questions in this chapter"
                  className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
                >
                  {(
                    [
                      { id: 'all' as const, label: 'All', count: activeChapterData.items.length },
                      { id: 'wrong' as const, label: 'Wrong', count: activeChapterData.wrong.length },
                      { id: 'left' as const, label: 'Left', count: activeChapterData.left.length },
                      {
                        id: 'starred' as const,
                        label: 'Starred',
                        count: activeChapterData.starred.length,
                      },
                      { id: 'notes' as const, label: 'Notes', count: activeChapterData.notes.length },
                    ] as const
                  ).map((t) => {
                    const active = activeChapterTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setActiveChapterTab(t.id)}
                        className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold whitespace-nowrap ${
                          active
                            ? 'bg-[var(--accent-indigo)] text-white'
                            : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span>{t.label}</span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                            active
                              ? 'bg-white/20 text-white'
                              : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {t.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </header>

            {/* Scrollable Question List */}
            <div className="exam-scroll-container flex-1 overflow-y-auto py-4 pb-[calc(2rem+var(--safe-bottom))] pl-[max(1rem,var(--safe-left))] pr-[max(1rem,var(--safe-right))] sm:pl-[max(1.5rem,var(--safe-left))] sm:pr-[max(1.5rem,var(--safe-right))]">
              <div className="mx-auto max-w-5xl space-y-3">
                {(() => {
                  const list =
                    activeChapterTab === 'wrong'
                      ? activeChapterData.wrong
                      : activeChapterTab === 'left'
                        ? activeChapterData.left
                        : activeChapterTab === 'starred'
                          ? activeChapterData.starred
                          : activeChapterTab === 'notes'
                            ? activeChapterData.notes
                            : activeChapterData.items;

                  if (list.length === 0) {
                    return (
                      <div className="app-card rounded-2xl p-8 text-center">
                        <p className="text-sm font-bold text-[var(--text-primary)]">
                          No {activeChapterTab === 'all' ? '' : activeChapterTab} questions in this chapter
                        </p>
                        <p className="mt-1 text-xs text-[var(--text-secondary)]">
                          Switch tabs above to inspect other saved questions from {activeChapter.chapter}.
                        </p>
                      </div>
                    );
                  }

                  const visibleList = list.slice(0, chapterVisibleCount);
                  const remainingCount = list.length - visibleList.length;

                  return (
                    <>
                    <div className="app-card divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl">
                      {visibleList.map((item) => {
                            const isExpanded = expandedId === item.metaId;
                            const dueText = srsEnabled ? formatDueLabel(item, nowMs) : null;
                            const draftVal =
                              remarkDrafts[item.metaId] !== undefined
                                ? remarkDrafts[item.metaId]
                                : item.remark;
                            const isDirty = draftVal.trim() !== item.remark.trim();
                            const statusText = item.mastered
                              ? 'Mastered'
                              : item.latestStatus === 'wrong'
                                ? 'Wrong'
                                : item.latestStatus === 'partial'
                                  ? 'Partial'
                                  : item.latestStatus === 'correct'
                                    ? 'Correct'
                                    : 'Left';
                            const statusColor = item.mastered
                              ? 'text-[#059669]'
                              : item.latestStatus === 'wrong'
                                ? 'text-[#DC2626]'
                                : item.latestStatus === 'partial'
                                  ? 'text-[#D97706]'
                                  : item.latestStatus === 'correct'
                                    ? 'text-[#059669]'
                                    : 'text-[#475569]';

                            const savedFolderCount = folderCounts.get(item.metaId) ?? 0;
                            const openFolderSheet = canUseFolders
                              ? () => openFolderForItem(item)
                              : undefined;
                            return (
                              <LongPressQuestionCard
                                key={item.metaId}
                                onLongPress={openFolderSheet}
                                active={folderSheetItem?.metaId === item.metaId}
                                className="cv-auto-card space-y-3 p-4 sm:p-5 transition-colors hover:bg-[#F8FAFF]"
                              >
                                <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#64748B]">
                                      <span className="font-mono font-bold text-[#0F172A] tabular-nums">
                                        Q.{item.qNo}
                                      </span>
                                      <span className={`font-semibold ${statusColor}`}>
                                        {statusText}
                                      </span>
                                      {dueText && (
                                        <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 font-mono text-[10px] font-bold text-[#2563EB]">
                                          {dueText}
                                        </span>
                                      )}
                                      {item.source === 'offline' && (
                                        <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10px] font-semibold text-[#475569]">
                                          Imported
                                        </span>
                                      )}
                                      {item.topic && (
                                        <span className="truncate">· {item.topic}</span>
                                      )}
                                    </div>
                                    <p className="font-mono text-xs tabular-nums text-[#64748B]">
                                      {item.paperTitle}
                                      {item.timesMissed > 0 ? ` · Missed ${item.timesMissed}×` : ''}
                                      {item.avgTimeSeconds > 0
                                        ? ` · Avg ${formatDurationShort(item.avgTimeSeconds)}`
                                        : ''}
                                    </p>
                                  </div>

                                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                    {openFolderSheet && (
                                      <FolderIconButton
                                        folderCount={savedFolderCount}
                                        onClick={openFolderSheet}
                                        ariaLabel={`Add Question ${item.qNo} to folder`}
                                      />
                                    )}
                                    <StarRatingPicker
                                      value={item.starRating}
                                      onChange={(next) => handleSetStarRating(item, next)}
                                      ariaLabel={`Revision priority for Question ${item.qNo}`}
                                    />

                                    <button
                                      type="button"
                                      onClick={() => handleToggleSyllabusPending(item)}
                                      aria-pressed={Boolean(item.syllabusPending)}
                                      title={
                                        item.syllabusPending
                                          ? 'Unlock for Smart Retry'
                                          : 'Park in Syllabus Pending (exclude from Smart Retry)'
                                      }
                                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                                        item.syllabusPending
                                          ? 'border-amber-300 bg-amber-50 text-[#92400E]'
                                          : 'border-[#DCE5F2] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                                      }`}
                                    >
                                      {item.syllabusPending ? (
                                        <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                                      ) : (
                                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                                      )}
                                      {item.syllabusPending ? 'Pending' : 'Park'}
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleToggleMastered(item)}
                                      aria-pressed={item.mastered}
                                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                                        item.mastered
                                          ? 'border-emerald-300 bg-emerald-50 text-[#059669]'
                                          : 'border-[#DCE5F2] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                                      }`}
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                      {item.mastered ? 'Mastered' : 'Done'}
                                    </button>

                                    <button
                                      type="button"
                                      aria-expanded={isExpanded}
                                      onClick={() => setExpandedId(isExpanded ? null : item.metaId)}
                                      className="inline-flex items-center gap-1 rounded-xl border border-[#DCE5F2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF] whitespace-nowrap"
                                    >
                                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                      {isExpanded ? 'Hide' : 'View'}
                                    </button>
                                  </div>
                                </div>

                                {/* Quick-Tap Reason Chips */}
                                <div className="space-y-1.5">
                                  <p className="text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                                    Why I missed or left it
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {MISTAKE_REASON_TAGS.map((tag) => {
                                      const active = item.reasonTag === tag;
                                      return (
                                        <button
                                          key={tag}
                                          type="button"
                                          aria-pressed={active}
                                          onClick={() => handleSelectReasonTag(item, tag)}
                                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                            active
                                              ? 'border-[#2563EB] bg-[#2563EB] text-white'
                                              : 'border-[#DCE5F2] bg-white text-[#475569] hover:border-[#93C5FD] hover:bg-[#EFF6FF]'
                                          }`}
                                        >
                                          {tag}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>

                                {/* Inline Remark / Study Note Box (multi-line preserves Markdown newlines) */}
                                {item.remark.trim().length > 0 && !editingRemarkIds[item.metaId] ? (
                                  <div className="flex items-start justify-between gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2">
                                    <div className="min-w-0 flex-1">
                                      <MathContent
                                        html={markdownToSafeHtml(item.remark)}
                                        className="min-w-0 break-words text-xs leading-relaxed text-[#78350F]"
                                      />
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRemarkDrafts((prev) => ({
                                          ...prev,
                                          [item.metaId]: item.remark,
                                        }));
                                        setEditingRemarkIds((prev) => ({
                                          ...prev,
                                          [item.metaId]: true,
                                        }));
                                      }}
                                      aria-label={`Edit remark for Question ${item.qNo}`}
                                      className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-lg border border-amber-300/80 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#92400E] transition-colors hover:bg-amber-100/70 whitespace-nowrap"
                                    >
                                      <Pencil className="h-3 w-3" aria-hidden="true" />
                                      Edit
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                                    <textarea
                                      rows={draftVal.includes('\n') ? Math.min(5, draftVal.split('\n').length) : 2}
                                      value={draftVal}
                                      onChange={(e) =>
                                        setRemarkDrafts((prev) => ({
                                          ...prev,
                                          [item.metaId]: e.target.value,
                                        }))
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && isDirty) {
                                          e.preventDefault();
                                          void handleSaveRemark(item);
                                        }
                                      }}
                                      placeholder="Add your own remark or formula note (supports multi-line Markdown & LaTeX)..."
                                      aria-label={`Remark for Question ${item.qNo}`}
                                      className="flex-1 resize-y rounded-xl border border-[#DCE5F2] bg-white px-3 py-2 text-xs leading-relaxed text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
                                    />
                                    <div className="flex shrink-0 items-center gap-1.5 sm:flex-col sm:items-stretch">
                                      <button
                                        type="button"
                                        disabled={!isDirty || savingMetaId === item.metaId}
                                        onClick={() => void handleSaveRemark(item)}
                                        className="inline-flex min-h-[34px] shrink-0 items-center justify-center rounded-xl border border-[#DCE5F2] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] hover:bg-[#EFF6FF] disabled:opacity-50 whitespace-nowrap"
                                      >
                                        {savingMetaId === item.metaId
                                          ? 'Saving...'
                                          : savedToastId === item.metaId
                                            ? 'Saved'
                                            : 'Save'}
                                      </button>
                                      {item.remark.trim().length > 0 && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            clearRemarkDraft(item.metaId);
                                            setEditingRemarkIds((prev) => ({
                                              ...prev,
                                              [item.metaId]: false,
                                            }));
                                          }}
                                          className="inline-flex min-h-[30px] shrink-0 items-center justify-center rounded-xl border border-transparent px-2.5 py-1 text-[11px] font-semibold text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] whitespace-nowrap"
                                        >
                                          Cancel
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                )}

                                {/* Expanded Question & Solution */}
                                {isExpanded && (() => {
                                  const expandedPassage =
                                    item.question.passageHtml ||
                                    (item.question.passageId
                                      ? item.sourcePaper.passages?.[item.question.passageId]?.html
                                      : undefined);
                                  return (
                                    <div className="space-y-3 border-t border-[#EEF2F8] pt-3">
                                      {expandedPassage && (
                                        <div className="rounded-xl border border-[#DCE5F2] bg-[#F8FAFC] p-3">
                                          <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                                            Passage / Context
                                          </p>
                                          <MathContent html={expandedPassage} className="text-xs sm:text-sm" />
                                        </div>
                                      )}

                                      <MathContent
                                        html={item.question.questionHtml}
                                        className="text-sm sm:text-base"
                                      />

                                      {Array.isArray(item.question.options) &&
                                        item.question.options.length > 0 && (() => {
                                          const correctSet = new Set(
                                            (item.question.correctAnswers &&
                                            item.question.correctAnswers.length > 0
                                              ? item.question.correctAnswers
                                              : item.correctAnswer.split(',')
                                            )
                                              .map((s) => s.trim().toUpperCase())
                                              .filter(Boolean)
                                          );
                                          const chosenSet = new Set(
                                            (item.type === 'MSQ'
                                              ? item.latestSelectedAnswer.split(',')
                                              : [item.latestSelectedAnswer]
                                            )
                                              .map((s) => s.trim().toUpperCase())
                                              .filter(Boolean)
                                          );
                                          return (
                                            <div className="grid grid-cols-1 min-w-0 gap-1.5 sm:grid-cols-2">
                                              {item.question.options.map((opt) => {
                                                const optKey = (opt.id || opt.key || '').trim();
                                                const optUpper = optKey.toUpperCase();
                                                const isKey = correctSet.has(optUpper);
                                                const isChosenWrong = chosenSet.has(optUpper) && !isKey;
                                                const optClass = isKey
                                                  ? 'border-emerald-400 bg-emerald-50/80 text-[#065F46]'
                                                  : isChosenWrong
                                                    ? 'border-red-300 bg-red-50/80 text-[#991B1B]'
                                                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#334155]';
                                                return (
                                                  <div
                                                    key={optKey || opt.html}
                                                    className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${optClass}`}
                                                  >
                                                    <span className="font-mono font-bold text-[#0F172A] shrink-0">
                                                      ({optKey})
                                                    </span>
                                                    <MathContent html={opt.html} className="min-w-0 flex-1 text-xs" />
                                                    {isKey && (
                                                      <CheckCircle2
                                                        className="h-3.5 w-3.5 shrink-0 text-[#16A34A]"
                                                        aria-label="Correct option"
                                                      />
                                                    )}
                                                  </div>
                                                );
                                              })}
                                            </div>
                                          );
                                        })()}

                                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-[#475569]">
                                        <span>
                                          Your answer:{' '}
                                          <strong className="text-[#0F172A]">
                                            {item.latestSelectedAnswer || '—'}
                                          </strong>
                                        </span>
                                        <span>
                                          Correct answer:{' '}
                                          <strong className="text-[#059669]">
                                            {item.correctAnswer || 'N/A'}
                                          </strong>
                                        </span>
                                      </div>

                                      {item.question.solutionHtml &&
                                      item.question.solutionHtml.trim().length > 0 &&
                                      !/^solution not provided\.?$/i.test(
                                      item.question.solutionHtml.trim()
                                    ) ? (
                                      <div className="rounded-2xl bg-[#F8FAFC] p-3.5 text-sm">
                                        <p className="mb-1 text-xs font-bold text-[#1E3A8A]">
                                          Solution
                                        </p>
                                        <MathContent
                                          html={item.question.solutionHtml}
                                          className="text-sm"
                                        />
                                      </div>
                                    ) : (
                                      <p className="rounded-2xl bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#64748B]">
                                        Detailed solution is being added soon. Correct answer:{' '}
                                        <strong className="font-mono text-[#1E3A8A]">
                                          {item.correctAnswer || 'N/A'}
                                        </strong>
                                      </p>
                                    )}

                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        title={
                                          srsEnabled
                                            ? 'Retry and update Smart Retry schedule'
                                            : 'Retry and rate (also updates Daily Goal & Smart Retry schedule)'
                                        }
                                        onClick={() => startSrsFlow([item], `Retry Q.${item.qNo}`)}
                                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5F2] bg-white px-3 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF]"
                                      >
                                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                        Retry &amp; Rate
                                      </button>
                                      {isDrillableMistakeItem(item) && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            startDrill(
                                              [item],
                                              `Re-attempt Q.${item.qNo} (${item.subject})`
                                            )
                                          }
                                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5F2] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                                        >
                                          <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                                          Open in CBT
                                        </button>
                                      )}
                                      {!srsEnabled && (
                                        <span className="text-[10px] text-[#64748B]">
                                          Rating also counts toward Daily Goal
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  );
                                })()}
                              </LongPressQuestionCard>
                            );
                      })}
                    </div>
                    {remainingCount > 0 && (
                      <div className="flex justify-center pt-1">
                        <button
                          type="button"
                          onClick={() => setChapterVisibleCount((c) => c + 25)}
                          className="min-h-[42px] rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-2 text-xs font-bold text-[var(--accent-indigo)] hover:bg-[var(--bg-surface-muted)]"
                        >
                          Show {Math.min(25, remainingCount)} more ({remainingCount} remaining)
                        </button>
                      </div>
                    )}
                    </>
                  );
                })()}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Interactive Spaced Repetition Retry Modal */}
      {srsSession &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0F172A]/50 sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={srsSession.title}
            onClick={() => setSrsSession(null)}
          >
            <MotionConfig reducedMotion="user">
              <div
                className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="shrink-0 border-b border-[#EEF2F8]">
                  <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-base font-bold text-[#0F172A] sm:text-lg">
                        {srsSession.title}
                      </h3>
                      <p className="font-mono text-xs text-[#64748B] tabular-nums">
                        {srsSession.index < srsSession.items.length
                          ? `Question ${srsSession.index + 1} of ${srsSession.items.length}`
                          : `Completed ${srsSession.reviewedCount} question${srsSession.reviewedCount === 1 ? '' : 's'}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSrsSession(null)}
                      aria-label="Close retry session"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="h-0.5 w-full bg-[#EEF2F8] overflow-hidden" aria-hidden="true">
                    <div
                      className="h-full bg-[#2563EB] transition-all duration-300 ease-out"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (srsSession.reviewedCount / Math.max(1, srsSession.items.length)) * 100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                  {srsMasteredToast && (
                    <p className="border-t border-[#D1FAE5] bg-[#ECFDF5] px-5 py-2 text-center text-xs font-semibold text-[#059669]">
                      {srsMasteredToast}
                    </p>
                  )}
                  {srsRequeuedToast && (
                    <p className="border-t border-amber-200 bg-[#FFFBEB] px-5 py-2 text-center text-xs font-semibold text-[#92400E]">
                      {srsRequeuedToast}
                    </p>
                  )}
                </div>

                <AnimatePresence mode="wait" initial={false}>
                  {srsSession.index >= srsSession.items.length ? (
                    <motion.div
                      key="srs-complete"
                      initial={{ opacity: 0, x: 40 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -40 }}
                      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                      className="p-8 text-center space-y-4"
                    >
                      <CheckCircle2 className="mx-auto h-10 w-10 text-[#10B981]" aria-hidden="true" />
                      <div>
                        <h4 className="font-display text-lg font-bold text-[#0F172A]">
                          Session Complete
                        </h4>
                        <p className="mt-1 text-sm text-[#64748B]">
                          You reviewed {srsSession.reviewedCount} question
                          {srsSession.reviewedCount === 1 ? '' : 's'}. Next due dates are saved.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSrsSession(null)}
                        className="min-h-[44px] rounded-2xl bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#1E3A8A]"
                      >
                        Done
                      </button>
                    </motion.div>
                  ) : (
                    (() => {
                      const current = srsSession.items[srsSession.index];
                      const ruleText = (current.remark || current.note || '').trim();
                      const hasRuleHint = ruleText.length > 0;
                      return (
                        <motion.div
                          key="srs-active"
                          initial={{ opacity: 0, x: 24 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -40 }}
                          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                          className="flex min-h-0 flex-1 flex-col"
                        >
                          <div
                            ref={srsBodyRef}
                            className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-5 py-4"
                          >
                            <AnimatePresence mode="wait" initial={false}>
                              <motion.div
                                key={`${current.metaId}-${srsSession.index}`}
                                initial={{ opacity: 0, x: 40 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: -40 }}
                                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                                className="space-y-4 will-change-transform"
                              >
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                  <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 font-bold text-[#2563EB]">
                                    {current.subject}
                                  </span>
                                  <span className="font-semibold text-[#475569]">{current.chapter}</span>
                                  {current.starRating > 0 && (
                                    <span className="rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-900">
                                      {current.starRating}★
                                    </span>
                                  )}
                                  {current.reasonTag && (
                                    <span className="rounded-full bg-[#FEF2F2] px-2.5 py-0.5 font-semibold text-[#DC2626]">
                                      {current.reasonTag}
                                    </span>
                                  )}
                                </div>

                                {(() => {
                                  const passage =
                                    current.question.passageHtml ||
                                    (current.question.passageId
                                      ? current.sourcePaper.passages?.[current.question.passageId]?.html
                                      : undefined);
                                  return passage ? (
                                    <div className="rounded-2xl border border-[#DCE5F2] bg-[#F8FAFC] p-3">
                                      <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                                        Passage
                                      </p>
                                      <MathContent html={passage} className="text-xs sm:text-sm" />
                                    </div>
                                  ) : null;
                                })()}

                                <MathContent
                                  html={current.question.questionHtml}
                                  className="text-sm sm:text-base"
                                />

                                {current.question.options.length > 0 && (
                                  <div className="space-y-2">
                                    {current.question.options.map((opt) => {
                                      const optToken = (opt.id || opt.key || '').trim();
                                      const isMsq = current.type === 'MSQ';
                                      const selectedSet = new Set(
                                        (srsSession.selectedOption || '')
                                          .split(',')
                                          .map((s) => s.trim().toLowerCase())
                                          .filter(Boolean)
                                      );
                                      const correctSet = new Set(
                                        (current.question.correctAnswers &&
                                        current.question.correctAnswers.length > 0
                                          ? current.question.correctAnswers
                                          : current.correctAnswer.split(',')
                                        )
                                          .map((s) => s.trim().toLowerCase())
                                          .filter(Boolean)
                                      );
                                      const selected = selectedSet.has(optToken.toLowerCase());
                                      const isCorrect =
                                        srsSession.revealed &&
                                        correctSet.has(optToken.toLowerCase());
                                      const isWrongPick = srsSession.revealed && selected && !isCorrect;
                                      return (
                                        <button
                                          key={opt.id || opt.key}
                                          type="button"
                                          disabled={srsSession.revealed}
                                          onClick={() =>
                                            setSrsSession((prev) => {
                                              if (!prev) return prev;
                                              if (!isMsq) {
                                                return { ...prev, selectedOption: optToken };
                                              }
                                              const next = new Set(
                                                (prev.selectedOption || '')
                                                  .split(',')
                                                  .map((s) => s.trim())
                                                  .filter(Boolean)
                                              );
                                              if (next.has(optToken)) next.delete(optToken);
                                              else next.add(optToken);
                                              return {
                                                ...prev,
                                                selectedOption: Array.from(next).sort().join(','),
                                              };
                                            })
                                          }
                                          className={`flex w-full items-start gap-2.5 rounded-2xl border p-3 text-left text-sm transition-colors ${
                                            isCorrect
                                              ? 'border-[#10B981] bg-[#ECFDF5] text-[#065F46]'
                                              : isWrongPick
                                                ? 'border-[#EF4444] bg-[#FEF2F2] text-[#991B1B]'
                                                : selected
                                                  ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                                                  : 'border-[#DCE5F2] bg-white hover:bg-[#F8FAFC]'
                                          }`}
                                        >
                                          <span className="font-mono text-xs font-bold pt-0.5">
                                            {optToken}.
                                          </span>
                                          <MathContent html={opt.html} className="min-w-0 flex-1 text-sm" />
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}

                                {hasRuleHint && (srsSession.hintRevealed || srsSession.revealed) && (
                                  <motion.div
                                    initial={{ opacity: 0, y: 6 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                                    className="space-y-1 rounded-xl border border-amber-200 bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E]"
                                  >
                                    <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-[#B45309]">
                                      <Lightbulb className="h-3 w-3" aria-hidden="true" />
                                      My 1-Line Rule
                                    </p>
                                    <MathContent
                                      html={markdownToSafeHtml(ruleText)}
                                      className="min-w-0 break-words text-xs leading-relaxed text-[#78350F]"
                                    />
                                  </motion.div>
                                )}

                                {srsSession.revealed && (
                                  <motion.div
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                                    className="space-y-2 rounded-2xl border border-[#BFDBFE] bg-[#F8FBFF] p-4"
                                  >
                                    <p className="font-mono text-xs font-bold text-[#1E3A8A]">
                                      Correct Answer: {current.correctAnswer || 'N/A'}
                                    </p>
                                    {current.question.solutionHtml?.trim() &&
                                    !/^solution not provided\.?$/i.test(
                                      current.question.solutionHtml.trim()
                                    ) ? (
                                      <MathContent
                                        html={current.question.solutionHtml}
                                        className="text-sm"
                                      />
                                    ) : (
                                      <p className="text-xs text-[#475569]">
                                        Detailed solution is being added soon. Correct answer:{' '}
                                        <strong className="font-mono">{current.correctAnswer || 'N/A'}</strong>
                                      </p>
                                    )}
                                  </motion.div>
                                )}
                              </motion.div>
                            </AnimatePresence>
                          </div>

                          <div className="shrink-0 border-t border-[#EEF2F8] bg-white px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                            <AnimatePresence mode="wait" initial={false}>
                              {!srsSession.revealed ? (
                                <motion.div
                                  key={`srs-reveal-${srsSession.index}-${srsSession.hintRevealed ? 'h' : 'n'}`}
                                  initial={{ opacity: 0, y: 6 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -6 }}
                                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                                  className={
                                    hasRuleHint && !srsSession.hintRevealed
                                      ? 'grid grid-cols-2 gap-2'
                                      : ''
                                  }
                                >
                                  {hasRuleHint && !srsSession.hintRevealed && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSrsSession((prev) =>
                                          prev ? { ...prev, hintRevealed: true } : prev
                                        )
                                      }
                                      className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-2xl border border-amber-300 bg-[#FFFBEB] px-3 py-2.5 text-xs font-bold text-[#92400E] transition-colors hover:bg-[#FEF3C7] sm:text-sm"
                                    >
                                      <Lightbulb className="h-4 w-4 shrink-0" aria-hidden="true" />
                                      <span>Peek My 1-Line Rule</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSrsSession((prev) =>
                                        prev ? { ...prev, revealed: true } : prev
                                      )
                                    }
                                    className="min-h-[46px] w-full rounded-2xl bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E3A8A] sm:text-sm"
                                  >
                                    Show Full Solution
                                  </button>
                                </motion.div>
                              ) : (
                                <motion.div
                                  key={`srs-rate-${srsSession.index}`}
                                  initial={{ opacity: 0, y: 8 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -6 }}
                                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                                  className="space-y-2"
                                >
                                  <p className="text-center text-[11px] font-semibold text-[#64748B]">
                                    How well did you recall this question?
                                  </p>
                                  {(() => {
                                    const previewNow = Date.now();
                                    const againState = computeNextSrsState(current.srs, 'again', previewNow, targetExamDate, current.starRating);
                                    const hardState = computeNextSrsState(current.srs, 'hard', previewNow, targetExamDate, current.starRating);
                                    const goodState = computeNextSrsState(current.srs, 'good', previewNow, targetExamDate, current.starRating);
                                    const easyState = computeNextSrsState(current.srs, 'easy', previewNow, targetExamDate, current.starRating);
                                    const goodAutoMaster = shouldAutoMasterSrs('good', goodState);
                                    const easyAutoMaster = shouldAutoMasterSrs('easy', easyState);

                                    return (
                                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                        <button
                                          type="button"
                                          disabled={srsRatingBusy}
                                          onClick={() => void handleRateSrs('again')}
                                          className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-center transition-colors hover:bg-[#FEE2E2] disabled:opacity-60"
                                        >
                                          <span className="block text-xs font-bold text-[#DC2626]">
                                            Again · {formatClampedSrsButtonInterval(againState, previewNow)}
                                          </span>
                                          <span className="font-mono text-[10px] text-[#991B1B]">Reset</span>
                                        </button>
                                        <button
                                          type="button"
                                          disabled={srsRatingBusy}
                                          onClick={() => void handleRateSrs('hard')}
                                          className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-center transition-colors hover:bg-[#FEF3C7] disabled:opacity-60"
                                        >
                                          <span className="block text-xs font-bold text-[#B45309]">
                                            Hard · {formatClampedSrsButtonInterval(hardState, previewNow)}
                                          </span>
                                          <span className="font-mono text-[10px] text-[#92400E]">Tricky</span>
                                        </button>
                                        <button
                                          type="button"
                                          disabled={srsRatingBusy}
                                          onClick={() => void handleRateSrs('good')}
                                          className="rounded-2xl border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-center transition-colors hover:bg-[#DBEAFE] disabled:opacity-60"
                                        >
                                          <span className="block text-xs font-bold text-[#2563EB]">
                                            Good · {formatClampedSrsButtonInterval(goodState, previewNow)}
                                          </span>
                                          <span className="font-mono text-[10px] text-[#1E3A8A]">
                                            {goodAutoMaster ? 'Auto-master' : 'Solid'}
                                          </span>
                                        </button>
                                        <button
                                          type="button"
                                          disabled={srsRatingBusy}
                                          onClick={() => void handleRateSrs('easy')}
                                          className="rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-2 text-center transition-colors hover:bg-[#D1FAE5] disabled:opacity-60"
                                        >
                                          <span className="block text-xs font-bold text-[#059669]">
                                            Easy · {formatClampedSrsButtonInterval(easyState, previewNow)}
                                          </span>
                                          <span className="font-mono text-[10px] text-[#065F46]">
                                            {easyAutoMaster ? 'Auto-master' : 'Confident'}
                                          </span>
                                        </button>
                                      </div>
                                    );
                                  })()}
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        </motion.div>
                      );
                    })()
                  )}
                </AnimatePresence>
              </div>
            </MotionConfig>
          </div>,
          document.body
        )}

      {/* Custom Mini-Test Generator Modal (Portaled at z-[80]) */}
      {miniOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0F172A]/45 sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Create Mini-Test"
            onClick={() => setMiniOpen(false)}
          >
            <div
              className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-md sm:rounded-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#EEF2F8] px-5 pt-4 pb-3">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#0F172A]">
                    Create Mini-Test
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Launches as practice (excluded from overall analytics)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMiniOpen(false)}
                  aria-label="Close mini-test builder"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-4 px-5 py-4">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#64748B]">Question Source</p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'all', label: 'All Mistakes' },
                        { id: 'starred', label: 'Starred Only' },
                        { id: 'wrong', label: 'Wrong Only' },
                        { id: 'unattempted', label: 'Left Only' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={miniSource === opt.id}
                        onClick={() => setMiniSource(opt.id)}
                        className={`min-h-[40px] rounded-2xl border px-3 text-xs font-semibold transition-colors ${
                          miniSource === opt.id
                            ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                            : 'border-slate-200 bg-white text-[#475569] hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs font-semibold text-[#64748B]">
                    Subject
                    <select
                      value={miniSubject}
                      onChange={(e) => {
                        setMiniSubject(e.target.value);
                        setMiniChapter('All');
                      }}
                      className="mt-1 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A]"
                    >
                      <option value="All">All Subjects</option>
                      {allSubjects.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-xs font-semibold text-[#64748B]">
                    Chapter
                    <select
                      value={miniChapter}
                      onChange={(e) => setMiniChapter(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A]"
                    >
                      <option value="All">All Chapters</option>
                      {miniAvailableChapters.map((ch) => (
                        <option key={ch} value={ch}>
                          {ch}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#64748B]">Question Count</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {([10, 15, 20, 30] as MiniTestCount[]).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        aria-pressed={miniCount === cnt}
                        onClick={() => setMiniCount(cnt)}
                        className={`min-h-[40px] rounded-xl border font-mono text-xs font-bold transition-colors ${
                          miniCount === cnt
                            ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                            : 'border-[#E6ECF5] bg-white text-[#475569]'
                        }`}
                      >
                        {cnt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#64748B]">Timer</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      aria-pressed={miniTimer === 'untimed'}
                      onClick={() => setMiniTimer('untimed')}
                      className={`min-h-[40px] rounded-xl border text-xs font-semibold transition-colors ${
                        miniTimer === 'untimed'
                          ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                          : 'border-[#E6ECF5] bg-white text-[#475569]'
                      }`}
                    >
                      Untimed
                    </button>
                    <button
                      type="button"
                      aria-pressed={miniTimer === '2min'}
                      onClick={() => setMiniTimer('2min')}
                      className={`min-h-[40px] rounded-xl border text-xs font-semibold transition-colors ${
                        miniTimer === '2min'
                          ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                          : 'border-[#E6ECF5] bg-white text-[#475569]'
                      }`}
                    >
                      2 min / Q ({Math.min(miniCount, miniPool.length) * 2}m)
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#475569]">
                  Available matching questions:{' '}
                  <strong className="font-mono text-[#0F172A] tabular-nums">{miniPool.length}</strong>
                </div>
              </div>

              <div className="shrink-0 border-t border-[#EEF2F8] bg-white px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  disabled={miniPool.length === 0}
                  onClick={handleStartMiniTest}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_8px_18px_-6px_rgba(37,99,235,0.5)] transition-colors hover:bg-[#1E3A8A] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  Start Mini-Test ({Math.min(miniCount, miniPool.length)} Qs)
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Smart Retry (Spaced Repetition) Intro Confirmation Modal */}
      {srsIntroOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[85] flex items-end justify-center bg-[#0F172A]/50 sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="srs-intro-title"
            onClick={() => setSrsIntroOpen(false)}
          >
            <div
              className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-md sm:rounded-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-start justify-between gap-3 border-b border-[#EEF2F8] px-5 pt-5 pb-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
                    <RotateCcw className="h-4.5 w-4.5" aria-hidden="true" />
                  </span>
                  <h3
                    id="srs-intro-title"
                    className="font-display text-base font-bold text-[#0F172A] sm:text-lg"
                  >
                    Turn on Smart Retry (Spaced Repetition)?
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSrsIntroOpen(false)}
                  aria-label="Close Smart Retry explanation"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
                <ul className="space-y-2.5 text-sm leading-relaxed text-[#334155]">
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#2563EB]" aria-hidden="true" />
                    <span>
                      Your wrong and skipped questions come back automatically right before you
                      forget them — starting at 1 day, then 3, 7, 14, and up to 30 days.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#2563EB]" aria-hidden="true" />
                    <span>
                      After each retry, you rate how it felt (Again, Hard, Good, or Easy) and the
                      app schedules the next review.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#2563EB]" aria-hidden="true" />
                    <span>
                      Your daily queue is capped so it stays manageable (default 20 questions/day),
                      and you can turn this off anytime without losing your mistakes or notes.
                    </span>
                  </li>
                </ul>

                {!srsEnabled && (
                  <div className="space-y-2 border-t border-[#EEF2F8] pt-3.5">
                    <p className="text-xs font-bold text-[#0F172A]">
                      What should Smart Retry review?
                    </p>
                    <div className="space-y-2" role="radiogroup" aria-label="Smart Retry review scope">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={srsScopeDraft === 'starred'}
                        onClick={() => setSrsScopeDraft('starred')}
                        className={`flex w-full items-start justify-between gap-3 rounded-2xl border p-3 text-left transition-colors ${
                          srsScopeDraft === 'starred'
                            ? 'border-[#2563EB] bg-[#EFF6FF]'
                            : 'border-[#DCE5F2] bg-white hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#0F172A]">
                            Starred Questions Only{' '}
                            <span className="font-semibold text-[#2563EB]">(Recommended)</span>
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#475569]">
                            Focus strictly on questions you starred for revision.
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-[#1E3A8A] border border-[#DCE5F2] tabular-nums">
                          {summary.bookmarkedCount}
                        </span>
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={srsScopeDraft === 'all'}
                        onClick={() => setSrsScopeDraft('all')}
                        className={`flex w-full items-start justify-between gap-3 rounded-2xl border p-3 text-left transition-colors ${
                          srsScopeDraft === 'all'
                            ? 'border-[#2563EB] bg-[#EFF6FF]'
                            : 'border-[#DCE5F2] bg-white hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#0F172A]">
                            All Mistakes &amp; Unattempted
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#475569]">
                            Review every wrong and unattempted question across tests.
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-[#1E3A8A] border border-[#DCE5F2] tabular-nums">
                          {summary.totalActive}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {srsIntroPendingEnable && !srsEnabled && (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#64748B]">
                    <input
                      type="checkbox"
                      checked={srsDontShowAgain}
                      onChange={(e) => setSrsDontShowAgain(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#2563EB]"
                    />
                    Don&apos;t show intro tips again
                  </label>
                )}
              </div>

              <div className="shrink-0 flex flex-col-reverse gap-2 border-t border-[#EEF2F8] bg-white px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setSrsIntroOpen(false)}
                  className="min-h-[42px] rounded-2xl border border-[#DCE5F2] bg-white px-4 py-2 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC]"
                >
                  {srsEnabled ? 'Close' : 'Not Now'}
                </button>
                {!srsEnabled && (
                  <button
                    type="button"
                    onClick={handleConfirmEnableSrs}
                    className="min-h-[42px] rounded-2xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_14px_-4px_rgba(37,99,235,0.45)] hover:bg-[#1E3A8A]"
                  >
                    Enable Smart Retry
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Compact Smart Retry Scope Choice Modal (when intro was already dismissed) */}
      {srsScopeModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[85] flex items-end justify-center bg-[#0F172A]/50 sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="srs-scope-title"
            onClick={() => setSrsScopeModalOpen(false)}
          >
            <div
              className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-md sm:rounded-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-start justify-between gap-3 border-b border-[#EEF2F8] px-5 pt-5 pb-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
                    <RotateCcw className="h-4.5 w-4.5" aria-hidden="true" />
                  </span>
                  <h3
                    id="srs-scope-title"
                    className="font-display text-base font-bold text-[#0F172A] sm:text-lg"
                  >
                    Choose Smart Retry Scope
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSrsScopeModalOpen(false)}
                  aria-label="Close Smart Retry scope picker"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-5 py-4" role="radiogroup" aria-label="Smart Retry review scope">
                <button
                  type="button"
                  role="radio"
                  aria-checked={srsScopeDraft === 'starred'}
                  onClick={() => setSrsScopeDraft('starred')}
                  className={`flex w-full items-start justify-between gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                    srsScopeDraft === 'starred'
                      ? 'border-[#2563EB] bg-[#EFF6FF]'
                      : 'border-[#DCE5F2] bg-white hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0F172A]">
                      Starred Questions Only{' '}
                      <span className="text-xs font-semibold text-[#2563EB]">(Recommended)</span>
                    </p>
                    <p className="mt-0.5 text-xs text-[#475569]">
                      Reviews only questions you starred for spaced repetition.
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 font-mono text-xs font-bold text-[#1E3A8A] border border-[#DCE5F2] tabular-nums">
                    {summary.bookmarkedCount}
                  </span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={srsScopeDraft === 'all'}
                  onClick={() => setSrsScopeDraft('all')}
                  className={`flex w-full items-start justify-between gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                    srsScopeDraft === 'all'
                      ? 'border-[#2563EB] bg-[#EFF6FF]'
                      : 'border-[#DCE5F2] bg-white hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0F172A]">
                      All Mistakes &amp; Unattempted
                    </p>
                    <p className="mt-0.5 text-xs text-[#475569]">
                      Reviews all wrong and unattempted/unreviewed questions.
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 font-mono text-xs font-bold text-[#1E3A8A] border border-[#DCE5F2] tabular-nums">
                    {summary.totalActive}
                  </span>
                </button>
              </div>

              <div className="shrink-0 flex flex-col-reverse gap-2 border-t border-[#EEF2F8] bg-white px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setSrsScopeModalOpen(false)}
                  className="min-h-[42px] rounded-2xl border border-[#DCE5F2] bg-white px-4 py-2 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmEnableSrs}
                  className="min-h-[42px] rounded-2xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_14px_-4px_rgba(37,99,235,0.45)] hover:bg-[#1E3A8A]"
                >
                  Enable Smart Retry
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      {folderSheetItem && onCreateCustomFolder && onSaveQuestionToFolders && (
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
