import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MISC_TEST_CATEGORY_LABEL,
  STANDARD_JEE_MAIN_MAX_MARKS,
  advanceSectionTimersByElapsed,
  applyActiveTimeSnapshot,
  buildPartialSubjectPaper,
  buildResultExportPayload,
  computeDashboardKPIs,
  computeNextPaletteStatus,
  computeRemainingSeconds,
  computeTimewiseAnalysis,
  computeTotalPausedMs,
  createInitialQuestionStates,
  evaluateExamAttempt,
  evaluateStrictExitTimeout,
  filterStandard300MarkAttempts,
  filterStandard300MarkOffline,
  formatCountdown,
  formatPartialAttemptBadge,
  getEffectiveExamCategory,
  inferDefaultAttemptCategory,
  isAnswerCorrect,
  isStandard300MarkExam,
  resolveAttemptCategory,
  resolveQuestionCommit,
  shouldRecordFocusExit,
  validateAndNormalizePaper,
} from './scoring';
import { SAMPLE_TEST_01_RAW } from '../data/sampleTest';

test('validateAndNormalizePaper parses full 75-question NTA Paper 1 schema', () => {
  const paper = validateAndNormalizePaper(SAMPLE_TEST_01_RAW);
  assert.equal(paper.testId, 'JEE-2027-MOCK-01');
  assert.equal(paper.questions.length, 75);
  assert.equal(paper.mcqCount, 60);
  assert.equal(paper.numericalCount, 15);
  assert.equal(paper.totalMarks, 300);
  assert.equal(paper.durationMinutes, 180);
});

test('validateAndNormalizePaper preserves numeric MCQ option keys 1-4 and maps 1-4 correctAnswer for A-D papers', () => {
  const numericKeyPaper = validateAndNormalizePaper({
    testId: 'NUMERIC-OPT-TEST',
    title: 'Numeric Option Keys Paper',
    durationMinutes: 180,
    questions: [
      {
        id: 'Q1',
        qNo: 1,
        subject: 'Physics',
        section: 'A',
        type: 'mcq',
        chapter: 'Kinematics',
        topic: 'Motion',
        sourceTag: 'PYQ',
        questionHtml: 'Find velocity.',
        options: [
          { key: '1', html: '10 m/s' },
          { key: '2', html: '20 m/s' },
          { key: '3', html: '30 m/s' },
          { key: '4', html: '40 m/s' },
        ],
        correctAnswer: '3',
        solutionHtml: 'Option 3 is correct.',
      },
      {
        id: 'Q2',
        qNo: 2,
        subject: 'Physics',
        section: 'A',
        type: 'mcq',
        chapter: 'Kinematics',
        topic: 'Motion',
        sourceTag: 'PYQ',
        questionHtml: 'Pick C.',
        options: [
          { key: 'A', html: '10' },
          { key: 'B', html: '20' },
          { key: 'C', html: '30' },
          { key: 'D', html: '40' },
        ],
        correctAnswer: '3',
        solutionHtml: 'Option 3 maps to C for A-D keys.',
      },
      {
        id: 'Q3',
        qNo: 3,
        subject: 'Mathematics',
        section: 'B',
        type: 'numerical',
        chapter: 'Algebra',
        topic: 'Roots',
        sourceTag: 'PYQ',
        questionHtml: 'Compute $2+2$.',
        options: [],
        correctAnswer: '4',
        solutionHtml: '4',
      },
    ],
  });

  // Exact option keys ('1'..'4') are preserved cleanly
  assert.deepEqual(
    numericKeyPaper.questions[0].options.map((o) => o.key),
    ['1', '2', '3', '4']
  );
  assert.equal(numericKeyPaper.questions[0].correctAnswer, '3');

  // Legacy JEE A-D options with numeric '3' correctAnswer still map cleanly to 'C'
  assert.equal(numericKeyPaper.questions[1].correctAnswer, 'C');

  // Numerical answer "4" must remain "4"
  assert.equal(numericKeyPaper.questions[2].correctAnswer, '4');
});

test('validateAndNormalizePaper rejects malformed papers cleanly', () => {
  assert.throws(() => validateAndNormalizePaper({}), /title/);
  assert.throws(
    () => validateAndNormalizePaper({ testId: 'T1', title: 'Test', questions: [] }),
    /questions/
  );
});

test('isAnswerCorrect handles MCQ case-insensitivity and Numerical equivalence', () => {
  assert.equal(isAnswerCorrect('MCQ', 'b', 'B'), true);
  assert.equal(isAnswerCorrect('MCQ', 'A', 'C'), false);
  assert.equal(isAnswerCorrect('NUMERICAL', '4.50', '4.5'), true);
  assert.equal(isAnswerCorrect('NUMERICAL', '-12.0000', '-12'), true);
  assert.equal(isAnswerCorrect('NUMERICAL', '4.51', '4.5'), false);
  assert.equal(isAnswerCorrect('NUMERICAL', '', '4.5'), false);
});

