import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flame,
  NotebookPen,
  Play,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import type { ExamAttempt, MistakeMeta, TestPaper } from '../types/exam';
import {
  buildMistakeNotebook,
  buildReattemptPaper,
  computeDailyDrillQueue,
  computeMistakeSummary,
  filterMistakeItems,
  type MistakeNotebookItem,
} from '../utils/mistakeNotebook';
import { formatDurationShort } from '../utils/scoring';
import { registerOverlayBackHandler } from '../utils/historyNav';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { MarkdownNoteEditor, MarkdownNoteView } from './MarkdownNoteEditor';
import { MathContent } from './MathContent';

interface MistakeNotebookProps {
  attempts: ExamAttempt[];
  mistakeMeta: MistakeMeta[];
  initialSubject?: string;
  initialChapter?: string;
  initialStatus?: 'all' | 'wrong' | 'unattempted' | 'partial' | 'bookmarked' | 'mastered';
  initialSearch?: string;
  onSaveMeta: (meta: MistakeMeta) => Promise<void>;
  onLaunchReattempt: (paper: TestPaper) => void;
}

interface ChapterGroup {
  key: string;
  subject: string;
  chapter: string;
  items: MistakeNotebookItem[];
  wrongCount: number;
  skippedCount: number;
  starredCount: number;
}

type MiniTestSource = 'all' | 'starred' | 'wrong' | 'unattempted';
type MiniTestCount = 10 | 15 | 20 | 30;
type MiniTestTimer = 'untimed' | '2min';

