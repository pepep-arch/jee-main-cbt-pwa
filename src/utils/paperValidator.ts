import type { OfflineTestAnalysis, QuestionType, TestPaper } from '../types/exam';
import { normalizeOfflineTestAnalysis } from './offlineAnalysis';
import { validateAndNormalizePaper } from './testParser';

export interface ValidationIssue {
  location: string;
  message: string;
}

export interface PaperQuestionPreview {
  qNo: number;
  subject: string;
  type: QuestionType;
  chapter: string;
  excerpt: string;
  hasSolution: boolean;
}

export interface PaperValidationPreview {
  title: string;
  examType: string;
  questionCount: number;
  totalMarks: number;
  durationMinutes: number | null;
  subjects: string[];
  chapterCount: number;
  typeCounts: Record<QuestionType, number>;
  hasPercentileData: boolean;
  percentileLabel: string | null;
  hasPassages: boolean;
  sampleQuestions: PaperQuestionPreview[];
}

export const MAX_IMPORT_FILE_BYTES = 15 * 1024 * 1024; // 15 MB

const SINGLE_BACKSLASH_LATEX_RE =
  /(^|[^\\])((?:\\\\)*)\\(?=(times|theta|tan|to|text|tau|tilde|triangle|frac|forall|nu|neq|nabla|beta|bar|begin|binom|rho|right|rightarrow)(?![a-zA-Z]))/g;

export function repairLatexJsonBackslashes(raw: string): { repaired: string; count: number } {
  let count = 0;
  const repaired = raw.replace(SINGLE_BACKSLASH_LATEX_RE, (_m, p1: string, p2: string) => {
    count += 1;
    return `${p1}${p2}\\\\`;
  });
  return { repaired, count };
}

export interface PaperValidationResult {
  ok: boolean;
  fileSizeBytes: number;
  errors: ValidationIssue[];
  warnings: string[];
  latexRepairsCount?: number;
  preview: PaperValidationPreview | null;
  normalizedPaper: TestPaper | null;
}

export interface OfflineValidationResult {
  ok: boolean;
  fileSizeBytes: number;
  errors: ValidationIssue[];
  warnings: string[];
  latexRepairsCount?: number;
  preview: {
    title: string;
    totalScore: number;
    maxMarks: number;
    accuracy: number;
    subjectCount: number;
    chapterCount: number;
    topicCount: number;
    questionCount: number;
    wrongCount: number;
    leftCount: number;
    toReviseCount: number;
    bookmarkedCount: number;
    remarkCount: number;
    className?: string;
    batch?: string;
    rank?: string | number;
    percentile?: string | number;
  } | null;
  normalized: OfflineTestAnalysis | null;
}

