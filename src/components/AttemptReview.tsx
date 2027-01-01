import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileDown,
  FileText,
  FileUp,
  LayoutGrid,
  Loader2,
  NotebookPen,
  Share2,
  ShieldAlert,
  Star,
  TrendingUp,
} from 'lucide-react';
import {
  ATTEMPT_ERROR_TAGS,
  type AttemptErrorTag,
  type CustomFolder,
  type CustomFolderItem,
  type ExamAttempt,
  type FolderColorKey,
  ImportedAnalysis,
  MistakeMeta,
  Question,
  QuestionResultStatus,
  QuestionTelemetry,
  StarRating,
  SubjectName,
} from '../types/exam';
import {
  ATTEMPT_CATEGORY_LABELS,
  MISC_TEST_CATEGORY_LABEL,
  type ResultExportOptions,
  computeChapterStats,
  computeSectionStats,
  computeTimewiseAnalysis,
  computeTopicStats,
  formatDurationShort,
  formatPartialAttemptBadge,
  formatSectionLabel,
  getPaperSubjects,
  isStandard300MarkExam,
  resolveAttemptCategory,
} from '../utils/scoring';
import { resolveAttemptBehaviorSummary } from '../utils/telemetry';
import {
  matchesStarRatingFilter,
  resolveQuestionMetaTarget,
  resolveStarRating,
  type StarRatingFilter,
} from '../utils/mistakeNotebook';
import { buildFolderCountByMetaId, buildFolderItemFromQuestion } from '../utils/customFolders';
import { AddToFolderSheet } from './AddToFolderSheet';
import { ExportResultModal } from './ExportResultModal';
import { FolderIconButton, LongPressQuestionCard } from './FolderCardWrapper';
import { MarkdownNoteEditor, MarkdownNoteView } from './MarkdownNoteEditor';
import { MathContent } from './MathContent';
import { OverallAnalyticsPanel } from './OverallAnalyticsPanel';
import { ShareScorecardModal } from './ShareScorecardModal';
import type { SolutionFilter } from './SolutionInterface';
import { StarRatingPicker } from './StarRatingPicker';

function formatSelectionTrail(row: QuestionTelemetry): string {
  const seq = row.answerTelemetry?.selectionSequence;
  const visits = Math.max(row.visitCount ?? 0, row.visitTelemetry?.visits.length ?? 0);
  const visitLabel = `${visits} ${visits === 1 ? 'visit' : 'visits'}`;
  const timeLabel = `${Math.round(row.activeTimeSeconds)}s`;

  if (seq && seq.length > 0) {
    const trail = seq.map((item) => (item === null ? 'Cleared' : item)).join(' → ');
    return `${trail} (${visitLabel}, ${timeLabel})`;
  }
  if (row.selectedAnswer) {
    return `${row.selectedAnswer} (${visitLabel}, ${timeLabel})`;
  }
  return `Unattempted (${visitLabel}, ${timeLabel})`;
}

interface AttemptReviewProps {
  attempt: ExamAttempt;
  analyses: ImportedAnalysis[];
  mistakeMeta?: MistakeMeta[];
  onSaveMistakeMeta?: (meta: MistakeMeta) => Promise<void>;
  customFolders?: CustomFolder[];
  onCreateCustomFolder?: (params: { name: string; color: FolderColorKey }) => Promise<CustomFolder>;
  onSaveQuestionToFolders?: (item: CustomFolderItem, selectedFolderIds: string[]) => Promise<void>;
  onUpdateReflection?: (
    attemptId: string,
    patch: { reflectionNote: string; errorTags: AttemptErrorTag[] }
  ) => Promise<void>;
  onBackToDashboard: () => void;
  onExportResult: (attempt: ExamAttempt, options?: ResultExportOptions) => void;
  onImportAnalysis: (attemptId: string, file: File) => Promise<boolean | void>;
  onOpenBugReport?: (ctx: {
    testId: string;
    paperTitle: string;
    qNo?: number;
    questionId?: string;
  }) => void;
  onOpenSolutionViewer?: (initialQuestionIndex?: number, initialFilter?: SolutionFilter) => void;
  feedbackMessage?: { type: 'success' | 'warning' | 'error'; text: string } | null;
  onDismissFeedback?: () => void;
}