test('NTA palette state transitions and Mark & Next vs Save & Mark follow official rules', () => {
  assert.deepEqual(computeNextPaletteStatus('visit', false, 'not_visited'), {
    status: 'not_answered',
    markedForReview: false,
  });
  assert.deepEqual(computeNextPaletteStatus('save', true, 'not_answered'), {
    status: 'answered',
    markedForReview: false,
  });
  assert.deepEqual(computeNextPaletteStatus('save_and_mark', true, 'not_answered'), {
    status: 'answered_and_marked',
    markedForReview: true,
  });
  assert.deepEqual(computeNextPaletteStatus('mark_for_review', false, 'not_answered'), {
    status: 'marked_for_review',
    markedForReview: true,
  });
  assert.deepEqual(computeNextPaletteStatus('clear', false, 'answered_and_marked'), {
    status: 'not_answered',
    markedForReview: false,
  });

  // Mark & Next must NOT save an unconfirmed draftAnswer when no prior saved answer exists
  const markUnsaved = resolveQuestionCommit(
    'mark_for_review',
    {
      selectedAnswer: '',
      status: 'not_answered',
      activeTimeSeconds: 10,
      visitCount: 1,
      markedForReview: false,
    },
    'B'
  );
  assert.deepEqual(markUnsaved, {
    selectedAnswer: '',
    status: 'marked_for_review',
    markedForReview: true,
  });

  // Mark & Next preserves a previously saved answer (does not overwrite with unconfirmed draft)
  const markWithPrior = resolveQuestionCommit(
    'mark_for_review',
    {
      selectedAnswer: 'A',
      status: 'answered',
      activeTimeSeconds: 20,
      visitCount: 2,
      markedForReview: false,
    },
    'C'
  );
  assert.deepEqual(markWithPrior, {
    selectedAnswer: 'A',
    status: 'answered_and_marked',
    markedForReview: true,
  });

  // Save & Mark commits the draftAnswer and sets answered_and_marked
  const saveAndMark = resolveQuestionCommit(
    'save_and_mark',
    {
      selectedAnswer: '',
      status: 'not_answered',
      activeTimeSeconds: 15,
      visitCount: 1,
      markedForReview: false,
    },
    'B'
  );
  assert.deepEqual(saveAndMark, {
    selectedAnswer: 'B',
    status: 'answered_and_marked',
    markedForReview: true,
  });
});

test('computeRemainingSeconds tracks wall-clock deadline accurately', () => {
  const start = 1_700_000_000_000;
  assert.equal(computeRemainingSeconds(start, 10800, start), 10800);
  assert.equal(computeRemainingSeconds(start, 10800, start + 60_000), 10740);
  assert.equal(computeRemainingSeconds(start, 10800, start + 10_799_200), 1);
  assert.equal(computeRemainingSeconds(start, 10800, start + 10_805_000), 0);
});

test('evaluateExamAttempt evaluates Answered AND Answered & Marked per NTA rules (+4/-1)', () => {
  const paper = validateAndNormalizePaper(SAMPLE_TEST_01_RAW);
  const states = createInitialQuestionStates(paper.questions);

  // Q1 (Physics MCQ): correct, answered -> +4
  states[paper.questions[0].id] = {
    selectedAnswer: paper.questions[0].correctAnswer,
    status: 'answered',
    activeTimeSeconds: 45,
    visitCount: 1,
    markedForReview: false,
  };
  // Q2 (Physics MCQ): correct, answered_and_marked -> +4 (MUST be evaluated per NTA rules!)
  states[paper.questions[1].id] = {
    selectedAnswer: paper.questions[1].correctAnswer,
    status: 'answered_and_marked',
    activeTimeSeconds: 60,
    visitCount: 2,
    markedForReview: true,
  };
  // Q21 (Physics Numerical): wrong, answered -> -1
  states[paper.questions[20].id] = {
    selectedAnswer: '9999',
    status: 'answered',
    activeTimeSeconds: 90,
    visitCount: 1,
    markedForReview: false,
  };
  // Q22 (Physics Numerical): correct, answered -> +4
  states[paper.questions[21].id] = {
    selectedAnswer: paper.questions[21].correctAnswer,
    status: 'answered',
    activeTimeSeconds: 70,
    visitCount: 1,
    markedForReview: false,
  };

  const attempt = evaluateExamAttempt({
    paper,
    session: {
      id: 'active',
      sessionId: 'S1',
      testId: paper.testId,
      paperTitle: paper.title,
      startedAt: 1000,
      lastSavedAt: 2000,
      remainingSeconds: 10000,
      durationSeconds: 10800,
      currentQuestionIndex: 0,
      activeSubject: 'Physics',
      strictMode: true,
      strictExitStartedAt: null,
      focusExitCount: 0,
      focusExitEvents: [],
      questionStates: states,
    },
    submittedAt: 3000,
    autoSubmitted: false,
    autoSubmitReason: null,
  });

  // 3 correct (+12) + 1 wrong (-1) = 11
  assert.equal(attempt.totalScore, 11);
  assert.equal(attempt.totalCorrect, 3);
  assert.equal(attempt.totalWrong, 1);
  assert.equal(attempt.totalUnattempted, 71);
  assert.equal(attempt.accuracy, 75);
});

