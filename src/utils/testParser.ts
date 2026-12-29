import type {
  MarkingRule,
  MarkingScheme,
  NumericalRange,
  PassageItem,
  Question,
  QuestionOption,
  QuestionType,
  RawPassageEntry,
  RawQuestion,
  RawQuestionOption,
  RawTestPaper,
  SectionRule,
  TestPaper,
} from '../types/exam';
import { normalizePaperPercentileData } from './percentile';

export const FALLBACK_MARKING_RULE: MarkingRule = {
  correct: 4,
  wrong: -1,
  unattempted: 0,
};

export const DEFAULT_MARKING_SCHEME: MarkingScheme = {
  mcq: { correct: 4, wrong: -1, unattempted: 0 },
  msq: { correct: 4, wrong: -1, unattempted: 0 },
  numerical: { correct: 4, wrong: -1, unattempted: 0 },
  text: { correct: 4, wrong: 0, unattempted: 0 },
  default: { correct: 4, wrong: -1, unattempted: 0 },
};

const INCOMPLETE_NUMERICAL_ANSWERS = new Set(['-', '.', '-.']);

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function stableShortHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).toUpperCase().slice(0, 6);
}

export function generateAutoTestId(title: string, questions: unknown[]): string {
  const slug =
    title
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 20) || 'TEST';
  let fingerprint = '';
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    if (q && typeof q === 'object') {
      const obj = q as { id?: unknown; qNo?: unknown; questionHtml?: unknown; correctAnswer?: unknown };
      fingerprint += `|${String(obj.id ?? '')}:${String(obj.qNo ?? i)}:${String(obj.questionHtml ?? '').slice(0, 80)}:${String(obj.correctAnswer ?? '')}`;
    } else {
      fingerprint += `|${String(q ?? '')}`;
    }
  }
  const hash = stableShortHash(`${title}:${questions.length}:${fingerprint}`);
  return `${slug}-${hash}`;
}

export function normalizeStringList(raw: unknown): string[] | undefined {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed ? [trimmed] : undefined;
  }
  if (Array.isArray(raw)) {
    const list = raw
      .map((item) => String(item ?? '').trim())
      .filter(Boolean);
    return list.length > 0 ? list : undefined;
  }
  return undefined;
}

export function normalizeQuestionType(
  raw: unknown,
  hasOptions = true
): { type: QuestionType; isTrueFalse: boolean } {
  const cleaned = String(raw ?? '').trim().toLowerCase();
  if (!cleaned) {
    return { type: hasOptions ? 'MCQ' : 'NUMERICAL', isTrueFalse: false };
  }
  if (cleaned === 'true_false' || cleaned === 'true-false' || cleaned === 'boolean') {
    return { type: 'MCQ', isTrueFalse: true };
  }
  if (cleaned === 'mcq' || cleaned === 'single' || cleaned === 'single_choice' || cleaned === 'scq') {
    return { type: 'MCQ', isTrueFalse: false };
  }
  if (
    cleaned === 'msq' ||
    cleaned === 'multi' ||
    cleaned === 'multi_choice' ||
    cleaned === 'multiple' ||
    cleaned === 'multiple_choice'
  ) {
    return { type: 'MSQ', isTrueFalse: false };
  }
  if (
    cleaned === 'numerical' ||
    cleaned === 'integer' ||
    cleaned === 'numeric' ||
    cleaned === 'num' ||
    cleaned === 'nat'
  ) {
    return { type: 'NUMERICAL', isTrueFalse: false };
  }
  if (
    cleaned === 'text' ||
    cleaned === 'short_answer' ||
    cleaned === 'short-answer' ||
    cleaned === 'fill_blank' ||
    cleaned === 'fill-blank' ||
    cleaned === 'fill_in_the_blank'
  ) {
    return { type: 'TEXT', isTrueFalse: false };
  }
  throw new Error(
    `Unsupported question type "${String(raw)}". Expected mcq, msq, numerical, text, or true_false.`
  );
}

