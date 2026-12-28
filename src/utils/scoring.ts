import type {
  AttemptCategory,
  AutoSubmitReason,
  ChapterStats,
  DashboardKPIs,
  ExamAttempt,
  FocusExitEvent,
  InProgressExam,
  PaletteStatus,
  Question,
  QuestionResultStatus,
  QuestionRuntimeState,
  QuestionTelemetry,
  QuestionType,
  SectionStats,
  SubjectName,
  SubjectStats,
  TestPaper,
  TopicStats,
} from '../types/exam';
import {
  DEFAULT_MARKING_SCHEME,
  computePaperMaxMarks,
  formatSectionLabel,
  getPaperSubjects,
  getSectionKey,
  getSectionRule,
  isUntimedDuration,
  resolveQuestionMarkingScheme,
  validateAndNormalizePaper,
} from './testParser';
import {
  evaluateQuestionResponse,
  isAnswerCorrect,
  sanitizeSavedAnswer,
} from './questionEvaluation';
import {
  buildQuestionBehaviorSnapshot,
  computeBehaviorSummary,
  computeElapsedSecFromStart,
  finalizeTelemetryBeforeSubmit,
  resolveAttemptBehaviorSummary,
} from './telemetry';

export {
  DEFAULT_MARKING_SCHEME,
  computePaperMaxMarks,
  evaluateQuestionResponse,
  formatSectionLabel,
  getPaperSubjects,
  getSectionKey,
  getSectionRule,
  isAnswerCorrect,
  isUntimedDuration,
  resolveQuestionMarkingScheme,
  sanitizeSavedAnswer,
  validateAndNormalizePaper,
};

export const STRICT_EXIT_LIMIT_SECONDS = 30;
export const STANDARD_JEE_MAIN_MAX_MARKS = 300;
export const MISC_TEST_CATEGORY_LABEL = 'Miscellaneous / Chapterwise Test';

export const ATTEMPT_CATEGORY_LABELS: Record<AttemptCategory, string> = {
  gtm_official: 'GTM · Official',
  gtm_igtm: 'GTM · IGTM',
  pyq: 'PYQ',
  misc: 'Miscellaneous / Subject-wise',
};

export function canonicalSubjectNameForMatch(raw: string): string {
  const low = raw.trim().toLowerCase();
  if (low === 'phy' || low === 'physics') return 'physics';
  if (low === 'chem' || low === 'chemistry') return 'chemistry';
  if (low === 'math' || low === 'maths' || low === 'mathematics') return 'mathematics';
  return low;
}

export function isStandard300MarkExam(item: {
  maxMarks?: number | null;
  totalMarks?: number | null;
}): boolean {
  const resolved =
    typeof item.maxMarks === 'number' && Number.isFinite(item.maxMarks) && item.maxMarks > 0
      ? item.maxMarks
      : typeof item.totalMarks === 'number' &&
          Number.isFinite(item.totalMarks) &&
          item.totalMarks > 0
        ? item.totalMarks
        : null;
  return resolved !== null && Math.round(resolved) === STANDARD_JEE_MAIN_MAX_MARKS;
}

export function getEffectiveExamCategory(item: {
  maxMarks?: number | null;
  totalMarks?: number | null;
  examType?: string | null;
}): string {
  if (!isStandard300MarkExam(item)) {
    return MISC_TEST_CATEGORY_LABEL;
  }
  const raw = item.examType?.trim();
  return raw || 'Full Mock';
}

export function inferDefaultAttemptCategory(item: {
  title?: string | null;
  paperTitle?: string | null;
  examType?: string | null;
  tags?: string[] | null;
  maxMarks?: number | null;
  totalMarks?: number | null;
  isPartialSubjectAttempt?: boolean;
}): AttemptCategory {
  if (item.isPartialSubjectAttempt || !isStandard300MarkExam(item)) {
    return 'misc';
  }
  const hay = [
    item.title ?? '',
    item.paperTitle ?? '',
    item.examType ?? '',
    ...(item.tags ?? []),
  ].join(' ');
  if (/\bigtm\b/i.test(hay) || /igtm/i.test(hay)) return 'gtm_igtm';
  if (/\bgtm\b/i.test(hay) || /gtm/i.test(hay)) return 'gtm_official';
  if (/\bpyq\b/i.test(hay) || /previous\s*year/i.test(hay) || /\bshift\s*[12]\b/i.test(hay)) return 'pyq';
  return 'gtm_official';
}

export function resolveAttemptCategory(
  attempt: Pick<
    ExamAttempt,
    | 'attemptCategory'
    | 'isPartialSubjectAttempt'
    | 'maxMarks'
    | 'paperTitle'
    | 'examType'
    | 'tags'
  >
): AttemptCategory {
  if (attempt.isPartialSubjectAttempt || !isStandard300MarkExam(attempt)) {
    return 'misc';
  }
  if (attempt.attemptCategory && attempt.attemptCategory in ATTEMPT_CATEGORY_LABELS) {
    return attempt.attemptCategory;
  }
  return inferDefaultAttemptCategory(attempt);
}

export function formatPartialAttemptBadge(
  attempt: Pick<ExamAttempt, 'isPartialSubjectAttempt' | 'attemptedSubjects' | 'subjects' | 'maxMarks'>
): string | null {
  if (!attempt.isPartialSubjectAttempt) return null;
  const list =
    attempt.attemptedSubjects && attempt.attemptedSubjects.length > 0
      ? attempt.attemptedSubjects
      : attempt.subjects ?? [];
  const label =
    list.length === 1
      ? `${list[0]} Only`
      : list.length > 1
        ? list.join(' + ')
        : 'Partial Subject';
  return `${label} · ${attempt.maxMarks} Marks`;
}

/**
 * Builds a filtered TestPaper containing only the selected subjects.
 * Strips per-section timers so partial-subject attempts always run on one scaled shared countdown.
 */
