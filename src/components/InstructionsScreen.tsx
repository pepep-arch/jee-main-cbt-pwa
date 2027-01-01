import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calculator,
  CheckCircle2,
  Clock,
  Gauge,
  Loader2,
  PenTool,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { AttemptCategory, TestPaper, TimerMode } from '../types/exam';
import {
  MISC_TEST_CATEGORY_LABEL,
  getPaperSubjects,
  getSectionRule,
  inferDefaultAttemptCategory,
  isStandard300MarkExam,
  isUntimedDuration,
  resolveQuestionMarkingScheme,
} from '../utils/scoring';
import {
  isOfflineProbePassing,
  verifyDeviceCompletelyOffline,
} from '../hooks/usePWA';
import { PaletteSymbol } from './PaletteSymbol';

export interface LaunchTimerConfig {
  timerMode: TimerMode;
  durationMinutes: number | null;
  allowCalculator?: boolean;
  allowScratchpad?: boolean;
  softPacingAlert?: boolean;
  includeInAnalysis?: boolean;
  includeInOverallAnalysis?: boolean;
  includeInSubjectAnalysis?: boolean;
  selectedSubjects?: string[];
  isPartialSubjectAttempt?: boolean;
  attemptCategory?: AttemptCategory;
}

interface InstructionsScreenProps {
  paper: TestPaper;
  initialTimerMode?: TimerMode;
  initialAllowScratchpad?: boolean;
  initialSoftPacingAlert?: boolean;
  initialIncludeInAnalysis?: boolean;
  onCancel: () => void;
  onStartExam: (strictMode: boolean, timerConfig: LaunchTimerConfig) => void;
}

interface StructureRow {
  key: string;
  subject?: string;
  section: string;
  questionCount: number;
  maxAttempt?: number;
  durationMinutes?: number;
  markingSummary: string;
  maxMarks: number;
}

