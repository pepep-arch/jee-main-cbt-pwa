import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePaperMaxMarks,
  getPaperSubjects,
  isUntimedDuration,
  normalizePartialMarkingRule,
  normalizeQuestionType,
  resolveQuestionMarkingScheme,
  validateAndNormalizePaper,
} from './testParser';
import {
  buildResultExportPayload,
  computeChapterStats,
  computeSectionStats,
  computeTopicStats,
  createInitialQuestionStates,
  evaluateExamAttempt,
  evaluateQuestionResponse,
} from './scoring';
import { SAMPLE_TEST_01_RAW } from '../data/sampleTest';

test('parses 180-question 4-subject NEET-style test with Section B maxAttempt=10 and computes maxMarks=720', () => {
  const subjects = ['Physics', 'Chemistry', 'Botany', 'Zoology'];
  const questions: Record<string, unknown>[] = [];
  let qNo = 1;

  for (const subject of subjects) {
    for (let i = 1; i <= 35; i++) {
      questions.push({
        id: `${subject}-A-${i}`,
        qNo: qNo++,
        subject,
        section: 'Section A',
        type: 'single_choice',
        questionHtml: `${subject} A ${i}`,
        options: ['Opt 1', 'Opt 2', 'Opt 3', 'Opt 4'],
        correctAnswer: 'A',
      });
    }
    for (let i = 1; i <= 15; i++) {
      questions.push({
        id: `${subject}-B-${i}`,
        qNo: qNo++,
        subject,
        section: 'Section B',
        type: 'mcq',
        questionHtml: `${subject} B ${i}`,
        options: ['Opt 1', 'Opt 2', 'Opt 3', 'Opt 4'],
        correctAnswer: 'B',
      });
    }
  }

  const sections = subjects.flatMap((subject) => [
    { name: 'Section A', subject, markingScheme: { correct: 4, wrong: -1 } },
    { name: 'Section B', subject, maxAttempt: 10, markingScheme: { correct: 4, wrong: -1 } },
  ]);

  const paper = validateAndNormalizePaper({
    title: 'NEET 2026 Full Mock',
    examType: 'NEET',
    durationMinutes: 200,
    sections,
    questions,
  });

  assert.equal(paper.questions.length, 200); // 4 * (35 + 15) = 200 total questions (180 count toward 720 marks)
  assert.equal(paper.totalMarks, 720); // 4 * (35*4 + 10*4) = 720
  assert.equal(paper.hasSubjects, true);
  assert.deepEqual(getPaperSubjects(paper), subjects);
  assert.equal(computePaperMaxMarks(paper.questions, paper.sections, paper.markingScheme), 720);

  // Attempt 12 questions in Physics Section B (only first 10 by qNo should be evaluated)
  const states = createInitialQuestionStates(paper.questions);
  const physSecB = paper.questions.filter(
    (q) => q.subject === 'Physics' && q.section === 'Section B'
  );
  assert.equal(physSecB.length, 15);
  for (let i = 0; i < 12; i++) {
    states[physSecB[i].id] = {
      selectedAnswer: 'B',
      status: 'answered',
      activeTimeSeconds: 10,
      visitCount: 1,
      markedForReview: false,
    };
  }

  const attempt = evaluateExamAttempt({
    paper,
    session: {
      id: 'active',
      sessionId: 'NEET-S1',
      testId: paper.testId,
      paperTitle: paper.title,
      startedAt: 1000,
      lastSavedAt: 2000,
      remainingSeconds: 11000,
      durationSeconds: 12000,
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

  assert.equal(attempt.maxMarks, 720);
  // Only 10 count toward Physics Section B -> score = 40 (questions 11 and 12 capped to unattempted/0 marks)
  assert.equal(attempt.totalScore, 40);
  assert.equal(attempt.totalCorrect, 10);
});

test('parses 15-question single-subject chapter drill with untimed mode, auto testId/qNo, and string[] options', () => {
  const questions = Array.from({ length: 15 }, (_, idx) => ({
    subject: 'Chemistry',
    chapter: 'Thermodynamics',
    topic: idx < 8 ? 'Enthalpy' : 'Entropy',
    type: idx % 3 === 0 ? 'true_false' : 'mcq',
    questionHtml: `Question ${idx + 1}`,
    options: idx % 3 === 0 ? undefined : ['Alpha', 'Beta', 'Gamma'],
    correctAnswer: idx % 3 === 0 ? 'True' : 'B',
  }));

  const paper = validateAndNormalizePaper({
    title: 'Thermodynamics Drill',
    examType: 'Chapter-wise',
    durationMinutes: 0,
    markingScheme: { default: { correct: 2, wrong: 0 } },
    questions,
  });

  assert.ok(paper.testId.length > 0);
  assert.equal(paper.durationMinutes, null);
  assert.equal(isUntimedDuration(paper.durationMinutes), true);
  assert.equal(paper.questions.length, 15);
  assert.equal(paper.questions[0].qNo, 1);
  assert.equal(paper.questions[14].qNo, 15);
  assert.deepEqual(
    paper.questions[0].options.map((o) => o.key),
    ['True', 'False']
  );
  assert.deepEqual(
    paper.questions[1].options.map((o) => o.key),
    ['A', 'B', 'C']
  );
  assert.equal(paper.totalMarks, 30);
});

test('handles uncategorized flat test without subject tabs', () => {
  const paper = validateAndNormalizePaper({
    title: 'Quick General Quiz',
    durationMinutes: null,
    questions: [
      {
        type: 'text',
        questionHtml: 'Capital of France?',
        correctAnswer: ['Paris', 'paris'],
      },
      {
        type: 'short_answer',
        questionHtml: 'Chemical symbol for gold?',
        correctAnswer: 'Au',
      },
    ],
  });

  assert.equal(paper.hasSubjects, false);
  assert.deepEqual(getPaperSubjects(paper), []);
  assert.equal(paper.durationMinutes, null);
  assert.equal(isUntimedDuration(paper.durationMinutes), true);
  assert.equal(paper.questions[0].type, 'TEXT');
  assert.equal(paper.questions[1].type, 'TEXT');
});

test('evaluates MSQ partial credit, Numerical range/array, Text case-insensitivity, and marking priority chain', () => {
  const paper = validateAndNormalizePaper({
    title: 'JEE Advanced Pattern Mock',
    examType: 'JEE Advanced',
    durationMinutes: 180,
    passages: [
      { id: 'P1', title: 'Paragraph 1', html: '<p>A block slides down a frictionless incline.</p>' },
    ],
    sections: [
      {
        name: 'Section 1 (MSQ)',
        subject: 'Physics',
        durationMinutes: 60,
        markingScheme: { correct: 4, wrong: -2, partial: 1 },
      },
      {
        name: 'Section 2 (Num & Text)',
        subject: 'Physics',
        durationMinutes: 60,
        markingScheme: { correct: 3, wrong: 0 },
      },
    ],
    markingScheme: {
      msq: { correct: 4, wrong: -1, partial: true },
      numerical: { correct: 4, wrong: 0 },
      text: { correct: 2, wrong: 0 },
      default: { correct: 4, wrong: -1 },
    },
    questions: [
      {
        id: 'MSQ-1',
        qNo: 1,
        subject: 'Physics',
        section: 'Section 1 (MSQ)',
        type: 'msq',
        passageId: 'P1',
        questionHtml: 'Select correct statements.',
        options: ['One', 'Two', 'Three', 'Four'],
        correctAnswer: ['A', 'C', 'D'],
      },
      {
        id: 'NUM-RANGE',
        qNo: 2,
        subject: 'Physics',
        section: 'Section 2 (Num & Text)',
        type: 'numerical',
        questionHtml: 'Find g in m/s^2.',
        correctAnswer: { min: 9.75, max: 9.85 },
      },
      {
        id: 'NUM-ARRAY',
        qNo: 3,
        subject: 'Physics',
        section: 'Section 2 (Num & Text)',
        type: 'numeric',
        marks: 5,
        negativeMarks: -1.5,
        questionHtml: 'Roots of $x^2 - 5x + 6 = 0$.',
        correctAnswer: [2, 3],
      },
      {
        id: 'TEXT-1',
        qNo: 4,
        subject: 'Physics',
        section: 'Section 2 (Num & Text)',
        type: 'fill_blank',
        questionHtml: 'SI unit of force?',
        correctAnswer: ['Newton', 'N'],
      },
    ],
  });

  // Verify passages and marking priority chain
  assert.ok(paper.passages?.P1);
  assert.equal(paper.passages?.P1.title, 'Paragraph 1');

  const rule0 = resolveQuestionMarkingScheme(paper.questions[0], paper);
  const rule1 = resolveQuestionMarkingScheme(paper.questions[1], paper);
  const rule2 = resolveQuestionMarkingScheme(paper.questions[2], paper);
  const rule3 = resolveQuestionMarkingScheme(paper.questions[3], paper);

  assert.deepEqual(rule0, {
    correct: 4,
    wrong: -2,
    unattempted: 0,
    partial: 1,
  });
  // Per-question override beats section & test-level marking
  assert.deepEqual(rule2, {
    correct: 5,
    wrong: -1.5,
    unattempted: 0,
  });
  assert.equal(paper.totalMarks, 4 + 3 + 5 + 3); // 15

  // MSQ exact match -> +4
  assert.deepEqual(evaluateQuestionResponse(paper.questions[0], 'C,A,D', rule0), {
    status: 'correct',
    marks: 4,
  });
  // MSQ partial match (2 of 3 correct, 0 wrong, partial: 1 per option) -> +2
  assert.deepEqual(evaluateQuestionResponse(paper.questions[0], 'A,D', rule0), {
    status: 'partial',
    marks: 2,
  });
  // MSQ includes wrong option -> -2
  assert.deepEqual(evaluateQuestionResponse(paper.questions[0], 'A,B', rule0), {
    status: 'wrong',
    marks: -2,
  });

  // Numerical range
  assert.deepEqual(evaluateQuestionResponse(paper.questions[1], '9.81', rule1), {
    status: 'correct',
    marks: 3,
  });
  assert.deepEqual(evaluateQuestionResponse(paper.questions[1], '10.1', rule1), {
    status: 'wrong',
    marks: 0,
  });

  // Numerical accepted array + decimal penalty
  assert.deepEqual(evaluateQuestionResponse(paper.questions[2], '3.0', rule2), {
    status: 'correct',
    marks: 5,
  });
  assert.deepEqual(evaluateQuestionResponse(paper.questions[2], '7', rule2), {
    status: 'wrong',
    marks: -1.5,
  });

  // Text case-insensitive trim
  assert.deepEqual(evaluateQuestionResponse(paper.questions[3], '  newton ', rule3), {
    status: 'correct',
    marks: 3,
  });

  // Breakdown analytics helpers
  const states = createInitialQuestionStates(paper.questions);
  states['MSQ-1'].status = 'answered';
  states['MSQ-1'].selectedAnswer = 'A,C';
  states['NUM-RANGE'].status = 'answered';
  states['NUM-RANGE'].selectedAnswer = '9.8';
  states['NUM-ARRAY'].status = 'answered';
  states['NUM-ARRAY'].selectedAnswer = '2';

  const attempt = evaluateExamAttempt({
    paper,
    session: {
      id: 'active',
      sessionId: 'ADV-1',
      testId: paper.testId,
      paperTitle: paper.title,
      startedAt: 1000,
      lastSavedAt: 2000,
      remainingSeconds: 0,
      durationSeconds: 0,
      timerMode: 'untimed',
      currentQuestionIndex: 0,
      activeSubject: 'Physics',
      strictMode: false,
      strictExitStartedAt: null,
      focusExitCount: 0,
      focusExitEvents: [],
      questionStates: states,
    },
    submittedAt: 421000,
    autoSubmitted: false,
    autoSubmitReason: null,
  });

  assert.equal(attempt.totalScore, 2 + 3 + 5); // 10
  assert.equal(attempt.totalPartial, 1);
  assert.equal(attempt.actualMode, 'untimed');
  assert.equal(attempt.totalTimeSeconds, 420);

  const sectionStats = computeSectionStats(attempt);
  assert.equal(sectionStats.length, 2);
  assert.equal(sectionStats[0].partial, 1);

  const chapterStats = computeChapterStats(attempt);
  const topicStats = computeTopicStats(attempt);
  assert.equal(chapterStats.length, 0);
  assert.equal(topicStats.length, 0);

  const exported = buildResultExportPayload(attempt);
  assert.equal(exported.examType, 'JEE Advanced');
  assert.equal(exported.maxMarks, 15);
  assert.equal(exported.actualMode, 'untimed');
  assert.deepEqual(exported.subjects, ['Physics']);
});

test('normalizeQuestionType handles all type aliases cleanly and SAMPLE_TEST_01_RAW retains 100% compatibility', () => {
  assert.deepEqual(normalizeQuestionType('mcq'), { type: 'MCQ', isTrueFalse: false });
  assert.deepEqual(normalizeQuestionType('Single_Choice'), { type: 'MCQ', isTrueFalse: false });
  assert.deepEqual(normalizeQuestionType('TRUE_FALSE'), { type: 'MCQ', isTrueFalse: true });
  assert.deepEqual(normalizeQuestionType('multi_choice'), { type: 'MSQ', isTrueFalse: false });
  assert.deepEqual(normalizeQuestionType('integer', false), {
    type: 'NUMERICAL',
    isTrueFalse: false,
  });
  assert.deepEqual(normalizeQuestionType('fill_blank', false), {
    type: 'TEXT',
    isTrueFalse: false,
  });

  const sample = validateAndNormalizePaper(SAMPLE_TEST_01_RAW);
  assert.equal(sample.questions.length, 75);
  assert.equal(sample.totalMarks, 300);
  assert.equal(sample.hasSubjects, true);
  assert.deepEqual(sample.subjects, ['Physics', 'Chemistry', 'Mathematics']);
});

test('partial per-question marking override preserves test/section wrong=0 without filling default wrong=-1', () => {
  const paper = validateAndNormalizePaper({
    title: 'Partial Override Test',
    markingScheme: {
      mcq: { correct: 1, wrong: 0 },
    },
    questions: [
      {
        id: 'Q1',
        qNo: 1,
        type: 'mcq',
        marks: 2,
        questionHtml: 'Question with marks: 2 override only.',
        options: ['A', 'B'],
        correctAnswer: 'A',
      },
      {
        id: 'Q2',
        qNo: 2,
        type: 'mcq',
        markingScheme: { correct: 3 },
        questionHtml: 'Question with partial markingScheme: { correct: 3 } only.',
        options: ['A', 'B'],
        correctAnswer: 'B',
      },
    ],
  });

  assert.deepEqual(paper.questions[0].markingScheme, { correct: 2 });
  assert.deepEqual(paper.questions[1].markingScheme, { correct: 3 });

  const q1Rule = resolveQuestionMarkingScheme(paper.questions[0], paper);
  const q2Rule = resolveQuestionMarkingScheme(paper.questions[1], paper);

  assert.deepEqual(q1Rule, { correct: 2, wrong: 0, unattempted: 0 });
  assert.deepEqual(q2Rule, { correct: 3, wrong: 0, unattempted: 0 });
  assert.equal(evaluateQuestionResponse(paper.questions[0], 'B', q1Rule).marks, 0);
  assert.equal(paper.totalMarks, 5);
});

test('section and per-question markingScheme overrides can explicitly disable partial marking via false or 0', () => {
  const paper = validateAndNormalizePaper({
    title: 'Disable Partial Override Test',
    markingScheme: {
      msq: { correct: 4, wrong: -2, partial: 1 },
    },
    sections: [
      {
        name: 'B',
        markingScheme: { partial: false },
      },
    ],
    questions: [
      {
        id: 'Q1',
        qNo: 1,
        section: 'A',
        type: 'msq',
        questionHtml: 'Inherits partial=1',
        options: ['A', 'B', 'C', 'D'],
        correctAnswer: ['A', 'B'],
      },
      {
        id: 'Q2',
        qNo: 2,
        section: 'A',
        type: 'msq',
        markingScheme: { partial: false },
        questionHtml: 'Disables partial at question level with false',
        options: ['A', 'B', 'C', 'D'],
        correctAnswer: ['A', 'B'],
      },
      {
        id: 'Q3',
        qNo: 3,
        section: 'A',
        type: 'msq',
        markingScheme: { partial: 0 },
        questionHtml: 'Disables partial at question level with 0',
        options: ['A', 'B', 'C', 'D'],
        correctAnswer: ['A', 'B'],
      },
      {
        id: 'Q4',
        qNo: 4,
        section: 'B',
        type: 'msq',
        questionHtml: 'Disables partial via section override',
        options: ['A', 'B', 'C', 'D'],
        correctAnswer: ['A', 'B'],
      },
    ],
  });

  const r1 = resolveQuestionMarkingScheme(paper.questions[0], paper);
  const r2 = resolveQuestionMarkingScheme(paper.questions[1], paper);
  const r3 = resolveQuestionMarkingScheme(paper.questions[2], paper);
  const r4 = resolveQuestionMarkingScheme(paper.questions[3], paper);

  assert.equal(r1.partial, 1);
  assert.equal(r2.partial, undefined);
  assert.equal(r3.partial, undefined);
  assert.equal(r4.partial, undefined);

  assert.deepEqual(evaluateQuestionResponse(paper.questions[0], 'A', r1), {
    status: 'partial',
    marks: 1,
  });
  assert.deepEqual(evaluateQuestionResponse(paper.questions[1], 'A', r2), {
    status: 'wrong',
    marks: -2,
  });
  assert.deepEqual(evaluateQuestionResponse(paper.questions[2], 'A', r3), {
    status: 'wrong',
    marks: -2,
  });
  assert.deepEqual(evaluateQuestionResponse(paper.questions[3], 'A', r4), {
    status: 'wrong',
    marks: -2,
  });
});

test('normalizePartialMarkingRule rejects correct <= 0, wrong > 0, and partial > correct', () => {
  const fallback = { correct: 4, wrong: -1, unattempted: 0 };
  assert.throws(() => normalizePartialMarkingRule({ correct: 0 }, fallback), /greater than 0/i);
  assert.throws(() => normalizePartialMarkingRule({ correct: -2 }, fallback), /greater than 0/i);
  assert.throws(() => normalizePartialMarkingRule({ wrong: 1 }, fallback), /cannot be positive/i);
  assert.throws(
    () => normalizePartialMarkingRule({ correct: 4, partial: 5 }, fallback),
    /cannot exceed/i
  );
  assert.deepEqual(normalizePartialMarkingRule({ correct: 4, wrong: 0, partial: 2 }, fallback), {
    correct: 4,
    wrong: 0,
    unattempted: 0,
    partial: 2,
  });
});

test('validateAndNormalizePaper rejects negative/fractional qNo and maxAttempt <= 0', () => {
  const baseQ = {
    id: 'Q1',
    type: 'mcq',
    questionHtml: 'Valid?',
    options: ['A', 'B'],
    correctAnswer: 'A',
  };
  assert.throws(
    () => validateAndNormalizePaper({ title: 'Bad qNo', questions: [{ ...baseQ, qNo: -1 }] }),
    /positive integer/i
  );
  assert.throws(
    () => validateAndNormalizePaper({ title: 'Zero qNo', questions: [{ ...baseQ, qNo: 0 }] }),
    /positive integer/i
  );
  assert.throws(
    () => validateAndNormalizePaper({ title: 'Frac qNo', questions: [{ ...baseQ, qNo: 1.5 }] }),
    /positive integer/i
  );
  assert.throws(
    () =>
      validateAndNormalizePaper({
        title: 'Bad Section',
        sections: [{ name: 'A', maxAttempt: 0 }],
        questions: [{ ...baseQ, qNo: 1 }],
      }),
    /maxAttempt.*greater than 0/i
  );
  assert.throws(
    () =>
      validateAndNormalizePaper({
        title: 'Neg Section',
        sections: [{ name: 'A', maxAttempt: -3 }],
        questions: [{ ...baseQ, qNo: 1 }],
      }),
    /maxAttempt.*greater than 0/i
  );
});
