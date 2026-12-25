import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Search } from 'lucide-react';
import type { OfflineTestAnalysis, SyllabusChapterStatus } from '../types/exam';
import type { CrossAttemptAnalytics } from '../utils/analytics';
import {
  JEE_MAIN_SYLLABUS,
  type SyllabusSubject,
  buildSyllabusKey,
  canonicalSyllabusSubject,
} from '../utils/syllabus';

interface SyllabusTrackerProps {
  analytics: CrossAttemptAnalytics;
  offlineAnalyses?: OfflineTestAnalysis[];
  chapterStatusMap: Record<string, SyllabusChapterStatus>;
  onChangeChapterStatus: (key: string, status: SyllabusChapterStatus) => void;
  onPracticeChapter: (subject: string, chapter: string) => void;
  onBackToOverall: () => void;
}

const CORE_SUBJECTS: Array<Exclude<SyllabusSubject, 'Other'>> = [
  'Physics',
  'Chemistry',
  'Mathematics',
];

const STATUS_OPTIONS: Array<{
  id: SyllabusChapterStatus;
  label: string;
  activeClass: string;
}> = [
  {
    id: 'not_started',
    label: 'To Do',
    activeClass: 'bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]',
  },
  {
    id: 'revising',
    label: 'Revising',
    activeClass: 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]',
  },
  {
    id: 'confident',
    label: 'Confident',
    activeClass: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]',
  },
];

interface MergedChapterItem {
  key: string;
  subject: string;
  syllabusSubject: SyllabusSubject;
  chapter: string;
  accuracy: number | null;
  attempted: number;
  wrong: number;
  isCustomFromMock: boolean;
}

interface StatAccum {
  correct: number;
  wrong: number;
  partial: number;
  weightedAccSum: number;
  weightedAccCount: number;
  chapter: string;
  rawSubject: string;
}