export function normalizePartialMarkingRule(
  rawRule: Partial<MarkingRule> | undefined | null,
  fallback: MarkingRule
): MarkingRule {
  const correct =
    typeof rawRule?.correct === 'number' && Number.isFinite(rawRule.correct)
      ? rawRule.correct
      : fallback.correct;
  const wrong =
    typeof rawRule?.wrong === 'number' && Number.isFinite(rawRule.wrong)
      ? rawRule.wrong
      : fallback.wrong;
  const unattempted =
    typeof rawRule?.unattempted === 'number' && Number.isFinite(rawRule.unattempted)
      ? rawRule.unattempted
      : fallback.unattempted ?? 0;

  if (correct <= 0) {
    throw new Error(`Invalid marking rule: "correct" marks (${correct}) must be greater than 0.`);
  }
  if (wrong > 0) {
    throw new Error(`Invalid marking rule: "wrong" marks (${wrong}) cannot be positive.`);
  }

  let partial: boolean | number | undefined = fallback.partial;
  if (rawRule && 'partial' in rawRule && rawRule.partial !== undefined) {
    if (rawRule.partial === false || rawRule.partial === 0) {
      partial = false;
    } else if (
      rawRule.partial === true ||
      (typeof rawRule.partial === 'number' &&
        Number.isFinite(rawRule.partial) &&
        rawRule.partial > 0)
    ) {
      partial = rawRule.partial;
    }
  }

  if (typeof partial === 'number' && partial > correct) {
    throw new Error(
      `Invalid marking rule: "partial" marks (${partial}) cannot exceed "correct" marks (${correct}).`
    );
  }

  return {
    correct,
    wrong,
    unattempted,
    ...(partial !== undefined && partial !== false ? { partial } : {}),
  };
}

function defaultOptionIdForIndex(idx: number): string {
  if (idx < 26) {
    return String.fromCharCode(65 + idx);
  }
  return String(idx + 1);
}

function resolveOptionIdFromToken(token: unknown, options: QuestionOption[]): string | null {
  const cleaned = String(token ?? '').trim();
  if (!cleaned) return null;

  const upper = cleaned.toUpperCase();
  const direct = options.find((opt) => opt.id.toUpperCase() === upper);
  if (direct) return direct.id;

  // Backward-compatible 1-based numeric answer key ("1".."4") ONLY when options use non-numeric IDs (e.g., A-D)
  const hasNumericIds = options.some((opt) => /^\d+$/.test(opt.id));
  if (!hasNumericIds && /^\d+$/.test(cleaned)) {
    const oneBased = Number(cleaned);
    if (Number.isInteger(oneBased) && oneBased >= 1 && oneBased <= options.length) {
      return options[oneBased - 1].id;
    }
  }

  return null;
}

function isNumericalRangeObject(val: unknown): val is NumericalRange {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const obj = val as { min?: unknown; max?: unknown };
  return (
    typeof obj.min === 'number' &&
    Number.isFinite(obj.min) &&
    typeof obj.max === 'number' &&
    Number.isFinite(obj.max)
  );
}

function normalizePassagesMap(
  rawPassages: RawTestPaper['passages']
): Record<string, PassageItem> | undefined {
  if (!rawPassages) return undefined;
  const map: Record<string, PassageItem> = {};

  if (Array.isArray(rawPassages)) {
    rawPassages.forEach((entry, idx) => {
      if (typeof entry === 'string') {
        const html = entry.trim();
        if (html) {
          const id = `P${idx + 1}`;
          map[id] = { id, html };
        }
        return;
      }
      if (entry && typeof entry === 'object') {
        const id = String(entry.id ?? `P${idx + 1}`).trim();
        const html = String(entry.html ?? '').trim();
        if (id && html) {
          map[id] = {
            id,
            ...(typeof entry.title === 'string' && entry.title.trim()
              ? { title: entry.title.trim() }
              : {}),
            html,
          };
        }
      }
    });
  } else if (typeof rawPassages === 'object') {
    for (const [key, entry] of Object.entries(rawPassages as Record<string, RawPassageEntry>)) {
      const cleanedKey = key.trim();
      if (!cleanedKey) continue;
      if (typeof entry === 'string') {
        const html = entry.trim();
        if (html) map[cleanedKey] = { id: cleanedKey, html };
      } else if (entry && typeof entry === 'object') {
        const id = String(entry.id ?? cleanedKey).trim();
        const html = String(entry.html ?? '').trim();
        if (id && html) {
          map[id] = {
            id,
            ...(typeof entry.title === 'string' && entry.title.trim()
              ? { title: entry.title.trim() }
              : {}),
            html,
          };
        }
      }
    }
  }

  return Object.keys(map).length > 0 ? map : undefined;
}

export function getPaperSubjects(
  paper: Pick<TestPaper, 'subjects' | 'questions' | 'hasSubjects'>
): string[] {
  if (paper.hasSubjects === false) {
    return [];
  }
  if (Array.isArray(paper.subjects)) {
    return paper.subjects;
  }
  const seen = new Set<string>();
  const derived: string[] = [];
  for (const q of paper.questions) {
    const subj = q.subject?.trim();
    if (subj && subj !== 'General' && !seen.has(subj)) {
      seen.add(subj);
      derived.push(subj);
    }
  }
  return derived;
}