export const MistakeNotebook: React.FC<MistakeNotebookProps> = ({
  attempts,
  mistakeMeta,
  initialSubject = 'All',
  initialChapter = 'All',
  initialStatus = 'all',
  initialSearch = '',
  onSaveMeta,
  onLaunchReattempt,
}) => {
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'wrong' | 'unattempted' | 'partial' | 'bookmarked' | 'mastered'
  >(initialStatus);
  const [subjectFilter, setSubjectFilter] = useState<string>(initialSubject);
  const [chapterFilter, setChapterFilter] = useState<string>(initialChapter);
  const [search, setSearch] = useState<string>(initialSearch);
  const [hideMastered, setHideMastered] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedChapters, setExpandedChapters] = useState<Set<string>>(new Set());
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [reattemptTimed, setReattemptTimed] = useState(false);
  const [dailyDrillSize, setDailyDrillSize] = useState<5 | 10 | 15>(10);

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
    setStatusFilter(initialStatus);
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

  const allItems = useMemo(
    () => buildMistakeNotebook(attempts, mistakeMeta),
    [attempts, mistakeMeta]
  );

  const summary = useMemo(() => computeMistakeSummary(allItems), [allItems]);
  const dailyQueue = useMemo(
    () => computeDailyDrillQueue(allItems, { maxItems: dailyDrillSize }),
    [allItems, dailyDrillSize]
  );

  // Subject pills with live counts (respecting status + hideMastered so pills feel responsive)
  const subjectCounts = useMemo(() => {
    const map = new Map<string, number>();
    let total = 0;
    const baseFiltered = filterMistakeItems(allItems, {
      status: statusFilter,
      search,
      hideMastered,
    });
    for (const item of baseFiltered) {
      total += 1;
      map.set(item.subject, (map.get(item.subject) ?? 0) + 1);
    }
    const ordered = Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return { total, entries: ordered };
  }, [allItems, statusFilter, search, hideMastered]);

  const allSubjects = useMemo(() => {
    const set = new Set<string>();
    for (const i of allItems) {
      if (i.subject) set.add(i.subject);
    }
    return Array.from(set).sort();
  }, [allItems]);

  const chapters = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const i of allItems) {
      if (subjectFilter !== 'All' && i.subject !== subjectFilter) continue;
      if (i.chapter && !seen.has(i.chapter)) {
        seen.add(i.chapter);
        list.push(i.chapter);
      }
    }
    return list;
  }, [allItems, subjectFilter]);

  useEffect(() => {
    if (chapterFilter !== 'All' && !chapters.includes(chapterFilter)) {
      setChapterFilter('All');
    }
  }, [chapterFilter, chapters]);

  const filteredItems = useMemo(
    () =>
      filterMistakeItems(allItems, {
        status: statusFilter,
        subject: subjectFilter,
        chapter: chapterFilter,
        search,
        hideMastered,
      }),
    [allItems, statusFilter, subjectFilter, chapterFilter, search, hideMastered]
  );

  // Group filtered items into collapsible Chapter Accordions sorted by most mistakes first
  const chapterGroups = useMemo<ChapterGroup[]>(() => {
    const map = new Map<string, ChapterGroup>();
    for (const item of filteredItems) {
      const chName = item.chapter?.trim() || 'General / Uncategorized';
      const key = `${item.subject}::${chName}`;
      let group = map.get(key);
      if (!group) {
        group = {
          key,
          subject: item.subject,
          chapter: chName,
          items: [],
          wrongCount: 0,
          skippedCount: 0,
          starredCount: 0,
        };
        map.set(key, group);
      }
      group.items.push(item);
      if (item.latestStatus === 'wrong') group.wrongCount += 1;
      else if (item.latestStatus === 'unattempted') group.skippedCount += 1;
      if (item.bookmarked) group.starredCount += 1;
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        b.items.length - a.items.length ||
        b.wrongCount - a.wrongCount ||
        a.chapter.localeCompare(b.chapter)
    );
  }, [filteredItems]);

  // Auto-open the first chapter group when filter yields a clean list and none are expanded yet
  useEffect(() => {
    if (chapterGroups.length > 0 && expandedChapters.size === 0) {
      setExpandedChapters(new Set([chapterGroups[0].key]));
    }
  }, [chapterGroups, expandedChapters.size]);

  const toggleChapter = (key: string) => {
    setExpandedChapters((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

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

  const handleToggleStar = (item: MistakeNotebookItem) => {
    void onSaveMeta({
      metaId: item.metaId,
      testId: item.testId,
      questionId: item.questionId,
      bookmarked: !item.bookmarked,
      mastered: item.mastered,
      note: item.note,
      updatedAt: Date.now(),
    });
  };

  const handleToggleMastered = (item: MistakeNotebookItem) => {
    void onSaveMeta({
      metaId: item.metaId,
      testId: item.testId,
      questionId: item.questionId,
      bookmarked: item.bookmarked,
      mastered: !item.mastered,
      note: item.note,
      updatedAt: Date.now(),
    });
  };

  const handleSaveNote = async (item: MistakeNotebookItem) => {
    await onSaveMeta({
      metaId: item.metaId,
      testId: item.testId,
      questionId: item.questionId,
      bookmarked: item.bookmarked,
      mastered: item.mastered,
      note: draftNote.trim(),
      updatedAt: Date.now(),
    });
    setEditingNoteId(null);
    setDraftNote('');
  };

  const startDrill = (
    items: MistakeNotebookItem[],
    title: string,
    overrideTimer?: 'untimed' | '2min'
  ) => {
    if (items.length === 0) return;
    const timed = overrideTimer ? overrideTimer === '2min' : reattemptTimed;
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
            ? 'Skipped'
            : 'Mistakes';
    const scope =
      miniChapter !== 'All' ? miniChapter : miniSubject !== 'All' ? miniSubject : 'All Subjects';
    setMiniOpen(false);
    startDrill(selected, `Mini-Test: ${labelSource} · ${scope} (${selected.length} Qs)`, miniTimer);
  };

  if (attempts.length === 0) {
    return (
      <section className="app-card rounded-3xl p-8 text-center">
        <NotebookPen className="mx-auto h-7 w-7 text-[#64748B]" aria-hidden="true" />
        <h2 className="mt-3 font-display text-base font-bold text-[#0F172A]">
          Your Mistake Notebook is empty
        </h2>
        <p className="mt-1 text-xs text-[#64748B]">
          Complete a mock test (with &ldquo;Include in Analysis&rdquo; ON) and every wrong, skipped,
          or starred question will automatically collect here by subject and chapter.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4 ui-fade-in">
      {/* Daily Spaced-Repetition Drill Queue Card */}
      {dailyQueue.totalUnmastered > 0 && (
        <section className="app-card rounded-3xl border-[#BFDBFE] bg-[#F8FBFF] p-5 space-y-3.5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
                <Flame className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-[#0F172A]">
                  Daily Drill Queue
                </h2>
                <p className="text-xs text-[#64748B] font-mono tabular-nums">
                  {dailyQueue.totalUnmastered} active
                  {dailyQueue.repeatMissCount > 0
                    ? ` · ${dailyQueue.repeatMissCount} repeat miss${dailyQueue.repeatMissCount === 1 ? '' : 'es'}`
                    : ''}
                  {dailyQueue.starredDueCount > 0
                    ? ` · ${dailyQueue.starredDueCount} starred`
                    : ''}
                  {dailyQueue.overdueCount > 0 ? ` · ${dailyQueue.overdueCount} due` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-xl bg-[#EEF2F8] p-0.5"
                role="group"
                aria-label="Daily drill size"
              >
                {([5, 10, 15] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    aria-pressed={dailyDrillSize === sz}
                    onClick={() => setDailyDrillSize(sz)}
                    className={`min-h-[32px] rounded-lg px-2.5 font-mono text-[11px] font-bold transition-colors ${
                      dailyDrillSize === sz
                        ? 'bg-white text-[#2563EB] shadow-2xs'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    {sz}Q
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  startDrill(
                    dailyQueue.dueItems.map((d) => d.item),
                    `Daily Drill (${dailyQueue.dueItems.length} Qs)`
                  )
                }
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-2xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_14px_-4px_rgba(37,99,235,0.45)] transition-colors hover:bg-[#1E3A8A] whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                Start Today&apos;s Drill ({dailyQueue.dueItems.length})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {dailyQueue.dueItems.slice(0, 4).map((entry) => (
              <span
                key={entry.item.metaId}
                className="inline-flex max-w-full items-center gap-1.5 rounded-xl border border-[#DCE5F2] bg-white px-2.5 py-1 text-[11px] text-[#334155]"
              >
                <span className="font-mono font-bold text-[#0F172A]">Q.{entry.item.qNo}</span>
                <span className="truncate max-w-[110px]">
                  {entry.item.chapter || entry.item.subject}
                </span>
                <span className="font-semibold text-[#2563EB]">· {entry.reason}</span>
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Top Action & Summary Card */}
      <section className="app-card rounded-3xl p-5 space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="space-y-0.5">
            <h2 className="font-display text-base font-bold text-[#0F172A]">Mistake Notebook</h2>
            <p className="text-xs text-[#64748B] font-mono tabular-nums">
              {summary.wrongCount} wrong · {summary.skippedCount} skipped
              {summary.partialCount > 0 ? ` · ${summary.partialCount} partial` : ''} ·{' '}
              {summary.bookmarkedCount} starred · {summary.masteredCount} mastered
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 pr-1 text-xs font-medium text-[#475569] select-none">
              <input
                type="checkbox"
                checked={reattemptTimed}
                onChange={(e) => setReattemptTimed(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#2563EB]"
              />
              Timed (2m/Q)
            </label>
            <button
              type="button"
              onClick={() => {
                setMiniSubject(subjectFilter);
                setMiniChapter(chapterFilter);
                setMiniOpen(true);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_14px_-4px_rgba(37,99,235,0.45)] transition-colors hover:bg-[#1E3A8A] whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              Create Mini-Test
            </button>
          </div>
        </div>

        {/* Subject Filter Pills with Live Counts */}
        <div
          className="flex items-center gap-2 overflow-x-auto pb-0.5"
          role="tablist"
          aria-label="Filter mistakes by subject"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subjectFilter === 'All'}
            onClick={() => setSubjectFilter('All')}
            className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              subjectFilter === 'All'
                ? 'bg-[#0F172A] text-white'
                : 'bg-[#EEF2F8] text-[#334155] hover:bg-[#E2E8F0]'
            }`}
          >
            All
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                subjectFilter === 'All' ? 'bg-white/20 text-white' : 'bg-white text-[#475569]'
              }`}
            >
              {subjectCounts.total}
            </span>
          </button>
          {subjectCounts.entries.map(([subj, count]) => {
            const active = subjectFilter === subj;
            return (
              <button
                key={subj}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubjectFilter(subj)}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#0F172A] text-white'
                    : 'bg-[#EEF2F8] text-[#334155] hover:bg-[#E2E8F0]'
                }`}
              >
                {subj}
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-white text-[#475569]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Status Chips + Search Row */}
        <div className="flex flex-col gap-3 border-t border-[#EEF2F8] pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[#EEF2F8] p-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'wrong', label: 'Wrong' },
                { id: 'unattempted', label: 'Skipped' },
                ...(summary.partialCount > 0 ? [{ id: 'partial' as const, label: 'Partial' }] : []),
                { id: 'bookmarked', label: 'Starred' },
                { id: 'mastered', label: 'Mastered' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === opt.id
                    ? 'bg-white text-[#2563EB] shadow-2xs'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {opt.id === 'bookmarked' && (
                  <Star className="h-3 w-3 fill-amber-400 text-amber-500" aria-hidden="true" />
                )}
                {opt.label}
                {opt.id === 'bookmarked' && summary.bookmarkedCount > 0 ? ` (${summary.bookmarkedCount})` : ''}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-52 sm:flex-initial">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search chapter, note..."
                aria-label="Search mistakes"
                className="w-full rounded-xl border border-[#DCE5F2] bg-white py-1.5 pl-8 pr-2.5 text-base sm:text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            {statusFilter !== 'mastered' && statusFilter !== 'bookmarked' && (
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

      {/* Collapsible Chapter Accordions sorted by most mistakes first */}
      {chapterGroups.length === 0 ? (
        <section className="app-card rounded-3xl p-8 text-center">
          <p className="text-sm font-semibold text-[#0F172A]">No matching questions</p>
          <p className="mt-1 text-xs text-[#64748B]">
            Adjust your subject, status, or search filters to view more saved items.
          </p>
        </section>
      ) : (
        <div className="space-y-3">
          {chapterGroups.map((group) => {
            const isOpen = expandedChapters.has(group.key);
            return (
              <section
                key={group.key}
                className="app-card overflow-hidden rounded-3xl"
              >
                <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggleChapter(group.key)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-display text-sm font-bold text-[#0F172A] sm:text-base">
                          {group.chapter}
                        </span>
                        <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[10px] font-bold text-[#2563EB]">
                          {group.subject}
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
                        <span className="rounded-full bg-[#FEF2F2] px-2 py-0.5 font-semibold text-[#DC2626]">
                          {group.wrongCount} Wrong
                        </span>
                        <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 font-semibold text-[#475569]">
                          {group.skippedCount} Skipped
                        </span>
                        {group.starredCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFFBEB] px-2 py-0.5 font-semibold text-[#B45309]">
                            <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-500" aria-hidden="true" />
                            {group.starredCount}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569]">
                      {isOpen ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      startDrill(
                        group.items,
                        `Chapter Drill: ${group.chapter} (${group.items.length} Qs)`
                      )
                    }
                    className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#EFF6FF] px-3 py-1.5 text-xs font-semibold text-[#2563EB] transition-colors hover:bg-[#DBEAFE] whitespace-nowrap"
                  >
                    <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                    Drill Chapter ({group.items.length})
                  </button>
                </div>

                {isOpen && (
                  <div className="divide-y divide-[#EEF2F8] border-t border-[#EEF2F8]">
                    {group.items.map((item) => {
                      const isExpanded = expandedId === item.metaId;
                      const isEditingNote = editingNoteId === item.metaId;
                      const statusText = item.mastered
                        ? 'Mastered'
                        : item.latestStatus === 'wrong'
                          ? 'Wrong'
                          : item.latestStatus === 'partial'
                            ? 'Partial'
                            : item.latestStatus === 'correct'
                              ? 'Resolved'
                              : 'Skipped';
                      const statusColor = item.mastered
                        ? 'text-[#059669]'
                        : item.latestStatus === 'wrong'
                          ? 'text-[#DC2626]'
                          : item.latestStatus === 'partial'
                            ? 'text-[#D97706]'
                            : item.latestStatus === 'correct'
                              ? 'text-[#059669]'
                              : 'text-[#475569]';

                      return (
                        <article
                          key={item.metaId}
                          className="p-4 sm:p-5 transition-colors hover:bg-[#F8FAFF]"
                        >
                          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#64748B]">
                                <span className="font-mono font-bold text-[#0F172A] tabular-nums">
                                  Q.{item.qNo}
                                </span>
                                <span className={`font-semibold ${statusColor}`}>{statusText}</span>
                                {item.topic && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="truncate">{item.topic}</span>
                                  </>
                                )}
                              </div>
                              <p className="text-xs text-[#64748B] font-mono tabular-nums">
                                {item.paperTitle} · Missed {item.timesMissed}× · Avg{' '}
                                {formatDurationShort(item.avgTimeSeconds)}
                              </p>
                              {item.note && !isEditingNote && (
                                <div className="mt-1.5 rounded-xl border border-amber-200/80 bg-[#FFFBEB] px-3 py-2">
                                  <MarkdownNoteView note={item.note} />
                                </div>
                              )}
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleToggleStar(item)}
                                aria-label={item.bookmarked ? 'Unstar question' : 'Star question'}
                                aria-pressed={item.bookmarked}
                                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                                  item.bookmarked
                                    ? 'border-amber-300 bg-amber-50 text-amber-700'
                                    : 'border-[#DCE5F2] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                                }`}
                              >
                                <Star
                                  className={`h-3.5 w-3.5 ${
                                    item.bookmarked ? 'fill-amber-400 text-amber-500' : ''
                                  }`}
                                  aria-hidden="true"
                                />
                                {item.bookmarked ? 'Starred' : 'Star'}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleToggleMastered(item)}
                                aria-label={item.mastered ? 'Unmark mastered' : 'Mark as mastered'}
                                aria-pressed={item.mastered}
                                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                                  item.mastered
                                    ? 'border-emerald-300 bg-emerald-50 text-[#059669]'
                                    : 'border-[#DCE5F2] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                                }`}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                {item.mastered ? 'Mastered' : 'Mark Done'}
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  if (isEditingNote) {
                                    setEditingNoteId(null);
                                  } else {
                                    setEditingNoteId(item.metaId);
                                    setDraftNote(item.note);
                                  }
                                }}
                                className="rounded-xl border border-[#DCE5F2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] whitespace-nowrap"
                              >
                                {item.note ? 'Edit Note' : 'Add Note'}
                              </button>

                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => setExpandedId(isExpanded ? null : item.metaId)}
                                className="inline-flex items-center gap-1 rounded-xl border border-[#DCE5F2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF] whitespace-nowrap"
                              >
                                Review
                                {isExpanded ? (
                                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                              </button>
                            </div>
                          </div>

                          {isEditingNote && (
                            <div className="mt-3 border-t border-[#EEF2F8] pt-3">
                              <MarkdownNoteEditor
                                value={draftNote}
                                onChange={setDraftNote}
                                onSave={() => handleSaveNote(item)}
                                onCancel={() => setEditingNoteId(null)}
                                placeholder="Write study notes (supports **bold**, *italic*, lists, `code`, and $LaTeX$)..."
                                ariaLabel={`Study note for Question ${item.qNo}`}
                              />
                            </div>
                          )}

                          {isExpanded && (
                            <div className="mt-4 space-y-3 border-t border-[#EEF2F8] pt-4">
                              <MathContent
                                html={item.question.questionHtml}
                                className="text-sm sm:text-base"
                              />

                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-[#475569]">
                                <span>
                                  Your last answer:{' '}
                                  <strong className="text-[#0F172A]">
                                    {item.latestSelectedAnswer || '—'}
                                  </strong>
                                </span>
                                <span>
                                  Correct key:{' '}
                                  <strong className="text-[#059669]">{item.correctAnswer}</strong>
                                </span>
                              </div>

                              {item.question.solutionHtml && (
                                <div className="rounded-2xl bg-[#F8FAFC] p-3.5 text-sm">
                                  <p className="mb-1 text-xs font-bold text-[#1E3A8A]">Solution</p>
                                  <MathContent
                                    html={item.question.solutionHtml}
                                    className="text-sm"
                                  />
                                </div>
                              )}

                              <div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    startDrill(
                                      [item],
                                      `Re-attempt Q.${item.qNo} (${item.subject})`
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5F2] bg-white px-3 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF]"
                                >
                                  <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                                  Re-attempt this question
                                </button>
                              </div>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Custom Mini-Test Generator Modal (Portaled at z-[80]) */}
      {miniOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0F172A]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Create Custom Mini-Test"
            onClick={() => setMiniOpen(false)}
          >
            <div
              className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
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
              {/* Source */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#64748B]">Question Source</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'all', label: 'All Mistakes' },
                      { id: 'starred', label: 'Starred Only' },
                      { id: 'wrong', label: 'Wrong Only' },
                      { id: 'unattempted', label: 'Unattempted Only' },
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
                          : 'border-[#E6ECF5] bg-white text-[#475569]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Subject & Chapter */}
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

              {/* Question Count */}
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

              {/* Timer */}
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
                {miniPool.length > 0 && miniPool.length < miniCount
                  ? ` (will launch with all ${miniPool.length})`
                  : ''}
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
    </div>
  );
};
