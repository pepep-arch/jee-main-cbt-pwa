import type {
  MarkingRule,
  Question,
  QuestionResultStatus,
  QuestionType,
} from '../types/exam';

const INCOMPLETE_NUMERICAL_ANSWERS = new Set(['-', '+', '.', '-.', '+.', '..']);
const INCOMPLETE_EXPONENT_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)[eE][+-]?$/;

export function sanitizeSavedAnswer(
  rawAnswer: string | undefined | null,
  type?: QuestionType
): string {
  const trimmed = String(rawAnswer ?? '').trim();
  if (!trimmed) return '';
  if (
    type !== 'TEXT' &&
    type !== 'MCQ' &&
    type !== 'MSQ'
  ) {
    if (INCOMPLETE_NUMERICAL_ANSWERS.has(trimmed) || INCOMPLETE_EXPONENT_RE.test(trimmed)) {
      return '';
    }
    if (type === 'NUMERICAL' && !Number.isFinite(Number(trimmed))) {
      return '';
    }
  }
  return trimmed;
}

export function numericalValuesMatch(selected: number, expected: number): boolean {
  if (!Number.isFinite(selected) || !Number.isFinite(expected)) return false;
  const absExpected = Math.abs(expected);
  const tol = absExpected > 0 && absExpected < 1e-3 ? absExpected * 1e-3 : 1e-4;
  return Math.abs(selected - expected) <= tol;
}

export function isAnswerCorrect(
  type: QuestionType,
  selectedAnswer: string,
  correctAnswer: string
): boolean {
  const cleanSelected = sanitizeSavedAnswer(selectedAnswer, type);
  const cleanCorrect = correctAnswer.trim();
  if (!cleanSelected) return false;

  if (type === 'MCQ') {
    return cleanSelected.toUpperCase() === cleanCorrect.toUpperCase();
  }

  if (type === 'MSQ') {
    const selectedSet = new Set(
      cleanSelected
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    );
    const correctSet = new Set(
      cleanCorrect
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    );
    if (selectedSet.size === 0 || selectedSet.size !== correctSet.size) return false;
    for (const item of selectedSet) {
      if (!correctSet.has(item)) return false;
    }
    return true;
  }

  if (type === 'TEXT') {
    return cleanSelected.toLowerCase() === cleanCorrect.toLowerCase();
  }

  if (cleanSelected === cleanCorrect) return true;
  const numSelected = Number(cleanSelected);
  const numCorrect = Number(cleanCorrect);
  if (Number.isFinite(numSelected) && Number.isFinite(numCorrect)) {
    return numericalValuesMatch(numSelected, numCorrect);
  }
  return false;
}

export function evaluateQuestionResponse(
  question: Question,
  selectedAnswer: string,
  rule: MarkingRule
): { status: QuestionResultStatus; marks: number } {
  const cleanSelected = sanitizeSavedAnswer(selectedAnswer, question.type);
  if (!cleanSelected) {
    return { status: 'unattempted', marks: rule.unattempted ?? 0 };
  }

  if (question.type === 'MCQ') {
    const matched = cleanSelected.toUpperCase() === question.correctAnswer.trim().toUpperCase();
    return matched
      ? { status: 'correct', marks: rule.correct }
      : { status: 'wrong', marks: rule.wrong };
  }

  if (question.type === 'MSQ') {
    const selectedTokens = Array.from(
      new Set(
        cleanSelected
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      )
    );
    const rawCorrect =
      question.correctAnswers && question.correctAnswers.length > 0
        ? question.correctAnswers
        : question.correctAnswer.split(',');
    const correctTokens = Array.from(
      new Set(rawCorrect.map((s) => s.trim().toUpperCase()).filter(Boolean))
    );
    const correctSet = new Set(correctTokens);

    if (selectedTokens.length === 0) {
      return { status: 'unattempted', marks: rule.unattempted ?? 0 };
    }

    const allSelectedAreCorrect = selectedTokens.every((tok) => correctSet.has(tok));
    if (allSelectedAreCorrect && selectedTokens.length === correctSet.size) {
      return { status: 'correct', marks: rule.correct };
    }

    const partialEnabled =
      rule.partial === true ||
      (typeof rule.partial === 'number' && Number.isFinite(rule.partial) && rule.partial > 0);
    if (allSelectedAreCorrect && partialEnabled) {
      const perOption = typeof rule.partial === 'number' ? rule.partial : 1;
      const partialMarks = Number(
        Math.min(rule.correct, selectedTokens.length * perOption).toFixed(2)
      );
      if (partialMarks >= rule.correct) {
        return { status: 'correct', marks: partialMarks };
      }
      return { status: 'partial', marks: partialMarks };
    }

    return { status: 'wrong', marks: rule.wrong };
  }

  if (question.type === 'TEXT') {
    const accepted =
      question.acceptedTextAnswers && question.acceptedTextAnswers.length > 0
        ? question.acceptedTextAnswers
        : [question.correctAnswer];
    const needle = cleanSelected.toLowerCase();
    const matched = accepted.some((ans) => ans.trim().toLowerCase() === needle);
    return matched
      ? { status: 'correct', marks: rule.correct }
      : { status: 'wrong', marks: rule.wrong };
  }

  const numSelected = Number(cleanSelected);
  if (question.numericalRange) {
    const matched =
      Number.isFinite(numSelected) &&
      numSelected >= question.numericalRange.min - 1e-6 &&
      numSelected <= question.numericalRange.max + 1e-6;
    return matched
      ? { status: 'correct', marks: rule.correct }
      : { status: 'wrong', marks: rule.wrong };
  }

  if (question.acceptedNumericalValues && question.acceptedNumericalValues.length > 0) {
    const matched =
      Number.isFinite(numSelected) &&
      question.acceptedNumericalValues.some((val) => numericalValuesMatch(numSelected, val));
    return matched
      ? { status: 'correct', marks: rule.correct }
      : { status: 'wrong', marks: rule.wrong };
  }

  const matched = isAnswerCorrect('NUMERICAL', cleanSelected, question.correctAnswer);
  return matched
    ? { status: 'correct', marks: rule.correct }
    : { status: 'wrong', marks: rule.wrong };
}