export function getSectionKey(subject: string, section: string, hasSubjects = true): string {
  const sec = section.trim() || 'A';
  if (!hasSubjects) return sec;
  const subj = subject.trim() || 'General';
  return `${subj}::${sec}`;
}

export function formatSectionLabel(section: string, short = false): string {
  const trimmed = section.trim() || 'A';
  if (/^(section|sec)\b/i.test(trimmed)) {
    return trimmed;
  }
  return `${short ? 'Sec' : 'Section'} ${trimmed}`;
}

export function getSectionRule(
  sections: SectionRule[] | undefined,
  subject: string,
  section: string
): SectionRule | undefined {
  if (!Array.isArray(sections) || sections.length === 0) return undefined;
  const secKey = section.trim().toLowerCase();
  const subjKey = subject.trim().toLowerCase();

  const exact = sections.find(
    (s) => s.name.trim().toLowerCase() === secKey && s.subject?.trim().toLowerCase() === subjKey
  );
  if (exact) return exact;

  return sections.find((s) => s.name.trim().toLowerCase() === secKey && !s.subject);
}

/**
 * Resolves effective marking rule using strict priority:
 * per-question -> per-section -> test-level by type -> test-level default -> +4 / -1
 */
export function resolveQuestionMarkingScheme(
  question: Pick<
    Question,
    'type' | 'section' | 'subject' | 'markingScheme' | 'marks' | 'negativeMarks'
  >,
  paper: Pick<TestPaper, 'markingScheme' | 'sections'>
): MarkingRule {
  const testDefault = normalizePartialMarkingRule(
    paper.markingScheme?.default,
    FALLBACK_MARKING_RULE
  );
  const typeRuleRaw =
    question.type === 'MSQ'
      ? paper.markingScheme?.msq
      : question.type === 'NUMERICAL'
        ? paper.markingScheme?.numerical
        : question.type === 'TEXT'
          ? paper.markingScheme?.text
          : paper.markingScheme?.mcq;

  let resolved = normalizePartialMarkingRule(typeRuleRaw, testDefault);

  const sectionRule = getSectionRule(paper.sections, question.subject, question.section);
  if (sectionRule?.markingScheme) {
    resolved = normalizePartialMarkingRule(sectionRule.markingScheme, resolved);
  }

  const questionOverride: Partial<MarkingRule> = {
    ...(question.markingScheme ?? {}),
  };
  if (typeof question.marks === 'number' && Number.isFinite(question.marks)) {
    questionOverride.correct = question.marks;
  }
  if (typeof question.negativeMarks === 'number' && Number.isFinite(question.negativeMarks)) {
    questionOverride.wrong =
      question.negativeMarks > 0 ? -question.negativeMarks : question.negativeMarks;
  }

  if (Object.keys(questionOverride).length > 0) {
    resolved = normalizePartialMarkingRule(questionOverride, resolved);
  }

  return resolved;
}

