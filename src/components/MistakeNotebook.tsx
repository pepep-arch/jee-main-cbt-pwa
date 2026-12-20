import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  NotebookPen,
  Play,
  Search,
} from 'lucide-react';
import type { ExamAttempt, MistakeMeta, TestPaper } from '../types/exam';
import {
  buildMistakeNotebook,
  buildReattemptPaper,
  computeMistakeSummary,
  filterMistakeItems,
  type MistakeNotebookItem,
} from '../utils/mistakeNotebook';
import { formatDurationShort } from '../utils/scoring';
import { MathContent } from './MathContent';

interface MistakeNotebookProps {
  attempts: ExamAttempt[];
  mistakeMeta: MistakeMeta[];
  initialSubject?: string;
  initialChapter?: string;
  initialSearch?: string;
  onSaveMeta: (meta: MistakeMeta) => Promise<void>;
  onLaunchReattempt: (paper: TestPaper) => void;
}

export const MistakeNotebook: React.FC<MistakeNotebookProps> = ({
  attempts,
  mistakeMeta,
  initialSubject = 'All',
  initialChapter = 'All',
  initialSearch = '',
  onSaveMeta,
  onLaunchReattempt,
}) => {
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'wrong' | 'unattempted' | 'partial' | 'bookmarked' | 'mastered'
  >('all');
  const [subjectFilter, setSubjectFilter] = useState<string>(initialSubject);
  const [chapterFilter, setChapterFilter] = useState<string>(initialChapter);
  const [search, setSearch] = useState<string>(initialSearch);
  const [hideMastered, setHideMastered] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [reattemptTimed, setReattemptTimed] = useState(false);

  useEffect(() => {
    setSubjectFilter(initialSubject);
  }, [initialSubject]);

  useEffect(() => {
    setChapterFilter(initialChapter);
  }, [initialChapter]);

  useEffect(() => {
    if (initialSearch) setSearch(initialSearch);
  }, [initialSearch]);

  const allItems = useMemo(
    () => buildMistakeNotebook(attempts, mistakeMeta),
    [attempts, mistakeMeta]
  );

  const summary = useMemo(() => computeMistakeSummary(allItems), [allItems]);

  const subjects = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const i of allItems) {
      if (i.subject && !seen.has(i.subject)) {
        seen.add(i.subject);
        list.push(i.subject);
      }
    }
    return list;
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

  const wrongPool = useMemo(
    () => allItems.filter((i) => !i.mastered && i.latestStatus === 'wrong'),
    [allItems]
  );
  const skippedPool = useMemo(
    () => allItems.filter((i) => !i.mastered && i.latestStatus === 'unattempted'),
    [allItems]
  );

  const handleToggleBookmark = (item: MistakeNotebookItem) => {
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

  const startDrill = (items: MistakeNotebookItem[], title: string) => {
    if (items.length === 0) return;
    const durationMinutes = reattemptTimed ? Math.max(5, items.length * 2) : null;
    const drillPaper = buildReattemptPaper({
      items,
      title,
      durationMinutes,
      tags: ['Re-attempt'],
    });
    onLaunchReattempt(drillPaper);
  };

  if (attempts.length === 0) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <NotebookPen className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
        <h2 className="mt-3 text-base font-bold text-slate-900">Your Mistake Notebook is empty</h2>
        <p className="mt-1 text-sm text-slate-500">
          Complete a mock test and every wrong, skipped, or bookmarked question will automatically
          collect here for focused re-attempts.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-5 ui-fade-in">
      {/* Top Action & Summary Strip */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900">Mistake Notebook</h2>
            <p className="text-xs text-slate-500 font-mono tabular-nums">
              {summary.wrongCount} wrong · {summary.skippedCount} skipped
              {summary.partialCount > 0 ? ` · ${summary.partialCount} partial` : ''} ·{' '}
              {summary.bookmarkedCount} bookmarked · {summary.masteredCount} mastered
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 pr-1 text-xs font-medium text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={reattemptTimed}
                onChange={(e) => setReattemptTimed(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
              />
              Timed (2m/Q)
            </label>
            <button
              type="button"
              disabled={wrongPool.length === 0}
              onClick={() => startDrill(wrongPool, `Wrong Questions Drill (${wrongPool.length} Qs)`)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-40 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Re-attempt Wrong ({wrongPool.length})
            </button>
            <button
              type="button"
              disabled={skippedPool.length === 0}
              onClick={() =>
                startDrill(skippedPool, `Skipped Questions Drill (${skippedPool.length} Qs)`)
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5 fill-current text-[#1E3A8A]" />
              Re-attempt Skipped ({skippedPool.length})
            </button>
            {filteredItems.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  startDrill(
                    filteredItems,
                    `Filtered Mistake Drill (${filteredItems.length} Qs)`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#172D6E] whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Practice Filtered ({filteredItems.length})
              </button>
            )}
          </div>
        </div>

        {/* Filter Bar */}
        <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'wrong', label: 'Wrong' },
                { id: 'unattempted', label: 'Skipped' },
                ...(summary.partialCount > 0 ? [{ id: 'partial' as const, label: 'Partial' }] : []),
                { id: 'bookmarked', label: 'Bookmarked' },
                { id: 'mastered', label: 'Mastered' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === opt.id
                    ? 'bg-white text-[#1E3A8A] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {subjects.length > 1 && (
              <select
                aria-label="Filter mistakes by subject"
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
              >
                <option value="All">All Subjects</option>
                {subjects.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            )}

            {chapters.length > 0 && (
              <select
                aria-label="Filter mistakes by chapter"
                value={chapterFilter}
                onChange={(e) => setChapterFilter(e.target.value)}
                className="max-w-[190px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
              >
                <option value="All">All Chapters</option>
                {chapters.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}

            <div className="relative flex-1 sm:w-52 sm:flex-initial">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search chapter, note..."
                aria-label="Search mistakes"
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>

            {statusFilter !== 'mastered' && statusFilter !== 'bookmarked' && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={hideMastered}
                  onChange={(e) => setHideMastered(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                />
                Hide mastered
              </label>
            )}
          </div>
        </div>
      </section>

      {/* Mistake List */}
      {filteredItems.length === 0 ? (
        <section className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-slate-800">No matching questions</p>
          <p className="mt-1 text-xs text-slate-500">
            Adjust your status, subject, or search filters to view more saved items.
          </p>
        </section>
      ) : (
        <section className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {filteredItems.map((item) => {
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
              ? 'text-[#16A34A]'
              : item.latestStatus === 'wrong'
                ? 'text-[#DC2626]'
                : item.latestStatus === 'partial'
                  ? 'text-[#D97706]'
                  : item.latestStatus === 'correct'
                    ? 'text-[#16A34A]'
                    : 'text-slate-600';

            return (
              <article key={item.metaId} className="p-4 sm:p-5 transition-colors hover:bg-slate-50/50">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        Q.{item.qNo}
                      </span>
                      <span className={`font-semibold ${statusColor}`}>{statusText}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-700">{item.subject}</span>
                      {item.chapter && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{item.chapter}</span>
                        </>
                      )}
                      {item.topic && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate text-slate-500">{item.topic}</span>
                        </>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      {item.paperTitle} · Missed {item.timesMissed}× · Avg{' '}
                      {formatDurationShort(item.avgTimeSeconds)}
                    </p>
                    {item.note && !isEditingNote && (
                      <p className="mt-1.5 rounded-md bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
                        {item.note}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleBookmark(item)}
                      aria-label={item.bookmarked ? 'Remove bookmark' : 'Bookmark question'}
                      aria-pressed={item.bookmarked}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        item.bookmarked
                          ? 'border-[#1E3A8A] bg-blue-50 text-[#1E3A8A]'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Bookmark
                        className={`h-3.5 w-3.5 ${item.bookmarked ? 'fill-current' : ''}`}
                      />
                      {item.bookmarked ? 'Saved' : 'Save'}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleMastered(item)}
                      aria-label={item.mastered ? 'Unmark mastered' : 'Mark as mastered'}
                      aria-pressed={item.mastered}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        item.mastered
                          ? 'border-emerald-300 bg-emerald-50 text-[#16A34A]'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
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
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {item.note ? 'Edit Note' : 'Add Note'}
                    </button>

                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedId(isExpanded ? null : item.metaId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1E3A8A] hover:bg-blue-50 whitespace-nowrap"
                    >
                      Review
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {isEditingNote && (
                  <div className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row">
                    <textarea
                      rows={2}
                      value={draftNote}
                      onChange={(e) => setDraftNote(e.target.value)}
                      placeholder="Write why you missed this (e.g., sign error, forgot formula)..."
                      aria-label={`Mistake note for Question ${item.qNo}`}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none"
                    />
                    <div className="flex items-end gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleSaveNote(item)}
                        className="rounded-lg bg-[#1E3A8A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#172D6E]"
                      >
                        Save Note
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingNoteId(null)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {isExpanded && (
                  <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                    <MathContent html={item.question.questionHtml} className="text-sm sm:text-base" />

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-600">
                      <span>
                        Your last answer:{' '}
                        <strong className="text-slate-900">
                          {item.latestSelectedAnswer || '—'}
                        </strong>
                      </span>
                      <span>
                        Correct key:{' '}
                        <strong className="text-[#16A34A]">{item.correctAnswer}</strong>
                      </span>
                    </div>

                    {item.question.solutionHtml && (
                      <div className="rounded-lg bg-slate-50 p-3.5 text-sm">
                        <p className="mb-1 text-xs font-bold text-[#1E3A8A]">Solution</p>
                        <MathContent html={item.question.solutionHtml} className="text-sm" />
                      </div>
                    )}

                    <div>
                      <button
                        type="button"
                        onClick={() => startDrill([item], `Re-attempt Q.${item.qNo} (${item.subject})`)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] hover:bg-blue-50"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        Re-attempt this question
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
};