export function buildPartialSubjectPaper(
  paper: TestPaper,
  selectedSubjects: string[],
  scaledDurationMinutes: number | null
): TestPaper {
  const allowedKeys = new Set(selectedSubjects.map(canonicalSubjectNameForMatch));
  const filteredQuestions = paper.questions.filter((q) =>
    allowedKeys.has(canonicalSubjectNameForMatch(q.subject || 'General'))
  );
  const filteredSubjects = getPaperSubjects(paper).filter((s) =>
    allowedKeys.has(canonicalSubjectNameForMatch(s))
  );
  const resolvedSubjects =
    filteredSubjects.length > 0 ? filteredSubjects : selectedSubjects;

  const filteredSections = paper.sections
    ? paper.sections
        .filter((sec) =>
          sec.subject ? allowedKeys.has(canonicalSubjectNameForMatch(sec.subject)) : true
        )
        .map(({ durationMinutes: _stripped, ...rest }) => rest)
    : undefined;

  const maxMarks = computePaperMaxMarks(
    filteredQuestions,
    filteredSections,
    paper.markingScheme
  );

  return {
    ...paper,
    durationMinutes:
      scaledDurationMinutes !== null && Number.isFinite(scaledDurationMinutes) && scaledDurationMinutes > 0
        ? Math.round(scaledDurationMinutes)
        : null,
    subjects: resolvedSubjects,
    hasSubjects: resolvedSubjects.length > 0,
    ...(filteredSections && filteredSections.length > 0 ? { sections: filteredSections } : { sections: undefined }),
    questions: filteredQuestions,
    totalMarks: maxMarks,
    maxMarks,
    mcqCount: filteredQuestions.filter((q) => q.type === 'MCQ').length,
    msqCount: filteredQuestions.filter((q) => q.type === 'MSQ').length,
    numericalCount: filteredQuestions.filter((q) => q.type === 'NUMERICAL').length,
    textCount: filteredQuestions.filter((q) => q.type === 'TEXT').length,
  };
}

export function filterStandard300MarkAttempts<T extends { maxMarks?: number | null }>(
  attempts: T[]
): T[] {
  return attempts.filter((a) => isStandard300MarkExam(a));
}

export function filterStandard300MarkOffline<T extends { maxMarks?: number | null }>(
  offline: T[]
): T[] {
  return offline.filter((o) => isStandard300MarkExam(o));
}

export function computeTotalPausedMs(
  session: Pick<InProgressExam, 'pausedAt' | 'totalPausedMs'>,
  nowMs: number = Date.now()
): number {
  const base = Math.max(0, session.totalPausedMs ?? 0);
  const active = session.pausedAt ? Math.max(0, nowMs - session.pausedAt) : 0;
  return base + active;
}

export function computeRemainingSeconds(
  startedAt: number,
  durationSeconds: number,
  nowMs: number = Date.now(),
  totalPausedMs: number = 0,
  pausedAt: number | null = null
): number {
  if (durationSeconds <= 0) return 0;
  const effectiveNow = pausedAt ?? nowMs;
  const effectiveElapsedMs = Math.max(0, effectiveNow - startedAt - Math.max(0, totalPausedMs));
  return Math.max(0, Math.ceil((durationSeconds * 1000 - effectiveElapsedMs) / 1000));
}

export function computeElapsedSeconds(startedAt: number, nowMs: number = Date.now()): number {
  return Math.max(0, Math.floor((nowMs - startedAt) / 1000));
}

export function createInitialQuestionStates(
  questions: Question[]
): Record<string, QuestionRuntimeState> {
  const states: Record<string, QuestionRuntimeState> = {};
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    states[q.id] = {
      selectedAnswer: '',
      status: i === 0 ? 'not_answered' : 'not_visited',
      activeTimeSeconds: 0,
      visitCount: i === 0 ? 1 : 0,
      markedForReview: false,
    };
  }
  return states;
}

export function computeNextPaletteStatus(
  action: 'visit' | 'save' | 'save_and_mark' | 'mark_for_review' | 'clear',
  hasAnswer: boolean,
  currentStatus: PaletteStatus
): { status: PaletteStatus; markedForReview: boolean } {
  switch (action) {
    case 'visit':
      if (currentStatus === 'not_visited') {
        return { status: 'not_answered', markedForReview: false };
      }
      return {
        status: currentStatus,
        markedForReview:
          currentStatus === 'marked_for_review' || currentStatus === 'answered_and_marked',
      };
    case 'save':
      return hasAnswer
        ? { status: 'answered', markedForReview: false }
        : { status: 'not_answered', markedForReview: false };
    case 'save_and_mark':
      return hasAnswer
        ? { status: 'answered_and_marked', markedForReview: true }
        : { status: 'marked_for_review', markedForReview: true };
    case 'mark_for_review':
      return hasAnswer
        ? { status: 'answered_and_marked', markedForReview: true }
        : { status: 'marked_for_review', markedForReview: true };
    case 'clear':
      return { status: 'not_answered', markedForReview: false };
  }
}

export function resolveQuestionCommit(
  action: 'save' | 'save_and_mark' | 'mark_for_review' | 'clear',
  prevState: QuestionRuntimeState | undefined,
  draftAnswer: string,
  type?: QuestionType
): { selectedAnswer: string; status: PaletteStatus; markedForReview: boolean } {
  const prevSaved = sanitizeSavedAnswer(prevState?.selectedAnswer, type);
  let nextAnswer = '';

  if (action === 'clear') {
    nextAnswer = '';
  } else if (action === 'mark_for_review') {
    nextAnswer = prevSaved;
  } else {
    nextAnswer = sanitizeSavedAnswer(draftAnswer, type);
  }

  const statusUpdate = computeNextPaletteStatus(
    action,
    nextAnswer.length > 0,
    prevState?.status ?? 'not_answered'
  );

  return {
    selectedAnswer: nextAnswer,
    status: statusUpdate.status,
    markedForReview: statusUpdate.markedForReview,
  };
}

