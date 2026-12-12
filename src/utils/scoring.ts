import type {
  AutoSubmitReason,
  DashboardKPIs,
  ExamAttempt,
  FocusExitEvent,
  InProgressExam,
  MarkingScheme,
  PaletteStatus,
  Question,
  QuestionRuntimeState,
  QuestionTelemetry,
  QuestionType,
  RawTestPaper,
  SubjectName,
  SubjectStats,
  TestPaper,
} from '../types/exam';

export const SUBJECTS: SubjectName[] = ['Physics', 'Chemistry', 'Mathematics'];
export const STRICT_EXIT_LIMIT_SECONDS = 30;

export const DEFAULT_MARKING_SCHEME: MarkingScheme = {
  mcq: { correct: 4, wrong: -1 },
  numerical: { correct: 4, wrong: -1 },
};

export function normalizeQuestionType(raw: string): QuestionType {
  const upper = String(raw || '').trim().toUpperCase();
  return upper === 'NUMERICAL' ? 'NUMERICAL' : 'MCQ';
}

const NUMERIC_TO_LETTER_OPTION: Record<string, 'A' | 'B' | 'C' | 'D'> = {
  '1': 'A',
  '2': 'B',
  '3': 'C',
  '4': 'D',
  A: 'A',
  B: 'B',
  C: 'C',
  D: 'D',
};

export function normalizeOptionKey(
  rawKey: unknown,
  fallbackIndex = 0
): 'A' | 'B' | 'C' | 'D' {
  const cleaned = String(rawKey ?? '').trim().toUpperCase();
  if (cleaned in NUMERIC_TO_LETTER_OPTION) {
    return NUMERIC_TO_LETTER_OPTION[cleaned];
  }
  const letters: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
  return letters[fallbackIndex] ?? 'A';
}

const INCOMPLETE_NUMERICAL_ANSWERS = new Set(['-', '.', '-.']);

export function sanitizeSavedAnswer(rawAnswer: string | undefined | null): string {
  const trimmed = String(rawAnswer ?? '').trim();
  if (!trimmed || INCOMPLETE_NUMERICAL_ANSWERS.has(trimmed)) {
    return '';
  }
  return trimmed;
}

export function normalizeCorrectAnswer(type: QuestionType, rawAnswer: unknown): string {
  const trimmed = String(rawAnswer ?? '').trim();
  if (type === 'MCQ') {
    const upper = trimmed.toUpperCase();
    if (upper in NUMERIC_TO_LETTER_OPTION) {
      return NUMERIC_TO_LETTER_OPTION[upper];
    }
    return upper;
  }
  return trimmed;
}

export function computeRemainingSeconds(
  startedAt: number,
  durationSeconds: number,
  nowMs: number = Date.now()
): number {
  return Math.max(0, Math.ceil((startedAt + durationSeconds * 1000 - nowMs) / 1000));
}

