import React, { useMemo, useState } from 'react';
import {
  ChevronRight,
  Clock,
  Cloud,
  HelpCircle,
  Percent,
  Trash2,
  Upload,
} from 'lucide-react';
import type { PyqCatalogEntry, TestPaper } from '../types/exam';
import { getPaperSubjects } from '../utils/scoring';

export type TestsSubView = 'local' | 'cloud' | 'pyqs';

interface TestsViewProps {
  subView: TestsSubView;
  papers: TestPaper[];
  pyqCatalog: PyqCatalogEntry[];
  pyqYears: readonly number[];
  cloudSignedIn: boolean;
  onStartPaper: (paper: TestPaper) => void;
  onRequestDeletePaper: (paper: TestPaper) => void;
  onOpenImportPaper: () => void;
  onOpenProfileCloud: () => void;
}

function formatMarkingLabel(paper: TestPaper): string {
  const mcq = paper.markingScheme?.mcq;
  if (!mcq) return '+4/-1';
  const pos = mcq.correct >= 0 ? `+${mcq.correct}` : `${mcq.correct}`;
  const neg = mcq.wrong === 0 ? '0' : `${mcq.wrong}`;
  return `${pos}/${neg}`;
}

export const TestsView: React.FC<TestsViewProps> = ({
  subView,
  papers,
  pyqCatalog,
  pyqYears,
  cloudSignedIn,
  onStartPaper,
  onRequestDeletePaper,
  onOpenImportPaper,
  onOpenProfileCloud,
}) => {
  const [selectedYear, setSelectedYear] = useState<number>(pyqYears[0] ?? 2026);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');

  const categories = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of papers) {
      if (p.examType?.trim() && !seen.has(p.examType.trim())) {
        seen.add(p.examType.trim());
        out.push(p.examType.trim());
      }
    }
    return out;
  }, [papers]);

  const filteredLocalPapers = useMemo(() => {
    if (categoryFilter === 'All') return papers;
    return papers.filter((p) => p.examType?.trim() === categoryFilter);
  }, [papers, categoryFilter]);

  const filteredPyqs = useMemo(
    () => pyqCatalog.filter((item) => item.year === selectedYear),
    [pyqCatalog, selectedYear]
  );

  if (subView === 'pyqs') {
    return (
      <div className="space-y-5 ui-fade-in">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
            Year-wise PYQs
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Official papers uploaded by developer
          </p>
        </div>

        {/* Horizontal Year Filter Pills */}
        <div
          className="-mx-1 flex items-center gap-2.5 overflow-x-auto px-1 pt-1 pb-3"
          role="tablist"
          aria-label="Filter PYQs by year"
        >
          {pyqYears.map((yr) => {
            const active = yr === selectedYear;
            return (
              <button
                key={yr}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedYear(yr)}
                className={`min-h-[42px] shrink-0 rounded-full px-5 py-2 text-sm font-semibold transition-all tabular-nums ${
                  active
                    ? 'bg-[#2563EB] text-white shadow-[0_6px_16px_-4px_rgba(37,99,235,0.5)]'
                    : 'bg-[#EEF2F8] text-[#334155] hover:bg-[#E2E8F0]'
                }`}
              >
                {yr}
              </button>
            );
          })}
        </div>

        {filteredPyqs.length === 0 ? (
          <div className="app-card rounded-3xl p-8 text-center">
            <p className="text-sm font-semibold text-[#0F172A]">No papers for {selectedYear} yet</p>
            <p className="mt-1 text-xs text-[#64748B]">
              Check back after developer updates or choose another year above.
            </p>
          </div>
        ) : (
          <div className="space-y-3.5">
            {filteredPyqs.map((entry) => (
              <article
                key={entry.id}
                className="app-card flex flex-col justify-between gap-4 rounded-3xl p-5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-2">
                  <span className="inline-block rounded-full bg-[#EFF6FF] px-3 py-0.5 text-[11px] font-bold tracking-wide text-[#2563EB]">
                    {entry.badge}
                  </span>
                  <h2 className="font-display text-lg font-bold text-[#0F172A]">
                    {entry.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#64748B] font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      {entry.questionCount} Qs
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {entry.durationMinutes} min
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Percent className="h-3.5 w-3.5" aria-hidden="true" />
                      {entry.markingLabel}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onStartPaper(entry.paper)}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-full bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_6px_16px_-4px_rgba(37,99,235,0.45)] transition-colors hover:bg-[#1E3A8A] whitespace-nowrap"
                >
                  Start Test
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </article>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (subView === 'cloud') {
    return (
      <div className="space-y-5 ui-fade-in">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
            Cloud Papers
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Papers synced across your devices
          </p>
        </div>

        <div className="app-card rounded-3xl p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
            <Cloud className="h-7 w-7" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-lg font-bold text-[#0F172A]">
            {cloudSignedIn ? 'Ready for Live Cloud Sync' : 'Cloud Sync Not Connected'}
          </h2>
          <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-[#64748B]">
            Live cross-device paper sync via Supabase will connect in Phase 2. Your local papers remain safe and offline-ready in Tests → Local.
          </p>
          <button
            type="button"
            onClick={onOpenProfileCloud}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-2xl bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
          >
            Open Profile &amp; Storage Mode
          </button>
        </div>
      </div>
    );
  }

  // Local papers (Ref: NO permanent Schema Templates & Sample Files card!)
  return (
    <div className="space-y-5 ui-fade-in">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
            Local Papers
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Saved offline on this device ({papers.length})
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenImportPaper}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] sm:text-sm whitespace-nowrap"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          Import Paper
        </button>
      </div>

      {categories.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter local papers">
          {(['All', ...categories] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`min-h-[38px] shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                categoryFilter === cat
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-[#EEF2F8] text-[#334155] hover:bg-[#E2E8F0]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {filteredLocalPapers.length === 0 ? (
        <div className="app-card rounded-3xl p-8 text-center">
          <p className="text-sm font-semibold text-[#0F172A]">
            {papers.length === 0 ? 'No local papers imported yet' : `No papers match "${categoryFilter}"`}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Tap Import in the top bar to upload a Test Paper (.json) file.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredLocalPapers.map((paper) => {
            const subjects = getPaperSubjects(paper);
            const durText =
              paper.durationMinutes && paper.durationMinutes > 0
                ? `${paper.durationMinutes} min`
                : 'Untimed';
            return (
              <article
                key={paper.testId}
                className="app-card flex flex-col justify-between gap-4 rounded-3xl p-5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[#2563EB]">
                      {paper.examType || 'LOCAL PAPER'}
                    </span>
                    {subjects.length > 0 && (
                      <>
                        <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
                        <span className="text-xs text-[#64748B]">{subjects.join(', ')}</span>
                      </>
                    )}
                  </div>
                  <h2 className="font-display text-lg font-bold text-[#0F172A]">
                    {paper.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#64748B] font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      {paper.questions.length} Qs
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {durText}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Percent className="h-3.5 w-3.5" aria-hidden="true" />
                      {formatMarkingLabel(paper)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onStartPaper(paper)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] whitespace-nowrap"
                  >
                    Start Test
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete paper ${paper.title}`}
                    onClick={() => onRequestDeletePaper(paper)}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#FEE2E2] bg-white text-[#EF4444] transition-colors hover:bg-[#FEF2F2]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