test('evaluateStrictExitTimeout triggers auto-submit strictly beyond 30 seconds', () => {
  const start = 1_000_000;
  assert.deepEqual(evaluateStrictExitTimeout(true, start, start + 29_900), {
    shouldAutoSubmit: false,
    elapsedSeconds: 29.9,
  });
  assert.deepEqual(evaluateStrictExitTimeout(true, start, start + 30_000), {
    shouldAutoSubmit: false,
    elapsedSeconds: 30,
  });
  assert.deepEqual(evaluateStrictExitTimeout(true, start, start + 30_500), {
    shouldAutoSubmit: true,
    elapsedSeconds: 30.5,
  });
  // Standard mode never auto-submits
  assert.deepEqual(evaluateStrictExitTimeout(false, start, start + 120_000), {
    shouldAutoSubmit: false,
    elapsedSeconds: 0,
  });
});

test('computeDashboardKPIs and formatCountdown compute accurate metrics', () => {
  assert.equal(formatCountdown(10800), '03:00:00');
  assert.equal(formatCountdown(65), '00:01:05');

  const empty = computeDashboardKPIs([]);
  assert.equal(empty.completedAttempts, 0);
  assert.equal(empty.latestScore, null);
});

test('evaluateExamAttempt separates wall-clock totalTimeSeconds from focused activeQuestionTimeSeconds and away time, and supports strict_mode_internet_detected', () => {
  const paper = validateAndNormalizePaper(SAMPLE_TEST_01_RAW);
  const states = createInitialQuestionStates(paper.questions);

  // Q1 correct: 40s focused
  states[paper.questions[0].id] = {
    selectedAnswer: paper.questions[0].correctAnswer,
    status: 'answered',
    activeTimeSeconds: 40,
    visitCount: 1,
    markedForReview: false,
  };
  // Q2 wrong: 120s focused (slowest)
  states[paper.questions[1].id] = {
    selectedAnswer: paper.questions[1].correctAnswer === 'A' ? 'B' : 'A',
    status: 'answered',
    activeTimeSeconds: 120,
    visitCount: 2,
    markedForReview: false,
  };

  const startedAt = 1_700_000_000_000;
  // Wall-clock elapsed: 200 seconds (160s focused on questions + 40s away/overhead)
  const submittedAt = startedAt + 200_000;

  const attempt = evaluateExamAttempt({
    paper,
    session: {
      id: 'active',
      sessionId: 'S-TIMEWISE',
      testId: paper.testId,
      paperTitle: paper.title,
      startedAt,
      lastSavedAt: submittedAt,
      remainingSeconds: 10600,
      durationSeconds: 10800,
      currentQuestionIndex: 1,
      activeSubject: 'Physics',
      strictMode: true,
      strictExitStartedAt: null,
      focusExitCount: 2,
      focusExitEvents: [
        { exitedAt: startedAt + 50_000, returnedAt: startedAt + 65_000, durationSeconds: 15 },
        { exitedAt: startedAt + 100_000, returnedAt: startedAt + 122_500, durationSeconds: 22.5 },
      ],
      questionStates: states,
    },
    submittedAt,
    autoSubmitted: true,
    autoSubmitReason: 'strict_mode_internet_detected',
  });

  assert.equal(attempt.totalTimeSeconds, 200);
  assert.equal(attempt.totalActiveQuestionTimeSeconds, 160);
  assert.equal(attempt.totalAwayTimeSeconds, 37.5);
  assert.equal(attempt.autoSubmitReason, 'strict_mode_internet_detected');

  const exported = buildResultExportPayload(attempt);
  assert.equal(exported.overall.totalTimeSeconds, 200);
  assert.equal(exported.overall.totalActiveQuestionTimeSeconds, 160);
  assert.equal(exported.overall.totalAwayTimeSeconds, 37.5);
  assert.equal(exported.autoSubmitReason, 'strict_mode_internet_detected');

  const analysis = computeTimewiseAnalysis(attempt);
  assert.equal(analysis.totalTimeSeconds, 200);
  assert.equal(analysis.totalActiveQuestionTimeSeconds, 160);
  assert.equal(analysis.totalAwayTimeSeconds, 37.5);
  assert.equal(analysis.avgCorrectTimeSeconds, 40);
  assert.equal(analysis.avgWrongTimeSeconds, 120);
  assert.equal(analysis.slowestQuestion?.qNo, 2);
  assert.equal(analysis.maxQuestionTimeSeconds, 120);
});

test('shouldRecordFocusExit ignores transient sub-1.0s blur blips but records real exits and hidden tabs', () => {
  assert.equal(shouldRecordFocusExit(0.2, false, false), false);
  assert.equal(shouldRecordFocusExit(0.3, false, false), false);
  assert.equal(shouldRecordFocusExit(0.9, false, false), false);
  assert.equal(shouldRecordFocusExit(1.0, false, false), true);
  assert.equal(shouldRecordFocusExit(2.4, false, false), true);
  assert.equal(shouldRecordFocusExit(0.2, true, false), true);
  assert.equal(shouldRecordFocusExit(0.1, false, true), true);
});