export function validateAndNormalizePaper(raw: unknown): TestPaper {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid JSON: root must be an object.');
  }

  const data = raw as Partial<RawTestPaper>;
  if (!data.testId || typeof data.testId !== 'string' || !data.testId.trim()) {
    throw new Error('Missing required string field "testId".');
  }
  if (!data.title || typeof data.title !== 'string' || !data.title.trim()) {
    throw new Error('Missing required string field "title".');
  }
  if (!Array.isArray(data.questions) || data.questions.length === 0) {
    throw new Error('Missing or empty "questions" array.');
  }

  const durationMinutes =
    typeof data.durationMinutes === 'number' && data.durationMinutes > 0
      ? Math.round(data.durationMinutes)
      : 180;

  const markingScheme: MarkingScheme = {
    mcq: {
      correct:
        typeof data.markingScheme?.mcq?.correct === 'number'
          ? data.markingScheme.mcq.correct
          : DEFAULT_MARKING_SCHEME.mcq.correct,
      wrong:
        typeof data.markingScheme?.mcq?.wrong === 'number'
          ? data.markingScheme.mcq.wrong
          : DEFAULT_MARKING_SCHEME.mcq.wrong,
    },
    numerical: {
      correct:
        typeof data.markingScheme?.numerical?.correct === 'number'
          ? data.markingScheme.numerical.correct
          : DEFAULT_MARKING_SCHEME.numerical.correct,
      wrong:
        typeof data.markingScheme?.numerical?.wrong === 'number'
          ? data.markingScheme.numerical.wrong
          : DEFAULT_MARKING_SCHEME.numerical.wrong,
    },
  };

  let mcqCount = 0;
  let numericalCount = 0;
  const seenIds = new Set<string>();
  const seenQNos = new Set<number>();

  const questions: Question[] = data.questions.map((q, idx) => {
    if (!q || typeof q !== 'object') {
      throw new Error(`Question ${idx + 1}: invalid question object.`);
    }

    const qNo =
      typeof q.qNo === 'number' && Number.isFinite(q.qNo) ? q.qNo : idx + 1;
    if (seenQNos.has(qNo)) {
      throw new Error(`Question ${qNo}: duplicate question number (qNo ${qNo}).`);
    }
    seenQNos.add(qNo);

    const id =
      typeof q.id === 'string' && q.id.trim()
        ? q.id.trim()
        : `${data.testId!.trim()}-Q${idx + 1}`;
    if (seenIds.has(id)) {
      throw new Error(`Question ${qNo}: duplicate question id "${id}".`);
    }
    seenIds.add(id);

    const subject = q.subject;
    if (subject !== 'Physics' && subject !== 'Chemistry' && subject !== 'Mathematics') {
      throw new Error(
        `Question ${qNo}: invalid subject "${String(subject)}". Expected Physics, Chemistry, or Mathematics.`
      );
    }
    const section = q.section === 'B' ? 'B' : 'A';
    const type = normalizeQuestionType(q.type);
    if (type === 'MCQ') mcqCount += 1;
    else numericalCount += 1;

    let options: Array<{ key: 'A' | 'B' | 'C' | 'D'; html: string }> = [];
    if (type === 'MCQ') {
      if (!Array.isArray(q.options) || q.options.length !== 4) {
        const foundCount = Array.isArray(q.options) ? q.options.length : 0;
        throw new Error(
          `Question ${qNo}: MCQ must have exactly 4 options with unique keys A-D (found ${foundCount}).`
        );
      }

      const seenOptionKeys = new Set<'A' | 'B' | 'C' | 'D'>();
      options = q.options.map((opt) => {
        if (!opt || typeof opt !== 'object') {
          throw new Error(
            `Question ${qNo}: MCQ option must be an object with key A-D.`
          );
        }
        const cleanedKey = String(opt.key ?? '').trim().toUpperCase();
        if (!(cleanedKey in NUMERIC_TO_LETTER_OPTION)) {
          throw new Error(
            `Question ${qNo}: MCQ option has invalid key "${String(opt.key ?? '')}". Expected unique keys A-D.`
          );
        }
        const normalizedKey = NUMERIC_TO_LETTER_OPTION[cleanedKey];
        if (seenOptionKeys.has(normalizedKey)) {
          throw new Error(
            `Question ${qNo}: MCQ has duplicate option key "${normalizedKey}". Expected unique keys A-D.`
          );
        }
        seenOptionKeys.add(normalizedKey);
        return {
          key: normalizedKey,
          html: String(opt.html ?? ''),
        };
      });
    } else if (Array.isArray(q.options)) {
      options = q.options.map((opt, optIdx) => ({
        key: normalizeOptionKey(opt?.key, optIdx),
        html: String(opt?.html ?? ''),
      }));
    }

    const correctAnswer = normalizeCorrectAnswer(type, q.correctAnswer);
    if (type === 'MCQ') {
      if (
        correctAnswer !== 'A' &&
        correctAnswer !== 'B' &&
        correctAnswer !== 'C' &&
        correctAnswer !== 'D'
      ) {
        throw new Error(
          `Question ${qNo}: MCQ correctAnswer "${String(q.correctAnswer ?? '')}" must be one of A-D (or 1-4).`
        );
      }
    } else {
      if (!correctAnswer || !Number.isFinite(Number(correctAnswer))) {
        throw new Error(
          `Question ${qNo}: numerical correctAnswer "${String(q.correctAnswer ?? '')}" must be a non-blank finite number.`
        );
      }
    }

    return {
      id,
      qNo,
      subject,
      section,
      type,
      chapter: String(q.chapter || 'General'),
      topic: String(q.topic || 'Core Concepts'),
      sourceTag: String(q.sourceTag || 'NTA Pattern'),
      questionHtml: String(q.questionHtml || ''),
      options,
      correctAnswer,
      solutionHtml: String(q.solutionHtml || 'Solution not provided.'),
    };
  });

  questions.sort((a, b) => a.qNo - b.qNo);

  const totalMarks =
    mcqCount * markingScheme.mcq.correct + numericalCount * markingScheme.numerical.correct;

  return {
    testId: data.testId.trim(),
    title: data.title.trim(),
    durationMinutes,
    markingScheme,
    questions,
    importedAt: Date.now(),
    totalMarks,
    mcqCount,
    numericalCount,
  };
}