export function evaluateStrictExitTimeout(
  strictMode: boolean,
  strictExitStartedAt: number | null,
  nowMs: number
): { shouldAutoSubmit: boolean; elapsedSeconds: number } {
  if (!strictMode || strictExitStartedAt === null) {
    return { shouldAutoSubmit: false, elapsedSeconds: 0 };
  }
  const elapsedMs = Math.max(0, nowMs - strictExitStartedAt);
  const elapsedSeconds = Number((elapsedMs / 1000).toFixed(1));
  return {
    shouldAutoSubmit: elapsedMs > STRICT_EXIT_LIMIT_SECONDS * 1000,
    elapsedSeconds,
  };
}

export function evaluateExamAttempt(params: {
  paper: TestPaper;
  session: InProgressExam;
  submittedAt: number;
  autoSubmitted: boolean;
  autoSubmitReason: AutoSubmitReason;
  extraExitEvents?: FocusExitEvent[];
}): ExamAttempt {
  const { paper, session, submittedAt, autoSubmitted, autoSubmitReason, extraExitEvents } = params;

  const focusExitEvents = [...session.focusExitEvents, ...(extraExitEvents ?? [])];
  const focusExitCount = Math.max(session.focusExitCount, focusExitEvents.length);

  const isUntimed = session.timerMode === 'untimed' || session.durationSeconds <= 0;
  const pausedTotalMs = computeTotalPausedMs(session, submittedAt);
  const effectiveEndMs = Math.max(session.startedAt, submittedAt - pausedTotalMs);
  const elapsedSubmitSec = computeElapsedSecFromStart(session.startedAt, effectiveEndMs);
  const clampedSubmitSec = isUntimed
    ? elapsedSubmitSec
    : Math.min(session.durationSeconds, elapsedSubmitSec);

  const finalizedTelemetry = session.telemetrySession
    ? finalizeTelemetryBeforeSubmit({
        tel: session.telemetrySession,
        paper,
        questionStates: session.questionStates,
        currentQuestionIndex: session.currentQuestionIndex,
        atSec: clampedSubmitSec,
        autoSubmitted,
      })
    : null;

  const paperSubjects = getPaperSubjects(paper);
  const hasSubjects = paperSubjects.length > 0;
  const questionTelemetry: QuestionTelemetry[] = [];

  const subjectMap = new Map<
    SubjectName,
    {
      score: number;
      maxMarks: number;
      correct: number;
      wrong: number;
      partial: number;
      unattempted: number;
      activeTimeSeconds: number;
      sectionMarks: Map<string, number[]>;
    }
  >();

  for (const subj of paperSubjects) {
    subjectMap.set(subj, {
      score: 0,
      maxMarks: 0,
      correct: 0,
      wrong: 0,
      partial: 0,
      unattempted: 0,
      activeTimeSeconds: 0,
      sectionMarks: new Map(),
    });
  }

  const sectionAttemptCounters = new Map<string, number>();

  let totalScore = 0;
  let totalCorrect = 0;
  let totalWrong = 0;
  let totalPartial = 0;
  let totalUnattempted = 0;

  for (const q of paper.questions) {
    const rt = session.questionStates[q.id] ?? {
      selectedAnswer: '',
      status: 'not_visited' as PaletteStatus,
      activeTimeSeconds: 0,
      visitCount: 0,
      markedForReview: false,
    };

    const rule = resolveQuestionMarkingScheme(q, paper);
    const secKey = `${q.subject.trim().toLowerCase()}::${q.section.trim().toLowerCase()}`;
    const secRule = getSectionRule(paper.sections, q.subject, q.section);

    if (hasSubjects) {
      let subjBucket = subjectMap.get(q.subject);
      if (!subjBucket) {
        subjBucket = {
          score: 0,
          maxMarks: 0,
          correct: 0,
          wrong: 0,
          partial: 0,
          unattempted: 0,
          activeTimeSeconds: 0,
          sectionMarks: new Map(),
        };
        subjectMap.set(q.subject, subjBucket);
      }
      subjBucket.activeTimeSeconds += Math.round(rt.activeTimeSeconds);
      const normSec = q.section.trim().toLowerCase();
      const list = subjBucket.sectionMarks.get(normSec) ?? [];
      list.push(rule.correct);
      subjBucket.sectionMarks.set(normSec, list);
    }

    const selectedAnswer = sanitizeSavedAnswer(rt.selectedAnswer, q.type);
    const wantsEvaluation =
      selectedAnswer.length > 0 &&
      (rt.status === 'answered' || rt.status === 'answered_and_marked');

    const alreadyEvaluatedInSection = sectionAttemptCounters.get(secKey) ?? 0;
    const withinSectionCap =
      !secRule?.maxAttempt || alreadyEvaluatedInSection < secRule.maxAttempt;

    const isEvaluated = wantsEvaluation && withinSectionCap;
    if (isEvaluated) {
      sectionAttemptCounters.set(secKey, alreadyEvaluatedInSection + 1);
    }

    const outcome = isEvaluated
      ? evaluateQuestionResponse(q, selectedAnswer, rule)
      : { status: 'unattempted' as QuestionResultStatus, marks: rule.unattempted ?? 0 };

    if (outcome.status === 'correct') {
      totalCorrect += 1;
      if (hasSubjects) subjectMap.get(q.subject)!.correct += 1;
    } else if (outcome.status === 'partial') {
      totalPartial += 1;
      if (hasSubjects) subjectMap.get(q.subject)!.partial += 1;
    } else if (outcome.status === 'wrong') {
      totalWrong += 1;
      if (hasSubjects) subjectMap.get(q.subject)!.wrong += 1;
    } else {
      totalUnattempted += 1;
      if (hasSubjects) subjectMap.get(q.subject)!.unattempted += 1;
    }

    totalScore = Number((totalScore + outcome.marks).toFixed(2));
    if (hasSubjects) {
      const sb = subjectMap.get(q.subject)!;
      sb.score = Number((sb.score + outcome.marks).toFixed(2));
    }

    const evaluatedSelected = isEvaluated ? selectedAnswer : '';
    const behaviorSnap = buildQuestionBehaviorSnapshot({
      question: q,
      paper,
      runtime: rt,
      resultStatus: outcome.status,
      finalSelected: evaluatedSelected,
      tel: finalizedTelemetry?.tel,
    });

    questionTelemetry.push({
      questionId: q.id,
      qNo: q.qNo,
      subject: q.subject,
      section: q.section,
      type: q.type,
      chapter: q.chapter,
      topic: q.topic,
      selectedAnswer: evaluatedSelected,
      correctAnswer: q.correctAnswer,
      status: outcome.status,
      marks: outcome.marks,
      maxMarks: rule.correct,
      activeTimeSeconds: Math.round(rt.activeTimeSeconds),
      visitCount: Math.max(rt.visitCount, behaviorSnap.visitTelemetry.visits.length),
      markedForReview: rt.markedForReview,
      ...behaviorSnap,
    });
  }

  const subjectStats: SubjectStats[] = Array.from(subjectMap.entries()).map(([subj, s]) => {
    let subjMax = 0;
    for (const [secName, marksList] of s.sectionMarks.entries()) {
      const secRule = getSectionRule(paper.sections, subj, secName);
      if (
        secRule?.maxAttempt &&
        secRule.maxAttempt > 0 &&
        secRule.maxAttempt < marksList.length
      ) {
        const top = [...marksList].sort((a, b) => b - a).slice(0, secRule.maxAttempt);
        subjMax += top.reduce((sum, m) => sum + m, 0);
      } else {
        subjMax += marksList.reduce((sum, m) => sum + m, 0);
      }
    }
    const attempted = s.correct + s.wrong + s.partial;
    const accuracy = attempted > 0 ? Number(((s.correct / attempted) * 100).toFixed(1)) : 0;
    return {
      subject: subj,
      score: s.score,
      maxMarks: Number(subjMax.toFixed(2)),
      correct: s.correct,
      wrong: s.wrong,
      ...(s.partial > 0 ? { partial: s.partial } : {}),
      unattempted: s.unattempted,
      accuracy,
      activeTimeSeconds: s.activeTimeSeconds,
    };
  });

  const computedPaperMaxMarks =
    typeof paper.maxMarks === 'number' && paper.maxMarks > 0
      ? paper.maxMarks
      : typeof paper.totalMarks === 'number' && paper.totalMarks > 0
        ? paper.totalMarks
        : computePaperMaxMarks(paper.questions, paper.sections, paper.markingScheme);

  const totalAttempted = totalCorrect + totalWrong + totalPartial;
  const accuracy =
    totalAttempted > 0 ? Number(((totalCorrect / totalAttempted) * 100).toFixed(1)) : 0;

  const rawElapsed = Math.max(
    1,
    Math.round((submittedAt - session.startedAt - pausedTotalMs) / 1000)
  );
  const totalTimeSeconds = isUntimed ? rawElapsed : Math.min(session.durationSeconds, rawElapsed);

  const totalActiveQuestionTimeSeconds = questionTelemetry.reduce(
    (acc, q) => acc + q.activeTimeSeconds,
    0
  );
  const totalAwayTimeSeconds = Number(
    focusExitEvents.reduce((acc, ev) => acc + Math.max(0, ev.durationSeconds), 0).toFixed(1)
  );

  const resolvedTimerMode =
    session.timerMode ?? (isUntimed ? 'untimed' : 'default');

  const behaviorSummary = computeBehaviorSummary({
    questionTelemetry,
    tel: finalizedTelemetry?.tel,
    focusExitCount,
    totalAwayTimeSeconds,
  });

  const calculatorTelemetry = finalizedTelemetry?.calculatorTelemetry ?? {
    enabled: Boolean(session.allowCalculator ?? paper.allowCalculator),
    openCount: 0,
    totalOpenTimeSec: 0,
    evaluationsCount: 0,
    usedOnQuestions: {},
  };

  const stableSessionId = typeof session.sessionId === 'string' && session.sessionId.trim()
    ? session.sessionId.trim()
    : undefined;
  const stableAttemptId = stableSessionId
    ? `ATT-${stableSessionId.replace(/^SES-/i, '')}`
    : `ATT-${paper.testId}-${submittedAt}`;

  return {
    attemptId: stableAttemptId,
    ...(stableSessionId ? { sessionId: stableSessionId } : {}),
    testId: paper.testId,
    paperTitle: paper.title,
    ...(paper.examType ? { examType: paper.examType } : {}),
    ...(paper.tags && paper.tags.length > 0 ? { tags: paper.tags } : {}),
    durationMinutes: paper.durationMinutes,
    actualMode: resolvedTimerMode,
    timerMode: resolvedTimerMode,
    allowCalculator: Boolean(session.allowCalculator ?? paper.allowCalculator),
    subjects: paperSubjects,
    startedAt: session.startedAt,
    submittedAt,
    updatedAt: submittedAt,
    totalScore,
    maxMarks: computedPaperMaxMarks,
    accuracy,
    totalCorrect,
    totalWrong,
    ...(totalPartial > 0 ? { totalPartial } : {}),
    totalUnattempted,
    totalTimeSeconds,
    totalActiveQuestionTimeSeconds,
    totalAwayTimeSeconds,
    strictMode: session.strictMode,
    ...(session.strictPauseUsed ? { strictPauseUsed: true } : {}),
    ...(typeof session.pauseCount === 'number' && session.pauseCount > 0
      ? { pauseCount: session.pauseCount }
      : {}),
    ...(pausedTotalMs > 0 ? { totalPausedMs: pausedTotalMs } : {}),
    ...(session.isPartialSubjectAttempt ? { isPartialSubjectAttempt: true } : {}),
    ...(session.attemptedSubjects && session.attemptedSubjects.length > 0
      ? { attemptedSubjects: session.attemptedSubjects }
      : {}),
    ...(session.attemptCategory ? { attemptCategory: session.attemptCategory } : {}),
    ...(() => {
      const isPartial = Boolean(session.isPartialSubjectAttempt);
      const isStd300 = isStandard300MarkExam({ maxMarks: computedPaperMaxMarks });
      const subjFlag =
        session.includeInSubjectAnalysis ?? session.includeInAnalysis ?? true;
      const overallFlag =
        !isPartial &&
        isStd300 &&
        (session.includeInOverallAnalysis ?? session.includeInAnalysis ?? true);
      return {
        includeInAnalysis: subjFlag,
        includeInSubjectAnalysis: subjFlag,
        includeInOverallAnalysis: overallFlag,
      };
    })(),
    autoSubmitted,
    autoSubmitReason,
    focusExitCount,
    focusExitEvents,
    subjectStats,
    questionTelemetry,
    behaviorSummary,
    ...(finalizedTelemetry ? { rawEventLog: finalizedTelemetry.tel.rawEventLog } : {}),
    calculatorTelemetry,
    paperSnapshot: paper,
  };
}