test('applyActiveTimeSnapshot merges ref-tracked activeTimeSeconds and wall-clock remainingSeconds', () => {
  const paper = validateAndNormalizePaper(SAMPLE_TEST_01_RAW);
  const states = createInitialQuestionStates(paper.questions);
  const q1 = paper.questions[0].id;
  const q2 = paper.questions[1].id;
  const start = 1_700_000_000_000;

  const merged = applyActiveTimeSnapshot(
    {
      id: 'active',
      sessionId: 'S-FLUSH',
      testId: paper.testId,
      paperTitle: paper.title,
      startedAt: start,
      lastSavedAt: start,
      remainingSeconds: 10800,
      durationSeconds: 10800,
      currentQuestionIndex: 1,
      activeSubject: 'Physics',
      strictMode: false,
      strictExitStartedAt: null,
      focusExitCount: 0,
      focusExitEvents: [],
      questionStates: states,
    },
    { [q1]: 42, [q2]: 19 },
    start + 65_000
  );

  assert.equal(merged.questionStates[q1].activeTimeSeconds, 42);
  assert.equal(merged.questionStates[q2].activeTimeSeconds, 19);
  assert.equal(merged.remainingSeconds, 10735);
  assert.equal(merged.lastSavedAt, start + 65_000);
});

test('buildResultExportPayload always includes question type and optionally includes question text & solutions', () => {
  const paper = validateAndNormalizePaper(SAMPLE_TEST_01_RAW);
  const states = createInitialQuestionStates(paper.questions);
  const attempt = evaluateExamAttempt({
    paper,
    session: {
      id: 'active',
      sessionId: 'S-EXPORT',
      testId: paper.testId,
      paperTitle: paper.title,
      startedAt: 1_700_000_000_000,
      lastSavedAt: 1_700_000_060_000,
      remainingSeconds: 10740,
      durationSeconds: 10800,
      currentQuestionIndex: 0,
      activeSubject: 'Physics',
      strictMode: false,
      strictExitStartedAt: null,
      focusExitCount: 0,
      focusExitEvents: [],
      questionStates: states,
    },
    submittedAt: 1_700_000_060_000,
    autoSubmitted: false,
    autoSubmitReason: null,
  });

  const lightweight = buildResultExportPayload(attempt);
  assert.equal(lightweight.questionTelemetry[0].type, paper.questions[0].type);
  assert.equal('questionHtml' in lightweight.questionTelemetry[0], false);
  assert.equal('solutionHtml' in lightweight.questionTelemetry[0], false);

  const full = buildResultExportPayload(attempt, { includeQuestionsAndSolutions: true });
  const firstFull = full.questionTelemetry[0] as typeof full.questionTelemetry[0] & {
    questionHtml?: string;
    solutionHtml?: string;
    options?: unknown[];
  };
  assert.equal(firstFull.type, paper.questions[0].type);
  assert.equal(firstFull.questionHtml, paper.questions[0].questionHtml);
  assert.equal(firstFull.solutionHtml, paper.questions[0].solutionHtml);
  assert.equal(Array.isArray(firstFull.options), true);
});