export function computePaperMaxMarks(
  questions: Question[],
  sections: SectionRule[] | undefined,
  markingScheme: MarkingScheme
): number {
  const grouped = new Map<string, { subject: string; section: string; marksList: number[] }>();

  for (const q of questions) {
    const key = `${q.subject.trim().toLowerCase()}::${q.section.trim().toLowerCase()}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = { subject: q.subject, section: q.section, marksList: [] };
      grouped.set(key, entry);
    }
    const rule = resolveQuestionMarkingScheme(q, { markingScheme, sections });
    entry.marksList.push(rule.correct);
  }

  let total = 0;
  for (const group of grouped.values()) {
    const rule = getSectionRule(sections, group.subject, group.section);
    const maxAttempt = rule?.maxAttempt;
    if (typeof maxAttempt === 'number' && maxAttempt > 0 && maxAttempt < group.marksList.length) {
      const top = [...group.marksList].sort((a, b) => b - a).slice(0, maxAttempt);
      total += top.reduce((sum, m) => sum + m, 0);
    } else {
      total += group.marksList.reduce((sum, m) => sum + m, 0);
    }
  }

  return Number(total.toFixed(2));
}

export function isUntimedDuration(durationMinutes: number | null | undefined): boolean {
  return durationMinutes === null || (typeof durationMinutes === 'number' && durationMinutes <= 0);
}

export function validateAndNormalizePaper(raw: unknown): TestPaper {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid JSON: root must be an object.');
  }

  const data = raw as Partial<RawTestPaper>;
  if (!data.title || typeof data.title !== 'string' || !data.title.trim()) {
    throw new Error('Missing required string field "title".');
  }
  if (!Array.isArray(data.questions) || data.questions.length === 0) {
    throw new Error('Missing or empty "questions" array.');
  }

  const title = data.title.trim();
  const testId =
    typeof data.testId === 'string' && data.testId.trim()
      ? data.testId.trim()
      : generateAutoTestId(title, data.questions);

  const rawSubtitle =
    typeof data.subtitle === 'string' && data.subtitle.trim()
      ? data.subtitle.trim()
      : typeof data.syllabus === 'string' && data.syllabus.trim()
        ? data.syllabus.trim()
        : undefined;

  const instructions = normalizeStringList(data.instructions);
  const examType =
    typeof data.examType === 'string' && data.examType.trim()
      ? data.examType.trim()
      : undefined;

  const tags = Array.isArray(data.tags)
    ? Array.from(
        new Set(
          data.tags
            .map((t) => String(t ?? '').trim())
            .filter(Boolean)
        )
      )
    : undefined;

  const sections: SectionRule[] | undefined = Array.isArray(data.sections)
    ? data.sections
        .filter(
          (s): s is NonNullable<RawTestPaper['sections']>[number] =>
            Boolean(s && typeof s === 'object' && typeof s.name === 'string' && s.name.trim())
        )
        .map((s) => {
          const secInstructions = normalizeStringList(s.instructions);
          if (s.maxAttempt !== undefined) {
            if (
              typeof s.maxAttempt !== 'number' ||
              !Number.isFinite(s.maxAttempt) ||
              !Number.isInteger(s.maxAttempt) ||
              s.maxAttempt <= 0
            ) {
              throw new Error(
                `Section "${s.name.trim()}": maxAttempt (${String(s.maxAttempt)}) must be a whole number greater than 0.`
              );
            }
          }
          if (s.markingScheme && typeof s.markingScheme === 'object') {
            const sm = s.markingScheme;
            if (typeof sm.correct === 'number' && Number.isFinite(sm.correct) && sm.correct <= 0) {
              throw new Error(
                `Section "${s.name.trim()}": markingScheme.correct (${sm.correct}) must be greater than 0.`
              );
            }
            if (typeof sm.wrong === 'number' && Number.isFinite(sm.wrong) && sm.wrong > 0) {
              throw new Error(
                `Section "${s.name.trim()}": markingScheme.wrong (${sm.wrong}) cannot be positive.`
              );
            }
            if (
              typeof sm.partial === 'number' &&
              Number.isFinite(sm.partial) &&
              typeof sm.correct === 'number' &&
              Number.isFinite(sm.correct) &&
              sm.partial > sm.correct
            ) {
              throw new Error(
                `Section "${s.name.trim()}": markingScheme.partial (${sm.partial}) cannot exceed correct (${sm.correct}).`
              );
            }
          }
          return {
            name: s.name.trim(),
            ...(typeof s.subject === 'string' && s.subject.trim()
              ? { subject: s.subject.trim() }
              : {}),
            ...(typeof s.maxAttempt === 'number' &&
            Number.isInteger(s.maxAttempt) &&
            s.maxAttempt > 0
              ? { maxAttempt: s.maxAttempt }
              : {}),
            ...(typeof s.durationMinutes === 'number' &&
            Number.isFinite(s.durationMinutes) &&
            s.durationMinutes > 0
              ? { durationMinutes: Number(s.durationMinutes) }
              : {}),
            ...(s.markingScheme && typeof s.markingScheme === 'object'
              ? { markingScheme: s.markingScheme }
              : {}),
            ...(secInstructions ? { instructions: secInstructions } : {}),
          };
        })
    : undefined;

  const sectionDurationSum =
    sections && sections.some((s) => typeof s.durationMinutes === 'number' && s.durationMinutes > 0)
      ? sections.reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0)
      : 0;

  let durationMinutes: number | null = 180;
  if (
    data.durationMinutes === null ||
    (typeof data.durationMinutes === 'number' &&
      Number.isFinite(data.durationMinutes) &&
      data.durationMinutes <= 0)
  ) {
    durationMinutes = null;
  } else if (
    typeof data.durationMinutes === 'number' &&
    Number.isFinite(data.durationMinutes) &&
    data.durationMinutes > 0
  ) {
    durationMinutes = Number(data.durationMinutes);
  } else if (sectionDurationSum > 0) {
    durationMinutes = sectionDurationSum;
  }

  const defaultRule = normalizePartialMarkingRule(
    data.markingScheme?.default,
    FALLBACK_MARKING_RULE
  );
  const markingScheme: MarkingScheme = {
    default: defaultRule,
    mcq: normalizePartialMarkingRule(data.markingScheme?.mcq, defaultRule),
    msq: normalizePartialMarkingRule(data.markingScheme?.msq, defaultRule),
    numerical: normalizePartialMarkingRule(data.markingScheme?.numerical, defaultRule),
    text: normalizePartialMarkingRule(
      data.markingScheme?.text,
      data.markingScheme?.default ? defaultRule : { correct: 4, wrong: 0, unattempted: 0 }
    ),
  };

  const passages = normalizePassagesMap(data.passages);

  let mcqCount = 0;
  let msqCount = 0;
  let numericalCount = 0;
  let textCount = 0;
  const seenIds = new Set<string>();
  const seenQNos = new Set<number>();
  let anyExplicitSubject = false;

  const questions: Question[] = data.questions.map((rawQ, idx) => {
    if (!rawQ || typeof rawQ !== 'object') {
      throw new Error(`Question ${idx + 1}: invalid question object.`);
    }
    const q = rawQ as RawQuestion;

    if (q.qNo !== undefined) {
      if (typeof q.qNo !== 'number' || !Number.isInteger(q.qNo) || q.qNo <= 0) {
        throw new Error(
          `Question ${idx + 1}: qNo (${String(q.qNo)}) must be a positive integer.`
        );
      }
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
        : `${testId}-Q${qNo}`;
    if (seenIds.has(id)) {
      throw new Error(`Question ${qNo}: duplicate question id "${id}".`);
    }
    seenIds.add(id);

    const explicitSubj =
      typeof q.subject === 'string' && q.subject.trim() ? q.subject.trim() : '';
    if (explicitSubj) {
      anyExplicitSubject = true;
    }
    const subject = explicitSubj || 'General';
    const section =
      typeof q.section === 'string' && q.section.trim() ? q.section.trim() : 'A';

    let type: QuestionType;
    let isTrueFalse = false;
    try {
      const normalized = normalizeQuestionType(
        q.type,
        Array.isArray(q.options) && q.options.length > 0
      );
      type = normalized.type;
      isTrueFalse = normalized.isTrueFalse;
    } catch (err) {
      throw new Error(
        `Question ${qNo}: ${err instanceof Error ? err.message : 'invalid question type.'}`
      );
    }

    if (type === 'MCQ') mcqCount += 1;
    else if (type === 'MSQ') msqCount += 1;
    else if (type === 'NUMERICAL') numericalCount += 1;
    else textCount += 1;

    // Normalize options
    let options: QuestionOption[] = [];
    if (type === 'MCQ' || type === 'MSQ') {
      let rawOpts = q.options;
      if (isTrueFalse && (!Array.isArray(rawOpts) || rawOpts.length === 0)) {
        rawOpts = [
          { id: 'True', html: 'True' },
          { id: 'False', html: 'False' },
        ];
      }

      if (!Array.isArray(rawOpts) || rawOpts.length < 2) {
        const foundCount = Array.isArray(rawOpts) ? rawOpts.length : 0;
        throw new Error(
          `Question ${qNo}: ${type} must have at least 2 options with unique IDs (found ${foundCount}).`
        );
      }

      const seenOptionIds = new Set<string>();
      options = rawOpts.map((rawOpt, optIdx) => {
        if (typeof rawOpt === 'string') {
          const optId = defaultOptionIdForIndex(optIdx);
          if (seenOptionIds.has(optId.toUpperCase())) {
            throw new Error(`Question ${qNo}: ${type} has duplicate option id "${optId}".`);
          }
          seenOptionIds.add(optId.toUpperCase());
          return { id: optId, key: optId, html: rawOpt };
        }

        if (!rawOpt || typeof rawOpt !== 'object') {
          throw new Error(
            `Question ${qNo}: ${type} option ${optIdx + 1} must be an object or string.`
          );
        }

        const optObj = rawOpt as RawQuestionOption;
        const rawOptId = optObj.id ?? optObj.key;
        const optId = String(rawOptId ?? '').trim();
        if (!optId) {
          throw new Error(
            `Question ${qNo}: ${type} option ${optIdx + 1} is missing an id/key.`
          );
        }

        const dedupKey = optId.toUpperCase();
        if (seenOptionIds.has(dedupKey)) {
          throw new Error(`Question ${qNo}: ${type} has duplicate option id "${optId}".`);
        }
        seenOptionIds.add(dedupKey);

        return {
          id: optId,
          key: optId,
          html: String(optObj.html ?? optObj.text ?? ''),
        };
      });
    } else if (Array.isArray(q.options)) {
      options = q.options.map((rawOpt, optIdx) => {
        if (typeof rawOpt === 'string') {
          const optId = defaultOptionIdForIndex(optIdx);
          return { id: optId, key: optId, html: rawOpt };
        }
        const optObj = (rawOpt ?? {}) as RawQuestionOption;
        const optId = String(optObj.id ?? optObj.key ?? defaultOptionIdForIndex(optIdx)).trim();
        return {
          id: optId,
          key: optId,
          html: String(optObj.html ?? optObj.text ?? ''),
        };
      });
    }

    // Normalize & validate questionHtml + optional top-level image field
    let questionHtml = String(q.questionHtml ?? '');
    if (typeof q.image === 'string' && q.image.trim()) {
      const trimmedImage = q.image.trim();
      if (/^<svg\b/i.test(trimmedImage)) {
        if (!questionHtml.includes(trimmedImage)) {
          questionHtml = `${questionHtml}<div class="my-3 flex justify-center">${trimmedImage}</div>`;
        }
      } else {
        const imgTag = `<div class="my-3 flex justify-center"><img src="${escapeHtmlAttr(trimmedImage)}" alt="Question ${qNo} diagram" /></div>`;
        if (!questionHtml.includes(trimmedImage)) {
          questionHtml = `${questionHtml}${imgTag}`;
        }
      }
    }

    if (!questionHtml.trim()) {
      throw new Error(`Question ${qNo}: missing question text (questionHtml).`);
    }

    // Normalize & validate correctAnswer
    let correctAnswer = '';
    let correctAnswers: string[] | undefined;
    let acceptedNumericalValues: number[] | undefined;
    let numericalRange: NumericalRange | undefined;
    let acceptedTextAnswers: string[] | undefined;

    if (type === 'MCQ') {
      const rawAns = Array.isArray(q.correctAnswer) ? q.correctAnswer[0] : q.correctAnswer;
      const resolved = resolveOptionIdFromToken(rawAns, options);
      if (!resolved) {
        throw new Error(
          `Question ${qNo}: MCQ correctAnswer "${String(q.correctAnswer ?? '')}" must match one of the option IDs (${options.map((o) => o.id).join(', ')}).`
        );
      }
      correctAnswer = resolved;
    } else if (type === 'MSQ') {
      const rawTokens: unknown[] = Array.isArray(q.correctAnswer)
        ? q.correctAnswer
        : typeof q.correctAnswer === 'string'
          ? q.correctAnswer
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : q.correctAnswer !== undefined && q.correctAnswer !== null
            ? [q.correctAnswer]
            : [];

      const resolvedSet = new Set<string>();
      for (const tok of rawTokens) {
        const resolved = resolveOptionIdFromToken(tok, options);
        if (!resolved) {
          throw new Error(
            `Question ${qNo}: MSQ correctAnswer contains invalid option "${String(tok)}". Expected option IDs (${options.map((o) => o.id).join(', ')}).`
          );
        }
        resolvedSet.add(resolved);
      }

      if (resolvedSet.size === 0) {
        throw new Error(
          `Question ${qNo}: MSQ correctAnswer must include at least one valid option ID (${options.map((o) => o.id).join(', ')}).`
        );
      }

      const ordered = options.map((o) => o.id).filter((optId) => resolvedSet.has(optId));
      correctAnswers = ordered;
      correctAnswer = ordered.join(',');
    } else if (type === 'NUMERICAL') {
      if (isNumericalRangeObject(q.correctAnswer)) {
        if (q.correctAnswer.min > q.correctAnswer.max) {
          throw new Error(
            `Question ${qNo}: numerical range min (${q.correctAnswer.min}) cannot exceed max (${q.correctAnswer.max}).`
          );
        }
        numericalRange = {
          min: q.correctAnswer.min,
          max: q.correctAnswer.max,
        };
        correctAnswer =
          numericalRange.min === numericalRange.max
            ? String(numericalRange.min)
            : `${numericalRange.min}–${numericalRange.max}`;
      } else if (
        isNumericalRangeObject((q as unknown as { numericalRange?: unknown }).numericalRange)
      ) {
        const existingRange = (q as unknown as { numericalRange: NumericalRange }).numericalRange;
        if (existingRange.min > existingRange.max) {
          throw new Error(
            `Question ${qNo}: numerical range min (${existingRange.min}) cannot exceed max (${existingRange.max}).`
          );
        }
        numericalRange = { min: existingRange.min, max: existingRange.max };
        correctAnswer =
          numericalRange.min === numericalRange.max
            ? String(numericalRange.min)
            : `${numericalRange.min}–${numericalRange.max}`;
      } else if (
        Array.isArray(
          (q as unknown as { acceptedNumericalValues?: unknown }).acceptedNumericalValues
        ) &&
        (q as unknown as { acceptedNumericalValues: unknown[] }).acceptedNumericalValues.length >
          0 &&
        (q as unknown as { acceptedNumericalValues: unknown[] }).acceptedNumericalValues.every(
          (v) => typeof v === 'number' && Number.isFinite(v)
        )
      ) {
        const existingVals = (q as unknown as { acceptedNumericalValues: number[] })
          .acceptedNumericalValues;
        acceptedNumericalValues = [...existingVals];
        correctAnswer = existingVals.map(String).join(' or ');
      } else if (Array.isArray(q.correctAnswer)) {
        const parsedVals: number[] = [];
        const displayTokens: string[] = [];
        for (const entry of q.correctAnswer) {
          const trimmed = String(entry ?? '').trim();
          const num = Number(trimmed);
          if (!trimmed || INCOMPLETE_NUMERICAL_ANSWERS.has(trimmed) || !Number.isFinite(num)) {
            throw new Error(
              `Question ${qNo}: numerical correctAnswer array contains invalid value "${String(entry ?? '')}". Expected finite numbers.`
            );
          }
          parsedVals.push(num);
          displayTokens.push(trimmed);
        }
        if (parsedVals.length === 0) {
          throw new Error(
            `Question ${qNo}: numerical correctAnswer array must contain at least one finite number.`
          );
        }
        acceptedNumericalValues = parsedVals;
        correctAnswer = displayTokens.join(' or ');
      } else {
        const trimmed = String(q.correctAnswer ?? '').trim();
        if (
          !trimmed ||
          INCOMPLETE_NUMERICAL_ANSWERS.has(trimmed) ||
          !Number.isFinite(Number(trimmed))
        ) {
          throw new Error(
            `Question ${qNo}: numerical correctAnswer "${String(q.correctAnswer ?? '')}" must be a non-blank finite number, array of numbers, or { min, max } range.`
          );
        }
        correctAnswer = trimmed;
      }
    } else {
      // TEXT
      const existingAcceptedTexts = (q as { acceptedTextAnswers?: unknown }).acceptedTextAnswers;
      const rawTexts =
        Array.isArray(existingAcceptedTexts) && existingAcceptedTexts.length > 0
          ? existingAcceptedTexts.map((v) => String(v ?? '').trim()).filter(Boolean)
          : Array.isArray(q.correctAnswer)
            ? q.correctAnswer.map((v) => String(v ?? '').trim()).filter(Boolean)
            : typeof q.correctAnswer === 'string' || typeof q.correctAnswer === 'number'
              ? [String(q.correctAnswer).trim()].filter(Boolean)
              : [];
      if (rawTexts.length === 0) {
        throw new Error(
          `Question ${qNo}: text correctAnswer must be a non-blank string or array of strings.`
        );
      }
      acceptedTextAnswers = Array.from(new Set(rawTexts));
      correctAnswer = acceptedTextAnswers.join(' / ');
    }

    const qMarkingOverride: Partial<MarkingRule> = {};
    if (q.markingScheme && typeof q.markingScheme === 'object') {
      if (
        typeof q.markingScheme.correct === 'number' &&
        Number.isFinite(q.markingScheme.correct)
      ) {
        qMarkingOverride.correct = q.markingScheme.correct;
      }
      if (typeof q.markingScheme.wrong === 'number' && Number.isFinite(q.markingScheme.wrong)) {
        qMarkingOverride.wrong = q.markingScheme.wrong;
      }
      if (
        typeof q.markingScheme.unattempted === 'number' &&
        Number.isFinite(q.markingScheme.unattempted)
      ) {
        qMarkingOverride.unattempted = q.markingScheme.unattempted;
      }
      if (
        q.markingScheme.partial === false ||
        q.markingScheme.partial === 0 ||
        q.markingScheme.partial === true ||
        (typeof q.markingScheme.partial === 'number' &&
          Number.isFinite(q.markingScheme.partial) &&
          q.markingScheme.partial > 0)
      ) {
        qMarkingOverride.partial = q.markingScheme.partial;
      }
    }
    if (typeof q.marks === 'number' && Number.isFinite(q.marks)) {
      if (q.marks <= 0) {
        throw new Error(`Question ${qNo}: marks (${q.marks}) must be greater than 0.`);
      }
      qMarkingOverride.correct = q.marks;
    }
    if (typeof q.negativeMarks === 'number' && Number.isFinite(q.negativeMarks)) {
      qMarkingOverride.wrong =
        q.negativeMarks > 0 ? -q.negativeMarks : q.negativeMarks;
    }
    const hasQuestionMarkingOverride = Object.keys(qMarkingOverride).length > 0;
    if (hasQuestionMarkingOverride) {
      let effectiveBase =
        type === 'MCQ'
          ? markingScheme.mcq
          : type === 'MSQ'
            ? markingScheme.msq ?? defaultRule
            : type === 'TEXT'
              ? markingScheme.text ?? defaultRule
              : markingScheme.numerical;
      const sectionRule = getSectionRule(sections, subject, section);
      if (sectionRule?.markingScheme) {
        effectiveBase = normalizePartialMarkingRule(sectionRule.markingScheme, effectiveBase);
      }
      normalizePartialMarkingRule(qMarkingOverride, effectiveBase);
    }

    const passageId =
      typeof q.passageId === 'string' && q.passageId.trim() ? q.passageId.trim() : undefined;
    const passageHtml =
      typeof q.passageHtml === 'string' && q.passageHtml.trim() ? q.passageHtml.trim() : undefined;
    const originMetaId =
      typeof q.originMetaId === 'string' && q.originMetaId.trim()
        ? q.originMetaId.trim()
        : undefined;
    const originTestId =
      typeof q.originTestId === 'string' && q.originTestId.trim()
        ? q.originTestId.trim()
        : undefined;
    const originQuestionId =
      typeof q.originQuestionId === 'string' && q.originQuestionId.trim()
        ? q.originQuestionId.trim()
        : undefined;

    return {
      id,
      qNo,
      subject,
      section,
      type,
      chapter: String(q.chapter || ''),
      topic: String(q.topic || ''),
      sourceTag: String(q.sourceTag || ''),
      ...(passageId ? { passageId } : {}),
      ...(passageHtml ? { passageHtml } : {}),
      ...(originMetaId ? { originMetaId } : {}),
      ...(originTestId ? { originTestId } : {}),
      ...(originQuestionId ? { originQuestionId } : {}),
      questionHtml,
      options,
      correctAnswer,
      ...(correctAnswers ? { correctAnswers } : {}),
      ...(acceptedNumericalValues ? { acceptedNumericalValues } : {}),
      ...(numericalRange ? { numericalRange } : {}),
      ...(acceptedTextAnswers ? { acceptedTextAnswers } : {}),
      ...(hasQuestionMarkingOverride ? { markingScheme: qMarkingOverride } : {}),
      ...(typeof q.marks === 'number' && Number.isFinite(q.marks) ? { marks: q.marks } : {}),
      ...(typeof q.negativeMarks === 'number' && Number.isFinite(q.negativeMarks)
        ? { negativeMarks: q.negativeMarks }
        : {}),
      solutionHtml: String(q.solutionHtml ?? '').trim(),
    };
  });

  questions.sort((a, b) => a.qNo - b.qNo);

  // Build ordered unique subjects list
  const explicitSubjectsArray = Array.isArray(data.subjects)
    ? data.subjects.map((s) => String(s ?? '').trim()).filter(Boolean)
    : [];

  const subjects: string[] = [];
  const seenSubjects = new Set<string>();
  const hasSubjects = explicitSubjectsArray.length > 0 || anyExplicitSubject;

  if (hasSubjects) {
    for (const s of explicitSubjectsArray) {
      if (!seenSubjects.has(s)) {
        seenSubjects.add(s);
        subjects.push(s);
      }
    }
    for (const q of questions) {
      if (!seenSubjects.has(q.subject)) {
        seenSubjects.add(q.subject);
        subjects.push(q.subject);
      }
    }
  }

  const totalMarks = computePaperMaxMarks(questions, sections, markingScheme);
  const allowCalculator = data.allowCalculator === true;
  const percentileData = normalizePaperPercentileData(
    data.percentileData ?? data.marksVsPercentile ?? data.percentileTable ?? data.percentiles
  );

  return {
    testId,
    title,
    ...(rawSubtitle ? { subtitle: rawSubtitle } : {}),
    ...(instructions ? { instructions } : {}),
    ...(examType ? { examType } : {}),
    ...(tags && tags.length > 0 ? { tags } : {}),
    durationMinutes,
    subjects,
    hasSubjects,
    ...(sections && sections.length > 0 ? { sections } : {}),
    ...(passages ? { passages } : {}),
    markingScheme,
    ...(allowCalculator ? { allowCalculator: true } : {}),
    ...(percentileData ? { percentileData } : {}),
    questions,
    importedAt: Date.now(),
    totalMarks,
    maxMarks: totalMarks,
    mcqCount,
    msqCount,
    numericalCount,
    textCount,
  };
}