export function computeSectionStats(attempt: ExamAttempt): SectionStats[] {
  const hasSubjects = getPaperSubjects(attempt.paperSnapshot).length > 0;
  const grouped = new Map<
    string,
    {
      subject?: string;
      section: string;
      score: number;
      marksList: number[];
      correct: number;
      wrong: number;
      partial: number;
      unattempted: number;
      activeTimeSeconds: number;
    }
  >();

  for (const row of attempt.questionTelemetry) {
    const key = hasSubjects
      ? `${row.subject.trim().toLowerCase()}::${row.section.trim().toLowerCase()}`
      : row.section.trim().toLowerCase();
    let entry = grouped.get(key);
    if (!entry) {
      entry = {
        ...(hasSubjects ? { subject: row.subject } : {}),
        section: row.section,
        score: 0,
        marksList: [],
        correct: 0,
        wrong: 0,
        partial: 0,
        unattempted: 0,
        activeTimeSeconds: 0,
      };
      grouped.set(key, entry);
    }
    entry.score = Number((entry.score + row.marks).toFixed(2));
    entry.marksList.push(row.maxMarks ?? 4);
    entry.activeTimeSeconds += row.activeTimeSeconds;
    if (row.status === 'correct') entry.correct += 1;
    else if (row.status === 'partial') entry.partial += 1;
    else if (row.status === 'wrong') entry.wrong += 1;
    else entry.unattempted += 1;
  }

  return Array.from(grouped.values()).map((g) => {
    const secRule = getSectionRule(
      attempt.paperSnapshot.sections,
      g.subject ?? 'General',
      g.section
    );
    const maxMarks =
      secRule?.maxAttempt && secRule.maxAttempt > 0 && secRule.maxAttempt < g.marksList.length
        ? [...g.marksList]
            .sort((a, b) => b - a)
            .slice(0, secRule.maxAttempt)
            .reduce((s, m) => s + m, 0)
        : g.marksList.reduce((s, m) => s + m, 0);
    const attempted = g.correct + g.wrong + g.partial;
    const accuracy = attempted > 0 ? Number(((g.correct / attempted) * 100).toFixed(1)) : 0;
    return {
      ...(g.subject ? { subject: g.subject } : {}),
      section: g.section,
      score: g.score,
      maxMarks: Number(maxMarks.toFixed(2)),
      correct: g.correct,
      wrong: g.wrong,
      partial: g.partial,
      unattempted: g.unattempted,
      accuracy,
      activeTimeSeconds: g.activeTimeSeconds,
    };
  });
}

