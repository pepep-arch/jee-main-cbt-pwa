import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  LayoutGrid,
  MessageSquare,
  Tag,
  Trophy,
  XCircle,
} from 'lucide-react';
import type {
  CustomFolder,
  CustomFolderItem,
  FolderColorKey,
  MistakeMeta,
  OfflineAnalysisQuestion,
  OfflineTestAnalysis,
  QuestionResultStatus,
  StarRating,
} from '../types/exam';
import {
  buildFolderCountByMetaId,
  buildFolderItemFromOfflineQuestion,
} from '../utils/customFolders';
import {
  buildMistakeMetaId,
  matchesStarRatingFilter,
  normalizeMistakeReasonTag,
  resolveStarRating,
  type StarRatingFilter,
} from '../utils/mistakeNotebook';
import { markdownToSafeHtml } from '../utils/studyNotes';
import { AddToFolderSheet } from './AddToFolderSheet';
import { FolderIconButton, LongPressQuestionCard } from './FolderCardWrapper';
import { MathContent } from './MathContent';
import type { SolutionFilter } from './SolutionInterface';
import { StarRatingPicker } from './StarRatingPicker';

interface OfflineAttemptReviewProps {
  offline: OfflineTestAnalysis;
  mistakeMeta?: MistakeMeta[];
  onSaveMistakeMeta?: (meta: MistakeMeta) => Promise<void>;
  customFolders?: CustomFolder[];
  onCreateCustomFolder?: (params: { name: string; color: FolderColorKey }) => Promise<CustomFolder>;
  onSaveQuestionToFolders?: (item: CustomFolderItem, selectedFolderIds: string[]) => Promise<void>;
  onBackToDashboard: () => void;
  onOpenSolutionViewer?: (initialQuestionIndex?: number, initialFilter?: SolutionFilter) => void;
}

const CANONICAL_SUBJECT_ORDER = ['Physics', 'Chemistry', 'Mathematics'];

function normalizeAnswerTokens(val: string | undefined, isMulti: boolean): Set<string> {
  if (!val) return new Set();
  const parts = isMulti ? val.split(',') : [val];
  return new Set(parts.map((s) => s.trim().toUpperCase()).filter(Boolean));
}

function readBenchmarkValue(val: unknown): string | null {
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  if (typeof val === 'string' && val.trim()) return val.trim();
  return null;
}

function hasRichSolution(html: string | undefined): boolean {
  if (!html) return false;
  const trimmed = html.trim();
  if (!trimmed) return false;
  return !/^solution not provided\.?$/i.test(trimmed);
}