function stripHtmlPlain(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getUtf8ByteLength(str: string): number {
  try {
    return new TextEncoder().encode(str).length;
  } catch {
    return str.length;
  }
}

function parseJsonWithLocation(
  rawText: string
):
  | { ok: true; data: unknown; latexRepairsCount: number }
  | { ok: false; issue: ValidationIssue; latexRepairsCount: number } {
  const { repaired, count: latexRepairsCount } = repairLatexJsonBackslashes(rawText);
  try {
    return { ok: true, data: JSON.parse(repaired), latexRepairsCount };
  } catch (err) {
    // Re-parse original rawText on failure so line/column offsets are not skewed by inserted backslashes.
    let errForLocation: unknown = err;
    if (latexRepairsCount > 0) {
      try {
        JSON.parse(rawText);
      } catch (origErr) {
        errForLocation = origErr;
      }
    }
    const rawMsg = errForLocation instanceof Error ? errForLocation.message : 'Invalid JSON syntax.';
  const lineColMatch = rawMsg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
  if (lineColMatch) {
    return {
      ok: false,
      latexRepairsCount,
      issue: {
        location: `Line ${lineColMatch[1]}, Col ${lineColMatch[2]}`,
        message: rawMsg,
      },
    };
  }
  const posMatch = rawMsg.match(/position\s+(\d+)/i);
  if (posMatch) {
    const idx = Number(posMatch[1]);
    if (Number.isFinite(idx) && idx >= 0) {
      const upTo = rawText.slice(0, idx);
      const lines = upTo.split('\n');
      const line = lines.length;
      const col = (lines[lines.length - 1]?.length ?? 0) + 1;
      return {
        ok: false,
        latexRepairsCount,
        issue: {
          location: `Line ${line}, Col ${col}`,
          message: rawMsg,
        },
      };
    }
  }
    return {
      ok: false,
      latexRepairsCount,
      issue: {
        location: 'JSON Syntax',
        message: rawMsg,
      },
    };
  }
}

/**
 * Validates a Test Paper JSON string and extracts a rich human-readable preview and warnings
 * before the user commits to importing it.
 */
export function inspectTestPaperJson(
  rawText: string,
  fileSizeBytes: number = getUtf8ByteLength(rawText)
): PaperValidationResult {
  const parsed = parseJsonWithLocation(rawText);
  if (!parsed.ok) {
    return {
      ok: false,
      fileSizeBytes,
      errors: [parsed.issue],
      warnings: [],
      latexRepairsCount: parsed.latexRepairsCount,
      preview: null,
      normalizedPaper: null,
    };
  }

  let paper: TestPaper;
  try {
    paper = validateAndNormalizePaper(parsed.data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid test paper schema.';
    const qMatch = msg.match(/\b(Q\.?\s*\d+|Question\s*\d+)/i);
    return {
      ok: false,
      fileSizeBytes,
      errors: [
        {
          location: qMatch ? qMatch[1] : 'Schema',
          message: msg,
        },
      ],
      warnings: [],
      latexRepairsCount: parsed.latexRepairsCount,
      preview: null,
      normalizedPaper: null,
    };
  }

  const warnings: string[] = [];
  if (parsed.latexRepairsCount > 0) {
    warnings.push(
      `Auto-repaired LaTeX backslashes (${parsed.latexRepairsCount} fix${parsed.latexRepairsCount === 1 ? '' : 'es'}).`
    );
  }
  const chapterSet = new Set<string>();
  let missingSolutionCount = 0;
  let missingChapterCount = 0;

  for (const q of paper.questions) {
    if (q.chapter?.trim()) chapterSet.add(q.chapter.trim().toLowerCase());
    else missingChapterCount += 1;
    const sol = q.solutionHtml?.trim() ?? '';
    if (!sol || /^solution not provided\.?$/i.test(sol)) missingSolutionCount += 1;
  }

  if (missingSolutionCount > 0) {
    warnings.push(
      `${missingSolutionCount} question${missingSolutionCount === 1 ? '' : 's'} missing step-by-step solutions.`
    );
  }
  if (missingChapterCount > 0) {
    warnings.push(
      `${missingChapterCount} question${missingChapterCount === 1 ? '' : 's'} missing chapter tags (won't group in chapter mastery bars).`
    );
  }
  if (!paper.percentileData) {
    warnings.push('No percentileData / marksVsPercentile table included — percentile card will stay hidden for this paper.');
  }
  if (fileSizeBytes > 1_000_000) {
    warnings.push(
      `Large file (${(fileSizeBytes / (1024 * 1024)).toFixed(1)} MB) — local import works fine; cloud sync may skip >900 KB personal papers.`
    );
  }

  const sampleQuestions: PaperQuestionPreview[] = paper.questions.slice(0, 2).map((q) => {
    const plain = stripHtmlPlain(q.questionHtml);
    return {
      qNo: q.qNo,
      subject: q.subject || 'General',
      type: q.type,
      chapter: q.chapter || '',
      excerpt: plain.length > 140 ? `${plain.slice(0, 140).trim()}…` : plain || '(diagram / equation)',
      hasSolution: Boolean(q.solutionHtml?.trim()),
    };
  });

  const typeCounts: Record<QuestionType, number> = {
    MCQ: paper.mcqCount ?? paper.questions.filter((q) => q.type === 'MCQ').length,
    MSQ: paper.msqCount ?? paper.questions.filter((q) => q.type === 'MSQ').length,
    NUMERICAL: paper.numericalCount ?? paper.questions.filter((q) => q.type === 'NUMERICAL').length,
    TEXT: paper.textCount ?? paper.questions.filter((q) => q.type === 'TEXT').length,
  };

  return {
    ok: true,
    fileSizeBytes,
    errors: [],
    warnings,
    latexRepairsCount: parsed.latexRepairsCount,
    normalizedPaper: paper,
    preview: {
      title: paper.title,
      examType: paper.examType || 'Local Paper',
      questionCount: paper.questions.length,
      totalMarks: paper.totalMarks,
      durationMinutes: paper.durationMinutes ?? null,
      subjects: paper.subjects ?? [],
      chapterCount: chapterSet.size,
      typeCounts,
      hasPercentileData: Boolean(paper.percentileData),
      percentileLabel: paper.percentileData?.label ?? null,
      hasPassages: Boolean(
        (paper.passages && Object.keys(paper.passages).length > 0) ||
          paper.questions.some((q) => Boolean(q.passageHtml))
      ),
      sampleQuestions,
    },
  };
}

/**
 * Validates an Offline Coaching/OMR Test Analysis JSON string and returns a preview.
 */
export function inspectOfflineAnalysisJson(
  rawText: string,
  fileSizeBytes: number = getUtf8ByteLength(rawText)
): OfflineValidationResult {
  const parsed = parseJsonWithLocation(rawText);
  if (!parsed.ok) {
    return {
      ok: false,
      fileSizeBytes,
      errors: [parsed.issue],
      warnings: [],
      latexRepairsCount: parsed.latexRepairsCount,
      preview: null,
      normalized: null,
    };
  }

  let normalized: OfflineTestAnalysis;
  try {
    normalized = normalizeOfflineTestAnalysis(parsed.data);
  } catch (err) {
    return {
      ok: false,
      fileSizeBytes,
      errors: [
        {
          location: 'Schema',
          message: err instanceof Error ? err.message : 'Invalid offline analysis JSON.',
        },
      ],
      warnings: [],
      latexRepairsCount: parsed.latexRepairsCount,
      preview: null,
      normalized: null,
    };
  }

  const warnings: string[] = [];
  if (parsed.latexRepairsCount > 0) {
    warnings.push(
      `Auto-repaired LaTeX backslashes (${parsed.latexRepairsCount} fix${parsed.latexRepairsCount === 1 ? '' : 'es'}).`
    );
  }
  if (normalized.subjects.length === 0) {
    warnings.push('No subject-level breakdown found — only overall score & accuracy will chart.');
  }
  if (normalized.chapters.length === 0) {
    warnings.push('No chapter rows found — chapter mastery bars will be unaffected.');
  }

  const qs = normalized.questions ?? [];
  const wrongCount = qs.filter((q) => q.status === 'wrong' || q.status === 'partial').length;
  const leftCount = qs.filter((q) => q.status === 'unattempted').length;
  const toReviseCount = qs.filter((q) => Boolean(q.toRevise)).length;
  const bookmarkedCount = qs.filter((q) => Boolean(q.bookmarked)).length;
  const remarkCount = qs.filter((q) =>
    Boolean(q.remark?.trim() || q.reasonTag || q.bookmarked || q.toRevise)
  ).length;

  return {
    ok: true,
    fileSizeBytes,
    errors: [],
    warnings,
    latexRepairsCount: parsed.latexRepairsCount,
    normalized,
    preview: {
      title: normalized.title,
      totalScore: normalized.totalScore,
      maxMarks: normalized.maxMarks,
      accuracy: normalized.accuracy,
      subjectCount: normalized.subjects.length,
      chapterCount: normalized.chapters.length,
      topicCount: normalized.topics.length,
      questionCount: qs.length,
      wrongCount,
      leftCount,
      toReviseCount,
      bookmarkedCount,
      remarkCount,
      ...(normalized.className ? { className: normalized.className } : {}),
      ...(normalized.batch ? { batch: normalized.batch } : {}),
      ...(normalized.rank !== undefined ? { rank: normalized.rank } : {}),
      ...(normalized.percentile !== undefined ? { percentile: normalized.percentile } : {}),
    },
  };
}