test('incomplete numerical drafts ("-", ".", "-.") are treated as empty in save/mark actions and unattempted during evaluation', () => {
  const incompleteValues = ['-', '.', '-.', '  -  ', ' . ', ' -. '];

  for (const draft of incompleteValues) {
    assert.equal(isAnswerCorrect('NUMERICAL', draft, '4'), false);
    assert.equal(isAnswerCorrect('NUMERICAL', draft, draft.trim()), false);

    // Save & Next treats incomplete numerical draft as empty -> not_answered
    const saveRes = resolveQuestionCommit(
      'save',
      {
        selectedAnswer: '',
        status: 'not_answered',
        activeTimeSeconds: 5,
        visitCount: 1,
        markedForReview: false,
      },
      draft
    );
    assert.deepEqual(saveRes, {
      selectedAnswer: '',
      status: 'not_answered',
      markedForReview: false,
    });

    // Save & Mark treats incomplete numerical draft as empty -> marked_for_review (not answered_and_marked)
    const saveMarkRes = resolveQuestionCommit(
      'save_and_mark',
      {
        selectedAnswer: '',
        status: 'not_answered',
        activeTimeSeconds: 5,
        visitCount: 1,
        markedForReview: false,
      },
      draft
    );
    assert.deepEqual(saveMarkRes, {
      selectedAnswer: '',
      status: 'marked_for_review',
      markedForReview: true,
    });

    // Mark & Next also cleans legacy incomplete previously saved answers
    const markRes = resolveQuestionCommit(
      'mark_for_review',
      {
        selectedAnswer: draft,
        status: 'answered',
        activeTimeSeconds: 5,
        visitCount: 1,
        markedForReview: false,
      },
      draft
    );
    assert.deepEqual(markRes, {
      selectedAnswer: '',
      status: 'marked_for_review',
      markedForReview: true,
    });
  }

  // Even if an older in-progress session stored "-", ".", or "-." with status "answered",
  // evaluateExamAttempt must treat it as unattempted (0 marks, NOT -1)
  const paper = validateAndNormalizePaper(SAMPLE_TEST_01_RAW);
  const states = createInitialQuestionStates(paper.questions);
  const numQs = paper.questions.filter((q) => q.type === 'NUMERICAL');

  states[numQs[0].id] = {
    selectedAnswer: '-',
    status: 'answered',
    activeTimeSeconds: 20,
    visitCount: 1,
    markedForReview: false,
  };
  states[numQs[1].id] = {
    selectedAnswer: '.',
    status: 'answered_and_marked',
    activeTimeSeconds: 15,
    visitCount: 1,
    markedForReview: true,
  };
  states[numQs[2].id] = {
    selectedAnswer: '-.',
    status: 'answered',
    activeTimeSeconds: 10,
    visitCount: 1,
    markedForReview: false,
  };

  const attempt = evaluateExamAttempt({
    paper,
    session: {
      id: 'active',
      sessionId: 'S-INCOMPLETE-NUM',
      testId: paper.testId,
      paperTitle: paper.title,
      startedAt: 1000,
      lastSavedAt: 5000,
      remainingSeconds: 10796,
      durationSeconds: 10800,
      currentQuestionIndex: 0,
      activeSubject: 'Physics',
      strictMode: false,
      strictExitStartedAt: null,
      focusExitCount: 0,
      focusExitEvents: [],
      questionStates: states,
    },
    submittedAt: 5000,
    autoSubmitted: false,
    autoSubmitReason: null,
  });

  assert.equal(attempt.totalScore, 0);
  assert.equal(attempt.totalWrong, 0);
  assert.equal(attempt.totalUnattempted, paper.questions.length);

  for (let i = 0; i < 3; i += 1) {
    const telemetry = attempt.questionTelemetry.find((t) => t.questionId === numQs[i].id);
    assert.equal(telemetry?.status, 'unattempted');
    assert.equal(telemetry?.marks, 0);
    assert.equal(telemetry?.selectedAnswer, '');
  }
});

test('validateAndNormalizePaper rejects invalid MCQ options, invalid answers, and duplicate ids or qNos with question number and reason', () => {
  const validMcq = (overrides: Record<string, unknown> = {}) => ({
    id: 'Q1',
    qNo: 1,
    subject: 'Physics',
    section: 'A',
    type: 'MCQ',
    chapter: 'Kinematics',
    topic: 'Motion',
    questionHtml: 'Find speed.',
    options: [
      { key: 'A', html: '1' },
      { key: 'B', html: '2' },
      { key: 'C', html: '3' },
      { key: 'D', html: '4' },
    ],
    correctAnswer: 'A',
    solutionHtml: 'A',
    ...overrides,
  });

  const validNum = (overrides: Record<string, unknown> = {}) => ({
    id: 'Q2',
    qNo: 2,
    subject: 'Mathematics',
    section: 'B',
    type: 'NUMERICAL',
    chapter: 'Algebra',
    topic: 'Roots',
    questionHtml: 'Find x.',
    options: [],
    correctAnswer: '12.5',
    solutionHtml: '12.5',
    ...overrides,
  });

  const wrap = (questions: unknown[]) => ({
    testId: 'VAL-TEST',
    title: 'Validation Paper',
    durationMinutes: 180,
    questions,
  });

  // 1. MCQ has fewer than 2 options
  assert.throws(
    () =>
      validateAndNormalizePaper(
        wrap([
          validMcq({
            qNo: 7,
            options: [{ key: 'A', html: '1' }],
          }),
        ])
      ),
    /Question 7.*at least 2 options/i
  );

  // 2. MCQ has duplicate option keys
  assert.throws(
    () =>
      validateAndNormalizePaper(
        wrap([
          validMcq({
            qNo: 8,
            options: [
              { key: 'A', html: '1' },
              { key: 'A', html: '2' },
              { key: 'C', html: '3' },
              { key: 'D', html: '4' },
            ],
          }),
        ])
      ),
    /Question 8.*duplicate option (key|id)/i
  );

  // 3. MCQ with 5 options (A-E) or 2 options (True/False) is accepted when correctAnswer matches
  const fiveOptionPaper = validateAndNormalizePaper(
    wrap([
      validMcq({
        qNo: 9,
        options: [
          { key: 'A', html: '1' },
          { key: 'B', html: '2' },
          { key: 'C', html: '3' },
          { key: 'D', html: '4' },
          { key: 'E', html: '5' },
        ],
        correctAnswer: 'E',
      }),
    ])
  );
  assert.equal(fiveOptionPaper.questions[0].options.length, 5);
  assert.equal(fiveOptionPaper.questions[0].correctAnswer, 'E');

  // 4. MCQ correctAnswer does not match any option key
  assert.throws(
    () => validateAndNormalizePaper(wrap([validMcq({ qNo: 10, correctAnswer: 'E' })])),
    /Question 10.*correctAnswer/i
  );
  assert.throws(
    () => validateAndNormalizePaper(wrap([validMcq({ qNo: 11, correctAnswer: '5' })])),
    /Question 11.*correctAnswer/i
  );
  assert.throws(
    () => validateAndNormalizePaper(wrap([validMcq({ qNo: 12, correctAnswer: '' })])),
    /Question 12.*correctAnswer/i
  );

  // 5. Numerical correctAnswer is blank or not a finite number / valid range
  for (const badAnswer of ['', '   ', '-', '.', '-.', 'abc', 'NaN', 'Infinity', '-Infinity']) {
    assert.throws(
      () => validateAndNormalizePaper(wrap([validNum({ qNo: 21, correctAnswer: badAnswer })])),
      /Question 21.*finite number/i
    );
  }

  // 6. Repeated question id
  assert.throws(
    () =>
      validateAndNormalizePaper(
        wrap([validMcq({ id: 'DUP-ID', qNo: 1 }), validNum({ id: 'DUP-ID', qNo: 2 })])
      ),
    /Question 2.*duplicate question id/i
  );

  // 7. Repeated qNo
  assert.throws(
    () =>
      validateAndNormalizePaper(
        wrap([validMcq({ id: 'Q-A', qNo: 5 }), validNum({ id: 'Q-B', qNo: 5 })])
      ),
    /Question 5.*duplicate question number/i
  );
});