export const AttemptReview: React.FC<AttemptReviewProps> = ({
  attempt,
  analyses,
  mistakeMeta = [],
  onSaveMistakeMeta,
  customFolders = [],
  onCreateCustomFolder,
  onSaveQuestionToFolders,
  onUpdateReflection,
  onBackToDashboard,
  onExportResult,
  onImportAnalysis,
  onOpenBugReport,
  onOpenSolutionViewer,
  feedbackMessage,
  onDismissFeedback,
}) => {
  const analysisInputRef = useRef<HTMLInputElement>(null);
  const [folderSheetItem, setFolderSheetItem] = useState<CustomFolderItem | null>(null);
  const canUseFolders = Boolean(onCreateCustomFolder && onSaveQuestionToFolders);
  const folderCounts = useMemo(() => buildFolderCountByMetaId(customFolders), [customFolders]);

  const [activeView, setActiveView] = useState<'scorecard' | 'analysis'>('scorecard');
  const [isDesktopTable, setIsDesktopTable] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 1024px)').matches
      : false
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktopTable(e.matches);
    setIsDesktopTable(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);
  const [focusLogExpanded, setFocusLogExpanded] = useState(attempt.focusExitCount > 0);
  const [breakdownTab, setBreakdownTab] = useState<'chapters' | 'topics' | 'sections'>('chapters');
  const [subjectFilter, setSubjectFilter] = useState<'All' | SubjectName>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'starred' | QuestionResultStatus>('All');
  const [starFilter, setStarFilter] = useState<StarRatingFilter>('all');
  const [expandedQuestionIds, setExpandedQuestionIds] = useState<Set<string>>(new Set());
  const [editingNoteQId, setEditingNoteQId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [lastExpandedQuestion, setLastExpandedQuestion] = useState<{
    qNo: number;
    questionId: string;
  } | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const [timeSortOrder, setTimeSortOrder] = useState<'longest' | 'qno' | 'fastest'>('longest');
  const [timeSubjectFilter, setTimeSubjectFilter] = useState<'All' | SubjectName>('All');
  const [timeStatusFilter, setTimeStatusFilter] = useState<'All' | QuestionResultStatus>('All');

  const [reflectionDraft, setReflectionDraft] = useState(attempt.reflectionNote ?? '');
  const [selectedErrorTags, setSelectedErrorTags] = useState<AttemptErrorTag[]>(
    attempt.errorTags ?? []
  );
  const [reflectionSaving, setReflectionSaving] = useState(false);
  const [reflectionSavedAt, setReflectionSavedAt] = useState<number | null>(null);

  useEffect(() => {
    setReflectionDraft(attempt.reflectionNote ?? '');
    setSelectedErrorTags(attempt.errorTags ?? []);
    setReflectionSavedAt(null);
  }, [attempt.attemptId, attempt.reflectionNote, attempt.errorTags]);

  const paperSubjects = useMemo(
    () =>
      attempt.subjects ??
      (attempt.paperSnapshot ? getPaperSubjects(attempt.paperSnapshot) : []),
    [attempt.paperSnapshot, attempt.subjects]
  );
  const hasMultipleSubjects = paperSubjects.length >= 2;
  const hasAnySubjects = paperSubjects.length > 0;
  const hasPartial = (attempt.totalPartial ?? 0) > 0;

  const questionLookup = useMemo(() => {
    const map = new Map(attempt.paperSnapshot.questions.map((q) => [q.id, q]));
    return map;
  }, [attempt.paperSnapshot.questions]);

  const telemetryIndexById = useMemo(() => {
    const map = new Map<string, number>();
    attempt.questionTelemetry.forEach((row, idx) => {
      map.set(row.questionId, idx);
    });
    return map;
  }, [attempt.questionTelemetry]);

  const mistakeMetaMap = useMemo(() => {
    const map = new Map<string, MistakeMeta>();
    for (const m of mistakeMeta) {
      map.set(m.metaId, m);
    }
    return map;
  }, [mistakeMeta]);

  const timewiseSummary = useMemo(() => computeTimewiseAnalysis(attempt), [attempt]);
  const behaviorSummary = useMemo(() => resolveAttemptBehaviorSummary(attempt), [attempt]);
  const sectionStats = useMemo(() => computeSectionStats(attempt), [attempt]);
  const chapterStats = useMemo(() => computeChapterStats(attempt), [attempt]);
  const topicStats = useMemo(() => computeTopicStats(attempt), [attempt]);

  const availableBreakdownTabs = useMemo(() => {
    const tabs: Array<{ id: 'chapters' | 'topics' | 'sections'; label: string }> = [];
    if (chapterStats.length > 0) {
      tabs.push({ id: 'chapters', label: `Chapters (${chapterStats.length})` });
    }
    if (topicStats.length > 0) {
      tabs.push({ id: 'topics', label: `Topics (${topicStats.length})` });
    }
    if (sectionStats.length > 1) {
      tabs.push({ id: 'sections', label: `Sections (${sectionStats.length})` });
    }
    return tabs;
  }, [chapterStats.length, sectionStats.length, topicStats.length]);

  const resolvedBreakdownTab = useMemo(() => {
    if (availableBreakdownTabs.some((t) => t.id === breakdownTab)) return breakdownTab;
    return availableBreakdownTabs[0]?.id ?? null;
  }, [availableBreakdownTabs, breakdownTab]);

  const statusFilterOptions = useMemo(() => {
    const base: Array<{ id: 'All' | QuestionResultStatus; label: string }> = [
      { id: 'All', label: 'All' },
      { id: 'correct', label: 'Correct' },
      ...(hasPartial ? [{ id: 'partial' as const, label: 'Partial' }] : []),
      { id: 'wrong', label: 'Wrong' },
      { id: 'unattempted', label: 'Unattempted' },
    ];
    return base;
  }, [hasPartial]);

  const timewiseRows = useMemo(() => {
    const filtered = attempt.questionTelemetry.filter((row) => {
      if (timeSubjectFilter !== 'All' && row.subject !== timeSubjectFilter) return false;
      if (timeStatusFilter !== 'All' && row.status !== timeStatusFilter) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (timeSortOrder === 'longest') {
        return b.activeTimeSeconds - a.activeTimeSeconds || a.qNo - b.qNo;
      }
      if (timeSortOrder === 'fastest') {
        return a.activeTimeSeconds - b.activeTimeSeconds || a.qNo - b.qNo;
      }
      return a.qNo - b.qNo;
    });
  }, [attempt.questionTelemetry, timeSubjectFilter, timeStatusFilter, timeSortOrder]);

  const getMetaTarget = (questionId: string) =>
    resolveQuestionMetaTarget(attempt.testId, questionId, questionLookup.get(questionId));

  const getEffectiveMastered = (
    questionId: string,
    existingMeta: MistakeMeta | undefined
  ): boolean => {
    if (!existingMeta?.mastered) return false;
    const row = attempt.questionTelemetry.find((r) => r.questionId === questionId);
    const latestIsMiss =
      row?.status === 'wrong' ||
      row?.status === 'unattempted' ||
      row?.status === 'partial';
    if (
      latestIsMiss &&
      attempt.submittedAt <= Date.now() + 60_000 &&
      attempt.submittedAt > (existingMeta.updatedAt || 0)
    ) {
      return false;
    }
    return true;
  };

  const getQuestionStarRating = (questionId: string): StarRating => {
    const { metaId } = resolveQuestionMetaTarget(
      attempt.testId,
      questionId,
      questionLookup.get(questionId)
    );
    return resolveStarRating(mistakeMetaMap.get(metaId));
  };

  const starredQuestionCount = useMemo(() => {
    let count = 0;
    for (const row of attempt.questionTelemetry) {
      const { metaId } = resolveQuestionMetaTarget(
        attempt.testId,
        row.questionId,
        questionLookup.get(row.questionId)
      );
      if (resolveStarRating(mistakeMetaMap.get(metaId)) > 0) count += 1;
    }
    return count;
  }, [attempt.questionTelemetry, attempt.testId, mistakeMetaMap, questionLookup]);

  const solutionFilterOptions = useMemo(() => {
    return [
      ...statusFilterOptions,
      { id: 'starred' as const, label: starredQuestionCount > 0 ? `Starred (${starredQuestionCount})` : 'Starred' },
    ];
  }, [statusFilterOptions, starredQuestionCount]);

  const filteredTelemetry = useMemo(() => {
    const list = attempt.questionTelemetry.filter((row) => {
      if (subjectFilter !== 'All' && row.subject !== subjectFilter) return false;
      if (statusFilter === 'starred') {
        const { metaId } = resolveQuestionMetaTarget(
          attempt.testId,
          row.questionId,
          questionLookup.get(row.questionId)
        );
        return matchesStarRatingFilter(resolveStarRating(mistakeMetaMap.get(metaId)), starFilter);
      }
      if (statusFilter !== 'All' && row.status !== statusFilter) return false;
      return true;
    });
    if (statusFilter === 'starred') {
      return [...list].sort((a, b) => {
        const aStar = getQuestionStarRating(a.questionId);
        const bStar = getQuestionStarRating(b.questionId);
        return bStar - aStar || a.qNo - b.qNo;
      });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt.questionTelemetry, attempt.testId, subjectFilter, statusFilter, starFilter, mistakeMetaMap, questionLookup]);

  const setStarRatingForQuestion = (questionId: string, nextRating: StarRating) => {
    if (!onSaveMistakeMeta) return;
    const target = getMetaTarget(questionId);
    const existingMeta = mistakeMetaMap.get(target.metaId);
    void onSaveMistakeMeta({
      metaId: target.metaId,
      testId: target.testId,
      questionId: target.questionId,
      bookmarked: nextRating > 0,
      starRating: nextRating,
      ...(typeof existingMeta?.syllabusPending === 'boolean'
        ? { syllabusPending: existingMeta.syllabusPending }
        : {}),
      mastered: getEffectiveMastered(questionId, existingMeta),
      note: existingMeta?.note ?? '',
      ...(existingMeta?.reasonTag ? { reasonTag: existingMeta.reasonTag } : {}),
      ...(existingMeta?.remark !== undefined ? { remark: existingMeta.remark } : {}),
      ...(existingMeta?.srs ? { srs: existingMeta.srs } : {}),
      updatedAt: Date.now(),
    }).catch(() => {
      // Parent handles feedback on storage write failure.
    });
  };

  const handleSaveQuestionNote = async (questionId: string) => {
    if (!onSaveMistakeMeta) return;
    const target = getMetaTarget(questionId);
    const existingMeta = mistakeMetaMap.get(target.metaId);
    const existingStar = resolveStarRating(existingMeta);
    const cleanNote = noteDraft.trim();
    setNoteSaving(true);
    try {
      await onSaveMistakeMeta({
        metaId: target.metaId,
        testId: target.testId,
        questionId: target.questionId,
        bookmarked: existingStar > 0,
        starRating: existingStar,
        ...(typeof existingMeta?.syllabusPending === 'boolean'
          ? { syllabusPending: existingMeta.syllabusPending }
          : {}),
        mastered: getEffectiveMastered(questionId, existingMeta),
        note: cleanNote,
        remark: cleanNote,
        ...(existingMeta?.reasonTag ? { reasonTag: existingMeta.reasonTag } : {}),
        ...(existingMeta?.srs ? { srs: existingMeta.srs } : {}),
        updatedAt: Date.now(),
      });
      setEditingNoteQId(null);
      setNoteDraft('');
    } catch {
      // Keep editor open so the student doesn't lose their typed note.
    } finally {
      setNoteSaving(false);
    }
  };

  const toggleQuestion = (qId: string) => {
    setExpandedQuestionIds((prev) => {
      const next = new Set(prev);
      if (next.has(qId)) {
        next.delete(qId);
      } else {
        next.add(qId);
        const fullQ = questionLookup.get(qId);
        if (fullQ) {
          setLastExpandedQuestion({ qNo: fullQ.qNo, questionId: fullQ.id });
        }
      }
      return next;
    });
  };

  const scorePercent =
    attempt.maxMarks > 0 ? ((attempt.totalScore / attempt.maxMarks) * 100).toFixed(1) : '0.0';

  const resolvedExamType = attempt.examType ?? attempt.paperSnapshot?.examType;
  const resolvedTimerMode = attempt.actualMode ?? attempt.timerMode;
  const timerModeLabel =
    resolvedTimerMode === 'untimed'
      ? 'Untimed'
      : resolvedTimerMode === 'custom'
        ? 'Custom Timer'
        : 'Timed';

  const renderExpandedSolutionPanel = (row: QuestionTelemetry, fullQ: Question) => {
    const passage = fullQ.passageHtml
      ? { title: undefined, html: fullQ.passageHtml }
      : fullQ.passageId && attempt.paperSnapshot.passages?.[fullQ.passageId]
        ? attempt.paperSnapshot.passages[fullQ.passageId]
        : null;

    const correctSet = new Set(
      (fullQ.type === 'MSQ'
        ? fullQ.correctAnswers ?? fullQ.correctAnswer.split(',')
        : [fullQ.correctAnswer]
      )
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    );
    const chosenSet = new Set(
      (fullQ.type === 'MSQ' ? row.selectedAnswer.split(',') : [row.selectedAnswer])
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    );

    const metaParts = [
      `Question ${fullQ.qNo}`,
      hasAnySubjects ? fullQ.subject : null,
      fullQ.chapter || null,
      fullQ.topic ? `(${fullQ.topic})` : null,
    ].filter(Boolean);

    return (
      <div className="min-w-0 space-y-4">
        {passage && (
          <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4">
            <p className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold text-[#1E3A8A]">
              <BookOpen className="h-3.5 w-3.5" />
              {passage.title || 'Reference Passage'}
            </p>
            <MathContent html={passage.html} className="min-w-0 text-sm" />
          </div>
        )}

        <div className="min-w-0">
          <p className="mb-1.5 text-xs font-semibold text-slate-500">
            {metaParts.join(' · ')}
          </p>
          <MathContent html={fullQ.questionHtml} className="min-w-0 text-sm sm:text-base" />
        </div>

        {(fullQ.type === 'MCQ' || fullQ.type === 'MSQ') && fullQ.options.length > 0 && (
          <div className="grid min-w-0 grid-cols-1 gap-2 md:grid-cols-2">
            {fullQ.options.map((opt) => {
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
                  {isKey && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#16A34A]" />}
                </div>
              );
            })}
          </div>
        )}

        <div className="min-w-0 rounded-lg border border-blue-200 bg-white p-3.5 sm:p-4">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#1E3A8A]">
              Step-by-Step Solution (Correct Key: {fullQ.correctAnswer})
            </p>
            {onSaveMistakeMeta && (() => {
              const metaId = getMetaTarget(fullQ.id).metaId;
              const existingMeta = mistakeMetaMap.get(metaId);
              const starRating = resolveStarRating(existingMeta);
              return (
                <StarRatingPicker
                  value={starRating}
                  onChange={(next) => setStarRatingForQuestion(fullQ.id, next)}
                  ariaLabel={`Revision priority for Question ${fullQ.qNo}`}
                />
              );
            })()}
          </div>
          {fullQ.solutionHtml &&
          fullQ.solutionHtml.trim().length > 0 &&
          !/^solution not provided\.?$/i.test(fullQ.solutionHtml.trim()) ? (
            <MathContent html={fullQ.solutionHtml} className="min-w-0 text-sm" />
          ) : (
            <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
              Detailed solution is being added soon. Correct answer:{' '}
              <span className="font-mono font-bold text-[#1E3A8A]">
                {fullQ.correctAnswer || 'N/A'}
              </span>
            </p>
          )}
        </div>

        {/* Private Markdown / Rich-Text Study Notes */}
        {onSaveMistakeMeta && (() => {
          const metaId = getMetaTarget(fullQ.id).metaId;
          const existingMeta = mistakeMetaMap.get(metaId);
          const savedNote = existingMeta?.note ?? '';
          const isEditing = editingNoteQId === fullQ.id;

          return (
            <div className="min-w-0 rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5 sm:p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#92400E]">
                  <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
                  Private Study Notes
                </p>
                {!isEditing && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingNoteQId(fullQ.id);
                      setNoteDraft(savedNote);
                    }}
                    className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#92400E] hover:bg-amber-50 whitespace-nowrap"
                  >
                    {savedNote ? 'Edit Note' : 'Add Note'}
                  </button>
                )}
              </div>

              {isEditing ? (
                <MarkdownNoteEditor
                  value={noteDraft}
                  onChange={setNoteDraft}
                  onSave={() => handleSaveQuestionNote(fullQ.id)}
                  onCancel={() => {
                    setEditingNoteQId(null);
                    setNoteDraft('');
                  }}
                  saving={noteSaving}
                  ariaLabel={`Study note for Question ${fullQ.qNo}`}
                />
              ) : savedNote ? (
                <div className="rounded-xl border border-amber-200 bg-[#FFFBEB] px-3 py-2.5">
                  <MarkdownNoteView note={savedNote} />
                </div>
              ) : (
                <p className="text-xs text-[#92400E]/75">
                  Save key formulas, traps, or shortcuts in Markdown or LaTeX. Syncs privately to your library.
                </p>
              )}
            </div>
          );
        })()}
      </div>
    );
  };

  const renderStatusMarksColor = (status: QuestionResultStatus) => {
    if (status === 'correct') return 'text-[#16A34A]';
    if (status === 'partial') return 'text-[#D97706]';
    if (status === 'wrong') return 'text-[#DC2626]';
    return 'text-slate-400';
  };

  return (
    <div className="min-h-[100dvh] bg-[#F4F6F8] pb-[calc(3rem+env(safe-area-inset-bottom))]">
      <input
        ref={analysisInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Import saved analysis file"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) {
            const ok = await onImportAnalysis(attempt.attemptId, file);
            if (ok !== false) setActiveView('analysis');
          }
        }}
      />

      {/* Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white pt-[var(--safe-top)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 py-2.5 pl-[max(1rem,var(--safe-left))] pr-[max(1rem,var(--safe-right))] md:flex-nowrap md:py-3 sm:pl-[max(1.5rem,var(--safe-left))] sm:pr-[max(1.5rem,var(--safe-right))]">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={onBackToDashboard}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 sm:px-3"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Dashboard</span>
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold text-slate-900 sm:text-base">
                {attempt.paperTitle}
              </h1>
              {resolvedExamType && (
                <p className="truncate text-[11px] font-semibold text-[#1E3A8A]">{resolvedExamType}</p>
              )}
            </div>
          </div>

          <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5 md:flex-nowrap md:shrink-0 lg:gap-2">
            {onOpenBugReport && (
              <button
                type="button"
                onClick={() =>
                  onOpenBugReport({
                    testId: attempt.testId,
                    paperTitle: attempt.paperTitle,
                    qNo: lastExpandedQuestion?.qNo,
                    questionId: lastExpandedQuestion?.questionId,
                  })
                }
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap xl:px-3"
                aria-label="Report Bug"
                title="Report Bug"
              >
                <Bug className="h-3.5 w-3.5 text-[#1E3A8A]" aria-hidden="true" />
                <span className="hidden xl:inline">Report Bug</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => analysisInputRef.current?.click()}
              aria-label="Import Analysis"
              title="Import Analysis"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap xl:px-3"
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Import Analysis</span>
            </button>
            <button
              type="button"
              onClick={() => setShareModalOpen(true)}
              aria-label="Share PNG"
              title="Share PNG"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-[#1E3A8A] transition-colors hover:bg-blue-100 whitespace-nowrap lg:px-3"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Share PNG</span>
            </button>
            <button
              type="button"
              disabled={exportingPdf}
              onClick={async () => {
                if (exportingPdf) return;
                setExportingPdf(true);
                try {
                  const { exportAttemptPdfReport } = await import('../utils/pdfReport');
                  await exportAttemptPdfReport(attempt);
                } catch (err) {
                  window.alert(
                    `PDF export failed: ${err instanceof Error ? err.message : 'Please try again.'}`
                  );
                } finally {
                  setExportingPdf(false);
                }
              }}
              aria-label={exportingPdf ? 'Exporting PDF' : 'Export PDF'}
              title={exportingPdf ? 'Exporting PDF' : 'Export PDF'}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1E3A8A] transition-colors hover:bg-blue-50 hover:border-blue-300 disabled:opacity-60 whitespace-nowrap lg:px-3"
            >
              {exportingPdf ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden lg:inline">{exportingPdf ? 'Exporting...' : 'Export PDF'}</span>
            </button>
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#172D6E] whitespace-nowrap sm:px-3 lg:px-3.5"
            >
              <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export</span>
              <span className="hidden lg:inline">Result</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 pt-6 sm:px-6">
        {feedbackMessage && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
              feedbackMessage.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-800'
                : feedbackMessage.type === 'warning'
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
          >
            <span>{feedbackMessage.text}</span>
            {onDismissFeedback && (
              <button
                type="button"
                onClick={onDismissFeedback}
                className="text-xs font-semibold underline underline-offset-2 hover:opacity-80 shrink-0"
              >
                Dismiss
              </button>
            )}
          </div>
        )}

        {attempt.autoSubmitted && (
          <div className="flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#DC2626]" />
            <div>
              <p className="font-bold text-[#DC2626]">
                {attempt.autoSubmitReason === 'strict_mode_internet_detected'
                  ? 'Exam Auto-Submitted — Strict Mode Internet Connection Detected'
                  : attempt.autoSubmitReason === 'strict_mode_exit_timeout_30s'
                    ? 'Exam Auto-Submitted — Strict Mode 30-Second Exit Limit Exceeded'
                    : 'Exam Auto-Submitted — Examination Time Expired'}
              </p>
              <p className="mt-0.5 text-xs text-red-800">
                Reason code: <code className="font-mono">{attempt.autoSubmitReason}</code> · All
                answered and answered-and-marked responses up to termination were evaluated per test marking rules.
              </p>
            </div>
          </div>
        )}

        {/* Sub-Tabs */}
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 w-fit" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'scorecard'}
            onClick={() => setActiveView('scorecard')}
            className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors sm:text-sm whitespace-nowrap ${
              activeView === 'scorecard'
                ? 'bg-white text-[#1E3A8A] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Scorecard &amp; Solutions ({attempt.questionTelemetry.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'analysis'}
            onClick={() => setActiveView('analysis')}
            className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors sm:text-sm whitespace-nowrap ${
              activeView === 'analysis'
                ? 'bg-white text-[#1E3A8A] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Analysis{analyses.length > 0 ? ` (${analyses.length} Imported)` : ''}
          </button>
        </div>

        {activeView === 'scorecard' ? (
          <div className="space-y-6">
            {/* Attempt Scorecard Card */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4 lg:pb-5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-medium text-slate-500">
                      Submitted {new Date(attempt.submittedAt).toLocaleString()}
                    </p>
                    {(() => {
                      const attemptCat = resolveAttemptCategory(attempt);
                      const partialBadge = formatPartialAttemptBadge(attempt);
                      return (
                        <>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              attemptCat === 'misc'
                                ? 'border border-amber-200 bg-amber-50 text-[#92400E]'
                                : 'border border-slate-200 bg-slate-50 text-slate-700'
                            }`}
                          >
                            {ATTEMPT_CATEGORY_LABELS[attemptCat]}
                          </span>
                          {partialBadge && (
                            <>
                              <span className="rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-0.5 text-[10px] font-bold text-[#1E3A8A]">
                                {partialBadge}
                              </span>
                              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700">
                                Subject-wise Only
                              </span>
                            </>
                          )}
                          {!partialBadge && !isStandard300MarkExam(attempt) && attemptCat !== 'misc' && (
                            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-[#92400E]">
                              {MISC_TEST_CATEGORY_LABEL}
                            </span>
                          )}
                        </>
                      );
                    })()}
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="font-mono text-3xl font-bold text-[#1E3A8A] tabular-nums lg:text-4xl">
                      {attempt.totalScore}
                    </span>
                    <span className="font-mono text-base font-semibold text-slate-400 tabular-nums lg:text-lg">
                      / {attempt.maxMarks}
                    </span>
                    <span className="font-mono text-sm font-semibold text-slate-600 tabular-nums">
                      ({scorePercent}%)
                    </span>
                  </div>
                  {onOpenSolutionViewer && attempt.questionTelemetry.length > 0 && (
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

                <div className="grid grid-cols-2 gap-x-5 gap-y-2.5 text-xs sm:grid-cols-4 sm:gap-x-6 lg:gap-y-3">
                  <div>
                    <p className="text-slate-500">Accuracy</p>
                    <p className="mt-0.5 font-mono text-base font-bold text-[#16A34A] tabular-nums">
                      {attempt.accuracy.toFixed(1)}%
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Total Time</p>
                    <p className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                      {formatDurationShort(attempt.totalTimeSeconds)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Mode</p>
                    <p className="mt-0.5 text-sm font-bold text-slate-900">
                      {attempt.strictMode ? 'Strict' : 'Standard'} · {timerModeLabel}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Focus Exits</p>
                    <p
                      className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                        attempt.focusExitCount > 0 ? 'text-[#D97706]' : 'text-[#16A34A]'
                      }`}
                    >
                      {attempt.focusExitCount}
                    </p>
                  </div>
                </div>
              </div>

              {((attempt.pauseCount ?? 0) > 0 || Boolean(attempt.strictPauseUsed)) && (() => {
                const count = Math.max(attempt.pauseCount ?? 0, attempt.strictPauseUsed ? 1 : 0);
                const pausedSec = Math.max(0, Math.round((attempt.totalPausedMs ?? 0) / 1000));
                const durationPart = pausedSec > 0 ? ` (${formatDurationShort(pausedSec)})` : '';
                return (
                  <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs font-medium text-[#92400E]">
                    Paused {count}×{durationPart}
                    {attempt.strictPauseUsed ? ' — Strict Mode 1-time pause used' : ''}
                  </p>
                );
              })()}

              {/* Dynamic Subject Breakdown Table (hidden when flat/uncategorized test has no subjects) */}
              {attempt.subjectStats.length > 0 && (
                <div className="mt-5 w-full max-w-full overflow-x-auto">
                  <table className="w-full min-w-[600px] border-collapse text-left text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700">
                        <th className="px-3.5 py-2.5">Subject</th>
                        <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Score</th>
                        <th className="px-3.5 py-2.5 text-right text-[#16A34A] whitespace-nowrap">Correct</th>
                        {hasPartial && (
                          <th className="px-3.5 py-2.5 text-right text-[#D97706] whitespace-nowrap">Partial</th>
                        )}
                        <th className="px-3.5 py-2.5 text-right text-[#DC2626] whitespace-nowrap">Wrong</th>
                        <th className="px-3.5 py-2.5 text-right text-slate-500 whitespace-nowrap">Unattempted</th>
                        <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Accuracy (%)</th>
                        <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Active Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-mono tabular-nums text-slate-800">
                      {attempt.subjectStats
                        .filter((s) =>
                          attempt.isPartialSubjectAttempt && attempt.attemptedSubjects?.length
                            ? attempt.attemptedSubjects.some(
                                (sub) => sub.trim().toLowerCase() === s.subject.trim().toLowerCase()
                              )
                            : true
                        )
                        .map((s) => (
                        <tr key={s.subject}>
                          <td className="px-3.5 py-2.5 font-sans font-semibold text-slate-900 whitespace-nowrap">
                            {s.subject}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-bold text-[#1E3A8A] whitespace-nowrap">
                            {s.score} / {s.maxMarks}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-semibold text-[#16A34A]">
                            {s.correct}
                          </td>
                          {hasPartial && (
                            <td className="px-3.5 py-2.5 text-right font-semibold text-[#D97706]">
                              {s.partial ?? 0}
                            </td>
                          )}
                          <td className="px-3.5 py-2.5 text-right font-semibold text-[#DC2626]">
                            {s.wrong}
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-slate-500">
                            {s.unattempted}
                          </td>
                          <td className="px-3.5 py-2.5 text-right">{s.accuracy.toFixed(1)}%</td>
                          <td className="px-3.5 py-2.5 text-right">
                            {formatDurationShort(s.activeTimeSeconds)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Post-Exam Reflection Notes & Error Tags */}
              {onUpdateReflection && (
                <div className="mt-5 border-t border-slate-100 pt-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                      <NotebookPen className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                      Post-Exam Reflection &amp; Error Tags
                    </span>
                    {reflectionSavedAt && (
                      <span className="text-[11px] font-semibold text-[#059669]">
                        Saved
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Error tags">
                    {ATTEMPT_ERROR_TAGS.map((tag) => {
                      const active = selectedErrorTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setReflectionSavedAt(null);
                            setSelectedErrorTags((prev) =>
                              prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
                            );
                          }}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            active
                              ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>

                  <textarea
                    rows={2}
                    maxLength={1500}
                    value={reflectionDraft}
                    onChange={(e) => {
                      setReflectionSavedAt(null);
                      setReflectionDraft(e.target.value);
                    }}
                    placeholder="What went well? What cost you marks or time? (Synced locally & in cloud)"
                    aria-label="Post-exam reflection note"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base sm:text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none"
                  />

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={reflectionSaving}
                      onClick={async () => {
                        setReflectionSaving(true);
                        try {
                          await onUpdateReflection(attempt.attemptId, {
                            reflectionNote: reflectionDraft.trim(),
                            errorTags: selectedErrorTags,
                          });
                          setReflectionSavedAt(Date.now());
                        } catch {
                          // Leave reflection draft intact if saving fails.
                        } finally {
                          setReflectionSaving(false);
                        }
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
                    >
                      {reflectionSaving && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      )}
                      {reflectionSaving ? 'Saving...' : 'Save Reflection'}
                    </button>
                  </div>
                </div>
              )}

              {/* Focus & Integrity Log */}
              <div className="mt-5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setFocusLogExpanded((v) => !v)}
                  aria-expanded={focusLogExpanded}
                  className="flex w-full items-center justify-between text-left text-xs font-semibold text-slate-700 hover:text-slate-900"
                >
                  <span className="inline-flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-[#1E3A8A]" />
                    Focus &amp; Integrity Telemetry Log ({attempt.focusExitEvents.length} recorded{' '}
                    {attempt.focusExitEvents.length === 1 ? 'exit' : 'exits'})
                  </span>
                  {focusLogExpanded ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>

                {focusLogExpanded && (
                  <div className="mt-3">
                    {attempt.focusExitEvents.length === 0 ? (
                      <p className="rounded-lg bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                        Clean session — zero tab switches, browser minimizes, or app exits were detected.
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                              <th className="px-3 py-2">#</th>
                              <th className="px-3 py-2">Exited At</th>
                              <th className="px-3 py-2">Returned At</th>
                              <th className="px-3 py-2 text-right">Duration Away</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 font-mono tabular-nums text-slate-700">
                            {attempt.focusExitEvents.map((ev, i) => (
                              <tr key={`${ev.exitedAt}-${i}`}>
                                <td className="px-3 py-2">{i + 1}</td>
                                <td className="px-3 py-2">
                                  {new Date(ev.exitedAt).toLocaleTimeString()}
                                </td>
                                <td className="px-3 py-2">
                                  {new Date(ev.returnedAt).toLocaleTimeString()}
                                </td>
                                <td
                                  className={`px-3 py-2 text-right font-semibold ${
                                    ev.durationSeconds > 30 ? 'text-[#DC2626]' : 'text-[#D97706]'
                                  }`}
                                >
                                  {ev.durationSeconds.toFixed(1)}s
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Compact Behavioral Insights Card */}
            <section
              aria-label="Behavioral Insights"
              className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
                <h2 className="inline-flex items-center gap-2 text-base font-bold text-slate-900">
                  <Activity className="h-4 w-4 text-[#1E3A8A]" aria-hidden="true" />
                  Behavioral Insights
                </h2>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {behaviorSummary.visitedCount}/{behaviorSummary.totalQuestions} visited ·{' '}
                  {behaviorSummary.totalVisits} total visits
                </span>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">
                    Answer Switches (R→W vs W→R)
                  </p>
                  <p className="mt-1 font-mono text-base font-bold tabular-nums">
                    <span className="text-[#DC2626]">{behaviorSummary.rightToWrongSwitches}</span>
                    <span className="mx-1.5 text-xs font-normal text-slate-400">vs</span>
                    <span className="text-[#16A34A]">{behaviorSummary.wrongToRightSwitches}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {behaviorSummary.wrongToWrongSwitches} W→W · {behaviorSummary.clearedFromRight} cleared from right
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">
                    Option Changes &amp; Clears
                  </p>
                  <p className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                    {behaviorSummary.totalOptionChanges}{' '}
                    <span className="text-xs font-normal text-slate-500">
                      {behaviorSummary.totalOptionChanges === 1 ? 'change' : 'changes'}
                    </span>
                    <span className="mx-1.5 text-xs font-normal text-slate-400">·</span>
                    {behaviorSummary.totalClears}{' '}
                    <span className="text-xs font-normal text-slate-500">
                      {behaviorSummary.totalClears === 1 ? 'clear' : 'clears'}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {behaviorSummary.subjectSwitchCount} subject{' '}
                    {behaviorSummary.subjectSwitchCount === 1 ? 'switch' : 'switches'} ·{' '}
                    {behaviorSummary.tabSwitchCount} tab{' '}
                    {behaviorSummary.tabSwitchCount === 1 ? 'exit' : 'exits'}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">
                    Avg Time (Correct / Incorrect / Skipped)
                  </p>
                  <p className="mt-1 font-mono text-base font-bold tabular-nums">
                    <span className="text-[#16A34A]">
                      {behaviorSummary.avgTimeCorrectSec !== null
                        ? formatDurationShort(behaviorSummary.avgTimeCorrectSec)
                        : '—'}
                    </span>
                    <span className="mx-1 text-xs font-normal text-slate-400">/</span>
                    <span className="text-[#DC2626]">
                      {behaviorSummary.avgTimeIncorrectSec !== null
                        ? formatDurationShort(behaviorSummary.avgTimeIncorrectSec)
                        : '—'}
                    </span>
                    <span className="mx-1 text-xs font-normal text-slate-400">/</span>
                    <span className="text-slate-600">
                      {behaviorSummary.avgTimeSkippedSec !== null
                        ? formatDurationShort(behaviorSummary.avgTimeSkippedSec)
                        : '—'}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Non-scoring time: {formatDurationShort(behaviorSummary.wastedTimeSec)}
                  </p>
                </div>
              </div>
            </section>

            {/* Dynamic Chapter / Topic / Section Breakdowns (only shown for non-empty dimensions) */}
            {availableBreakdownTabs.length > 0 && resolvedBreakdownTab && (
              <section
                aria-label="Chapter, Topic, and Section Breakdown"
                className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <h2 className="text-base font-bold text-slate-900">
                    Detailed Performance Breakdown
                  </h2>
                  <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                    {availableBreakdownTabs.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setBreakdownTab(tab.id)}
                        className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          resolvedBreakdownTab === tab.id
                            ? 'bg-white text-[#1E3A8A] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-4 max-h-80 w-full max-w-full overflow-auto -mx-1 px-1">
                  {resolvedBreakdownTab === 'chapters' && (
                    <table className="w-full min-w-[540px] border-collapse text-left text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700">
                          <th className="px-3 py-2">Chapter</th>
                          {hasAnySubjects && <th className="px-3 py-2">Subject</th>}
                          <th className="px-3 py-2 text-right">Score</th>
                          <th className="px-3 py-2 text-right text-[#16A34A]">C</th>
                          {hasPartial && (
                            <th className="px-3 py-2 text-right text-amber-600">P</th>
                          )}
                          <th className="px-3 py-2 text-right text-[#DC2626]">W</th>
                          <th className="px-3 py-2 text-right text-slate-500">U</th>
                          <th className="px-3 py-2 text-right">Accuracy</th>
                          <th className="px-3 py-2 text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 font-mono tabular-nums text-slate-800">
                        {chapterStats.map((c) => (
                          <tr key={`${c.subject}::${c.chapter}`}>
                            <td className="px-3 py-2 font-sans font-semibold text-slate-900">
                              {c.chapter}
                            </td>
                            {hasAnySubjects && (
                              <td className="px-3 py-2 font-sans text-slate-600">{c.subject}</td>
                            )}
                            <td className="px-3 py-2 text-right font-bold text-[#1E3A8A]">
                              {c.score}/{c.maxMarks}
                            </td>
                            <td className="px-3 py-2 text-right text-[#16A34A]">{c.correct}</td>
                            {hasPartial && (
                              <td className="px-3 py-2 text-right text-amber-600">{c.partial}</td>
                            )}
                            <td className="px-3 py-2 text-right text-[#DC2626]">{c.wrong}</td>
                            <td className="px-3 py-2 text-right text-slate-500">
                              {c.unattempted}
                            </td>
                            <td className="px-3 py-2 text-right">{c.accuracy.toFixed(1)}%</td>
                            <td className="px-3 py-2 text-right">
                              {formatDurationShort(c.activeTimeSeconds)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {resolvedBreakdownTab === 'topics' && (
                    <table className="w-full min-w-[540px] border-collapse text-left text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700">
                          <th className="px-3 py-2">Topic</th>
                          {hasAnySubjects && <th className="px-3 py-2">Subject</th>}
                          <th className="px-3 py-2 text-right">Score</th>
                          <th className="px-3 py-2 text-right text-[#16A34A]">C</th>
                          {hasPartial && (
                            <th className="px-3 py-2 text-right text-amber-600">P</th>
                          )}
                          <th className="px-3 py-2 text-right text-[#DC2626]">W</th>
                          <th className="px-3 py-2 text-right text-slate-500">U</th>
                          <th className="px-3 py-2 text-right">Accuracy</th>
                          <th className="px-3 py-2 text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 font-mono tabular-nums text-slate-800">
                        {topicStats.map((t) => (
                          <tr key={`${t.subject}::${t.chapter}::${t.topic}`}>
                            <td className="px-3 py-2 font-sans font-semibold text-slate-900">
                              {t.topic}
                            </td>
                            {hasAnySubjects && (
                              <td className="px-3 py-2 font-sans text-slate-600">{t.subject}</td>
                            )}
                            <td className="px-3 py-2 text-right font-bold text-[#1E3A8A]">
                              {t.score}/{t.maxMarks}
                            </td>
                            <td className="px-3 py-2 text-right text-[#16A34A]">{t.correct}</td>
                            {hasPartial && (
                              <td className="px-3 py-2 text-right text-amber-600">{t.partial}</td>
                            )}
                            <td className="px-3 py-2 text-right text-[#DC2626]">{t.wrong}</td>
                            <td className="px-3 py-2 text-right text-slate-500">
                              {t.unattempted}
                            </td>
                            <td className="px-3 py-2 text-right">{t.accuracy.toFixed(1)}%</td>
                            <td className="px-3 py-2 text-right">
                              {formatDurationShort(t.activeTimeSeconds)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {resolvedBreakdownTab === 'sections' && (
                    <table className="w-full min-w-[540px] border-collapse text-left text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700">
                          <th className="px-3 py-2">Section</th>
                          {hasAnySubjects && <th className="px-3 py-2">Subject</th>}
                          <th className="px-3 py-2 text-right">Score</th>
                          <th className="px-3 py-2 text-right text-[#16A34A]">C</th>
                          {hasPartial && (
                            <th className="px-3 py-2 text-right text-amber-600">P</th>
                          )}
                          <th className="px-3 py-2 text-right text-[#DC2626]">W</th>
                          <th className="px-3 py-2 text-right text-slate-500">U</th>
                          <th className="px-3 py-2 text-right">Accuracy</th>
                          <th className="px-3 py-2 text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 font-mono tabular-nums text-slate-800">
                        {sectionStats.map((sec, idx) => (
                          <tr key={`${sec.subject ?? 'flat'}::${sec.section}-${idx}`}>
                            <td className="px-3 py-2 font-sans font-semibold text-slate-900">
                              {formatSectionLabel(sec.section)}
                            </td>
                            {hasAnySubjects && (
                              <td className="px-3 py-2 font-sans text-slate-600">
                                {sec.subject ?? '—'}
                              </td>
                            )}
                            <td className="px-3 py-2 text-right font-bold text-[#1E3A8A]">
                              {sec.score}/{sec.maxMarks}
                            </td>
                            <td className="px-3 py-2 text-right text-[#16A34A]">{sec.correct}</td>
                            {hasPartial && (
                              <td className="px-3 py-2 text-right text-amber-600">{sec.partial}</td>
                            )}
                            <td className="px-3 py-2 text-right text-[#DC2626]">{sec.wrong}</td>
                            <td className="px-3 py-2 text-right text-slate-500">
                              {sec.unattempted}
                            </td>
                            <td className="px-3 py-2 text-right">{sec.accuracy.toFixed(1)}%</td>
                            <td className="px-3 py-2 text-right">
                              {formatDurationShort(sec.activeTimeSeconds)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>
            )}

            {/* Timewise Question Analysis */}
            <section
              aria-label="Timewise Question Analysis"
              className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
            >
              <div className="flex flex-col justify-between gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-end">
                <div>
                  <h2 className="inline-flex items-center gap-2 text-base font-bold text-slate-900">
                    <Clock className="h-4 w-4 text-[#1E3A8A]" />
                    Timewise Question Analysis
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Time spent outside the app is excluded from per-question active time and counted in Total Time.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 shrink-0">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-[#16A34A]" />
                    Correct
                  </span>
                  {hasPartial && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#D97706]" />
                      Partial
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-[#DC2626]" />
                    Wrong
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-slate-400" />
                    Unattempted
                  </span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Total Time</p>
                  <p className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {formatDurationShort(timewiseSummary.totalTimeSeconds)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Includes away time</p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Active Question Time</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#1E3A8A] tabular-nums">
                    {formatDurationShort(timewiseSummary.totalActiveQuestionTimeSeconds)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Focused in-app only</p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Time Outside App</p>
                  <p
                    className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                      timewiseSummary.totalAwayTimeSeconds > 0
                        ? 'text-[#D97706]'
                        : 'text-[#16A34A]'
                    }`}
                  >
                    {timewiseSummary.totalAwayTimeSeconds < 60
                      ? `${timewiseSummary.totalAwayTimeSeconds.toFixed(1)}s`
                      : formatDurationShort(Math.round(timewiseSummary.totalAwayTimeSeconds))}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {attempt.focusExitCount} focus {attempt.focusExitCount === 1 ? 'exit' : 'exits'}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">
                    Avg Time (Correct vs. Wrong)
                  </p>
                  <p className="mt-1 font-mono text-base font-bold tabular-nums">
                    <span className="text-[#16A34A]">
                      {timewiseSummary.avgCorrectTimeSeconds !== null
                        ? formatDurationShort(timewiseSummary.avgCorrectTimeSeconds)
                        : '—'}
                    </span>
                    <span className="mx-1 text-xs font-normal text-slate-400">vs</span>
                    <span className="text-[#DC2626]">
                      {timewiseSummary.avgWrongTimeSeconds !== null
                        ? formatDurationShort(timewiseSummary.avgWrongTimeSeconds)
                        : '—'}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Per focused question</p>
                </div>

                <div className="col-span-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 sm:col-span-2 lg:col-span-1">
                  <p className="text-[11px] font-semibold text-slate-500">Slowest Question</p>
                  <p className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {timewiseSummary.slowestQuestion
                      ? `Q.${timewiseSummary.slowestQuestion.qNo} · ${formatDurationShort(
                          timewiseSummary.slowestQuestion.activeTimeSeconds
                        )}`
                      : '—'}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500">
                    {timewiseSummary.slowestQuestion
                      ? [
                          hasAnySubjects ? timewiseSummary.slowestQuestion.subject : null,
                          timewiseSummary.slowestQuestion.chapter || null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Active question'
                      : 'No data'}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="timewise-sort" className="text-xs font-semibold text-slate-600">
                    Sort by:
                  </label>
                  <select
                    id="timewise-sort"
                    value={timeSortOrder}
                    onChange={(e) =>
                      setTimeSortOrder(e.target.value as 'longest' | 'qno' | 'fastest')
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#1E3A8A] focus:outline-none"
                  >
                    <option value="longest">Longest Time First</option>
                    <option value="qno">Question Order</option>
                    <option value="fastest">Fastest First</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {hasMultipleSubjects && (
                    <div
                      className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
                      role="group"
                      aria-label="Filter timewise analysis by subject"
                    >
                      {(['All', ...paperSubjects] as const).map((subj) => (
                        <button
                          key={subj}
                          type="button"
                          onClick={() => setTimeSubjectFilter(subj)}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                            timeSubjectFilter === subj
                              ? 'bg-white text-[#1E3A8A] shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {subj}
                        </button>
                      ))}
                    </div>
                  )}

                  <div
                    className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
                    role="group"
                    aria-label="Filter timewise analysis by status"
                  >
                    {statusFilterOptions.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setTimeStatusFilter(st.id)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                          timeStatusFilter === st.id
                            ? 'bg-white text-[#1E3A8A] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-4 max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
                {timewiseRows.length === 0 ? (
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                    No questions match the selected filters.
                  </p>
                ) : (
                  timewiseRows.map((row) => {
                    const maxSec = Math.max(1, timewiseSummary.maxQuestionTimeSeconds);
                    const pct =
                      row.activeTimeSeconds > 0
                        ? Math.max(2, Math.round((row.activeTimeSeconds / maxSec) * 100))
                        : 0;
                    const barColor =
                      row.status === 'correct'
                        ? 'bg-[#16A34A]'
                        : row.status === 'partial'
                          ? 'bg-[#D97706]'
                          : row.status === 'wrong'
                            ? 'bg-[#DC2626]'
                            : 'bg-slate-400';
                    const textColor = renderStatusMarksColor(row.status);

                    return (
                      <div
                        key={row.questionId}
                        className="rounded-lg border border-slate-100 bg-slate-50/50 px-3 py-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                              Q.{row.qNo}
                            </span>
                            {row.chapter && (
                              <span className="truncate font-medium text-slate-700">
                                {row.chapter}
                              </span>
                            )}
                            {hasAnySubjects && (
                              <span className="hidden text-[11px] text-slate-400 sm:inline shrink-0">
                                · {row.subject}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-3 font-mono text-xs tabular-nums shrink-0">
                            <span className="text-slate-500">
                              {row.visitCount} {row.visitCount === 1 ? 'visit' : 'visits'}
                            </span>
                            <span className={`font-bold ${textColor}`}>
                              {formatDurationShort(row.activeTimeSeconds)}
                            </span>
                          </div>
                        </div>

                        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                          <div
                            className={`h-full rounded-full transition-all ${barColor}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Question Telemetry & Solutions */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:p-6">
              <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-base font-bold text-slate-900">
                    Question Telemetry &amp; Solutions ({filteredTelemetry.length})
                  </h2>
                  {onOpenSolutionViewer && attempt.questionTelemetry.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const mappedFilter: SolutionFilter =
                          statusFilter === 'All' ? 'all' : statusFilter;
                        const firstFilteredIdx =
                          filteredTelemetry.length > 0
                            ? (telemetryIndexById.get(filteredTelemetry[0].questionId) ?? 0)
                            : 0;
                        onOpenSolutionViewer(firstFilteredIdx, mappedFilter);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-[#EEF2FF] px-3 py-1.5 text-xs font-bold text-[#4F46E5] transition-colors hover:bg-indigo-100 whitespace-nowrap"
                    >
                      <LayoutGrid className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      View Solutions in Test UI
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {hasMultipleSubjects && (
                    <div
                      className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
                      role="group"
                      aria-label="Filter by subject"
                    >
                      {(['All', ...paperSubjects] as const).map((subj) => (
                        <button
                          key={subj}
                          type="button"
                          onClick={() => setSubjectFilter(subj)}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                            subjectFilter === subj
                              ? 'bg-white text-[#1E3A8A] shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {subj}
                        </button>
                      ))}
                    </div>
                  )}

                  <div
                    className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
                    role="group"
                    aria-label="Filter by result status"
                  >
                    {solutionFilterOptions.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setStatusFilter(st.id)}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                          statusFilter === st.id
                            ? 'bg-white text-[#1E3A8A] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {st.id === 'starred' && (
                          <Star className="h-3 w-3 fill-amber-400 text-amber-500" aria-hidden="true" />
                        )}
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {statusFilter === 'starred' && (
                <div
                  className="mt-3 flex flex-wrap items-center gap-1.5"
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

              {/* Mobile & Tablet Stacked Cards (mounted only below 1024px) */}
              {!isDesktopTable ? (
              <div className="mt-4 space-y-3">
                {filteredTelemetry.length === 0 ? (
                  <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                    {statusFilter === 'starred'
                      ? 'No starred questions yet. Tap the star icon on any question to bookmark it.'
                      : 'No questions match the selected filters.'}
                  </p>
                ) : filteredTelemetry.map((row) => {
                  const isExpanded = expandedQuestionIds.has(row.questionId);
                  const fullQ = questionLookup.get(row.questionId);
                  const target = getMetaTarget(row.questionId);
                  const rowMeta = mistakeMetaMap.get(target.metaId);
                  const starRating = resolveStarRating(rowMeta);
                  const hasNote = Boolean(rowMeta?.note?.trim());
                  const savedFolderCount = folderCounts.get(target.metaId) ?? 0;
                  const openFolderSheet =
                    canUseFolders && fullQ
                      ? () =>
                          setFolderSheetItem(
                            buildFolderItemFromQuestion({
                              metaId: target.metaId,
                              testId: target.testId,
                              question: fullQ,
                              sourceTitle: attempt.paperTitle,
                              sourceKind: 'cbt',
                            })
                          )
                      : undefined;

                  return (
                    <LongPressQuestionCard
                      key={row.questionId}
                      onLongPress={openFolderSheet}
                      active={folderSheetItem?.metaId === target.metaId}
                      className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white"
                    >
                      <div className="p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                                Q.{row.qNo}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600 whitespace-nowrap shrink-0">
                                {formatSectionLabel(row.section, true)}
                              </span>
                              {hasAnySubjects && (
                                <span className="text-xs font-medium text-slate-600 whitespace-nowrap">
                                  {row.subject}
                                </span>
                              )}
                              {hasNote && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 border border-amber-200 whitespace-nowrap shrink-0">
                                  <NotebookPen className="h-2.5 w-2.5" aria-hidden="true" />
                                  Note
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {openFolderSheet && (
                              <FolderIconButton
                                folderCount={savedFolderCount}
                                onClick={openFolderSheet}
                                ariaLabel={`Add Q.${row.qNo} to folder`}
                              />
                            )}
                            {onSaveMistakeMeta && (
                              <StarRatingPicker
                                value={starRating}
                                onChange={(next) => setStarRatingForQuestion(row.questionId, next)}
                                showLabel={false}
                                ariaLabel={`Revision priority for Q.${row.qNo}`}
                              />
                            )}
                            <span
                              className={`font-mono text-sm font-bold tabular-nums ${renderStatusMarksColor(
                                row.status
                              )}`}
                            >
                              {row.marks > 0 ? `+${row.marks}` : row.marks}
                            </span>
                          </div>
                        </div>

                        {row.chapter && (
                          <p className="mt-1.5 text-xs text-slate-500">{row.chapter}</p>
                        )}

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-slate-600">
                              <span>
                                Ans: <strong className="text-slate-900">{row.selectedAnswer || '—'}</strong>
                              </span>
                              <span>
                                Key: <strong className="text-[#16A34A]">{row.correctAnswer}</strong>
                              </span>
                              <span>{formatDurationShort(row.activeTimeSeconds)}</span>
                              <span>
                                {row.visitCount} {row.visitCount === 1 ? 'visit' : 'visits'}
                              </span>
                            </div>
                            <p className="truncate font-mono text-[11px] text-slate-500 tabular-nums">
                              {formatSelectionTrail(row)}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {onOpenSolutionViewer && (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenSolutionViewer(
                                    telemetryIndexById.get(row.questionId) ?? 0
                                  )
                                }
                                aria-label={`Open Q.${row.qNo} in Solution Test UI`}
                                title="Open in Solution Test UI"
                                className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-md border border-indigo-200 bg-[#EEF2FF] text-[#4F46E5] transition-colors hover:bg-indigo-100"
                              >
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => toggleQuestion(row.questionId)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#1E3A8A] hover:bg-blue-50 whitespace-nowrap shrink-0"
                            >
                              Solution
                              {isExpanded ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>

                      {isExpanded && fullQ && (
                        <div className="min-w-0 border-t border-slate-200 bg-slate-50/80 p-3.5">
                          {renderExpandedSolutionPanel(row, fullQ)}
                        </div>
                      )}
                    </LongPressQuestionCard>
                  );
                })}
              </div>
              ) : (
              /* Desktop Table (mounted only at >= 1024px) */
              <div className="mt-4 w-full max-w-full overflow-x-auto">
                <table className="w-full min-w-[700px] border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                      <th className="px-3 py-2.5">Q#</th>
                      {hasAnySubjects && <th className="px-3 py-2.5">Subject</th>}
                      <th className="px-3 py-2.5">Sec</th>
                      {chapterStats.length > 0 && <th className="px-3 py-2.5">Chapter</th>}
                      <th className="px-3 py-2.5 text-center">Your Ans</th>
                      <th className="px-3 py-2.5 text-center">Key</th>
                      <th className="px-3 py-2.5 text-right">Marks</th>
                      <th className="px-3 py-2.5 text-right">Active Time</th>
                      <th className="px-3 py-2.5 text-right">Visits</th>
                      <th className="px-3 py-2.5 text-right">Solution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredTelemetry.length === 0 ? (
                      <tr>
                        <td
                          colSpan={8 + (hasAnySubjects ? 1 : 0) + (chapterStats.length > 0 ? 1 : 0)}
                          className="px-4 py-8 text-center text-xs text-slate-500"
                        >
                          {statusFilter === 'starred'
                            ? 'No starred questions yet. Click the star icon on any question to bookmark it.'
                            : 'No questions match the selected filters.'}
                        </td>
                      </tr>
                    ) : filteredTelemetry.map((row) => {
                      const isExpanded = expandedQuestionIds.has(row.questionId);
                      const fullQ = questionLookup.get(row.questionId);
                      const target = getMetaTarget(row.questionId);
                      const rowMeta = mistakeMetaMap.get(target.metaId);
                      const starRating = resolveStarRating(rowMeta);
                      const hasNote = Boolean(rowMeta?.note?.trim());
                      const savedFolderCount = folderCounts.get(target.metaId) ?? 0;
                      const colSpan =
                        8 + (hasAnySubjects ? 1 : 0) + (chapterStats.length > 0 ? 1 : 0);

                      return (
                        <React.Fragment key={row.questionId}>
                          <tr
                            className={`hover:bg-slate-50/70 ${
                              folderSheetItem?.metaId === target.metaId ? 'bg-[#EEF2FF]/45' : ''
                            }`}
                          >
                            <td className="px-3 py-2.5 font-mono font-bold text-slate-900 tabular-nums">
                              <div className="inline-flex items-center gap-1.5">
                                {onSaveMistakeMeta && (
                                  <StarRatingPicker
                                    value={starRating}
                                    onChange={(next) => setStarRatingForQuestion(row.questionId, next)}
                                    showLabel={false}
                                    ariaLabel={`Revision priority for Q.${row.qNo}`}
                                  />
                                )}
                                {canUseFolders && fullQ && (
                                  <FolderIconButton
                                    folderCount={savedFolderCount}
                                    onClick={() =>
                                      setFolderSheetItem(
                                        buildFolderItemFromQuestion({
                                          metaId: target.metaId,
                                          testId: target.testId,
                                          question: fullQ,
                                          sourceTitle: attempt.paperTitle,
                                          sourceKind: 'cbt',
                                        })
                                      )
                                    }
                                    ariaLabel={`Add Q.${row.qNo} to folder`}
                                  />
                                )}
                                <span>Q.{row.qNo}</span>
                                {hasNote && (
                                  <span title="Has study note" className="text-amber-600">
                                    <NotebookPen className="h-3 w-3" aria-hidden="true" />
                                  </span>
                                )}
                              </div>
                            </td>
                            {hasAnySubjects && (
                              <td className="px-3 py-2.5 text-slate-700">{row.subject}</td>
                            )}
                            <td className="px-3 py-2.5 font-mono text-slate-600">
                              {row.section}
                            </td>
                            {chapterStats.length > 0 && (
                              <td className="px-3 py-2.5 text-slate-700 max-w-[180px] truncate">
                                {row.chapter || '—'}
                              </td>
                            )}
                            <td className="px-3 py-2.5 text-center font-mono tabular-nums">
                              <div className="font-semibold text-slate-900">
                                {row.selectedAnswer || '—'}
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {formatSelectionTrail(row)}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono font-semibold text-[#16A34A] tabular-nums">
                              {row.correctAnswer}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-mono font-bold tabular-nums ${renderStatusMarksColor(
                                row.status
                              )}`}
                            >
                              {row.marks > 0 ? `+${row.marks}` : row.marks}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                              {formatDurationShort(row.activeTimeSeconds)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                              {row.visitCount}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {onOpenSolutionViewer && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenSolutionViewer(
                                        telemetryIndexById.get(row.questionId) ?? 0
                                      )
                                    }
                                    aria-label={`Open Q.${row.qNo} in Solution Test UI`}
                                    title="Open in Solution Test UI"
                                    className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-md border border-indigo-200 bg-[#EEF2FF] text-[#4F46E5] transition-colors hover:bg-indigo-100"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  aria-expanded={isExpanded}
                                  onClick={() => toggleQuestion(row.questionId)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#1E3A8A] hover:bg-blue-50 whitespace-nowrap"
                                >
                                  Solution
                                  {isExpanded ? (
                                    <ChevronUp className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            </td>
                          </tr>

                          {isExpanded && fullQ && (
                            <tr className="bg-slate-50/80">
                              <td colSpan={colSpan} className="p-4 sm:p-5">
                                {renderExpandedSolutionPanel(row, fullQ)}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              )}
            </section>
          </div>
        ) : (
          /* TAB 2: Overall + Subject-wise Chapter/Topic Analysis & Imported Reports */
          <div className="space-y-6">
            <OverallAnalyticsPanel
              attempts={[attempt]}
              title="Overall & Subject-wise Analysis"
              subtitle="Inspect Overall performance or select any subject to break down chapter-wise and topic-wise accuracy."
              showTrendSection={false}
            />

            <section className="space-y-4">
              {analyses.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6 text-center">
                  <h2 className="text-sm font-bold text-slate-900">
                    External Analysis Reports (Optional)
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Attach a saved analysis file for custom insights and action plans.
                  </p>
                  <button
                    type="button"
                    onClick={() => analysisInputRef.current?.click()}
                    className="mt-3 inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FileUp className="h-4 w-4" />
                    Import Analysis File
                  </button>
                </div>
              ) : (
              analyses.map((an) => (
                <article
                  key={an.analysisId}
                  className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-4">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">{an.title}</h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Imported {new Date(an.importedAt).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  {an.summary && (
                    <p className="text-sm leading-relaxed text-slate-700">{an.summary}</p>
                  )}

                  {Boolean(an.strengths?.length || an.weaknesses?.length) && (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {an.strengths && an.strengths.length > 0 && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-[#16A34A]">
                            Key Strengths
                          </h3>
                          <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-slate-800">
                            {an.strengths.map((s, idx) => (
                              <li key={idx}>{s}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {an.weaknesses && an.weaknesses.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-4">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-[#D97706]">
                            Priority Improvements
                          </h3>
                          <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-slate-800">
                            {an.weaknesses.map((w, idx) => (
                              <li key={idx}>{w}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {an.actionPlan && an.actionPlan.length > 0 && (
                    <div>
                      <h3 className="mb-2.5 text-sm font-bold text-slate-900">
                        Recommended Action Plan
                      </h3>
                      <div className="space-y-2.5">
                        {an.actionPlan.map((step, idx) => (
                          <div
                            key={idx}
                            className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-sm"
                          >
                            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">
                              {step.priority && (
                                <span className="text-[#1E3A8A]">{step.priority} Priority</span>
                              )}
                              {step.subject && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{step.subject}</span>
                                </>
                              )}
                              {step.chapter && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{step.chapter}</span>
                                </>
                              )}
                            </div>
                            <p className="mt-1 text-slate-800">{step.recommendation}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {an.chapterBreakdown && an.chapterBreakdown.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs sm:text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                            <th className="px-3 py-2">Subject</th>
                            <th className="px-3 py-2">Chapter</th>
                            <th className="px-3 py-2 text-right">Accuracy</th>
                            <th className="px-3 py-2 text-right">Avg Time</th>
                            <th className="px-3 py-2">Note</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {an.chapterBreakdown.map((ch, idx) => (
                            <tr key={idx}>
                              <td className="px-3 py-2 font-semibold text-slate-800">
                                {ch.subject}
                              </td>
                              <td className="px-3 py-2 text-slate-700">{ch.chapter}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {typeof ch.accuracy === 'number' ? `${ch.accuracy}%` : '—'}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {typeof ch.avgTimeSeconds === 'number'
                                  ? formatDurationShort(ch.avgTimeSeconds)
                                  : '—'}
                              </td>
                              <td className="px-3 py-2 text-slate-600">{ch.note ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </article>
              ))
            )}
          </section>
          </div>
        )}
      </main>

      {exportModalOpen && (
        <ExportResultModal
          attempt={attempt}
          onClose={() => setExportModalOpen(false)}
          onConfirmExport={onExportResult}
        />
      )}

      {shareModalOpen && (
        <ShareScorecardModal
          attempt={attempt}
          onClose={() => setShareModalOpen(false)}
        />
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