export const InstructionsScreen: React.FC<InstructionsScreenProps> = ({
  paper,
  initialTimerMode = 'default',
  initialAllowScratchpad = false,
  initialSoftPacingAlert = true,
  initialIncludeInAnalysis = true,
  onCancel,
  onStartExam,
}) => {
  const [strictChoice, setStrictChoice] = useState<'yes' | 'no' | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [connectivityStatus, setConnectivityStatus] = useState<
    'idle' | 'checking' | 'online' | 'offline'
  >('idle');
  const [starting, setStarting] = useState(false);

  const defaultIsUntimed = isUntimedDuration(paper.durationMinutes);
  const [timerMode, setTimerMode] = useState<TimerMode>(initialTimerMode);
  const [customMinutesInput, setCustomMinutesInput] = useState<string>(() =>
    paper.durationMinutes && paper.durationMinutes > 0
      ? String(Math.round(paper.durationMinutes))
      : '60'
  );
  const [allowCalculator, setAllowCalculator] = useState<boolean>(() =>
    Boolean(paper.allowCalculator)
  );
  const [allowScratchpad, setAllowScratchpad] = useState<boolean>(initialAllowScratchpad);
  const [softPacingAlert, setSoftPacingAlert] = useState<boolean>(initialSoftPacingAlert);
  const [includeInAnalysis, setIncludeInAnalysis] = useState<boolean>(initialIncludeInAnalysis);

  const paperSubjects = useMemo(() => getPaperSubjects(paper), [paper]);
  const hasSubjects = paperSubjects.length > 0;
  const isMultiSubject = paperSubjects.length >= 2;
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(() =>
    getPaperSubjects(paper)
  );
  const [lastSubjectHint, setLastSubjectHint] = useState<string | null>(null);
  const [attemptCategory, setAttemptCategory] = useState<AttemptCategory>(() =>
    inferDefaultAttemptCategory(paper)
  );
  const [gtmSubType, setGtmSubType] = useState<'gtm_official' | 'gtm_igtm'>(() => {
    const inferred = inferDefaultAttemptCategory(paper);
    return inferred === 'gtm_igtm' ? 'gtm_igtm' : 'gtm_official';
  });

  useEffect(() => {
    setSelectedSubjects(paperSubjects);
    const inferred = inferDefaultAttemptCategory(paper);
    setAttemptCategory(inferred);
    if (inferred === 'gtm_igtm' || inferred === 'gtm_official') {
      setGtmSubType(inferred);
    }
  }, [paper, paperSubjects]);

  const selectedSubjectSet = useMemo(
    () => new Set(selectedSubjects.map((s) => s.toLowerCase())),
    [selectedSubjects]
  );

  const isPartialSubjectAttempt =
    isMultiSubject &&
    selectedSubjects.length > 0 &&
    selectedSubjects.length < paperSubjects.length;

  useEffect(() => {
    if (isPartialSubjectAttempt && attemptCategory !== 'misc') {
      setAttemptCategory('misc');
    }
  }, [isPartialSubjectAttempt, attemptCategory]);

  const toggleSubjectSelection = (subject: string) => {
    setSelectedSubjects((prev) => {
      const exists = prev.some((s) => s.toLowerCase() === subject.toLowerCase());
      if (exists) {
        if (prev.length <= 1) {
          setLastSubjectHint('At least 1 subject must stay selected.');
          window.setTimeout(() => setLastSubjectHint(null), 2500);
          return prev;
        }
        setLastSubjectHint(null);
        return prev.filter((s) => s.toLowerCase() !== subject.toLowerCase());
      }
      setLastSubjectHint(null);
      return paperSubjects.filter(
        (s) =>
          s.toLowerCase() === subject.toLowerCase() ||
          prev.some((p) => p.toLowerCase() === s.toLowerCase())
      );
    });
  };

  const isEffectivelyUntimed =
    timerMode === 'untimed' || (timerMode === 'default' && defaultIsUntimed);

  useEffect(() => {
    if (isEffectivelyUntimed && strictChoice === 'yes') {
      setStrictChoice(null);
    }
  }, [isEffectivelyUntimed, strictChoice]);

  const hasSectionTimers = useMemo(
    () =>
      Boolean(
        paper.sections?.some(
          (s) => typeof s.durationMinutes === 'number' && s.durationMinutes > 0
        )
      ),
    [paper.sections]
  );

  const structureRows = useMemo<StructureRow[]>(() => {
    const groups = new Map<
      string,
      {
        subject?: string;
        section: string;
        questions: typeof paper.questions;
      }
    >();

    for (const q of paper.questions) {
      const key = hasSubjects ? `${q.subject}::${q.section}` : q.section;
      let entry = groups.get(key);
      if (!entry) {
        entry = {
          ...(hasSubjects ? { subject: q.subject } : {}),
          section: q.section,
          questions: [],
        };
        groups.set(key, entry);
      }
      entry.questions.push(q);
    }

    return Array.from(groups.entries()).map(([key, g]) => {
      const secRule = getSectionRule(paper.sections, g.subject ?? 'General', g.section);
      const rules = g.questions.map((q) => resolveQuestionMarkingScheme(q, paper));
      const positiveMarks = rules.map((r) => r.correct);

      const rowMaxMarks =
        secRule?.maxAttempt &&
        secRule.maxAttempt > 0 &&
        secRule.maxAttempt < positiveMarks.length
          ? [...positiveMarks]
              .sort((a, b) => b - a)
              .slice(0, secRule.maxAttempt)
              .reduce((s, m) => s + m, 0)
          : positiveMarks.reduce((s, m) => s + m, 0);

      const uniqueMarkingStrings = Array.from(
        new Set(rules.map((r) => `+${r.correct}/${r.wrong}${r.partial ? ' (Partial)' : ''}`))
      );
      const markingSummary =
        uniqueMarkingStrings.length === 1 ? uniqueMarkingStrings[0] : 'Varies by Q';

      return {
        key,
        ...(g.subject ? { subject: g.subject } : {}),
        section: g.section,
        questionCount: g.questions.length,
        maxAttempt: secRule?.maxAttempt,
        durationMinutes: secRule?.durationMinutes,
        markingSummary,
        maxMarks: Number(rowMaxMarks.toFixed(2)),
      };
    });
  }, [hasSubjects, paper]);

  const activeStructureRows = useMemo(
    () =>
      !hasSubjects || !isPartialSubjectAttempt
        ? structureRows
        : structureRows.filter(
            (r) => r.subject && selectedSubjectSet.has(r.subject.toLowerCase())
          ),
    [hasSubjects, isPartialSubjectAttempt, selectedSubjectSet, structureRows]
  );

  const activeQuestionCount = useMemo(
    () => activeStructureRows.reduce((sum, r) => sum + r.questionCount, 0),
    [activeStructureRows]
  );

  const maxMarks = useMemo(
    () =>
      isPartialSubjectAttempt
        ? Number(activeStructureRows.reduce((sum, r) => sum + r.maxMarks, 0).toFixed(2))
        : paper.maxMarks ?? paper.totalMarks,
    [activeStructureRows, isPartialSubjectAttempt, paper.maxMarks, paper.totalMarks]
  );

  const isMiscTest = isPartialSubjectAttempt || !isStandard300MarkExam(paper);

  const scaledDefaultMinutes = useMemo(() => {
    if (defaultIsUntimed || !paper.durationMinutes || paper.durationMinutes <= 0) return null;
    if (!isPartialSubjectAttempt || paper.questions.length <= 0) return paper.durationMinutes;
    return Math.max(
      1,
      Math.round((paper.durationMinutes * activeQuestionCount) / paper.questions.length)
    );
  }, [activeQuestionCount, defaultIsUntimed, isPartialSubjectAttempt, paper.durationMinutes, paper.questions.length]);

  const parsedCustomMinutes = Number(customMinutesInput);
  const customMinutesValid =
    Number.isFinite(parsedCustomMinutes) && parsedCustomMinutes >= 1 && parsedCustomMinutes <= 600;

  const effectiveTimerSummary = useMemo(() => {
    if (timerMode === 'untimed') return 'Untimed Practice';
    if (timerMode === 'custom') {
      return customMinutesValid ? `${Math.round(parsedCustomMinutes)} min (Custom)` : 'Invalid timer';
    }
    if (defaultIsUntimed || scaledDefaultMinutes === null) return 'Untimed';
    if (isPartialSubjectAttempt) {
      return `${scaledDefaultMinutes} min (Scaled)`;
    }
    return `${paper.durationMinutes} min${hasSectionTimers ? ' (Sectional)' : ''}`;
  }, [customMinutesValid, defaultIsUntimed, hasSectionTimers, isPartialSubjectAttempt, paper.durationMinutes, parsedCustomMinutes, scaledDefaultMinutes, timerMode]);

  const checkOfflineStatus = async () => {
    setConnectivityStatus('checking');
    const probe = await verifyDeviceCompletelyOffline(3500);
    const completelyOffline = isOfflineProbePassing(probe);
    setConnectivityStatus(completelyOffline ? 'offline' : 'online');
    return completelyOffline;
  };

  useEffect(() => {
    if (strictChoice === 'yes') {
      void checkOfflineStatus();
    } else {
      setConnectivityStatus('idle');
    }
  }, [strictChoice]);

  useEffect(() => {
    if (strictChoice !== 'yes') return;
    const handleOffline = () => void checkOfflineStatus();
    const handleOnline = () => void checkOfflineStatus();
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [strictChoice]);

  const buildLaunchConfig = (): LaunchTimerConfig => {
    const resolvedOverallFlag =
      !isPartialSubjectAttempt && isStandard300MarkExam(paper) && includeInAnalysis;
    const shared = {
      allowCalculator,
      allowScratchpad,
      softPacingAlert,
      includeInAnalysis,
      includeInSubjectAnalysis: includeInAnalysis,
      includeInOverallAnalysis: resolvedOverallFlag,
      selectedSubjects: hasSubjects ? selectedSubjects : [],
      isPartialSubjectAttempt,
      attemptCategory: isPartialSubjectAttempt ? 'misc' : attemptCategory,
    };
    if (timerMode === 'untimed') {
      return {
        ...shared,
        timerMode: 'untimed',
        durationMinutes: null,
      };
    }
    if (timerMode === 'custom') {
      return {
        ...shared,
        timerMode: 'custom',
        durationMinutes: Math.max(1, Math.min(600, Math.round(parsedCustomMinutes))),
      };
    }
    return {
      ...shared,
      timerMode: defaultIsUntimed ? 'untimed' : 'default',
      durationMinutes: defaultIsUntimed ? null : scaledDefaultMinutes,
    };
  };

  const handleStartClick = async () => {
    if (starting || !agreed || !strictChoice) return;
    if (timerMode === 'custom' && !customMinutesValid) return;

    const timerConfig = buildLaunchConfig();

    if (strictChoice === 'yes') {
      setStarting(true);
      const probe = await verifyDeviceCompletelyOffline(2500);
      const completelyOffline = isOfflineProbePassing(probe);
      setConnectivityStatus(completelyOffline ? 'offline' : 'online');
      setStarting(false);
      if (!completelyOffline) {
        return;
      }
      onStartExam(true, timerConfig);
    } else {
      setStarting(true);
      onStartExam(false, timerConfig);
    }
  };

  const canStart =
    agreed &&
    strictChoice !== null &&
    !starting &&
    (timerMode !== 'custom' || customMinutesValid) &&
    (strictChoice === 'no' || connectivityStatus === 'offline');

  return (
    <div className="min-h-[100dvh] bg-[#F4F6F8] pb-[calc(3rem+env(safe-area-inset-bottom))]">
      {/* Top Institutional Header */}
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[var(--bg-obsidian)] pt-[var(--safe-top)] text-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:max-w-5xl">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/icon.svg"
              alt="CBT Engine logo"
              className="h-8 w-8 rounded-lg object-cover shrink-0 ring-1 ring-white/20"
            />
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold sm:text-[17px]">
                {paper.examType
                  ? `Test Instructions — ${paper.examType}`
                  : 'General Test Instructions'}
              </h1>
              <p className="truncate text-xs text-blue-100">{paper.title}</p>
            </div>
          </div>
          <span className="font-mono text-[11px] font-semibold tabular-nums text-blue-100 sm:text-xs sm:whitespace-nowrap sm:shrink-0">
            {effectiveTimerSummary} · {maxMarks} marks
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 px-4 pt-4 sm:space-y-5 sm:px-6 sm:pt-5 lg:max-w-5xl">
        {/* 1. Paper Structure & Marking Scheme Table */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">
              1. Paper Structure &amp; Marking Scheme
            </h2>
            {isMiscTest && (
              <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                {MISC_TEST_CATEGORY_LABEL}
              </span>
            )}
          </div>
          {paper.subtitle && (
            <p className="mt-1 text-xs font-medium text-slate-500">{paper.subtitle}</p>
          )}
          <p className="mt-1.5 text-sm text-slate-600">
            This test contains <strong>{activeQuestionCount} questions</strong>
            {isPartialSubjectAttempt ? (
              <>
                {' '}(of {paper.questions.length}) across{' '}
                <strong>{selectedSubjects.join(', ')}</strong>
              </>
            ) : hasSubjects ? (
              ` across ${paperSubjects.join(', ')}`
            ) : (
              ''
            )}{' '}
            for a maximum of <strong className="font-mono">{maxMarks} marks</strong>.{' '}
            {isEffectivelyUntimed ? (
              <>You are running in <strong>Untimed Practice Mode</strong> (count-up stopwatch).</>
            ) : timerMode === 'custom' && !customMinutesValid ? (
              <>Enter a valid custom duration (1–600 minutes) below before starting.</>
            ) : (
              <>
                Duration:{' '}
                <strong className="font-mono">
                  {timerMode === 'custom'
                    ? Math.round(parsedCustomMinutes)
                    : scaledDefaultMinutes}{' '}
                  minutes
                </strong>
                {timerMode === 'default' && isPartialSubjectAttempt && paper.durationMinutes ? (
                  <span className="text-slate-500"> (scaled from {paper.durationMinutes} min)</span>
                ) : null}
                . The test auto-submits when the countdown reaches{' '}
                <span className="font-mono">00:00:00</span>.
              </>
            )}
          </p>

          {paper.instructions && paper.instructions.length > 0 && (
            <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50/70 p-3.5 text-xs text-slate-700">
              <p className="font-bold text-[#1E3A8A]">Paper Instructions</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                {paper.instructions.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[11px] sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 sm:text-xs">
                  {hasSubjects && <th className="px-2 py-2 sm:px-3.5 sm:py-2.5">Subject</th>}
                  <th className="px-2 py-2 sm:px-3.5 sm:py-2.5">Section</th>
                  <th className="px-2 py-2 sm:px-3.5 sm:py-2.5">Questions</th>
                  {hasSectionTimers && (
                    <th className="px-2 py-2 sm:px-3.5 sm:py-2.5">Section Timer</th>
                  )}
                  <th className="px-2 py-2 sm:px-3.5 sm:py-2.5">Marking</th>
                  <th className="px-2 py-2 text-right sm:px-3.5 sm:py-2.5">Max Marks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-800">
                {structureRows.map((row) => {
                  const rowIncluded =
                    !hasSubjects ||
                    !isPartialSubjectAttempt ||
                    Boolean(row.subject && selectedSubjectSet.has(row.subject.toLowerCase()));
                  return (
                    <tr
                      key={row.key}
                      className={rowIncluded ? '' : 'opacity-40 line-through'}
                    >
                      {hasSubjects && (
                        <td className="px-2 py-2 font-semibold sm:px-3.5 sm:py-2.5">
                          {row.subject}
                          {!rowIncluded && (
                            <span className="ml-1.5 inline-block rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-600 no-underline">
                              Excluded
                            </span>
                          )}
                        </td>
                      )}
                      <td className="px-2 py-2 font-medium sm:px-3.5 sm:py-2.5">{row.section}</td>
                      <td className="px-2 py-2 font-mono tabular-nums sm:px-3.5 sm:py-2.5">
                        {row.questionCount} Qs{' '}
                        <span className="block font-sans text-[10px] leading-tight text-slate-500 sm:inline sm:text-xs">
                          {row.maxAttempt && row.maxAttempt < row.questionCount
                            ? `(Attempt any ${row.maxAttempt})`
                            : '(All)'}
                        </span>
                      </td>
                      {hasSectionTimers && (
                        <td className="px-2 py-2 font-mono tabular-nums sm:px-3.5 sm:py-2.5">
                          {timerMode === 'custom'
                            ? '— (Custom)'
                            : isEffectivelyUntimed
                              ? '— (Untimed)'
                              : isPartialSubjectAttempt
                                ? '— (Scaled shared)'
                                : row.durationMinutes
                                  ? `${row.durationMinutes} min`
                                  : '—'}
                        </td>
                      )}
                      <td className="px-2 py-2 font-mono whitespace-nowrap tabular-nums sm:px-3.5 sm:py-2.5">
                        {row.markingSummary}
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-semibold tabular-nums sm:px-3.5 sm:py-2.5">
                        {row.maxMarks}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-slate-50 font-bold text-slate-900">
                  {hasSubjects && <td className="px-2 py-2 sm:px-3.5 sm:py-2.5">Total</td>}
                  <td className="px-2 py-2 sm:px-3.5 sm:py-2.5">
                    {isPartialSubjectAttempt
                      ? 'Selected Subjects'
                      : hasSubjects
                        ? 'All Sections'
                        : 'Total'}
                  </td>
                  <td className="px-2 py-2 font-mono tabular-nums sm:px-3.5 sm:py-2.5">
                    {activeQuestionCount} Qs
                  </td>
                  {hasSectionTimers && (
                    <td className="px-2 py-2 font-mono tabular-nums sm:px-3.5 sm:py-2.5">
                      {timerMode === 'custom'
                        ? customMinutesValid
                          ? `${Math.round(parsedCustomMinutes)} min`
                          : '—'
                        : isEffectivelyUntimed
                          ? 'Untimed'
                          : scaledDefaultMinutes
                            ? `${scaledDefaultMinutes} min`
                            : '—'}
                    </td>
                  )}
                  <td className="px-2 py-2 text-xs font-normal text-slate-500 sm:px-3.5 sm:py-2.5">
                    Per test rules
                  </td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums sm:px-3.5 sm:py-2.5">
                    {maxMarks}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 2. Timer & Practice Options */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-[#1E3A8A]" />
            <h2 className="text-base font-bold text-slate-900">2. Timer &amp; Practice Options</h2>
          </div>
          <p className="mt-1.5 text-sm text-slate-600">
            Choose subjects, exam category, and timer settings before starting.
          </p>

          {/* Subjects to Attempt Selector (shown when paper has 2+ subjects) */}
          {isMultiSubject && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-slate-900">Subjects to Attempt</p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Pick 1, 2, or all {paperSubjects.length} subjects. Unselected subjects are excluded from the exam and timer.
                  </p>
                </div>
                {isPartialSubjectAttempt && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSubjects(paperSubjects);
                      setLastSubjectHint(null);
                    }}
                    className="rounded-lg border border-[#BFDBFE] bg-white px-2.5 py-1 text-xs font-semibold text-[#1E3A8A] hover:bg-[#EFF6FF]"
                  >
                    Select All
                  </button>
                )}
              </div>
              <div
                className="mt-3 flex flex-wrap gap-2"
                role="group"
                aria-label="Subjects to attempt"
              >
                {paperSubjects.map((subj) => {
                  const selected = selectedSubjectSet.has(subj.toLowerCase());
                  const subjQCount = structureRows
                    .filter((r) => r.subject?.toLowerCase() === subj.toLowerCase())
                    .reduce((sum, r) => sum + r.questionCount, 0);
                  return (
                    <button
                      key={subj}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleSubjectSelection(subj)}
                      className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
                        selected
                          ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white shadow-2xs'
                          : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400'
                      }`}
                    >
                      <span>{subj}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                          selected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {subjQCount} Qs
                      </span>
                    </button>
                  );
                })}
              </div>
              {lastSubjectHint && (
                <p className="mt-2 text-xs font-semibold text-amber-700" role="status">
                  {lastSubjectHint}
                </p>
              )}
              {isPartialSubjectAttempt && (
                <p className="mt-2 text-xs font-medium text-[#1E3A8A]">
                  Selected: <strong>{selectedSubjects.join(' + ')}</strong> · {activeQuestionCount} Qs · {maxMarks} Marks (Subject-wise Only)
                </p>
              )}
            </div>
          )}

          {/* Manual Attempt Category Picker */}
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <p className="text-sm font-bold text-slate-900">Attempt Category</p>
            <p className="mt-0.5 text-xs text-slate-600">
              {isPartialSubjectAttempt
                ? 'Partial-subject attempts are automatically grouped under Miscellaneous / Subject-wise.'
                : 'Choose how this attempt should be categorized inside Exam History.'}
            </p>
            <div
              className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3"
              role="radiogroup"
              aria-label="Attempt category"
            >
              {(
                [
                  {
                    id: 'gtm',
                    label: 'GTMs',
                    active: !isPartialSubjectAttempt && (attemptCategory === 'gtm_official' || attemptCategory === 'gtm_igtm'),
                  },
                  {
                    id: 'pyq',
                    label: 'PYQs',
                    active: !isPartialSubjectAttempt && attemptCategory === 'pyq',
                  },
                  {
                    id: 'misc',
                    label: 'Miscellaneous / Subject-wise',
                    active: isPartialSubjectAttempt || attemptCategory === 'misc',
                  },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  role="radio"
                  disabled={isPartialSubjectAttempt && cat.id !== 'misc'}
                  aria-checked={cat.active}
                  onClick={() => {
                    if (isPartialSubjectAttempt) return;
                    if (cat.id === 'gtm') {
                      setAttemptCategory(gtmSubType);
                    } else if (cat.id === 'pyq') {
                      setAttemptCategory('pyq');
                    } else {
                      setAttemptCategory('misc');
                    }
                  }}
                  className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                    cat.active
                      ? 'border-[#1E3A8A] bg-blue-50/70 text-[#1E3A8A] ring-1 ring-[#1E3A8A]'
                      : isPartialSubjectAttempt
                        ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 opacity-60'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            {!isPartialSubjectAttempt &&
              (attemptCategory === 'gtm_official' || attemptCategory === 'gtm_igtm') && (
                <div
                  className="mt-2.5 flex flex-wrap items-center gap-2"
                  role="radiogroup"
                  aria-label="GTM sub-category"
                >
                  <span className="text-xs font-semibold text-slate-600">GTM type:</span>
                  {(
                    [
                      { id: 'gtm_official', label: 'Official' },
                      { id: 'gtm_igtm', label: 'IGTMs' },
                    ] as const
                  ).map((sub) => {
                    const active = attemptCategory === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          setGtmSubType(sub.id);
                          setAttemptCategory(sub.id);
                        }}
                        className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-bold transition-colors ${
                          active
                            ? 'border-[#2563EB] bg-[#2563EB] text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                        }`}
                      >
                        {sub.label}
                      </button>
                    );
                  })}
                </div>
              )}
          </div>

          <div
            className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3"
            role="radiogroup"
            aria-label="Timer mode selection"
          >
            <button
              type="button"
              role="radio"
              aria-checked={timerMode === 'default'}
              onClick={() => setTimerMode('default')}
              className={`flex flex-col rounded-xl border p-4 text-left transition-colors ${
                timerMode === 'default'
                  ? 'border-[#1E3A8A] bg-blue-50/70 ring-1 ring-[#1E3A8A]'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <span className="text-sm font-bold text-slate-900">Use Paper Default</span>
              <span className="mt-1 text-xs text-slate-600">
                {defaultIsUntimed
                  ? 'Untimed stopwatch mode from test file.'
                  : isPartialSubjectAttempt && scaledDefaultMinutes
                    ? `${scaledDefaultMinutes} minute countdown (scaled from ${paper.durationMinutes} min).`
                    : `${paper.durationMinutes} minute countdown${hasSectionTimers ? ' with sectional timers' : ''}.`}
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={timerMode === 'custom'}
              onClick={() => setTimerMode('custom')}
              className={`flex flex-col rounded-xl border p-4 text-left transition-colors ${
                timerMode === 'custom'
                  ? 'border-[#1E3A8A] bg-blue-50/70 ring-1 ring-[#1E3A8A]'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <span className="text-sm font-bold text-slate-900">Custom Timer</span>
              <span className="mt-1 text-xs text-slate-600">
                Set your own countdown length in minutes before starting.
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={timerMode === 'untimed'}
              onClick={() => setTimerMode('untimed')}
              className={`flex flex-col rounded-xl border p-4 text-left transition-colors ${
                timerMode === 'untimed'
                  ? 'border-[#1E3A8A] bg-blue-50/70 ring-1 ring-[#1E3A8A]'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <span className="text-sm font-bold text-slate-900">Untimed Practice</span>
              <span className="mt-1 text-xs text-slate-600">
                Count-up stopwatch with zero time pressure and no auto-submit.
              </span>
            </button>
          </div>

          {timerMode === 'custom' && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <label
                htmlFor="custom-timer-minutes"
                className="text-xs font-semibold text-slate-700"
              >
                Custom duration (minutes):
              </label>
              <input
                id="custom-timer-minutes"
                type="number"
                min={1}
                max={600}
                value={customMinutesInput}
                onChange={(e) => setCustomMinutesInput(e.target.value)}
                className="w-28 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-[#1E3A8A] focus:outline-none"
              />
              {hasSectionTimers && (
                <p className="w-full text-[11px] font-medium text-amber-800">
                  Note: Custom Timer disables per-section timers and uses one shared countdown instead.
                </p>
              )}
              {!customMinutesValid && (
                <span className="text-xs font-medium text-[#DC2626]">
                  Enter a duration between 1 and 600 minutes.
                </span>
              )}
            </div>
          )}

          {/* Optional Exam Toggles — 2-column grid on tablets/desktops, single-column on phones */}
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {/* Optional On-Screen Basic Calculator Toggle (Default OFF) */}
            <div className="flex h-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4">
              <div className="flex min-w-0 items-start gap-2.5 sm:gap-3">
                <Calculator className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A8A]" aria-hidden="true" />
                <div className="min-w-0">
                  <p id="calc-toggle-label" className="text-sm font-bold text-slate-900">
                    Allow On-Screen Calculator
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Default off. Shows a compact basic calculator (+, -, ×, ÷, %) in the exam header during your test.
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={allowCalculator}
                aria-labelledby="calc-toggle-label"
                onClick={() => setAllowCalculator((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                  allowCalculator
                    ? 'border-[#1E3A8A] bg-[#1E3A8A]'
                    : 'border-slate-300 bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    allowCalculator ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Optional Rough Scratchpad Toggle (Default OFF) */}
            <div className="flex h-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4">
              <div className="flex min-w-0 items-start gap-2.5 sm:gap-3">
                <PenTool className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A8A]" aria-hidden="true" />
                <div className="min-w-0">
                  <p id="scratchpad-toggle-label" className="text-sm font-bold text-slate-900">
                    Allow Rough Scratchpad
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Optional. Opens a per-question drawing canvas in the exam header for rough calculations.
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={allowScratchpad}
                aria-labelledby="scratchpad-toggle-label"
                onClick={() => setAllowScratchpad((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                  allowScratchpad
                    ? 'border-[#1E3A8A] bg-[#1E3A8A]'
                    : 'border-slate-300 bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    allowScratchpad ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Soft Per-Question Pacing Alert Toggle (Default ON for practice) */}
            <div
              className={`flex h-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 transition-opacity sm:p-4 ${
                strictChoice === 'yes' ? 'opacity-55' : ''
              }`}
            >
              <div className="flex min-w-0 items-start gap-2.5 sm:gap-3">
                <Gauge className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A8A]" aria-hidden="true" />
                <div className="min-w-0">
                  <p id="pacing-toggle-label" className="text-sm font-bold text-slate-900">
                    Soft Pacing Alert (Practice)
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {strictChoice === 'yes'
                      ? 'Disabled automatically while Strict Mode is selected.'
                      : 'Shows a gentle subject-aware time cue (1m 30s Chem, 2m 30s Phy, 3m 30s Math). Automatically disabled in Strict Mode.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                disabled={strictChoice === 'yes'}
                aria-checked={strictChoice === 'yes' ? false : softPacingAlert}
                aria-labelledby="pacing-toggle-label"
                onClick={() => setSoftPacingAlert((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  strictChoice === 'yes'
                    ? 'cursor-not-allowed border-slate-300 bg-slate-300'
                    : softPacingAlert
                      ? 'cursor-pointer border-[#1E3A8A] bg-[#1E3A8A]'
                      : 'cursor-pointer border-slate-300 bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    strictChoice !== 'yes' && softPacingAlert ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Include in Overall & Topic-wise Analysis Toggle (Default ON) */}
            <div className="flex h-full items-center justify-between gap-3 rounded-xl border border-[#BFDBFE] bg-[#F2F7FF] p-3.5 sm:p-4">
              <div className="min-w-0">
                <p id="analysis-toggle-label" className="text-sm font-bold text-[#0F172A]">
                  Include in Overall &amp; Topic-wise Analysis
                </p>
                <p className="mt-0.5 text-xs text-[#475569]">
                  {isPartialSubjectAttempt
                    ? 'Partial-subject mode: automatically excluded from Overall 300-mark stats; included in Subject-wise, Topic-wise, Syllabus & Mistake Notebook analytics when ON.'
                    : "Turn off for casual practice or demo runs so this attempt doesn't affect your stats or charts."}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={includeInAnalysis}
                aria-labelledby="analysis-toggle-label"
                onClick={() => setIncludeInAnalysis((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                  includeInAnalysis
                    ? 'border-[#2563EB] bg-[#2563EB]'
                    : 'border-slate-300 bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    includeInAnalysis ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        </section>

        {/* 3. Question Palette Symbols Legend */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="text-base font-bold text-slate-900">
            3. Question Palette Symbols
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            The Question Palette displayed on the right side (or via the Palette drawer on mobile) shows the status of each question:
          </p>

          <ul className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <li className="flex items-center gap-3.5 text-sm text-slate-700">
              <PaletteSymbol status="not_visited" label="1" size="sm" />
              <span>You have <strong>not visited</strong> the question yet.</span>
            </li>
            <li className="flex items-center gap-3.5 text-sm text-slate-700">
              <PaletteSymbol status="not_answered" label="2" size="sm" />
              <span>You have <strong>not answered</strong> the question.</span>
            </li>
            <li className="flex items-center gap-3.5 text-sm text-slate-700">
              <PaletteSymbol status="answered" label="3" size="sm" />
              <span>You have <strong>answered</strong> the question.</span>
            </li>
            <li className="flex items-center gap-3.5 text-sm text-slate-700">
              <PaletteSymbol status="marked_for_review" label="4" size="sm" />
              <span>You have <strong>not answered</strong> the question, but have <strong>marked it for review</strong>.</span>
            </li>
            <li className="flex items-center gap-3.5 text-sm text-slate-700 sm:col-span-2">
              <PaletteSymbol status="answered_and_marked" label="5" size="sm" />
              <span>
                You have <strong>answered and marked for review</strong> — this{' '}
                <strong className="text-[#16A34A]">will be considered for evaluation</strong>.
              </span>
            </li>
          </ul>
        </section>

        {/* 4. Mandatory Strict Mode Prompt */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#1E3A8A]" />
            <h2 className="text-base font-bold text-slate-900">
              4. Do you want to attempt this test in Strict Mode?
            </h2>
          </div>
          <p className="mt-1.5 text-sm text-slate-600">
            Select an exam integrity mode before proceeding. Both modes save your answers and progress continuously on this device.
          </p>

          <div
            className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"
            role="radiogroup"
            aria-label="Strict Mode selection"
          >
            <button
              type="button"
              role="radio"
              disabled={isEffectivelyUntimed}
              aria-checked={strictChoice === 'yes'}
              onClick={() => {
                if (!isEffectivelyUntimed) setStrictChoice('yes');
              }}
              className={`flex flex-col rounded-xl border p-4 text-left transition-colors ${
                isEffectivelyUntimed
                  ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-60'
                  : strictChoice === 'yes'
                    ? 'border-[#1E3A8A] bg-blue-50/70 ring-1 ring-[#1E3A8A]'
                    : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <span className="text-sm font-bold text-slate-900">Yes (Strict Mode)</span>
              <span className="mt-1.5 text-xs leading-relaxed text-slate-600">
                {isEffectivelyUntimed ? (
                  <>
                    <strong>Unavailable in Untimed Practice.</strong> Choose a timed mode above (Use Paper Default or Custom Timer) to enable Strict Mode.
                  </>
                ) : (
                  <>
                    Requires device to be <strong>completely offline</strong> (Wi-Fi &amp; mobile data off / Airplane Mode). Includes a <strong>1-time optional pause inside the Question Palette</strong>. Restoring internet mid-exam or leaving the app for more than{' '}
                    <strong className="text-[#DC2626]">30 consecutive seconds</strong> automatically submits and terminates the exam.
                  </>
                )}
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={strictChoice === 'no'}
              onClick={() => setStrictChoice('no')}
              className={`flex flex-col rounded-xl border p-4 text-left transition-colors ${
                strictChoice === 'no'
                  ? 'border-[#1E3A8A] bg-blue-50/70 ring-1 ring-[#1E3A8A]'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <span className="text-sm font-bold text-slate-900">No (Standard Mode)</span>
              <span className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Works <strong>100% offline or online</strong>. Focus exits (timestamps and durations) are still logged in your post-exam telemetry without auto-terminating the test.
              </span>
            </button>
          </div>

          {strictChoice === 'yes' && (
            <div className="mt-4">
              {connectivityStatus === 'checking' && (
                <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs font-medium text-blue-900">
                  <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                  Checking that device is completely offline for Strict Mode entry...
                </div>
              )}

              {connectivityStatus === 'offline' && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
                  <span className="inline-flex items-center gap-2">
                    <WifiOff className="h-4 w-4 text-[#16A34A]" />
                    Device is completely offline. Strict Mode unlocked.
                  </span>
                  <CheckCircle2 className="h-4 w-4 text-[#16A34A] shrink-0" />
                </div>
              )}

              {connectivityStatus === 'online' && (
                <div
                  role="alert"
                  className="flex flex-col justify-between gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-2.5">
                    <Wifi className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                    <div>
                      <p className="font-bold text-[#DC2626]">
                        Internet connection detected. Turn off Wi-Fi and mobile data (or enable Airplane Mode) to start Strict Mode.
                      </p>
                      <p className="mt-0.5 text-red-800">
                        Strict Mode runs strictly offline to prevent external lookups. Switch to Standard Mode if you want to stay online.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void checkOfflineStatus()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Re-check Offline Status
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 5. Declaration & Launch Controls */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
            />
            <span className="text-sm leading-relaxed text-slate-700">
              I have read and understood the paper structure, marking scheme, question palette rules, and selected exam integrity mode. I am ready to begin the test.
            </span>
          </label>

          {!strictChoice && (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-amber-700">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              Please choose Yes (Strict Mode) or No (Standard Mode) above before starting.
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canStart}
              onClick={handleStartClick}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1E3A8A] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#172D6E] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {starting && <Loader2 className="h-4 w-4 animate-spin" />}
              Start Examination
            </button>
          </div>
        </section>
      </main>
    </div>
  );
};