test('advanceSectionTimersByElapsed deducts wall-clock elapsed time across section transitions and lockouts', () => {
  const paper = validateAndNormalizePaper({
    title: 'Sectional Wall-Clock Test',
    sections: [
      { name: 'A', subject: 'Physics', durationMinutes: 10 },
      { name: 'B', subject: 'Chemistry', durationMinutes: 5 },
    ],
    questions: [
      {
        id: 'Q1',
        qNo: 1,
        subject: 'Physics',
        section: 'A',
        type: 'mcq',
        questionHtml: 'P1',
        options: ['1', '2'],
        correctAnswer: 'A',
      },
      {
        id: 'Q2',
        qNo: 2,
        subject: 'Chemistry',
        section: 'B',
        type: 'mcq',
        questionHtml: 'C1',
        options: ['1', '2'],
        correctAnswer: 'A',
      },
    ],
  });

  const sectionRemaining: Record<string, number> = {
    'Physics::A': 600,
    'Chemistry::B': 300,
  };
  const lockedSections: Record<string, boolean> = {};

  // Away for 650s while on Physics::A -> locks Physics::A and deducts remaining 50s from Chemistry::B
  const res1 = advanceSectionTimersByElapsed({
    questions: paper.questions,
    hasSubjects: true,
    currentQuestionIndex: 0,
    sectionRemaining,
    lockedSections,
    elapsedSeconds: 650,
  });

  assert.equal(res1.allSectionsExpired, false);
  assert.equal(res1.switchedToIndex, 1);
  assert.equal(lockedSections['Physics::A'], true);
  assert.equal(sectionRemaining['Physics::A'], 0);
  assert.equal(sectionRemaining['Chemistry::B'], 250);

  // Away another 250s -> expires final section
  const res2 = advanceSectionTimersByElapsed({
    questions: paper.questions,
    hasSubjects: true,
    currentQuestionIndex: 1,
    sectionRemaining,
    lockedSections,
    elapsedSeconds: 250,
  });
  assert.equal(res2.allSectionsExpired, true);
  assert.equal(lockedSections['Chemistry::B'], true);
  assert.equal(sectionRemaining['Chemistry::B'], 0);
});

