import type { PublicPaperCategory, TestPaper } from '../types/exam';

export interface DerivedBulkPaperMeta {
  title: string;
  year: number;
  session: string;
  shift: string;
  shiftLabel: string;
}

const YEAR_REGEX = /\b(20\d{2})\b/;
const JAN_REGEX = /\b(jan(?:uary)?|session[\s_-]*1|sess[\s_-]*1)\b/i;
const APR_REGEX = /\b(apr(?:il)?|session[\s_-]*2|sess[\s_-]*2)\b/i;
const SHIFT_REGEX = /\bshift[\s_-]*([12])\b/i;
const SHORT_SHIFT_REGEX = /(?:^|[\s_-])s([12])(?:$|[\s_.-])/i;

function matchYear(text: string): number | null {
  const m = text.match(YEAR_REGEX);
  if (!m) return null;
  const parsed = Number(m[1]);
  return Number.isFinite(parsed) && parsed >= 2000 && parsed <= 2099 ? parsed : null;
}

function matchSession(text: string): { short: string; label: string } | null {
  if (JAN_REGEX.test(text)) return { short: 'Jan', label: 'January (Session 1)' };
  if (APR_REGEX.test(text)) return { short: 'Apr', label: 'April (Session 2)' };
  return null;
}

function matchShift(text: string, allowShortCode = false): string | null {
  const m = text.match(SHIFT_REGEX);
  if (m) return `Shift ${m[1]}`;
  if (allowShortCode) {
    const sm = text.match(SHORT_SHIFT_REGEX);
    if (sm) return `Shift ${sm[1]}`;
  }
  return null;
}

function cleanFilenameStem(filename: string): string {
  return filename
    .replace(/\.json$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Automatically derives catalog metadata (title, year, session, shift) from a
 * normalized TestPaper JSON + filename so admins can bulk-publish shifts cleanly.
 */
export function deriveBulkPaperMetadata(params: {
  paper: TestPaper;
  filename: string;
  fallbackYear: number;
  fallbackShiftLabel: string;
  category: PublicPaperCategory;
}): DerivedBulkPaperMeta {
  const { paper, filename, fallbackYear, fallbackShiftLabel, category } = params;
  const tagsText = Array.isArray(paper.tags) ? paper.tags.join(' ') : '';
  const examTypeText = paper.examType || '';
  const titleText = (paper.title || '').trim();
  const fileStem = cleanFilenameStem(filename);

  const year =
    matchYear(tagsText) ??
    matchYear(examTypeText) ??
    matchYear(titleText) ??
    matchYear(fileStem) ??
    fallbackYear;

  const sessionObj =
    matchSession(tagsText) ??
    matchSession(titleText) ??
    matchSession(fileStem) ??
    matchSession(fallbackShiftLabel);

  const shiftFromMeta =
    matchShift(tagsText) ?? matchShift(titleText) ?? matchShift(fileStem, true);

  const shift = shiftFromMeta || fileStem || fallbackShiftLabel.trim() || 'Shift 1';

  let shiftLabel: string;
  if (sessionObj && shiftFromMeta) {
    shiftLabel = `${sessionObj.short} ${shiftFromMeta}`;
  } else if (shiftFromMeta) {
    shiftLabel = shiftFromMeta;
  } else if (category === 'pyq') {
    shiftLabel = fileStem || fallbackShiftLabel.trim() || 'Official Shift';
  } else {
    shiftLabel = fallbackShiftLabel.trim() || fileStem || 'Test Series';
  }

  const title =
    titleText ||
    (category === 'pyq' ? `JEE Main ${year} — ${shiftLabel}` : `${fileStem || 'Public Mock'}`);

  return {
    title,
    year,
    session: sessionObj?.label || '',
    shift,
    shiftLabel,
  };
}

export function formatFileSizeCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