export function computeChapterStats(attempt: ExamAttempt): ChapterStats[] {
  const grouped = new Map<string, ChapterStats>();
  for (const row of attempt.questionTelemetry) {
    const chap = row.chapter?.trim();
    if (!chap) continue;
    const key = `${row.subject}::${chap}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = {
        subject: row.subject,
        chapter: chap,
        score: 0,
        maxMarks: 0,
        correct: 0,
        wrong: 0,
        partial: 0,
        unattempted: 0,
        accuracy: 0,
        activeTimeSeconds: 0,
      };
      grouped.set(key, entry);
    }
    entry.score = Number((entry.score + row.marks).toFixed(2));
    entry.maxMarks = Number((entry.maxMarks + (row.maxMarks ?? 4)).toFixed(2));
    entry.activeTimeSeconds += row.activeTimeSeconds;
    if (row.status === 'correct') entry.correct += 1;
    else if (row.status === 'partial') entry.partial += 1;
    else if (row.status === 'wrong') entry.wrong += 1;
    else entry.unattempted += 1;
  }

  return Array.from(grouped.values()).map((c) => {
    const attempted = c.correct + c.wrong + c.partial;
    return {
      ...c,
      accuracy: attempted > 0 ? Number(((c.correct / attempted) * 100).toFixed(1)) : 0,
    };
  });
}

export function computeTopicStats(attempt: ExamAttempt): TopicStats[] {
  const grouped = new Map<string, TopicStats>();
  for (const row of attempt.questionTelemetry) {
    const topic = row.topic?.trim();
    if (!topic) continue;
    const chap = row.chapter?.trim() || '';
    const key = `${row.subject}::${chap}::${topic}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = {
        subject: row.subject,
        chapter: chap,
        topic,
        score: 0,
        maxMarks: 0,
        correct: 0,
        wrong: 0,
        partial: 0,
        unattempted: 0,
        accuracy: 0,
        activeTimeSeconds: 0,
      };
      grouped.set(key, entry);
    }
    entry.score = Number((entry.score + row.marks).toFixed(2));
    entry.maxMarks = Number((entry.maxMarks + (row.maxMarks ?? 4)).toFixed(2));
    entry.activeTimeSeconds += row.activeTimeSeconds;
    if (row.status === 'correct') entry.correct += 1;
    else if (row.status === 'partial') entry.partial += 1;
    else if (row.status === 'wrong') entry.wrong += 1;
    else entry.unattempted += 1;
  }

  return Array.from(grouped.values()).map((t) => {
    const attempted = t.correct + t.wrong + t.partial;
    return {
      ...t,
      accuracy: attempted > 0 ? Number(((t.correct / attempted) * 100).toFixed(1)) : 0,
    };
  });
}