export const OfflineAttemptReview: React.FC<OfflineAttemptReviewProps> = ({
  offline,
  mistakeMeta = [],
  onSaveMistakeMeta,
  customFolders = [],
  onCreateCustomFolder,
  onSaveQuestionToFolders,
  onBackToDashboard,
  onOpenSolutionViewer,
}) => {
  const [subjectFilter, setSubjectFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'starred' | QuestionResultStatus>('All');
  const [starFilter, setStarFilter] = useState<StarRatingFilter>('all');
  const [visibleCount, setVisibleCount] = useState(25);
  useEffect(() => {
    setVisibleCount(25);
  }, [subjectFilter, statusFilter, starFilter, offline.id]);
  const [expandedSolutionIds, setExpandedSolutionIds] = useState<Set<string>>(new Set());
  const [folderSheetItem, setFolderSheetItem] = useState<CustomFolderItem | null>(null);
  const canUseFolders = Boolean(onCreateCustomFolder && onSaveQuestionToFolders);
  const folderCounts = useMemo(() => buildFolderCountByMetaId(customFolders), [customFolders]);

  const questions = useMemo(() => offline.questions ?? [], [offline.questions]);

  const questionIndexByMetaId = useMemo(() => {
    const map = new Map<string, number>();
    questions.forEach((oq, idx) => {
      const testId = oq.testId?.trim() || offline.id;
      map.set(buildMistakeMetaId(testId, oq.questionId), idx);
    });
    return map;
  }, [questions, offline.id]);

  const mistakeMetaMap = useMemo(() => {
    const map = new Map<string, MistakeMeta>();
    for (const m of mistakeMeta) {
      map.set(m.metaId, m);
    }
    return map;
  }, [mistakeMeta]);

  const getQuestionMetaId = (oq: OfflineAnalysisQuestion): string => {
    const testId = oq.testId?.trim() || offline.id;
    return buildMistakeMetaId(testId, oq.questionId);
  };

  const getQuestionStarRating = (oq: OfflineAnalysisQuestion): StarRating => {
    const saved = mistakeMetaMap.get(getQuestionMetaId(oq));
    if (saved) return resolveStarRating(saved);
    return resolveStarRating(oq);
  };

  const isQuestionStarred = (oq: OfflineAnalysisQuestion): boolean =>
    getQuestionStarRating(oq) > 0;

  const setStarRatingForQuestion = (oq: OfflineAnalysisQuestion, nextRating: StarRating) => {
    if (!onSaveMistakeMeta) return;
    const testId = oq.testId?.trim() || offline.id;
    const metaId = buildMistakeMetaId(testId, oq.questionId);
    const existing = mistakeMetaMap.get(metaId);
    const nextReasonTag = existing ? existing.reasonTag : oq.reasonTag;
    const nextRemark = existing ? existing.remark : oq.remark;
    const nextNote = existing ? existing.note : (oq.remark ?? '');

    void onSaveMistakeMeta({
      metaId,
      testId,
      questionId: oq.questionId,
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
    }).catch(() => {
      // Parent handles feedback on storage write failure.
    });
  };

  const toggleSolution = (qKey: string) => {
    setExpandedSolutionIds((prev) => {
      const next = new Set(prev);
      if (next.has(qKey)) next.delete(qKey);
      else next.add(qKey);
      return next;
    });
  };

  const subjectOptions = useMemo(() => {
    const found = new Map<string, string>();
    for (const s of CANONICAL_SUBJECT_ORDER) {
      found.set(s.toLowerCase(), s);
    }
    for (const q of questions) {
      const label = (q.subject || 'General').trim();
      const lower = label.toLowerCase();
      if (!found.has(lower)) {
        found.set(lower, label);
      }
    }
    // Always keep Physics, Chemistry, Mathematics available, plus any extra subjects in the test
    const canonicalKeys = new Set(CANONICAL_SUBJECT_ORDER.map((s) => s.toLowerCase()));
    const extras = Array.from(found.entries())
      .filter(([k]) => !canonicalKeys.has(k))
      .map(([, v]) => v);
    return ['All', ...CANONICAL_SUBJECT_ORDER, ...extras];
  }, [questions]);

  const counts = useMemo(() => {
    let correct = 0;
    let wrong = 0;
    let unattempted = 0;
    let partial = 0;
    let starred = 0;
    for (const q of questions) {
      if (q.status === 'correct') correct += 1;
      else if (q.status === 'wrong') wrong += 1;
      else if (q.status === 'partial') partial += 1;
      else unattempted += 1;
      if (isQuestionStarred(q)) starred += 1;
    }
    return { correct, wrong, unattempted, partial, starred };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questions, mistakeMetaMap, offline.id]);

  const filteredQuestions = useMemo(() => {
    const list = questions.filter((q) => {
      if (subjectFilter !== 'All') {
        if ((q.subject || '').trim().toLowerCase() !== subjectFilter.toLowerCase()) return false;
      }
      if (statusFilter === 'starred') {
        return matchesStarRatingFilter(getQuestionStarRating(q), starFilter);
      }
      if (statusFilter !== 'All' && q.status !== statusFilter) return false;
      return true;
    });
    if (statusFilter === 'starred') {
      return [...list].sort(
        (a, b) => getQuestionStarRating(b) - getQuestionStarRating(a) || (a.qNo ?? 0) - (b.qNo ?? 0)
      );
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questions, subjectFilter, statusFilter, starFilter, mistakeMetaMap, offline.id]);

  const scorePercent =
    offline.maxMarks > 0 ? ((offline.totalScore / offline.maxMarks) * 100).toFixed(1) : '0.0';

  const displayCorrect = offline.totalCorrect ?? counts.correct;
  const displayWrong = offline.totalWrong ?? counts.wrong;
  const displayUnattempted = offline.totalUnattempted ?? counts.unattempted;

  const classRank = readBenchmarkValue(offline.rank ?? offline.rawData?.classRank);
  const classTopperScore = readBenchmarkValue(offline.rawData?.classTopperScore);

  const summaryText = offline.overallSummary?.trim() || '';
  const notesText = offline.notes?.trim() || '';
  const teacherNoteText = offline.teacherNote?.trim() || '';

  const subtitleParts = [offline.examType, offline.className, offline.batch]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean);

  const statusFilterOptions: Array<{ id: 'All' | 'starred' | QuestionResultStatus; label: string }> = [
    { id: 'All', label: `All (${questions.length})` },
    { id: 'correct', label: `Correct (${counts.correct})` },
    ...(counts.partial > 0 ? [{ id: 'partial' as const, label: `Partial (${counts.partial})` }] : []),
    { id: 'wrong', label: `Wrong (${counts.wrong})` },
    { id: 'unattempted', label: `Unattempted (${counts.unattempted})` },
    {
      id: 'starred',
      label: counts.starred > 0 ? `★ Starred (${counts.starred})` : '★ Starred',
    },
  ];

  return (
    <div className="min-h-[100dvh] bg-[#F4F6F8] pb-[calc(3rem+env(safe-area-inset-bottom))]">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white pt-[var(--safe-top)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 py-3.5 pl-[max(1rem,var(--safe-left))] pr-[max(1rem,var(--safe-right))] sm:pl-[max(1.5rem,var(--safe-left))] sm:pr-[max(1.5rem,var(--safe-right))]">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onBackToDashboard}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Dashboard
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-sm font-bold text-slate-900 sm:text-base">
                  {offline.title}
                </h1>
                <span className="inline-flex shrink-0 items-center rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#059669]">
                  Offline
                </span>
              </div>
              {subtitleParts.length > 0 && (
                <p className="truncate text-[11px] font-semibold text-[#1E3A8A]">
                  {subtitleParts.join(' · ')}
                </p>
              )}
            </div>
          </div>

          <div className="text-right font-mono text-xs text-slate-500 tabular-nums">
            {new Date(offline.testDate).toLocaleDateString(undefined, { dateStyle: 'medium' })}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        {/* Scorecard Summary Card */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Offline Test Scorecard
              </p>
              <div className="mt-1 flex flex-wrap items-baseline gap-2.5 font-mono tabular-nums">
                <span className="text-3xl font-bold text-[#1E3A8A] sm:text-4xl">
                  {offline.totalScore}
                </span>
                <span className="text-base font-semibold text-slate-400">
                  / {offline.maxMarks}
                </span>
                <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-xs font-bold text-[#2563EB]">
                  {scorePercent}%
                </span>
              </div>
              {onOpenSolutionViewer && questions.length > 0 && (
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => onOpenSolutionViewer(0)}
                    className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#4338CA] whitespace-nowrap"
                  >
                    <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden="true" />
                    View Solutions in Test UI
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-center">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Accuracy
                </p>
                <p className="font-mono text-sm font-bold text-[#10B981] tabular-nums">
                  {Number.isFinite(offline.accuracy) ? offline.accuracy.toFixed(1) : '0.0'}%
                </p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-center">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                  Correct
                </p>
                <p className="font-mono text-sm font-bold text-[#16A34A] tabular-nums">
                  {displayCorrect}
                </p>
              </div>
              <div className="rounded-lg border border-red-200 bg-red-50/70 px-3.5 py-2 text-center">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-red-700">
                  Wrong
                </p>
                <p className="font-mono text-sm font-bold text-[#DC2626] tabular-nums">
                  {displayWrong}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-center">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Unattempted
                </p>
                <p className="font-mono text-sm font-bold text-slate-700 tabular-nums">
                  {displayUnattempted}
                </p>
              </div>
            </div>
          </div>

          {/* Optional Class Benchmark */}
          {(classRank || classTopperScore) && (
            <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4">
              {classRank && (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">
                  <Trophy className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                  <span>Class Rank:</span>
                  <span className="font-mono font-bold tabular-nums">{classRank}</span>
                </div>
              )}
              {classTopperScore && (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A]">
                  <Award className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                  <span>Topper Score:</span>
                  <span className="font-mono font-bold tabular-nums">
                    {classTopperScore}
                    {offline.maxMarks > 0 && !classTopperScore.includes('/')
                      ? ` / ${offline.maxMarks}`
                      : ''}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Subject-wise Breakdown */}
          {Array.isArray(offline.subjects) && offline.subjects.length > 0 && (
            <div className="mt-5 overflow-x-auto border-t border-slate-100 pt-4">
              <p className="mb-2.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                Subject-wise Breakdown
              </p>
              <table className="w-full min-w-[440px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3">Subject</th>
                    <th className="py-2 px-2 text-right">Score</th>
                    <th className="py-2 px-2 text-right">Accuracy</th>
                    <th className="py-2 px-2 text-right">Correct</th>
                    <th className="py-2 px-2 text-right">Wrong</th>
                    <th className="py-2 pl-2 text-right">Unattempted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {offline.subjects.map((sub) => (
                    <tr key={sub.subject}>
                      <td className="py-2.5 pr-3 font-sans font-semibold text-slate-900">
                        {sub.subject}
                      </td>
                      <td className="py-2.5 px-2 text-right font-bold text-[#1E3A8A]">
                        {sub.score} / {sub.maxMarks}
                      </td>
                      <td className="py-2.5 px-2 text-right font-semibold text-[#10B981]">
                        {Number.isFinite(sub.accuracy) ? sub.accuracy.toFixed(1) : '0.0'}%
                      </td>
                      <td className="py-2.5 px-2 text-right text-[#16A34A]">
                        {sub.correct ?? '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right text-[#DC2626]">
                        {sub.wrong ?? '—'}
                      </td>
                      <td className="py-2.5 pl-2 text-right text-slate-500">
                        {sub.unattempted ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Optional Summary / Notes / Teacher Note */}
          {(summaryText || notesText || teacherNoteText) && (
            <div className="mt-5 space-y-2.5 border-t border-slate-100 pt-4 text-xs text-slate-700">
              {summaryText && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                  <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Summary
                  </p>
                  <p className="leading-relaxed whitespace-pre-wrap">{summaryText}</p>
                </div>
              )}
              {notesText && (
                <div className="rounded-lg border border-blue-200 bg-blue-50/50 px-3.5 py-2.5">
                  <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[#1E3A8A]">
                    Notes
                  </p>
                  <p className="leading-relaxed whitespace-pre-wrap">{notesText}</p>
                </div>
              )}
              {teacherNoteText && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3.5 py-2.5">
                  <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-amber-800">
                    Teacher Note
                  </p>
                  <p className="leading-relaxed whitespace-pre-wrap">{teacherNoteText}</p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Questions & Solutions */}
        <section className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Questions &amp; Solutions ({questions.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Showing {filteredQuestions.length} of {questions.length} question
                  {questions.length === 1 ? '' : 's'}
                </p>
              </div>
              {questions.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                  {onOpenSolutionViewer && (
                    <button
                      type="button"
                      onClick={() => {
                        const mappedFilter: SolutionFilter =
                          statusFilter === 'All' ? 'all' : statusFilter;
                        const firstFilteredIdx =
                          filteredQuestions.length > 0
                            ? (questionIndexByMetaId.get(getQuestionMetaId(filteredQuestions[0])) ?? 0)
                            : 0;
                        onOpenSolutionViewer(firstFilteredIdx, mappedFilter);
                      }}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-indigo-200 bg-[#EEF2FF] px-3 py-1.5 text-xs font-bold text-[#4F46E5] transition-colors hover:bg-indigo-100 whitespace-nowrap"
                    >
                      <LayoutGrid className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      View Solutions in Test UI
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const allIds = filteredQuestions.map(
                        (q) => getQuestionMetaId(q)
                      );
                      const allOpen =
                        allIds.length > 0 && allIds.every((id) => expandedSolutionIds.has(id));
                      if (allOpen) {
                        setExpandedSolutionIds(new Set());
                      } else {
                        setExpandedSolutionIds(new Set(allIds));
                      }
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                  >
                    {filteredQuestions.length > 0 &&
                    filteredQuestions.every((q) =>
                      expandedSolutionIds.has(getQuestionMetaId(q))
                    )
                      ? 'Collapse Solutions'
                      : 'Expand Solutions'}
                  </button>
                </div>
              )}
            </div>

            {/* Subject Filter Pills */}
            <div className="mt-4 flex flex-wrap items-center gap-1.5">
              {subjectOptions.map((subj) => {
                const active = subjectFilter === subj;
                return (
                  <button
                    key={subj}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSubjectFilter(subj)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#1E3A8A] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {subj}
                  </button>
                );
              })}
            </div>

            {/* Status Filter Pills */}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {statusFilterOptions.map((opt) => {
                const active = statusFilter === opt.id;
                const isStarredOpt = opt.id === 'starred';
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(opt.id)}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? isStarredOpt
                          ? 'border-amber-400 bg-amber-100 text-amber-900'
                          : 'border-[#2563EB] bg-[#2563EB] text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Secondary Starred Priority Filter Pills */}
            {statusFilter === 'starred' && (
              <div
                className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5"
                role="group"
                aria-label="Filter starred questions by priority"
              >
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
                      className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'border-amber-400 bg-amber-100 text-amber-900'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-amber-300 hover:bg-amber-50/50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {filteredQuestions.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No questions match the selected filters.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredQuestions.slice(0, visibleCount).map((oq, idx) => {
                const qNo = oq.qNo ?? idx + 1;
                const metaId = getQuestionMetaId(oq);
                const cardKey = metaId;
                const savedMeta = mistakeMetaMap.get(metaId);
                const starRating = savedMeta ? resolveStarRating(savedMeta) : resolveStarRating(oq);
                const effectiveReason = normalizeMistakeReasonTag(
                  savedMeta ? savedMeta.reasonTag : oq.reasonTag
                );
                const effectiveRemark = savedMeta
                  ? savedMeta.remark?.trim() || savedMeta.note?.trim() || ''
                  : oq.remark?.trim() || '';
                const isSolutionOpen = expandedSolutionIds.has(cardKey);
                const isMulti = oq.type === 'MSQ';
                const correctSet = normalizeAnswerTokens(oq.correctAnswer, isMulti);
                const chosenSet = normalizeAnswerTokens(oq.selectedAnswer, isMulti);

                const statusBadge =
                  oq.status === 'correct'
                    ? {
                        label: 'Correct',
                        cls: 'border-emerald-200 bg-emerald-50 text-[#16A34A]',
                      }
                    : oq.status === 'wrong'
                      ? {
                          label: 'Wrong',
                          cls: 'border-red-200 bg-red-50 text-[#DC2626]',
                        }
                      : oq.status === 'partial'
                        ? {
                            label: 'Partial',
                            cls: 'border-amber-200 bg-amber-50 text-[#D97706]',
                          }
                        : {
                            label: 'Unattempted',
                            cls: 'border-slate-200 bg-slate-100 text-slate-600',
                          };

                const testId = oq.testId?.trim() || offline.id;
                const savedFolderCount = folderCounts.get(metaId) ?? 0;
                const openFolderSheet = canUseFolders
                  ? () =>
                      setFolderSheetItem(
                        buildFolderItemFromOfflineQuestion({
                          metaId,
                          testId,
                          question: oq,
                          questionNumber: qNo,
                          sourceTitle: offline.title,
                        })
                      )
                  : undefined;

                return (
                  <LongPressQuestionCard
                    key={cardKey}
                    onLongPress={openFolderSheet}
                    active={folderSheetItem?.metaId === metaId}
                    className="cv-auto-card rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
                  >
                    {/* Card Header */}
                    <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-slate-100 pb-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-slate-900">
                            Q.{qNo}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold ${statusBadge.cls}`}
                          >
                            {statusBadge.label}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                            {oq.subject || 'General'}
                          </span>
                          {oq.type && (
                            <span className="font-mono text-[10px] font-bold uppercase text-slate-500">
                              {oq.type}
                            </span>
                          )}
                        </div>
                        {(oq.chapter || oq.topic) && (
                          <p className="text-xs text-slate-500">
                            {oq.chapter || 'General'}
                            {oq.topic ? ` · ${oq.topic}` : ''}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] tabular-nums">
                          <span className="text-slate-500">
                            Yours:{' '}
                            <strong
                              className={
                                oq.status === 'correct'
                                  ? 'text-[#16A34A]'
                                  : oq.status === 'wrong'
                                    ? 'text-[#DC2626]'
                                    : 'text-slate-700'
                              }
                            >
                              {oq.selectedAnswer?.trim() || '—'}
                            </strong>
                          </span>
                          <span className="text-slate-300">|</span>
                          <span className="text-slate-500">
                            Key:{' '}
                            <strong className="text-[#16A34A]">
                              {oq.correctAnswer?.trim() || '—'}
                            </strong>
                          </span>
                        </div>

                        {onOpenSolutionViewer && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenSolutionViewer(questionIndexByMetaId.get(metaId) ?? 0)
                            }
                            aria-label={`Open Question ${qNo} in Solution Test UI`}
                            title="Open in Solution Test UI"
                            className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-md border border-indigo-200 bg-[#EEF2FF] text-[#4F46E5] transition-colors hover:bg-indigo-100"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                        {openFolderSheet && (
                          <FolderIconButton
                            folderCount={savedFolderCount}
                            onClick={openFolderSheet}
                            ariaLabel={`Add Question ${qNo} to folder`}
                          />
                        )}
                        {onSaveMistakeMeta && (
                          <StarRatingPicker
                            value={starRating}
                            onChange={(next) => setStarRatingForQuestion(oq, next)}
                            ariaLabel={`Revision priority for Question ${qNo}`}
                          />
                        )}
                      </div>
                    </div>

                    {/* Question Stem */}
                    <div className="mt-3.5 min-w-0">
                      {oq.questionHtml && oq.questionHtml.trim() ? (
                        <MathContent html={oq.questionHtml} className="min-w-0 text-sm sm:text-base" />
                      ) : (
                        <p className="text-sm italic text-slate-400">
                          Question text not included in this offline import.
                        </p>
                      )}
                    </div>

                    {/* Options */}
                    {Array.isArray(oq.options) && oq.options.length > 0 && (
                      <div className="mt-3.5 grid min-w-0 grid-cols-1 gap-2 md:grid-cols-2">
                        {oq.options.map((opt) => {
                          const optId = opt.id || opt.key;
                          const isKey = correctSet.has(optId.toUpperCase());
                          const isChosen = chosenSet.has(optId.toUpperCase());
                          let boxClass = 'border-slate-200 bg-white';
                          if (isKey) {
                            boxClass = 'border-emerald-400 bg-emerald-50/80';
                          } else if (isChosen && !isKey) {
                            boxClass = 'border-red-300 bg-red-50/80';
                          }
                          return (
                            <div
                              key={optId}
                              className={`flex min-w-0 items-start gap-2.5 rounded-lg border p-3 text-sm ${boxClass}`}
                            >
                              <span className="mt-0.5 shrink-0 font-mono text-xs font-bold text-slate-700">
                                ({optId})
                              </span>
                              <MathContent html={opt.html} className="min-w-0 flex-1 text-sm" />
                              {isKey && (
                                <CheckCircle2
                                  className="h-4 w-4 shrink-0 text-[#16A34A]"
                                  aria-label="Correct option"
                                />
                              )}
                              {isChosen && !isKey && (
                                <XCircle
                                  className="h-4 w-4 shrink-0 text-[#DC2626]"
                                  aria-label="Your wrong option"
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Reason Tag & Remark */}
                    {(effectiveReason || effectiveRemark) && (
                      <div className="mt-3.5 flex flex-wrap items-start gap-2">
                        {effectiveReason && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                            <Tag className="h-3 w-3" aria-hidden="true" />
                            {effectiveReason}
                          </span>
                        )}
                        {effectiveRemark && (
                          <div className="inline-flex min-w-0 max-w-full items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1 text-xs text-amber-900">
                            <MessageSquare
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600"
                              aria-hidden="true"
                            />
                            <MathContent
                              html={markdownToSafeHtml(effectiveRemark)}
                              className="min-w-0 break-words text-xs leading-relaxed text-amber-900"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Expandable Solution */}
                    <div className="mt-3.5 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => toggleSolution(cardKey)}
                        aria-expanded={isSolutionOpen}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-[#EFF6FF] px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] transition-colors hover:bg-blue-100"
                      >
                        {isSolutionOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {isSolutionOpen ? 'Hide Solution' : 'Solution'}
                      </button>

                      {isSolutionOpen && (
                        <div className="mt-3 rounded-lg border border-blue-200 bg-white p-3.5 sm:p-4">
                          <p className="mb-1.5 text-xs font-bold text-[#1E3A8A]">
                            Step-by-Step Solution (Correct Key: {oq.correctAnswer?.trim() || '—'})
                          </p>
                          {hasRichSolution(oq.solutionHtml) ? (
                            <MathContent html={oq.solutionHtml!} className="min-w-0 text-sm" />
                          ) : (
                            <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
                              Detailed solution is not included for this question. Correct answer:{' '}
                              <span className="font-mono font-bold text-[#1E3A8A]">
                                {oq.correctAnswer?.trim() || 'N/A'}
                              </span>
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </LongPressQuestionCard>
                );
              })}
              {filteredQuestions.length > visibleCount && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + 25)}
                    className="min-h-[42px] rounded-full border border-slate-300 bg-white px-5 py-2 text-xs font-bold text-[#1E3A8A] hover:bg-slate-50"
                  >
                    Show {Math.min(25, filteredQuestions.length - visibleCount)} more (
                    {filteredQuestions.length - visibleCount} remaining)
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </main>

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