test('timed and strict exam pause freezes remainingSeconds, section timers, and strictPauseUsed across reload and submit', () => {
  const paper = validateAndNormalizePaper(SAMPLE_TEST_01_RAW);
  const states = createInitialQuestionStates(paper.questions);
  const startedAt = 1_000_000;
  const durationSeconds = 180 * 60; // 10800s

  // Student works 600s, pauses at startedAt + 600s, then reloads 1200s later
  const pausedAt = startedAt + 600_000;
  const reloadNow = pausedAt + 1_200_000;

  assert.equal(
    computeRemainingSeconds(startedAt, durationSeconds, reloadNow, 0, pausedAt),
    10200
  );
  assert.equal(
    computeTotalPausedMs({ pausedAt, totalPausedMs: 0 }, reloadNow),
    1_200_000
  );

  const pausedSession = {
    id: 'active' as const,
    sessionId: 'S-STRICT-PAUSE',
    testId: paper.testId,
    paperTitle: paper.title,
    startedAt,
    lastSavedAt: pausedAt,
    remainingSeconds: 10200,
    durationSeconds,
    timerMode: 'default' as const,
    pausedAt,
    totalPausedMs: 0,
    strictPauseUsed: true,
    pauseCount: 1,
    sectionRemainingSeconds: { 'Physics::A': 1200, 'Chemistry::A': 1800 },
    currentQuestionIndex: 0,
    activeSubject: 'Physics',
    strictMode: true,
    strictExitStartedAt: null,
    focusExitCount: 0,
    focusExitEvents: [],
    questionStates: states,
  };

  // Snapshot taken while paused must NOT deduct wall-clock away time or overwrite strictPauseUsed/pauseCount
  const snap = applyActiveTimeSnapshot(pausedSession, { [paper.questions[0].id]: 45 }, reloadNow);
  assert.equal(snap.remainingSeconds, 10200);
  assert.equal(snap.lastSavedAt, pausedAt);
  assert.equal(snap.strictPauseUsed, true);
  assert.equal(snap.pauseCount, 1);
  assert.deepEqual(snap.sectionRemainingSeconds, { 'Physics::A': 1200, 'Chemistry::A': 1800 });

  // Submitting directly while paused subtracts active pause interval from totalTimeSeconds
  const attemptWhilePaused = evaluateExamAttempt({
    paper,
    session: snap,
    submittedAt: reloadNow,
    autoSubmitted: false,
    autoSubmitReason: null,
  });
  assert.equal(attemptWhilePaused.totalTimeSeconds, 600);
  assert.equal(attemptWhilePaused.strictPauseUsed, true);
  assert.equal(attemptWhilePaused.pauseCount, 1);
  assert.equal(attemptWhilePaused.totalPausedMs, 1_200_000);

  // Resuming at reloadNow (totalPausedMs = 1_200_000, pausedAt = null) and working 300s more
  const resumedNow = reloadNow + 300_000;
  assert.equal(
    computeRemainingSeconds(startedAt, durationSeconds, resumedNow, 1_200_000, null),
    9900
  );
  const attemptAfterResume = evaluateExamAttempt({
    paper,
    session: {
      ...snap,
      pausedAt: null,
      totalPausedMs: 1_200_000,
    },
    submittedAt: resumedNow,
    autoSubmitted: false,
    autoSubmitReason: null,
  });
  assert.equal(attemptAfterResume.totalTimeSeconds, 900);
  assert.equal(attemptAfterResume.strictPauseUsed, true);
  assert.equal(attemptAfterResume.pauseCount, 1);
  assert.equal(attemptAfterResume.totalPausedMs, 1_200_000);
});

test('300-mark exam categorization helpers classify non-300 papers as Miscellaneous / Chapterwise Test', () => {
  assert.equal(STANDARD_JEE_MAIN_MAX_MARKS, 300);
  assert.equal(MISC_TEST_CATEGORY_LABEL, 'Miscellaneous / Chapterwise Test');

  assert.equal(isStandard300MarkExam({ maxMarks: 300 }), true);
  assert.equal(isStandard300MarkExam({ totalMarks: 300 }), true);
  assert.equal(isStandard300MarkExam({ maxMarks: 100 }), false);
  assert.equal(isStandard300MarkExam({ maxMarks: 360 }), false);
  assert.equal(isStandard300MarkExam({ maxMarks: null, totalMarks: undefined }), false);

  assert.equal(
    getEffectiveExamCategory({ maxMarks: 300, examType: 'PYQ 2026' }),
    'PYQ 2026'
  );
  assert.equal(getEffectiveExamCategory({ maxMarks: 300 }), 'Full Mock');
  assert.equal(
    getEffectiveExamCategory({ maxMarks: 120, examType: 'PYQ 2026' }),
    MISC_TEST_CATEGORY_LABEL
  );
  assert.equal(
    getEffectiveExamCategory({ maxMarks: 360, examType: 'JEE Advanced' }),
    MISC_TEST_CATEGORY_LABEL
  );

  const attempts = [
    { id: 'a1', maxMarks: 300 },
    { id: 'a2', maxMarks: 100 },
    { id: 'a3', maxMarks: 360 },
  ];
  assert.deepEqual(
    filterStandard300MarkAttempts(attempts).map((a) => a.id),
    ['a1']
  );

  const offline = [
    { id: 'o1', maxMarks: 300 },
    { id: 'o2', maxMarks: 180 },
  ];
  assert.deepEqual(
    filterStandard300MarkOffline(offline).map((o) => o.id),
    ['o1']
  );
});

