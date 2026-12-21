import React, { useMemo, useState } from 'react';
import {
  ChevronRight,
  Clock,
  Cloud,
  HelpCircle,
  Layers,
  Loader2,
  Percent,
  RefreshCw,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import type { PublicPaperEntry, PyqCatalogEntry, TestPaper } from '../types/exam';
import { getPaperSubjects } from '../utils/scoring';

export type TestsSubView = 'local' | 'cloud' | 'pyqs';

interface TestsViewProps {
  subView: TestsSubView;
  papers: TestPaper[];
  pyqCatalog: PyqCatalogEntry[];
  publicPapers?: PublicPaperEntry[];
  loadingPublicPaperId?: string | null;
  pyqYears: readonly number[];
  cloudSignedIn: boolean;
  cloudEmail?: string | null;
  syncingCloud?: boolean;
  pyqCatalogIsLive?: boolean;
  onStartPaper: (paper: TestPaper) => void;
  onStartPublicPaper?: (entry: PublicPaperEntry) => void;
  onRequestDeletePaper: (paper: TestPaper) => void;
  onOpenImportPaper: () => void;
  onOpenCustomQuiz?: () => void;
  bookmarkedCount?: number;
  onOpenBookmarked?: () => void;
  onOpenProfileCloud: () => void;
  onSyncCloudNow?: () => void;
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
  publicPapers = [],
  loadingPublicPaperId = null,
  pyqYears,
  cloudSignedIn,
  cloudEmail,
  syncingCloud = false,
  pyqCatalogIsLive = false,
  onStartPaper,
  onStartPublicPaper,
  onRequestDeletePaper,
  onOpenImportPaper,
  onOpenCustomQuiz,
  bookmarkedCount = 0,
  onOpenBookmarked,
  onOpenProfileCloud,
  onSyncCloudNow,
}) => {
  const visiblePublicMocks = useMemo(
    () => publicPapers.filter((p) => !p.isHidden && p.category === 'public_mock'),
    [publicPapers]
  );
  const visiblePublicPyqs = useMemo(
    () => publicPapers.filter((p) => !p.isHidden && p.category === 'pyq'),
    [publicPapers]
  );

  const availableYears = useMemo(() => {
    const yearSet = new Set<number>(pyqYears);
    for (const item of pyqCatalog) yearSet.add(item.year);
    for (const item of visiblePublicPyqs) yearSet.add(item.year);
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [pyqYears, pyqCatalog, visiblePublicPyqs]);
  const [selectedYear, setSelectedYear] = useState<number>(availableYears[0] ?? 2026);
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

  const filteredPyqs = useMemo(() => {
    const seenIds = new Set<string>();
    const merged: Array<{
      id: string;
      year: number;
      title: string;
      badge: string;
      questionCount: number;
      durationMinutes: number;
      markingLabel: string;
      publicEntry?: PublicPaperEntry;
      paper?: TestPaper;
    }> = [];
    for (const pub of visiblePublicPyqs) {
      if (pub.year !== selectedYear) continue;
      seenIds.add(pub.id);
      merged.push({
        id: pub.id,
        year: pub.year,
        title: pub.title,
        badge: pub.badge,
        questionCount: pub.questionCount,
        durationMinutes: pub.durationMinutes,
        markingLabel: pub.markingLabel,
        publicEntry: pub,
        paper: pub.paper,
      });
    }
    for (const entry of pyqCatalog) {
      if (entry.year !== selectedYear || seenIds.has(entry.id)) continue;
      merged.push({
        id: entry.id,
        year: entry.year,
        title: entry.title,
        badge: entry.badge,
        questionCount: entry.questionCount,
        durationMinutes: entry.durationMinutes,
        markingLabel: entry.markingLabel,
        paper: entry.paper,
      });
    }
    return merged;
  }, [pyqCatalog, visiblePublicPyqs, selectedYear]);

  if (subView === 'pyqs') {
    const hasAnyPyqs = pyqCatalog.length > 0 || visiblePublicPyqs.length > 0;
    return (
      <div className="space-y-5 ui-fade-in">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
            Year-wise PYQs
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            {pyqCatalogIsLive
              ? 'Official papers synced live from developer'
              : hasAnyPyqs
                ? 'Synced papers available offline'
                : 'No live papers synced yet'}
          </p>
        </div>

        {/* Horizontal Year Filter Pills */}
        <div
          className="-mx-1 flex items-center gap-2.5 overflow-x-auto px-1 pt-1 pb-3"
          role="tablist"
          aria-label="Filter PYQs by year"
        >
          {availableYears.map((yr) => {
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
            <p className="text-sm font-semibold text-[#0F172A]">
              {hasAnyPyqs ? `No papers for ${selectedYear} yet` : 'No PYQ papers published yet'}
            </p>
            <p className="mt-1 text-xs text-[#64748B]">
              {hasAnyPyqs
                ? 'Check back after developer updates or choose another year above.'
                : 'Official shift papers published by the developer will appear here.'}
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
                  disabled={loadingPublicPaperId === entry.id}
                  onClick={() => {
                    if (entry.publicEntry && onStartPublicPaper) {
                      onStartPublicPaper(entry.publicEntry);
                    } else if (entry.paper) {
                      onStartPaper(entry.paper);
                    }
                  }}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-full bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_6px_16px_-4px_rgba(37,99,235,0.45)] transition-colors hover:bg-[#1E3A8A] disabled:opacity-60 whitespace-nowrap"
                >
                  {loadingPublicPaperId === entry.id ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Loading...
                    </>
                  ) : (
                    <>
                      Start Test
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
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
            Public developer papers &amp; your cross-device synced mocks
          </p>
        </div>

        {/* Public Papers (From Developer) — visible to everyone, including Local-mode guests */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-[#0F172A]">
              Public Papers (From Developer)
            </h2>
            <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-bold text-[#2563EB]">
              {visiblePublicMocks.length} Available
            </span>
          </div>

          {visiblePublicMocks.length === 0 ? (
            <div className="app-card rounded-3xl p-6 text-center">
              <p className="text-sm font-semibold text-[#0F172A]">No public mock series published yet</p>
              <p className="mt-1 text-xs text-[#64748B]">
                Developer-published mock tests will appear here automatically for everyone — no login needed.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visiblePublicMocks.map((entry) => {
                const isLoading = loadingPublicPaperId === entry.id;
                return (
                  <article
                    key={entry.id}
                    className="app-card flex flex-col justify-between gap-4 rounded-3xl p-5 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-block rounded-full bg-[#EFF6FF] px-3 py-0.5 text-[11px] font-bold tracking-wide text-[#2563EB]">
                          {entry.badge}
                        </span>
                        {entry.isChunked && (
                          <span className="text-[11px] font-medium text-[#64748B]">
                            {(entry.sizeBytes / (1024 * 1024)).toFixed(1)} MB · Offline Cached on Start
                          </span>
                        )}
                      </div>
                      <h3 className="font-display text-lg font-bold text-[#0F172A]">
                        {entry.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#64748B] font-mono tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          {entry.questionCount} Qs
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          {entry.durationMinutes > 0 ? `${entry.durationMinutes} min` : 'Untimed'}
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
                      disabled={isLoading}
                      onClick={() => onStartPublicPaper?.(entry)}
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-full bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_6px_16px_-4px_rgba(37,99,235,0.45)] transition-colors hover:bg-[#1E3A8A] disabled:opacity-60 whitespace-nowrap"
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          Downloading...
                        </>
                      ) : (
                        <>
                          Start Test
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Personal Firebase Cloud Sync Card */}
        <div className="app-card rounded-3xl p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
            <Cloud className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-3 font-display text-base font-bold text-[#0F172A]">
            {cloudSignedIn ? 'Personal Cloud Sync Active' : 'Sync Your Own Papers & History'}
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[#64748B]">
            {cloudSignedIn
              ? `Synced as ${cloudEmail ?? 'your account'}. Your papers, attempts, starred notes, and offline analyses stay backed up in Firestore.`
              : 'Optional: sign in inside Profile with Email & Password or Google to back up your personal papers and attempts across devices.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            {cloudSignedIn && onSyncCloudNow && (
              <button
                type="button"
                disabled={syncingCloud}
                onClick={onSyncCloudNow}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
              >
                {syncingCloud ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                )}
                {syncingCloud ? 'Syncing...' : 'Sync Now'}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenProfileCloud}
              className={`inline-flex min-h-[42px] items-center justify-center rounded-2xl px-4 py-2 text-xs font-semibold transition-colors ${
                cloudSignedIn
                  ? 'border border-[#DCE5F2] bg-white text-[#0F172A] hover:bg-[#F8FAFC]'
                  : 'bg-[#2563EB] text-white hover:bg-[#1E3A8A]'
              }`}
            >
              {cloudSignedIn ? 'Manage Account' : 'Open Profile & Sign In'}
            </button>
          </div>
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

      {onOpenCustomQuiz && papers.length > 0 && (
        <section className="app-card flex flex-col justify-between gap-3 rounded-3xl p-4 sm:flex-row sm:items-center sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
              <Layers className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-[#0F172A]">
                Custom Chapter &amp; Weak-Topic Quiz
              </p>
              <p className="text-xs text-[#64748B]">
                Mix questions across your imported papers by subject, chapter, type, or weak areas.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenCustomQuiz}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-full bg-[#EFF6FF] px-4 py-2 text-xs font-semibold text-[#2563EB] transition-colors hover:bg-[#DBEAFE] whitespace-nowrap"
          >
            Build Quiz
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </section>
      )}

      {onOpenBookmarked && bookmarkedCount > 0 && (
        <section className="app-card flex flex-col justify-between gap-3 rounded-3xl border-amber-200/80 bg-amber-50/40 p-4 sm:flex-row sm:items-center sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
              <Star className="h-5 w-5 fill-amber-400 text-amber-500" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-[#0F172A]">
                Bookmarked Questions ({bookmarkedCount})
              </p>
              <p className="text-xs text-[#64748B]">
                Filter your starred questions and private Markdown study notes in one place.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenBookmarked}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-full bg-amber-100 px-4 py-2 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-200/80 whitespace-nowrap"
          >
            View Starred
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </section>
      )}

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