export const SyllabusTracker: React.FC<SyllabusTrackerProps> = ({
  analytics,
  offlineAnalyses = [],
  chapterStatusMap,
  onChangeChapterStatus,
  onPracticeChapter,
  onBackToOverall,
}) => {
  const [activeSubject, setActiveSubject] = useState<SyllabusSubject>('Physics');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SyllabusChapterStatus>('all');

  const mergedBySubject = useMemo(() => {
    const out: Record<SyllabusSubject, MergedChapterItem[]> = {
      Physics: [],
      Chemistry: [],
      Mathematics: [],
      Other: [],
    };
    const seen = new Set<string>();
    const statsByKey = new Map<string, StatAccum>();

    const addStat = (params: {
      subject: string;
      chapter: string;
      correct: number;
      wrong: number;
      partial: number;
      accuracy: number;
      fallbackWeight?: number;
    }) => {
      const k = buildSyllabusKey(params.subject, params.chapter);
      if (!k || k.endsWith('::')) return;
      const att = params.correct + params.wrong + params.partial;
      const prev = statsByKey.get(k);
      if (prev) {
        prev.correct += params.correct;
        prev.wrong += params.wrong;
        prev.partial += params.partial;
        if (att > 0) {
          prev.weightedAccSum += params.accuracy * att;
          prev.weightedAccCount += att;
        } else if (params.fallbackWeight && params.fallbackWeight > 0) {
          prev.weightedAccSum += params.accuracy * params.fallbackWeight;
          prev.weightedAccCount += params.fallbackWeight;
        }
      } else {
        const w = att > 0 ? att : params.fallbackWeight ?? 0;
        statsByKey.set(k, {
          correct: params.correct,
          wrong: params.wrong,
          partial: params.partial,
          weightedAccSum: w > 0 ? params.accuracy * w : 0,
          weightedAccCount: w,
          chapter: params.chapter,
          rawSubject: params.subject,
        });
      }
    };

    for (const row of analytics.chapterRows) {
      addStat({
        subject: row.subject,
        chapter: row.chapter,
        correct: row.correct,
        wrong: row.wrong,
        partial: row.partial,
        accuracy: row.accuracy,
      });
    }

    for (const off of offlineAnalyses) {
      for (const ch of off.chapters) {
        const c = ch.correct ?? 0;
        const w = ch.wrong ?? 0;
        const att = c + w;
        addStat({
          subject: ch.subject,
          chapter: ch.chapter,
          correct: c,
          wrong: w,
          partial: 0,
          accuracy: ch.accuracy,
          fallbackWeight: att === 0 && Number.isFinite(ch.accuracy) ? 1 : 0,
        });
      }
    }

    const computeMergedAcc = (stat: StatAccum | undefined): { accuracy: number | null; attempted: number; wrong: number } => {
      if (!stat) return { accuracy: null, attempted: 0, wrong: 0 };
      const attempted = stat.correct + stat.wrong + stat.partial;
      if (attempted > 0) {
        return {
          accuracy: Number(((stat.correct / attempted) * 100).toFixed(1)),
          attempted,
          wrong: stat.wrong,
        };
      }
      if (stat.weightedAccCount > 0) {
        return {
          accuracy: Number((stat.weightedAccSum / stat.weightedAccCount).toFixed(1)),
          attempted: 0,
          wrong: stat.wrong,
        };
      }
      return { accuracy: null, attempted: 0, wrong: stat.wrong };
    };

    for (const subj of CORE_SUBJECTS) {
      for (const chapter of JEE_MAIN_SYLLABUS[subj]) {
        const key = buildSyllabusKey(subj, chapter);
        seen.add(key);
        const merged = computeMergedAcc(statsByKey.get(key));
        out[subj].push({
          key,
          subject: subj,
          syllabusSubject: subj,
          chapter,
          accuracy: merged.accuracy,
          attempted: merged.attempted,
          wrong: merged.wrong,
          isCustomFromMock: false,
        });
      }
    }

    for (const [key, stat] of statsByKey.entries()) {
      if (seen.has(key)) continue;
      seen.add(key);
      const syllabusSubject = canonicalSyllabusSubject(stat.rawSubject);
      const merged = computeMergedAcc(stat);
      out[syllabusSubject].push({
        key,
        subject: syllabusSubject === 'Other' ? stat.rawSubject : syllabusSubject,
        syllabusSubject,
        chapter: stat.chapter,
        accuracy: merged.accuracy,
        attempted: merged.attempted,
        wrong: merged.wrong,
        isCustomFromMock: true,
      });
    }

    return out;
  }, [analytics.chapterRows, offlineAnalyses]);

  const visibleSubjects: SyllabusSubject[] = useMemo(
    () => (mergedBySubject.Other.length > 0 ? [...CORE_SUBJECTS, 'Other'] : CORE_SUBJECTS),
    [mergedBySubject.Other.length]
  );

  const safeActiveSubject: SyllabusSubject = visibleSubjects.includes(activeSubject)
    ? activeSubject
    : 'Physics';

  const totals = useMemo(() => {
    let total = 0;
    let confident = 0;
    let revising = 0;
    for (const subj of visibleSubjects) {
      for (const item of mergedBySubject[subj]) {
        total += 1;
        const st = chapterStatusMap[item.key] ?? 'not_started';
        if (st === 'confident') confident += 1;
        else if (st === 'revising') revising += 1;
      }
    }
    return {
      total,
      confident,
      revising,
      pct: total > 0 ? Math.round((confident / total) * 100) : 0,
    };
  }, [mergedBySubject, chapterStatusMap, visibleSubjects]);

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mergedBySubject[safeActiveSubject].filter((item) => {
      const st = chapterStatusMap[item.key] ?? 'not_started';
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (q && !item.chapter.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [mergedBySubject, safeActiveSubject, chapterStatusMap, statusFilter, query]);

  return (
    <div className="space-y-5 ui-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <button
            type="button"
            onClick={onBackToOverall}
            className="mb-1 inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Overall
          </button>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
            Syllabus &amp; Revision Tracker
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Track every JEE Main chapter beside your all-time mock &amp; offline accuracy
          </p>
        </div>

        <div className="app-card flex items-center gap-3 rounded-2xl px-4 py-2.5">
          <CheckCircle2 className="h-5 w-5 text-[#059669]" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
              {totals.confident}/{totals.total} confident ({totals.pct}%)
            </p>
            <p className="text-[11px] text-[#64748B]">
              {totals.revising} revising · syncs with Cloud Backup
            </p>
          </div>
        </div>
      </div>

      {/* Overall progress bar */}
      <div className="app-card rounded-3xl p-4 space-y-3">
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EEF2F8] flex">
          <div
            className="h-full bg-[#10B981] transition-all duration-300"
            style={{ width: `${totals.total > 0 ? (totals.confident / totals.total) * 100 : 0}%` }}
          />
          <div
            className="h-full bg-[#F59E0B] transition-all duration-300"
            style={{ width: `${totals.total > 0 ? (totals.revising / totals.total) * 100 : 0}%` }}
          />
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex w-fit max-w-full flex-wrap items-center rounded-2xl bg-[#EEF2F8] p-1 sm:rounded-full" role="tablist">
            {visibleSubjects.map((subj) => {
              const active = safeActiveSubject === subj;
              const items = mergedBySubject[subj];
              const done = items.filter((i) => (chapterStatusMap[i.key] ?? 'not_started') === 'confident').length;
              return (
                <button
                  key={subj}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveSubject(subj)}
                  className={`min-h-[36px] rounded-full px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active ? 'bg-[#2563EB] text-white shadow-xs' : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {subj === 'Mathematics' ? 'Maths' : subj}{' '}
                  <span className="font-mono text-[10px] opacity-85">
                    ({done}/{items.length})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-52 sm:flex-initial">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search chapter..."
                aria-label="Search syllabus chapters"
                className="w-full rounded-xl border border-[#DCE5F2] bg-white py-1.5 pl-8 pr-2.5 text-sm sm:text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | SyllabusChapterStatus)}
              aria-label="Filter syllabus status"
              className="rounded-xl border border-[#DCE5F2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155]"
            >
              <option value="all">All Status</option>
              <option value="not_started">To Do</option>
              <option value="revising">Revising</option>
              <option value="confident">Confident</option>
            </select>
          </div>
        </div>
      </div>

      {/* Chapter checklist — clean 2-column grid on iPad/tablet */}
      {visibleItems.length === 0 ? (
        <div className="app-card rounded-3xl p-8 text-center text-sm text-[#64748B]">
          No chapters match your search or filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {visibleItems.map((item) => {
            const currentStatus = chapterStatusMap[item.key] ?? 'not_started';
            const accColor =
              item.accuracy === null
                ? 'text-[#64748B]'
                : item.accuracy >= 75
                  ? 'text-[#059669]'
                  : item.accuracy >= 50
                    ? 'text-[#D97706]'
                    : 'text-[#DC2626]';
            return (
              <div
                key={item.key}
                className="app-card flex flex-col justify-between gap-3 rounded-2xl p-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold text-[#0F172A]">{item.chapter}</p>
                    {item.isCustomFromMock && (
                      <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[10px] font-semibold text-[#1E3A8A]">
                        From mocks
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                    {item.accuracy !== null ? (
                      <span className={`font-bold ${accColor}`}>
                        {Math.round(item.accuracy)}% mock acc
                        {item.attempted > 0 ? ` (${item.attempted} Qs)` : ''}
                      </span>
                    ) : (
                      <span className="text-[#94A3B8]">Not seen in mocks yet</span>
                    )}
                    {item.wrong > 0 && (
                      <button
                        type="button"
                        onClick={() => onPracticeChapter(item.subject, item.chapter)}
                        className="inline-flex items-center gap-0.5 font-sans text-[11px] font-semibold text-[#2563EB] hover:underline"
                      >
                        Practice {item.wrong} wrong
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div
                  className="grid grid-cols-3 gap-1.5"
                  role="group"
                  aria-label={`Status for ${item.chapter}`}
                >
                  {STATUS_OPTIONS.map((opt) => {
                    const active = currentStatus === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChangeChapterStatus(item.key, opt.id)}
                        className={`min-h-[40px] rounded-xl border px-2 text-[11px] font-bold transition-colors whitespace-nowrap ${
                          active
                            ? opt.activeClass
                            : 'border-[#EEF2F8] bg-white text-[#94A3B8] hover:border-[#CBD5E1] hover:text-[#475569]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