export interface TimewiseAnalysisSummary {
  totalTimeSeconds: number;
  totalActiveQuestionTimeSeconds: number;
  totalAwayTimeSeconds: number;
  avgCorrectTimeSeconds: number | null;
  avgWrongTimeSeconds: number | null;
  slowestQuestion: QuestionTelemetry | null;
  maxQuestionTimeSeconds: number;
}

export function computeTimewiseAnalysis(attempt: ExamAttempt): TimewiseAnalysisSummary {
  const totalActiveQuestionTimeSeconds =
    typeof attempt.totalActiveQuestionTimeSeconds === 'number'
      ? attempt.totalActiveQuestionTimeSeconds
      : attempt.questionTelemetry.reduce((acc, q) => acc + q.activeTimeSeconds, 0);

  const totalAwayTimeSeconds =
    typeof attempt.totalAwayTimeSeconds === 'number'
      ? attempt.totalAwayTimeSeconds
      : Number(
          attempt.focusExitEvents
            .reduce((acc, ev) => acc + Math.max(0, ev.durationSeconds), 0)
            .toFixed(1)
        );

  const correctRows = attempt.questionTelemetry.filter((q) => q.status === 'correct');
  const wrongRows = attempt.questionTelemetry.filter((q) => q.status === 'wrong');

  const avgCorrectTimeSeconds =
    correctRows.length > 0
      ? Math.round(
          correctRows.reduce((sum, q) => sum + q.activeTimeSeconds, 0) / correctRows.length
        )
      : null;

  const avgWrongTimeSeconds =
    wrongRows.length > 0
      ? Math.round(
          wrongRows.reduce((sum, q) => sum + q.activeTimeSeconds, 0) / wrongRows.length
        )
      : null;

  let slowestQuestion: QuestionTelemetry | null = null;
  let maxQuestionTimeSeconds = 0;

  for (const row of attempt.questionTelemetry) {
    if (
      slowestQuestion === null ||
      row.activeTimeSeconds > slowestQuestion.activeTimeSeconds
    ) {
      slowestQuestion = row;
    }
    if (row.activeTimeSeconds > maxQuestionTimeSeconds) {
      maxQuestionTimeSeconds = row.activeTimeSeconds;
    }
  }

  return {
    totalTimeSeconds: attempt.totalTimeSeconds,
    totalActiveQuestionTimeSeconds,
    totalAwayTimeSeconds,
    avgCorrectTimeSeconds,
    avgWrongTimeSeconds,
    slowestQuestion,
    maxQuestionTimeSeconds,
  };
}

export function computeDashboardKPIs(attempts: ExamAttempt[]): DashboardKPIs {
  if (attempts.length === 0) {
    return {
      completedAttempts: 0,
      latestScore: null,
      latestMaxMarks: 0,
      averageAccuracy: 0,
      meanFocusExits: 0,
    };
  }

  const sorted = [...attempts].sort((a, b) => b.submittedAt - a.submittedAt);
  const latest = sorted[0];
  const avgAccuracy =
    attempts.reduce((sum, a) => sum + a.accuracy, 0) / attempts.length;
  const meanExits =
    attempts.reduce((sum, a) => sum + a.focusExitCount, 0) / attempts.length;

  return {
    completedAttempts: attempts.length,
    latestScore: latest.totalScore,
    latestMaxMarks: latest.maxMarks || 0,
    averageAccuracy: Number(avgAccuracy.toFixed(1)),
    meanFocusExits: Number(meanExits.toFixed(1)),
  };
}

export interface ResultExportOptions {
  includeQuestionsAndSolutions?: boolean;
}

