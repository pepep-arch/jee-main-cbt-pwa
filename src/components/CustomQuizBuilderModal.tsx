import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Layers, Play, Search, X } from 'lucide-react';
import type { ExamAttempt, QuestionType, TestPaper } from '../types/exam';
import {
  buildCustomPracticePaper,
  collectQuestionBank,
  filterQuestionBank,
  type CustomQuizFilter,
} from '../utils/quizBuilder';
import { registerOverlayBackHandler } from '../utils/historyNav';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface CustomQuizBuilderModalProps {
  papers: TestPaper[];
  attempts: ExamAttempt[];
  onClose: () => void;
  onStartQuizPaper: (paper: TestPaper) => void;
}

const QUESTION_TYPES: QuestionType[] = ['MCQ', 'MSQ', 'NUMERICAL', 'TEXT'];
const COUNT_OPTIONS = [5, 10, 15, 20, 30, 0] as const;

export const CustomQuizBuilderModal: React.FC<CustomQuizBuilderModalProps> = ({
  papers,
  attempts,
  onClose,
  onStartQuizPaper,
}) => {
  const [mode, setMode] = useState<CustomQuizFilter['mode']>('all');
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [selectedChapterKeys, setSelectedChapterKeys] = useState<string[]>([]);
  const [selectedTypes, setSelectedTypes] = useState<QuestionType[]>([]);
  const [chapterQuery, setChapterQuery] = useState('');
  const [count, setCount] = useState<number>(15);
  const [timerMode, setTimerMode] = useState<'untimed' | '2min' | '3min'>('2min');
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(true);

  useEffect(() => {
    const unregister = registerOverlayBackHandler('custom-quiz-builder', onClose);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const bank = useMemo(() => collectQuestionBank(papers, attempts), [papers, attempts]);

  const availableSubjects = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of bank) {
      map.set(item.subject, (map.get(item.subject) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [bank]);

  const availableTypes = useMemo(() => {
    const set = new Set<QuestionType>();
    for (const item of bank) set.add(item.type);
    return QUESTION_TYPES.filter((t) => set.has(t));
  }, [bank]);

  const availableChapters = useMemo(() => {
    const subjSet = new Set(selectedSubjects);
    const map = new Map<string, { key: string; label: string; count: number; weakCount: number }>();
    for (const item of bank) {
      if (!item.chapterKey) continue;
      if (subjSet.size > 0 && !subjSet.has(item.subject)) continue;
      const cur = map.get(item.chapterKey) ?? {
        key: item.chapterKey,
        label: item.chapter,
        count: 0,
        weakCount: 0,
      };
      cur.count += 1;
      if (item.isWeak) cur.weakCount += 1;
      map.set(item.chapterKey, cur);
    }
    const needle = chapterQuery.trim().toLowerCase();
    return Array.from(map.values())
      .filter((ch) => !needle || ch.label.toLowerCase().includes(needle))
      .sort((a, b) => b.weakCount - a.weakCount || b.count - a.count || a.label.localeCompare(b.label));
  }, [bank, selectedSubjects, chapterQuery]);

  const matched = useMemo(
    () =>
      filterQuestionBank(bank, {
        mode,
        subjects: selectedSubjects,
        chapterKeys: selectedChapterKeys,
        types: selectedTypes,
      }),
    [bank, mode, selectedSubjects, selectedChapterKeys, selectedTypes]
  );

  const launchCount = count === 0 ? matched.length : Math.min(count, matched.length);
  const weakTotal = useMemo(() => bank.filter((q) => q.isWeak).length, [bank]);

  const toggleItem = <T extends string>(list: T[], val: T, setter: (next: T[]) => void) => {
    setError(null);
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const handleLaunch = () => {
    setError(null);
    try {
      const durationMinutes =
        timerMode === 'untimed'
          ? null
          : timerMode === '3min'
            ? Math.max(5, launchCount * 3)
            : Math.max(5, launchCount * 2);
      const paper = buildCustomPracticePaper(bank, {
        mode,
        subjects: selectedSubjects,
        chapterKeys: selectedChapterKeys,
        types: selectedTypes,
        count,
        durationMinutes,
        shuffle: true,
      });
      onClose();
      onStartQuizPaper(paper);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not build quiz.');
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0F172A]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Custom Quiz Builder"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 border-b border-[#EEF2F8] px-5 pt-4 pb-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
              <Layers className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-[#0F172A]">Custom Quiz Builder</h2>
              <p className="text-xs text-[#64748B]">
                Mix chapters &amp; weak topics from {papers.length} local paper{papers.length === 1 ? '' : 's'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close custom quiz builder"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-4 px-5 py-4">
          {bank.length === 0 ? (
            <div className="rounded-2xl bg-[#F8FAFC] p-5 text-center text-xs text-[#64748B]">
              Import at least one Test Paper (.json) first to build custom chapter or weak-topic quizzes.
            </div>
          ) : (
            <>
              {/* Source Mode */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#64748B]">Question Pool</p>
                <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#EEF2F8] p-1">
                  {(
                    [
                      { id: 'all', label: `All (${bank.length})` },
                      { id: 'weak_only', label: `Weak (${weakTotal})` },
                      { id: 'unseen_only', label: 'Unseen' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={mode === opt.id}
                      onClick={() => {
                        setError(null);
                        setMode(opt.id);
                      }}
                      className={`min-h-[38px] rounded-xl px-1.5 text-[11px] font-semibold transition-all sm:text-xs ${
                        mode === opt.id
                          ? 'bg-white text-[#2563EB] shadow-2xs'
                          : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Subjects */}
              {availableSubjects.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-[#64748B]">Subjects (optional)</p>
                    {selectedSubjects.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSubjects([]);
                          setSelectedChapterKeys([]);
                        }}
                        className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {availableSubjects.map(([subj, qty]) => {
                      const active = selectedSubjects.includes(subj);
                      return (
                        <button
                          key={subj}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleItem(selectedSubjects, subj, setSelectedSubjects)}
                          className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                              : 'border-[#DCE5F2] bg-white text-[#475569]'
                          }`}
                        >
                          {subj} <span className="font-mono text-[10px] opacity-70">{qty}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Chapters */}
              {availableChapters.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#64748B]">
                      Chapters ({selectedChapterKeys.length === 0 ? 'All' : `${selectedChapterKeys.length} selected`})
                    </p>
                    {selectedChapterKeys.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedChapterKeys([])}
                        className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {availableChapters.length > 6 && (
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={chapterQuery}
                        onChange={(e) => setChapterQuery(e.target.value)}
                        placeholder="Filter chapters..."
                        aria-label="Filter chapters"
                        className="w-full rounded-xl border border-[#CBD5E1] bg-white py-2 pl-8 pr-3 text-xs text-[#0F172A]"
                      />
                    </div>
                  )}
                  <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-0.5">
                    {availableChapters.map((ch) => {
                      const active = selectedChapterKeys.includes(ch.key);
                      return (
                        <button
                          key={ch.key}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            toggleItem(selectedChapterKeys, ch.key, setSelectedChapterKeys)
                          }
                          className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            active
                              ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                              : 'border-[#E6ECF5] bg-[#F8FAFC] text-[#475569]'
                          }`}
                        >
                          {ch.label}
                          <span className="ml-1 font-mono text-[10px] opacity-70">{ch.count}</span>
                          {ch.weakCount > 0 && (
                            <span className="ml-1 text-[#DC2626]">•</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Question Types */}
              {availableTypes.length > 1 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#64748B]">Question Types</p>
                  <div className="flex flex-wrap gap-1.5">
                    {availableTypes.map((type) => {
                      const active = selectedTypes.includes(type);
                      return (
                        <button
                          key={type}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleItem(selectedTypes, type, setSelectedTypes)}
                          className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                              : 'border-[#DCE5F2] bg-white text-[#475569]'
                          }`}
                        >
                          {type}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Count */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#64748B]">Question Count</p>
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                  {COUNT_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={count === opt}
                      onClick={() => setCount(opt)}
                      className={`min-h-[38px] rounded-xl border font-mono text-xs font-bold transition-colors ${
                        count === opt
                          ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                          : 'border-[#E6ECF5] bg-white text-[#475569]'
                      }`}
                    >
                      {opt === 0 ? 'All' : opt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Timer */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#64748B]">Suggested Timer</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'untimed', label: 'Untimed' },
                      { id: '2min', label: '2m / Q' },
                      { id: '3min', label: '3m / Q' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={timerMode === opt.id}
                      onClick={() => setTimerMode(opt.id)}
                      className={`min-h-[38px] rounded-xl border text-xs font-semibold transition-colors ${
                        timerMode === opt.id
                          ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                          : 'border-[#E6ECF5] bg-white text-[#475569]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#475569]">
                Matching questions:{' '}
                <strong className="font-mono text-[#0F172A] tabular-nums">{matched.length}</strong>
                {matched.length > 0 && launchCount < matched.length
                  ? ` · will pick ${launchCount} shuffled questions`
                  : ''}
              </div>

              {error && (
                <p className="rounded-xl bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#DC2626]">
                  {error}
                </p>
              )}
            </>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 border-t border-[#EEF2F8] bg-white px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={launchCount === 0}
            onClick={handleLaunch}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_8px_18px_-6px_rgba(37,99,235,0.5)] transition-colors hover:bg-[#1E3A8A] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
            Configure &amp; Start Quiz ({launchCount} Qs)
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