export function isAnswerCorrect(
  type: QuestionType,
  selectedAnswer: string,
  correctAnswer: string
): boolean {
  const cleanSelected = sanitizeSavedAnswer(selectedAnswer);
  const cleanCorrect = correctAnswer.trim();
  if (!cleanSelected) return false;

  if (type === 'MCQ') {
    return cleanSelected.toUpperCase() === cleanCorrect.toUpperCase();
  }

  // Numerical comparison: support exact string match or numeric equivalence within 1e-4
  if (cleanSelected === cleanCorrect) return true;
  const numSelected = Number(cleanSelected);
  const numCorrect = Number(cleanCorrect);
  if (Number.isFinite(numSelected) && Number.isFinite(numCorrect)) {
    return Math.abs(numSelected - numCorrect) <= 1e-4;
  }
  return false;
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

/**
 * Resolves the next saved answer and NTA palette status for an exam action.
 * - `save` / `save_and_mark`: commits `draftAnswer`.
 * - `mark_for_review` ("Mark & Next"): does NOT save an unconfirmed `draftAnswer`;
 *   it preserves only any previously saved answer while marking for review.
 * - `clear`: clears the saved answer and resets to `not_answered`.
 */
export function resolveQuestionCommit(
  action: 'save' | 'save_and_mark' | 'mark_for_review' | 'clear',
  prevState: QuestionRuntimeState | undefined,
  draftAnswer: string
): { selectedAnswer: string; status: PaletteStatus; markedForReview: boolean } {
  const prevSaved = sanitizeSavedAnswer(prevState?.selectedAnswer);
  let nextAnswer = '';

  if (action === 'clear') {
    nextAnswer = '';
  } else if (action === 'mark_for_review') {
    nextAnswer = prevSaved;
  } else {
    nextAnswer = sanitizeSavedAnswer(draftAnswer);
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

  const questionTelemetry: QuestionTelemetry[] = [];
  const subjectMap: Record<
    SubjectName,
    {
      score: number;
      maxMarks: number;
      correct: number;
      wrong: number;
      unattempted: number;
      activeTimeSeconds: number;
    }
  > = {
    Physics: { score: 0, maxMarks: 0, correct: 0, wrong: 0, unattempted: 0, activeTimeSeconds: 0 },
    Chemistry: { score: 0, maxMarks: 0, correct: 0, wrong: 0, unattempted: 0, activeTimeSeconds: 0 },
    Mathematics: {
      score: 0,
      maxMarks: 0,
      correct: 0,
      wrong: 0,
      unattempted: 0,
      activeTimeSeconds: 0,
    },
  };

  let totalScore = 0;
  let totalCorrect = 0;
  let totalWrong = 0;
  let totalUnattempted = 0;

  for (const q of paper.questions) {
    const rt = session.questionStates[q.id] ?? {
      selectedAnswer: '',
      status: 'not_visited' as PaletteStatus,
      activeTimeSeconds: 0,
      visitCount: 0,
      markedForReview: false,
    };

    const rule = q.type === 'MCQ' ? paper.markingScheme.mcq : paper.markingScheme.numerical;
    subjectMap[q.subject].maxMarks += rule.correct;
    subjectMap[q.subject].activeTimeSeconds += Math.round(rt.activeTimeSeconds);

    // Per NTA rules, BOTH "answered" and "answered_and_marked" (any non-empty saved answer) are evaluated.
    // Incomplete numerical drafts ("-", ".", "-.") are treated as empty / unattempted.
    const selectedAnswer = sanitizeSavedAnswer(rt.selectedAnswer);
    const isEvaluated =
      selectedAnswer.length > 0 &&
      (rt.status === 'answered' || rt.status === 'answered_and_marked');

    let status: 'correct' | 'wrong' | 'unattempted' = 'unattempted';
    let marks = 0;

    if (isEvaluated) {
      if (isAnswerCorrect(q.type, selectedAnswer, q.correctAnswer)) {
        status = 'correct';
        marks = rule.correct;
        totalCorrect += 1;
        subjectMap[q.subject].correct += 1;
      } else {
        status = 'wrong';
        marks = rule.wrong;
        totalWrong += 1;
        subjectMap[q.subject].wrong += 1;
      }
    } else {
      totalUnattempted += 1;
      subjectMap[q.subject].unattempted += 1;
    }

    totalScore += marks;
    subjectMap[q.subject].score += marks;

    questionTelemetry.push({
      questionId: q.id,
      qNo: q.qNo,
      subject: q.subject,
      section: q.section,
      type: q.type,
      chapter: q.chapter,
      topic: q.topic,
      selectedAnswer: isEvaluated ? selectedAnswer : '',
      correctAnswer: q.correctAnswer,
      status,
      marks,
      activeTimeSeconds: Math.round(rt.activeTimeSeconds),
      visitCount: rt.visitCount,
      markedForReview: rt.markedForReview,
    });
  }

  const subjectStats: SubjectStats[] = SUBJECTS.map((subj) => {
    const s = subjectMap[subj];
    const attempted = s.correct + s.wrong;
    const accuracy = attempted > 0 ? Number(((s.correct / attempted) * 100).toFixed(1)) : 0;
    return {
      subject: subj,
      score: s.score,
      maxMarks: s.maxMarks,
      correct: s.correct,
      wrong: s.wrong,
      unattempted: s.unattempted,
      accuracy,
      activeTimeSeconds: s.activeTimeSeconds,
    };
  });

  const totalAttempted = totalCorrect + totalWrong;
  const accuracy =
    totalAttempted > 0 ? Number(((totalCorrect / totalAttempted) * 100).toFixed(1)) : 0;
  // Wall-clock elapsed exam time (includes away time spent outside the app)
  const totalTimeSeconds = Math.min(
    session.durationSeconds,
    Math.max(1, Math.round((submittedAt - session.startedAt) / 1000))
  );
  // Focused in-app per-question active time only (excludes away time)
  const totalActiveQuestionTimeSeconds = questionTelemetry.reduce(
    (acc, q) => acc + q.activeTimeSeconds,
    0
  );
  // Total away time recorded from focus exit events
  const totalAwayTimeSeconds = Number(
    focusExitEvents.reduce((acc, ev) => acc + Math.max(0, ev.durationSeconds), 0).toFixed(1)
  );

  return {
    attemptId: `ATT-${paper.testId}-${submittedAt}`,
    testId: paper.testId,
    paperTitle: paper.title,
    startedAt: session.startedAt,
    submittedAt,
    totalScore,
    maxMarks: paper.totalMarks,
    accuracy,
    totalCorrect,
    totalWrong,
    totalUnattempted,
    totalTimeSeconds,
    totalActiveQuestionTimeSeconds,
    totalAwayTimeSeconds,
    strictMode: session.strictMode,
    autoSubmitted,
    autoSubmitReason,
    focusExitCount,
    focusExitEvents,
    subjectStats,
    questionTelemetry,
    paperSnapshot: paper,
  };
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
      latestMaxMarks: 300,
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
    latestMaxMarks: latest.maxMarks || 300,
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

  return {
    attemptId: attempt.attemptId,
    testId: attempt.testId,
    paperTitle: attempt.paperTitle,
    startedAt: new Date(attempt.startedAt).toISOString(),
    submittedAt: new Date(attempt.submittedAt).toISOString(),
    overall: {
      score: attempt.totalScore,
      maxMarks: attempt.maxMarks,
      accuracy: attempt.accuracy,
      correct: attempt.totalCorrect,
      wrong: attempt.totalWrong,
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
    subjectStats: attempt.subjectStats,
    questionTelemetry: attempt.questionTelemetry.map((q) => {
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
        activeTimeSeconds: q.activeTimeSeconds,
        visitCount: q.visitCount,
        markedForReview: q.markedForReview,
      };
      if (!includeQuestionsAndSolutions) {
        return base;
      }
      const fullQ = questionMap?.get(q.questionId);
      return {
        ...base,
        questionHtml: fullQ?.questionHtml ?? '',
        options: fullQ?.type === 'MCQ' ? fullQ.options : [],
        solutionHtml: fullQ?.solutionHtml ?? '',
      };
    }),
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

/**
 * Determines whether a focus-away interval should be recorded as a real FocusExitEvent.
 * Transient sub-1.0s `window.blur` blips (e.g., mobile browser chrome/system overlays)
 * are ignored unless the document actually became hidden or triggered an auto-submit timeout.
 */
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

/**
 * Merges ref-tracked per-question focused activeTimeSeconds and current wall-clock
 * remainingSeconds into an InProgressExam snapshot for persistence or final grading.
 */
export function applyActiveTimeSnapshot(
  session: InProgressExam,
  activeTimes: Record<string, number>,
  nowMs = Date.now()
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
    remainingSeconds: computeRemainingSeconds(session.startedAt, session.durationSeconds, nowMs),
    questionStates: nextStates,
    lastSavedAt: nowMs,
  };
}