export function buildResultExportPayload(
  attempt: ExamAttempt,
  options?: ResultExportOptions
) {
  const includeQuestionsAndSolutions = Boolean(options?.includeQuestionsAndSolutions);
  const questionMap = includeQuestionsAndSolutions
    ? new Map(attempt.paperSnapshot.questions.map((q) => [q.id, q]))
    : null;

  const totalActiveQuestionTimeSeconds =
    typeof attempt.totalActiveQuestionTimeSeconds === 'number'
      ? attempt.totalActiveQuestionTimeSeconds
      : attempt.questionTelemetry.reduce((acc, q) => acc + q.activeTimeSeconds, 0);
  const totalAwayTimeSeconds =
    typeof attempt.totalAwayTimeSeconds === 'number'
      ? attempt.totalAwayTimeSeconds
      : Number(
          attempt.focusExitEvents
            .reduce((acc, ev) => acc + Math.max(0, ev.durationSeconds), 0)
            .toFixed(1)
        );

  const paperSubjects = attempt.subjects ?? getPaperSubjects(attempt.paperSnapshot);
  const timerMode = attempt.timerMode ?? attempt.actualMode ?? 'default';
  const durationMin =
    attempt.durationMinutes !== undefined
      ? attempt.durationMinutes
      : attempt.paperSnapshot.durationMinutes;
  const allowedDurationSec =
    typeof durationMin === 'number' && durationMin > 0 ? Math.round(durationMin * 60) : 0;

  const behaviorSummary = resolveAttemptBehaviorSummary(attempt);
  const calculatorTelemetry = attempt.calculatorTelemetry ?? {
    enabled: Boolean(attempt.allowCalculator ?? attempt.paperSnapshot?.allowCalculator),
    openCount: 0,
    totalOpenTimeSec: 0,
    evaluationsCount: 0,
    usedOnQuestions: {},
  };

  const mappedQuestions = attempt.questionTelemetry.map((q) => {
    const base = {
      qNo: q.qNo,
      questionId: q.questionId,
      subject: q.subject,
      section: q.section,
      type: q.type,
      chapter: q.chapter,
      topic: q.topic,
      selectedAnswer: q.selectedAnswer,
      correctAnswer: q.correctAnswer,
      status: q.status,
      marks: q.marks,
      ...(typeof q.maxMarks === 'number' ? { maxMarks: q.maxMarks } : {}),
      activeTimeSeconds: q.activeTimeSeconds,
      visitCount: q.visitCount,
      markedForReview: q.markedForReview,
      firstSelected: q.firstSelected ?? (q.selectedAnswer || null),
      finalSelected: q.finalSelected ?? (q.selectedAnswer || null),
      finalStatus: q.finalStatus ?? (q.selectedAnswer ? 'answered' : 'not_visited'),
      changeOutcome:
        q.changeOutcome ??
        (q.status === 'unattempted'
          ? 'UNATTEMPTED'
          : q.status === 'correct'
            ? 'UNCHANGED_RIGHT'
            : 'UNCHANGED_WRONG'),
      answerTelemetry: q.answerTelemetry ?? {
        selectionSequence: q.selectedAnswer ? [q.selectedAnswer] : [],
        selectionEvents: [],
        firstSelected: q.selectedAnswer || null,
        finalSelected: q.selectedAnswer || null,
        optionChangeCount: 0,
        clearCount: 0,
        timeToFirstClickSec: null,
        timeAfterLastClickSec: null,
      },
      visitTelemetry: q.visitTelemetry ?? {
        visits: [],
        globalVisitSteps: [],
      },
      reviewTelemetry: q.reviewTelemetry ?? {
        markedForReviewCount: q.markedForReview ? 1 : 0,
        wasEverMarkedForReview: q.markedForReview,
        endedMarkedForReview: q.markedForReview,
        skippedWithoutAttemptCount: 0,
      },
    };
    if (!includeQuestionsAndSolutions) {
      return base;
    }
    const fullQ = questionMap?.get(q.questionId);
    return {
      ...base,
      questionHtml: fullQ?.questionHtml ?? '',
      options:
        fullQ && (fullQ.type === 'MCQ' || fullQ.type === 'MSQ') ? fullQ.options : [],
      solutionHtml: fullQ?.solutionHtml ?? '',
    };
  });

  return {
    schemaVersion: '2.0-telemetry' as const,
    attemptId: attempt.attemptId,
    testId: attempt.testId,
    paperTitle: attempt.paperTitle,
    ...(attempt.examType ?? attempt.paperSnapshot.examType
      ? { examType: attempt.examType ?? attempt.paperSnapshot.examType }
      : {}),
    ...(attempt.tags ?? attempt.paperSnapshot.tags
      ? { tags: attempt.tags ?? attempt.paperSnapshot.tags }
      : {}),
    durationMinutes: durationMin,
    timerMode,
    actualMode: timerMode,
    maxMarks: attempt.maxMarks,
    subjects: paperSubjects,
    isPartialSubjectAttempt: Boolean(attempt.isPartialSubjectAttempt),
    attemptedSubjects:
      attempt.attemptedSubjects && attempt.attemptedSubjects.length > 0
        ? attempt.attemptedSubjects
        : paperSubjects,
    attemptCategory: resolveAttemptCategory(attempt),
    includeInOverallAnalysis:
      !attempt.isPartialSubjectAttempt &&
      isStandard300MarkExam(attempt) &&
      (attempt.includeInOverallAnalysis ?? attempt.includeInAnalysis ?? true),
    includeInSubjectAnalysis:
      attempt.includeInSubjectAnalysis ?? attempt.includeInAnalysis ?? true,
    startedAt: new Date(attempt.startedAt).toISOString(),
    submittedAt: new Date(attempt.submittedAt).toISOString(),
    testMeta: {
      testId: attempt.testId,
      testTitle: attempt.paperTitle,
      startedAt: new Date(attempt.startedAt).toISOString(),
      submittedAt: new Date(attempt.submittedAt).toISOString(),
      allowedDurationSec,
      timeUsedSec: attempt.totalTimeSeconds,
      autoSubmitted: attempt.autoSubmitted,
    },
    overall: {
      score: attempt.totalScore,
      maxMarks: attempt.maxMarks,
      percentage:
        attempt.maxMarks > 0
          ? Number(((attempt.totalScore / attempt.maxMarks) * 100).toFixed(1))
          : 0,
      accuracy: attempt.accuracy,
      correct: attempt.totalCorrect,
      wrong: attempt.totalWrong,
      ...(attempt.totalPartial ? { partial: attempt.totalPartial } : {}),
      unattempted: attempt.totalUnattempted,
      totalTimeSeconds: attempt.totalTimeSeconds,
      totalActiveQuestionTimeSeconds,
      totalAwayTimeSeconds,
    },
    strictMode: attempt.strictMode,
    autoSubmitted: attempt.autoSubmitted,
    autoSubmitReason: attempt.autoSubmitReason,
    focusExitCount: attempt.focusExitCount,
    focusExitEvents: attempt.focusExitEvents.map((ev) => ({
      exitedAt: new Date(ev.exitedAt).toISOString(),
      returnedAt: new Date(ev.returnedAt).toISOString(),
      durationSeconds: ev.durationSeconds,
    })),
    behaviorSummary,
    subjectStats: attempt.subjectStats,
    questions: mappedQuestions,
    questionTelemetry: mappedQuestions,
    rawEventLog: attempt.rawEventLog ?? [],
    calculatorTelemetry,
  };
}