test('buildPartialSubjectPaper filters questions, recomputes counts/marks, and strips section timers', () => {
  const fullPaper = validateAndNormalizePaper(SAMPLE_TEST_01_RAW);
  const sectionTimedPaper = {
    ...fullPaper,
    sections: fullPaper.subjects.map((subj) => ({
      name: `${subj} Section`,
      subject: subj,
      durationMinutes: 60,
    })),
  };

  // Single-subject attempt: Physics only (25 Qs, 100 marks, 60 min scaled)
  const phyPaper = buildPartialSubjectPaper(sectionTimedPaper, ['Physics'], 60);
  assert.equal(phyPaper.questions.length, 25);
  assert.equal(phyPaper.totalMarks, 100);
  assert.equal(phyPaper.durationMinutes, 60);
  assert.deepEqual(phyPaper.subjects, ['Physics']);
  assert.equal(phyPaper.sections?.length, 1);
  assert.equal(phyPaper.sections?.[0].durationMinutes, undefined);

  // Double-subject attempt: Physics + Chemistry (50 Qs, 200 marks, 120 min scaled)
  const pcPaper = buildPartialSubjectPaper(sectionTimedPaper, ['Physics', 'Chemistry'], 120);
  assert.equal(pcPaper.questions.length, 50);
  assert.equal(pcPaper.totalMarks, 200);
  assert.equal(pcPaper.durationMinutes, 120);
  assert.deepEqual(pcPaper.subjects, ['Physics', 'Chemistry']);
  assert.equal(
    pcPaper.sections?.every((s) => s.durationMinutes === undefined),
    true
  );
});

test('evaluateExamAttempt and buildResultExportPayload preserve partial-subject metadata and split analysis flags', () => {
  const fullPaper = validateAndNormalizePaper(SAMPLE_TEST_01_RAW);
  const partialPaper = buildPartialSubjectPaper(fullPaper, ['Physics', 'Chemistry'], 120);
  const qStates = createInitialQuestionStates(partialPaper.questions);
  const now = Date.now();

  const attempt = evaluateExamAttempt({
    paper: partialPaper,
    session: {
      id: 'active',
      sessionId: 'SES-PARTIAL-1',
      testId: partialPaper.testId,
      paperTitle: partialPaper.title,
      startedAt: now - 600_000,
      lastSavedAt: now,
      remainingSeconds: 6600,
      durationSeconds: 7200,
      timerMode: 'default',
      currentQuestionIndex: 0,
      activeSubject: 'Physics',
      strictMode: false,
      isPartialSubjectAttempt: true,
      attemptedSubjects: ['Physics', 'Chemistry'],
      attemptCategory: 'misc',
      includeInAnalysis: true,
      includeInSubjectAnalysis: true,
      includeInOverallAnalysis: false,
      strictExitStartedAt: null,
      focusExitCount: 0,
      focusExitEvents: [],
      questionStates: qStates,
    },
    submittedAt: now,
    autoSubmitted: false,
    autoSubmitReason: null,
  });

  assert.equal(attempt.isPartialSubjectAttempt, true);
  assert.deepEqual(attempt.attemptedSubjects, ['Physics', 'Chemistry']);
  assert.equal(attempt.attemptCategory, 'misc');
  assert.equal(attempt.maxMarks, 200);
  assert.equal(attempt.includeInOverallAnalysis, false);
  assert.equal(attempt.includeInSubjectAnalysis, true);
  assert.equal(attempt.subjectStats.length, 2);
  assert.equal(
    attempt.subjectStats.some((s) => s.subject.toLowerCase().includes('math')),
    false
  );

  const exported = buildResultExportPayload(attempt);
  assert.equal(exported.isPartialSubjectAttempt, true);
  assert.deepEqual(exported.attemptedSubjects, ['Physics', 'Chemistry']);
  assert.equal(exported.attemptCategory, 'misc');
  assert.equal(exported.includeInOverallAnalysis, false);
  assert.equal(exported.includeInSubjectAnalysis, true);
  assert.equal(exported.maxMarks, 200);
});

test('inferDefaultAttemptCategory and resolveAttemptCategory map GTMs, PYQs, and Misc correctly', () => {
  assert.equal(inferDefaultAttemptCategory({ title: 'IGTM 04 Full Test', maxMarks: 300 }), 'gtm_igtm');
  assert.equal(inferDefaultAttemptCategory({ title: 'Official GTM 02', maxMarks: 300 }), 'gtm_official');
  assert.equal(inferDefaultAttemptCategory({ title: 'JEE Main 2026 Jan 24 Shift 1', maxMarks: 300 }), 'pyq');
  assert.equal(inferDefaultAttemptCategory({ title: 'Electrostatics Chapter Test', maxMarks: 100 }), 'misc');
  assert.equal(
    resolveAttemptCategory({
      paperTitle: 'Official GTM 01',
      maxMarks: 300,
      isPartialSubjectAttempt: true,
      attemptCategory: 'gtm_official',
    }),
    'misc'
  );
  assert.equal(formatPartialAttemptBadge({ isPartialSubjectAttempt: true, attemptedSubjects: ['Physics'], maxMarks: 100 }), 'Physics Only · 100 Marks');
  assert.equal(formatPartialAttemptBadge({ isPartialSubjectAttempt: true, attemptedSubjects: ['Physics', 'Chemistry'], maxMarks: 200 }), 'Physics + Chemistry · 200 Marks');
  assert.equal(formatPartialAttemptBadge({ isPartialSubjectAttempt: false, attemptedSubjects: ['Physics', 'Chemistry', 'Mathematics'], maxMarks: 300 }), null);
});