export function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationShort(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  if (mins < 60) return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

export const MIN_TRANSIENT_BLUR_SECONDS = 1.0;

export function shouldRecordFocusExit(
  durationSeconds: number,
  wasDocumentHidden: boolean,
  isAutoSubmit = false
): boolean {
  if (isAutoSubmit || wasDocumentHidden) {
    return true;
  }
  return durationSeconds >= MIN_TRANSIENT_BLUR_SECONDS;
}

export function applyActiveTimeSnapshot(
  session: InProgressExam,
  activeTimes: Record<string, number>,
  nowMs = Date.now(),
  sectionRemainingOverride?: Record<string, number>
): InProgressExam {
  const nextStates: Record<string, QuestionRuntimeState> = {};
  for (const [qId, state] of Object.entries(session.questionStates)) {
    const refSeconds = activeTimes[qId];
    nextStates[qId] = {
      ...state,
      activeTimeSeconds:
        typeof refSeconds === 'number' && Number.isFinite(refSeconds)
          ? Math.max(state.activeTimeSeconds, Math.round(refSeconds))
          : state.activeTimeSeconds,
    };
  }

  return {
    ...session,
    remainingSeconds:
      session.timerMode === 'untimed' || session.durationSeconds <= 0
        ? 0
        : computeRemainingSeconds(
            session.startedAt,
            session.durationSeconds,
            nowMs,
            session.totalPausedMs ?? 0,
            session.pausedAt ?? null
          ),
    ...(sectionRemainingOverride
      ? { sectionRemainingSeconds: { ...sectionRemainingOverride } }
      : session.sectionRemainingSeconds
        ? { sectionRemainingSeconds: session.sectionRemainingSeconds }
        : {}),
    questionStates: nextStates,
    lastSavedAt: session.pausedAt ?? nowMs,
  };
}

export interface SectionTimerAdvanceResult {
  switchedToIndex: number | null;
  allSectionsExpired: boolean;
  expiredSectionNames: string[];
  changed: boolean;
}

export function resolveQuestionSectionTimerKey(
  q: Pick<Question, 'subject' | 'section'> | undefined,
  sectionRemaining: Record<string, number>,
  hasSubjects: boolean
): string | null {
  if (!q) return null;
  const subjectScopedKey = getSectionKey(q.subject, q.section, hasSubjects);
  if (subjectScopedKey in sectionRemaining) return subjectScopedKey;
  const plainKey = q.section.trim();
  if (plainKey in sectionRemaining) return plainKey;
  return null;
}

export function advanceSectionTimersByElapsed(params: {
  questions: Question[];
  hasSubjects: boolean;
  currentQuestionIndex: number;
  sectionRemaining: Record<string, number>;
  lockedSections: Record<string, boolean>;
  elapsedSeconds: number;
}): SectionTimerAdvanceResult {
  const {
    questions,
    hasSubjects,
    currentQuestionIndex,
    sectionRemaining,
    lockedSections,
    elapsedSeconds,
  } = params;

  if (questions.length === 0 || Object.keys(sectionRemaining).length === 0) {
    return {
      switchedToIndex: null,
      allSectionsExpired: false,
      expiredSectionNames: [],
      changed: false,
    };
  }

  const isLocked = (cand: Question): boolean => {
    const key = resolveQuestionSectionTimerKey(cand, sectionRemaining, hasSubjects);
    return key ? Boolean(lockedSections[key]) : false;
  };

  let idx = Math.max(0, Math.min(questions.length - 1, currentQuestionIndex));
  let switchedToIndex: number | null = null;
  const expiredSectionNames: string[] = [];
  let changed = false;
  let remaining = Math.max(0, Math.floor(elapsedSeconds));

  if (isLocked(questions[idx])) {
    const nextIdx = questions.findIndex((cand) => !isLocked(cand));
    if (nextIdx < 0) {
      return {
        switchedToIndex: null,
        allSectionsExpired: true,
        expiredSectionNames,
        changed: false,
      };
    }
    idx = nextIdx;
    switchedToIndex = nextIdx;
    changed = true;
  }

  while (true) {
    const q = questions[idx];
    const secKey = resolveQuestionSectionTimerKey(q, sectionRemaining, hasSubjects);
    if (!secKey) {
      break;
    }

    const avail = Math.max(0, sectionRemaining[secKey] ?? 0);
    if (avail > 0 && remaining < avail) {
      if (remaining > 0) {
        sectionRemaining[secKey] = avail - remaining;
        remaining = 0;
        changed = true;
      }
      break;
    }

    remaining -= avail;
    sectionRemaining[secKey] = 0;
    lockedSections[secKey] = true;
    expiredSectionNames.push(q.section);
    changed = true;

    const nextUnlockedIdx = questions.findIndex((cand) => !isLocked(cand));
    if (nextUnlockedIdx < 0) {
      return {
        switchedToIndex,
        allSectionsExpired: true,
        expiredSectionNames,
        changed,
      };
    }

    idx = nextUnlockedIdx;
    switchedToIndex = nextUnlockedIdx;
  }

  return {
    switchedToIndex,
    allSectionsExpired: false,
    expiredSectionNames,
    changed,
  };
}
