import { jsPDF } from 'jspdf';
import type { ExamAttempt, OfflineTestAnalysis } from '../types/exam';
import type { MistakeNotebookItem } from './mistakeNotebook';
import {
  type AnalysisTimeWindow,
  type CrossAttemptAnalytics,
  normalizeChapterKey,
} from './analytics';
import type { CombinedDashboardMetrics, CombinedSubjectView } from './offlineAnalysis';
import type { TimeSinkTrapSummary } from './insights';
import { formatDurationShort } from './scoring';
import { resolveAttemptBehaviorSummary } from './telemetry';

const PAGE_W = 210; // A4 mm
const PAGE_H = 297;
const MARGIN = 14;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM_LIMIT = PAGE_H - 18;

// Brand palette (matches soft-blue & navy dashboard theme)
const COLOR_NAVY: [number, number, number] = [15, 23, 42];       // #0F172A
const COLOR_PRIMARY: [number, number, number] = [37, 99, 235];   // #2563EB
const COLOR_PRIMARY_DARK: [number, number, number] = [30, 58, 138]; // #1E3A8A
const COLOR_EMERALD: [number, number, number] = [16, 185, 129];  // #10B981
const COLOR_EMERALD_DARK: [number, number, number] = [5, 150, 105]; // #059669
const COLOR_AMBER: [number, number, number] = [217, 119, 6];     // #D97706
const COLOR_ROSE: [number, number, number] = [225, 29, 72];      // #E11D48
const COLOR_SLATE: [number, number, number] = [100, 116, 139];   // #64748B
const COLOR_MUTED: [number, number, number] = [148, 163, 184];   // #94A3B8
const COLOR_BORDER: [number, number, number] = [226, 232, 240];  // #E2E8F0
const COLOR_SURFACE: [number, number, number] = [248, 250, 252]; // #F8FAFC
const COLOR_BLUE_SOFT: [number, number, number] = [239, 246, 255]; // #EFF6FF
const COLOR_ROSE_SOFT: [number, number, number] = [255, 241, 242]; // #FFF1F2
const COLOR_GREEN_SOFT: [number, number, number] = [236, 253, 245]; // #ECFDF5
const COLOR_AMBER_SOFT: [number, number, number] = [255, 251, 235]; // #FFFBEB
const COLOR_TRACK: [number, number, number] = [238, 242, 248];   // #EEF2F8

export function slugifyPdfFilename(title: string, suffix: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const safeSlug = slug || 'jee-cbt-report';
  return `${safeSlug}-${suffix}.pdf`;
}

export function formatTimeWindowLabel(window: AnalysisTimeWindow): string {
  switch (window) {
    case 'last_5':
      return 'Last 5 Tests';
    case 'last_30_days':
      return 'Last 30 Days';
    default:
      return 'All Time';
  }
}

/** Sanitizes strings for built-in PDF Helvetica encoding (replaces non-Latin-1 glyphs cleanly). */
export function pdfSafeText(text: string | number | null | undefined): string {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/[−‐‑]/g, '-')
    .replace(/[→⇒]/g, '->')
    .replace(/[←⇐]/g, '<-')
    .replace(/[↔⇔]/g, '<->')
    .replace(/[↑]/g, '+')
    .replace(/[↓]/g, '-')
    .replace(/[—–]/g, '-')
    .replace(/[·•]/g, '|')
    .replace(/[≤]/g, '<=')
    .replace(/[≥]/g, '>=')
    .replace(/[≠]/g, '!=')
    .replace(/[≈]/g, '~=')
    .replace(/[∑]/g, 'sum')
    .replace(/[∞]/g, 'inf')
    .replace(/[°]/g, ' deg')
    .replace(/[√]/g, 'sqrt')
    .replace(/[×]/g, 'x')
    .replace(/[÷]/g, '/')
    .replace(/α/g, 'alpha')
    .replace(/β/g, 'beta')
    .replace(/γ/g, 'gamma')
    .replace(/[Δδ]/g, 'delta')
    .replace(/ε/g, 'eps')
    .replace(/θ/g, 'theta')
    .replace(/λ/g, 'lambda')
    .replace(/[μµ]/g, 'mu')
    .replace(/π/g, 'pi')
    .replace(/σ/g, 'sigma')
    .replace(/ω/g, 'omega')
    .replace(/Ω/g, 'ohm')
    .replace(/₀/g, '0')
    .replace(/₁/g, '1')
    .replace(/₂/g, '2')
    .replace(/₃/g, '3')
    .replace(/₄/g, '4')
    .replace(/₅/g, '5')
    .replace(/₆/g, '6')
    .replace(/₇/g, '7')
    .replace(/₈/g, '8')
    .replace(/₉/g, '9')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

function bandRgb(accuracy: number): [number, number, number] {
  if (accuracy >= 75) return COLOR_EMERALD;
  if (accuracy >= 50) return COLOR_AMBER;
  return COLOR_ROSE;
}

function bandDarkRgb(accuracy: number): [number, number, number] {
  if (accuracy >= 75) return COLOR_EMERALD_DARK;
  if (accuracy >= 50) return COLOR_AMBER;
  return COLOR_ROSE;
}

function truncateText(doc: jsPDF, text: string, maxWidthMm: number): string {
  const safe = pdfSafeText(text);
  if (doc.getTextWidth(safe) <= maxWidthMm) return safe;
  let cut = safe;
  while (cut.length > 3 && doc.getTextWidth(`${cut}...`) > maxWidthMm) {
    cut = cut.slice(0, -1);
  }
  return `${cut}...`;
}

function drawProgressBar(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  percent: number,
  fillColor: [number, number, number]
): void {
  const clamped = Math.max(0, Math.min(100, percent));
  doc.setFillColor(...COLOR_TRACK);
  doc.roundedRect(x, y, w, h, h / 2, h / 2, 'F');
  if (clamped > 0) {
    const fillW = Math.max(h, (clamped / 100) * w);
    doc.setFillColor(...fillColor);
    doc.roundedRect(x, y, fillW, h, h / 2, h / 2, 'F');
  }
}

function applyRunningFooters(doc: jsPDF, reportSubtitle: string): void {
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...COLOR_BORDER);
    doc.setLineWidth(0.3);
    doc.line(MARGIN, PAGE_H - 12, PAGE_W - MARGIN, PAGE_H - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLOR_MUTED);
    doc.text(
      pdfSafeText(`JEE CBT Practice | ${reportSubtitle} | Offline Printable Report`),
      MARGIN,
      PAGE_H - 7.5
    );
    doc.text(`Page ${p} of ${pageCount}`, PAGE_W - MARGIN, PAGE_H - 7.5, { align: 'right' });
  }
}

function drawHeroBanner(
  doc: jsPDF,
  eyebrow: string,
  title: string,
  metaRight: string
): number {
  const bannerH = 29;
  doc.setFillColor(...COLOR_PRIMARY_DARK);
  doc.roundedRect(MARGIN, 11, CONTENT_W, bannerH, 4, 4, 'F');

  // Subtle accent bar at right side
  doc.setFillColor(...COLOR_PRIMARY);
  doc.roundedRect(PAGE_W - MARGIN - 46, 11, 46, bannerH, 4, 4, 'F');

  // Mini logo mark
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(MARGIN + 5, 16, 12, 12, 2.5, 2.5, 'F');
  doc.setFillColor(...COLOR_EMERALD);
  doc.rect(MARGIN + 7.2, 25.2, 7.6, 1.3, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(255, 255, 255);
  doc.text('JEE', MARGIN + 11, 22.8, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(191, 219, 254);
  doc.text(truncateText(doc, eyebrow.toUpperCase(), CONTENT_W - 72), MARGIN + 21, 19.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(255, 255, 255);
  doc.text(truncateText(doc, title, CONTENT_W - 72), MARGIN + 21, 27.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(224, 242, 254);
  doc.text(pdfSafeText(metaRight), PAGE_W - MARGIN - 5, 25.5, { align: 'right' });

  return 11 + bannerH + 6;
}

function drawSectionHeading(doc: jsPDF, title: string, y: number): number {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...COLOR_NAVY);
  doc.text(pdfSafeText(title), MARGIN, y);
  doc.setDrawColor(...COLOR_PRIMARY);
  doc.setLineWidth(0.7);
  doc.line(MARGIN, y + 1.8, MARGIN + 14, y + 1.8);
  doc.setDrawColor(...COLOR_BORDER);
  doc.setLineWidth(0.25);
  doc.line(MARGIN + 15, y + 1.8, PAGE_W - MARGIN, y + 1.8);
  return y + 6.5;
}

function drawKpiCard(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  sub: string,
  valueColor: [number, number, number] = COLOR_NAVY,
  bgColor: [number, number, number] = [255, 255, 255],
  borderColor: [number, number, number] = COLOR_BORDER
): void {
  doc.setFillColor(...bgColor);
  doc.setDrawColor(...borderColor);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, w, h, 3, 3, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLOR_SLATE);
  doc.text(pdfSafeText(label), x + 3.5, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...valueColor);
  doc.text(pdfSafeText(value), x + 3.5, y + 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...COLOR_SLATE);
  doc.text(truncateText(doc, sub, w - 7), x + 3.5, y + 17.8);
}

/**
 * Generates a full formatted A4 PDF report for a single completed ExamAttempt.
 */
export function generateAttemptPdfDocument(attempt: ExamAttempt): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const dateStr = new Date(attempt.submittedAt).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const scorePct =
    attempt.maxMarks > 0 ? ((attempt.totalScore / attempt.maxMarks) * 100).toFixed(1) : '0.0';
  const modeStr = `${attempt.strictMode ? 'Strict' : 'Standard'} | ${
    attempt.timerMode === 'untimed' ? 'Untimed' : 'Timed'
  }`;

  let y = drawHeroBanner(doc, 'Attempt Performance Report', attempt.paperTitle, dateStr);

  // KPI strip (4 cards)
  const gap = 3.5;
  const kpiW = (CONTENT_W - gap * 3) / 4;
  const kpiH = 21;
  drawKpiCard(
    doc,
    MARGIN,
    y,
    kpiW,
    kpiH,
    'Total Score',
    `${attempt.totalScore}/${attempt.maxMarks}`,
    `${scorePct}% score`,
    COLOR_PRIMARY,
    COLOR_BLUE_SOFT,
    [191, 219, 254]
  );
  drawKpiCard(
    doc,
    MARGIN + (kpiW + gap),
    y,
    kpiW,
    kpiH,
    'Accuracy',
    `${attempt.accuracy.toFixed(1)}%`,
    `${attempt.totalCorrect}C | ${attempt.totalWrong}W | ${attempt.totalUnattempted}U`,
    COLOR_EMERALD_DARK,
    COLOR_GREEN_SOFT,
    [167, 243, 208]
  );
  drawKpiCard(
    doc,
    MARGIN + (kpiW + gap) * 2,
    y,
    kpiW,
    kpiH,
    'Total Time',
    formatDurationShort(attempt.totalTimeSeconds),
    modeStr,
    COLOR_NAVY
  );
  drawKpiCard(
    doc,
    MARGIN + (kpiW + gap) * 3,
    y,
    kpiW,
    kpiH,
    'Integrity',
    `${attempt.focusExitCount} Exit${attempt.focusExitCount === 1 ? '' : 's'}`,
    attempt.autoSubmitted ? 'Auto-submitted' : 'Manual submit',
    attempt.focusExitCount > 0 ? COLOR_AMBER : COLOR_EMERALD_DARK
  );
  y += kpiH + 7;

  // Subject Score Breakdown with embedded accuracy bars
  if (attempt.subjectStats.length > 0) {
    y = drawSectionHeading(doc, 'Subject Score Breakdown', y);

    doc.setFillColor(...COLOR_SURFACE);
    doc.roundedRect(MARGIN, y - 3, CONTENT_W, 7, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLOR_SLATE);
    doc.text('SUBJECT', MARGIN + 3, y + 1.5);
    doc.text('SCORE', MARGIN + 46, y + 1.5);
    doc.text('C / W / U', MARGIN + 72, y + 1.5);
    doc.text('TIME', MARGIN + 98, y + 1.5);
    doc.text('ACCURACY MASTERY', MARGIN + 120, y + 1.5);
    y += 7;

    for (const s of attempt.subjectStats) {
      if (y > BOTTOM_LIMIT - 12) {
        doc.addPage();
        y = 18;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...COLOR_NAVY);
      doc.text(truncateText(doc, s.subject, 40), MARGIN + 3, y + 3);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...COLOR_PRIMARY_DARK);
      doc.text(`${s.score}/${s.maxMarks}`, MARGIN + 46, y + 3);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...COLOR_SLATE);
      doc.text(`${s.correct} / ${s.wrong} / ${s.unattempted}`, MARGIN + 72, y + 3);
      doc.text(formatDurationShort(s.activeTimeSeconds), MARGIN + 98, y + 3);

      drawProgressBar(doc, MARGIN + 120, y + 0.3, 44, 3, s.accuracy, bandRgb(s.accuracy));
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...bandDarkRgb(s.accuracy));
      doc.text(`${s.accuracy.toFixed(0)}%`, PAGE_W - MARGIN - 2, y + 3, { align: 'right' });

      doc.setDrawColor(...COLOR_BORDER);
      doc.setLineWidth(0.2);
      doc.line(MARGIN, y + 6.5, PAGE_W - MARGIN, y + 6.5);
      y += 9;
    }
    y += 3;
  }

  // Behavioral & Negative-Marking Leak Summary
  const behavior = resolveAttemptBehaviorSummary(attempt);
  let negLost = 0;
  let negCount = 0;
  for (const row of attempt.questionTelemetry) {
    if (row.status === 'wrong' && row.marks < 0) {
      negLost += Math.abs(row.marks);
      negCount += 1;
    }
  }
  negLost = Number(negLost.toFixed(2));
  const potentialScore = Number((attempt.totalScore + negLost).toFixed(2));

  if (y > BOTTOM_LIMIT - 28) {
    doc.addPage();
    y = 18;
  }
  y = drawSectionHeading(doc, 'Behavioral & Negative-Marking Insights', y);
  const bW = (CONTENT_W - gap) / 2;
  drawKpiCard(
    doc,
    MARGIN,
    y,
    bW,
    20,
    'Negative-Marking Leak',
    negLost > 0 ? `-${negLost} marks` : '0 marks lost',
    negLost > 0
      ? `From ${negCount} wrong penalized Qs | Potential score: ${potentialScore}`
      : 'Zero negative marks lost in this attempt!',
    negLost > 0 ? COLOR_ROSE : COLOR_EMERALD_DARK,
    negLost > 0 ? COLOR_ROSE_SOFT : COLOR_GREEN_SOFT,
    negLost > 0 ? [254, 205, 211] : [167, 243, 208]
  );
  drawKpiCard(
    doc,
    MARGIN + bW + gap,
    y,
    bW,
    20,
    'Answer Switches & Timing',
    `${behavior.rightToWrongSwitches} R->W  |  ${behavior.wrongToRightSwitches} W->R`,
    `Changes: ${behavior.totalOptionChanges} | Clears: ${behavior.totalClears} | Visits: ${behavior.totalVisits}`,
    COLOR_NAVY,
    COLOR_SURFACE,
    COLOR_BORDER
  );
  y += 26;

  // Chapter Breakdown (if chapter metadata exists)
  const chapterMap = new Map<
    string,
    { subject: string; chapter: string; correct: number; wrong: number; partial: number; unattempted: number; timeSec: number }
  >();
  for (const row of attempt.questionTelemetry) {
    const ch = row.chapter?.trim();
    if (!ch) continue;
    const rawSubj = (row.subject || 'General').trim();
    const lowSubj = rawSubj.toLowerCase();
    const subjKey =
      lowSubj === 'maths' || lowSubj === 'math' || lowSubj === 'mathematics'
        ? 'mathematics'
        : lowSubj === 'phy' || lowSubj === 'physics'
          ? 'physics'
          : lowSubj === 'chem' || lowSubj === 'chemistry'
            ? 'chemistry'
            : lowSubj;
    const key = `${subjKey}::${normalizeChapterKey(ch)}`;
    const entry = chapterMap.get(key) ?? {
      subject: rawSubj,
      chapter: ch,
      correct: 0,
      wrong: 0,
      partial: 0,
      unattempted: 0,
      timeSec: 0,
    };
    if (row.status === 'correct') entry.correct += 1;
    else if (row.status === 'wrong') entry.wrong += 1;
    else if (row.status === 'partial') entry.partial += 1;
    else entry.unattempted += 1;
    entry.timeSec += Math.max(0, row.activeTimeSeconds);
    chapterMap.set(key, entry);
  }

  const chapterRows = Array.from(chapterMap.values())
    .map((c) => {
      const att = c.correct + c.wrong + c.partial;
      return {
        ...c,
        accuracy: att > 0 ? Number(((c.correct / att) * 100).toFixed(1)) : 0,
        attempted: att,
      };
    })
    .sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong)
    .slice(0, 28);

  if (chapterRows.length > 0) {
    const hasPartial = chapterRows.some((c) => c.partial > 0);
    if (y > BOTTOM_LIMIT - 30) {
      doc.addPage();
      y = 18;
    }
    y = drawSectionHeading(doc, `Chapter Mastery Summary (Weakest First, Top ${chapterRows.length})`, y);

    doc.setFillColor(...COLOR_SURFACE);
    doc.roundedRect(MARGIN, y - 3, CONTENT_W, 6.5, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...COLOR_SLATE);
    doc.text('CHAPTER', MARGIN + 3, y + 1.3);
    doc.text('SUBJECT', MARGIN + 72, y + 1.3);
    doc.text(hasPartial ? 'C/W/P/U' : 'C/W/U', MARGIN + 104, y + 1.3);
    doc.text('TIME', MARGIN + 125, y + 1.3);
    doc.text('ACCURACY', PAGE_W - MARGIN - 2, y + 1.3, { align: 'right' });
    y += 6.5;

    for (const ch of chapterRows) {
      if (y > BOTTOM_LIMIT - 8) {
        doc.addPage();
        y = 18;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(...COLOR_NAVY);
      doc.text(truncateText(doc, ch.chapter, 66), MARGIN + 3, y + 2.2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...COLOR_SLATE);
      doc.text(truncateText(doc, ch.subject, 29), MARGIN + 72, y + 2.2);
      doc.text(
        hasPartial
          ? `${ch.correct}/${ch.wrong}/${ch.partial}/${ch.unattempted}`
          : `${ch.correct}/${ch.wrong}/${ch.unattempted}`,
        MARGIN + 104,
        y + 2.2
      );
      doc.text(formatDurationShort(ch.timeSec), MARGIN + 125, y + 2.2);

      drawProgressBar(doc, MARGIN + 144, y - 0.1, 22, 2.3, ch.accuracy, bandRgb(ch.accuracy));
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...bandDarkRgb(ch.accuracy));
      doc.text(`${Math.round(ch.accuracy)}%`, PAGE_W - MARGIN - 2, y + 2.2, { align: 'right' });

      doc.setDrawColor(...COLOR_BORDER);
      doc.setLineWidth(0.15);
      doc.line(MARGIN, y + 4.5, PAGE_W - MARGIN, y + 4.5);
      y += 6.2;
    }
    y += 4;
  }

  // Question-by-Question Telemetry Table
  if (attempt.questionTelemetry.length > 0) {
    if (y > BOTTOM_LIMIT - 30) {
      doc.addPage();
      y = 18;
    }
    y = drawSectionHeading(doc, `Question-by-Question Review (${attempt.questionTelemetry.length} Qs)`, y);

    const drawQTableHeader = (curY: number) => {
      doc.setFillColor(...COLOR_SURFACE);
      doc.roundedRect(MARGIN, curY - 3, CONTENT_W, 6.2, 1, 1, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(...COLOR_SLATE);
      doc.text('Q#', MARGIN + 2.5, curY + 1.1);
      doc.text('SUBJECT', MARGIN + 14, curY + 1.1);
      doc.text('CHAPTER', MARGIN + 44, curY + 1.1);
      doc.text('ANS', MARGIN + 98, curY + 1.1);
      doc.text('KEY', MARGIN + 114, curY + 1.1);
      doc.text('STATUS', MARGIN + 130, curY + 1.1);
      doc.text('MARKS', MARGIN + 154, curY + 1.1);
      doc.text('TIME', PAGE_W - MARGIN - 2, curY + 1.1, { align: 'right' });
      return curY + 6;
    };

    y = drawQTableHeader(y);

    for (let i = 0; i < attempt.questionTelemetry.length; i += 1) {
      if (y > BOTTOM_LIMIT - 6) {
        doc.addPage();
        y = drawQTableHeader(18);
      }
      const q = attempt.questionTelemetry[i];
      if (i % 2 === 1) {
        doc.setFillColor(250, 252, 255);
        doc.rect(MARGIN, y - 2.6, CONTENT_W, 5.1, 'F');
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(...COLOR_NAVY);
      doc.text(`${q.qNo}`, MARGIN + 2.5, y + 0.8);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...COLOR_SLATE);
      doc.text(truncateText(doc, q.subject, 28), MARGIN + 14, y + 0.8);
      doc.text(truncateText(doc, q.chapter || q.topic || '-', 51), MARGIN + 44, y + 0.8);

      doc.setTextColor(...COLOR_NAVY);
      doc.text(truncateText(doc, q.selectedAnswer || '-', 14), MARGIN + 98, y + 0.8);
      doc.text(truncateText(doc, q.correctAnswer || '-', 14), MARGIN + 114, y + 0.8);

      const stColor =
        q.status === 'correct'
          ? COLOR_EMERALD_DARK
          : q.status === 'wrong'
            ? COLOR_ROSE
            : q.status === 'partial'
              ? COLOR_AMBER
              : COLOR_SLATE;
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...stColor);
      doc.text(
        q.status === 'correct' ? 'Correct' : q.status === 'wrong' ? 'Wrong' : q.status === 'partial' ? 'Partial' : 'Skipped',
        MARGIN + 130,
        y + 0.8
      );
      const roundedMarks = Number(q.marks.toFixed(2));
      doc.text(roundedMarks > 0 ? `+${roundedMarks}` : `${roundedMarks}`, MARGIN + 154, y + 0.8);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...COLOR_SLATE);
      doc.text(formatDurationShort(q.activeTimeSeconds), PAGE_W - MARGIN - 2, y + 0.8, {
        align: 'right',
      });
      y += 5.1;
    }
  }

  applyRunningFooters(doc, `Attempt Report | ${attempt.paperTitle}`);
  return doc;
}

export interface AnalyticsSummaryPdfInput {
  displayName: string;
  timeWindow: AnalysisTimeWindow;
  metrics: CombinedDashboardMetrics;
  crossAnalytics: CrossAttemptAnalytics;
  subjectViews: CombinedSubjectView[];
  timeSinks: TimeSinkTrapSummary;
  attempts: ExamAttempt[];
  offlineAnalyses: OfflineTestAnalysis[];
}

/**
 * Generates a formatted multi-section A4 PDF summary of overall & subject-wise analytics.
 */
export function generateAnalyticsSummaryPdfDocument(input: AnalyticsSummaryPdfInput): jsPDF {
  const {
    displayName,
    timeWindow,
    metrics,
    crossAnalytics,
    subjectViews,
    timeSinks,
    attempts,
    offlineAnalyses,
  } = input;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const dateStr = new Date().toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const windowLabel = formatTimeWindowLabel(timeWindow);

  let y = drawHeroBanner(
    doc,
    `Analytics Summary | ${windowLabel}`,
    `${displayName}'s JEE Performance Report`,
    dateStr
  );

  // KPI strip
  const gap = 3.5;
  const kpiW = (CONTENT_W - gap * 3) / 4;
  const kpiH = 21;
  drawKpiCard(
    doc,
    MARGIN,
    y,
    kpiW,
    kpiH,
    'Total Tests',
    `${metrics.totalAttempts}`,
    `${metrics.cbtAttempts} CBT | ${metrics.offlineAttempts} Offline`,
    COLOR_NAVY
  );
  drawKpiCard(
    doc,
    MARGIN + (kpiW + gap),
    y,
    kpiW,
    kpiH,
    'Avg. Score',
    metrics.avgScore !== null ? `${metrics.avgScore}/${metrics.avgMaxMarks}` : '-',
    `${metrics.avgScorePercent.toFixed(1)}% average`,
    COLOR_PRIMARY,
    COLOR_BLUE_SOFT,
    [191, 219, 254]
  );
  drawKpiCard(
    doc,
    MARGIN + (kpiW + gap) * 2,
    y,
    kpiW,
    kpiH,
    'Avg. Accuracy',
    metrics.totalAttempts > 0 ? `${metrics.avgAccuracy.toFixed(1)}%` : '0.0%',
    `${crossAnalytics.totalQuestionsPracticed} Qs analyzed`,
    COLOR_EMERALD_DARK,
    COLOR_GREEN_SOFT,
    [167, 243, 208]
  );
  drawKpiCard(
    doc,
    MARGIN + (kpiW + gap) * 3,
    y,
    kpiW,
    kpiH,
    'Best Score',
    metrics.bestScore !== null ? `${metrics.bestScore}/${metrics.bestMaxMarks}` : '-',
    `${metrics.bestScorePercent.toFixed(1)}% peak`,
    COLOR_PRIMARY_DARK
  );
  y += kpiH + 7;

  // Subject Score Breakdown with vector accuracy bars & trend deltas
  if (subjectViews.length > 0) {
    y = drawSectionHeading(doc, 'Subject Score & Mastery Breakdown', y);

    doc.setFillColor(...COLOR_SURFACE);
    doc.roundedRect(MARGIN, y - 3, CONTENT_W, 6.8, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...COLOR_SLATE);
    doc.text('SUBJECT', MARGIN + 3, y + 1.4);
    doc.text('SCORE', MARGIN + 48, y + 1.4);
    doc.text('ATTEMPTED', MARGIN + 78, y + 1.4);
    doc.text('TREND', MARGIN + 104, y + 1.4);
    doc.text('ACCURACY', MARGIN + 124, y + 1.4);
    y += 7;

    for (const sv of subjectViews) {
      if (y > BOTTOM_LIMIT - 10) {
        doc.addPage();
        y = 18;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...COLOR_NAVY);
      doc.text(truncateText(doc, sv.subject, 42), MARGIN + 3, y + 3);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...COLOR_PRIMARY_DARK);
      doc.text(`${sv.score}/${sv.maxMarks}`, MARGIN + 48, y + 3);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...COLOR_SLATE);
      doc.text(`${sv.attempted}/${sv.totalQuestions}`, MARGIN + 78, y + 3);

      if (sv.accuracyDelta !== null && Math.abs(sv.accuracyDelta) >= 1) {
        const up = sv.accuracyDelta > 0;
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...(up ? COLOR_EMERALD_DARK : COLOR_ROSE));
        doc.text(`${up ? '+' : '-'}${Math.abs(Math.round(sv.accuracyDelta))}%`, MARGIN + 104, y + 3);
      } else {
        doc.setTextColor(...COLOR_MUTED);
        doc.text('-', MARGIN + 104, y + 3);
      }

      drawProgressBar(doc, MARGIN + 124, y + 0.3, 42, 3, sv.accuracy, bandRgb(sv.accuracy));
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...bandDarkRgb(sv.accuracy));
      doc.text(`${Math.round(sv.accuracy)}%`, PAGE_W - MARGIN - 2, y + 3, { align: 'right' });

      doc.setDrawColor(...COLOR_BORDER);
      doc.setLineWidth(0.2);
      doc.line(MARGIN, y + 6.5, PAGE_W - MARGIN, y + 6.5);
      y += 9;
    }
    y += 3;
  }

  // Negative-Marking Leak & Speed vs. Accuracy Quadrants side-by-side
  if (crossAnalytics.attemptCount > 0) {
    if (y > BOTTOM_LIMIT - 42) {
      doc.addPage();
      y = 18;
    }
    y = drawSectionHeading(
      doc,
      'Negative-Marking Leak & Speed vs. Accuracy (Chem<=1m30s Phy<=2m30s Math<=3m30s)',
      y
    );
    const halfW = (CONTENT_W - gap) / 2;

    // Left: Negative leak card
    const nl = crossAnalytics.negativeLeak;
    doc.setFillColor(...(nl.totalMarksLost > 0 ? COLOR_ROSE_SOFT : COLOR_GREEN_SOFT));
    const nlBorder: [number, number, number] =
      nl.totalMarksLost > 0 ? [254, 205, 211] : [167, 243, 208];
    doc.setDrawColor(...nlBorder);
    doc.roundedRect(MARGIN, y, halfW, 30, 3, 3, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...COLOR_NAVY);
    doc.text('Negative-Marking Leak', MARGIN + 4, y + 6);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(...(nl.totalMarksLost > 0 ? COLOR_ROSE : COLOR_EMERALD_DARK));
    doc.text(nl.totalMarksLost > 0 ? `-${nl.totalMarksLost} marks` : '0 marks lost', MARGIN + 4, y + 14.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...COLOR_SLATE);
    doc.text(
      truncateText(
        doc,
        `From ${nl.wrongNegativeCount} wrong penalized Qs | Potential score: ${nl.potentialScoreWithoutNegatives}`,
        halfW - 8
      ),
      MARGIN + 4,
      y + 20.5
    );
    if (nl.worstSubject) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...COLOR_NAVY);
      doc.text(
        truncateText(
          doc,
          `Biggest leak: ${nl.worstSubject.subject} (-${nl.worstSubject.marksLost} marks)`,
          halfW - 8
        ),
        MARGIN + 4,
        y + 25.8
      );
    }

    // Right: Speed vs Accuracy 2x2 mini-grid
    const q = crossAnalytics.quadrants;
    const rx = MARGIN + halfW + gap;
    const cellW = (halfW - 2.5) / 2;
    const cellH = 13.75;
    const total = Math.max(1, q.totalClassified);
    const quads: Array<[string, number, [number, number, number], [number, number, number]]> = [
      ['Fast & Correct', q.fastCorrect, COLOR_GREEN_SOFT, COLOR_EMERALD_DARK],
      ['Slow & Correct', q.slowCorrect, COLOR_AMBER_SOFT, COLOR_AMBER],
      ['Fast & Wrong', q.fastWrong, [255, 247, 237], [234, 88, 12]],
      ['Slow & Wrong', q.slowWrong, COLOR_ROSE_SOFT, COLOR_ROSE],
    ];
    for (let idx = 0; idx < 4; idx += 1) {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const [label, count, bg, fg] = quads[idx];
      const cx = rx + col * (cellW + 2.5);
      const cy = y + row * (cellH + 2.5);
      doc.setFillColor(...bg);
      doc.setDrawColor(...COLOR_BORDER);
      doc.setLineWidth(0.2);
      doc.roundedRect(cx, cy, cellW, cellH, 2.2, 2.2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(...fg);
      doc.text(label, cx + 2.8, cy + 4.8);

      doc.setFontSize(11);
      doc.text(`${count}`, cx + 2.8, cy + 10.6);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.text(`${Math.round((count / total) * 100)}%`, cx + cellW - 2.8, cy + 10.6, {
        align: 'right',
      });
    }
    y += 37;
  }

  // Top Weak Chapters to Focus On
  const weakChapters = crossAnalytics.chapterRows
    .filter((c) => c.correct + c.wrong + c.partial > 0)
    .slice(0, 12);
  if (weakChapters.length > 0) {
    if (y > BOTTOM_LIMIT - 30) {
      doc.addPage();
      y = 18;
    }
    y = drawSectionHeading(doc, 'Priority Chapters (Weakest Accuracy First)', y);

    for (const c of weakChapters) {
      if (y > BOTTOM_LIMIT - 8) {
        doc.addPage();
        y = 18;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...COLOR_NAVY);
      doc.text(truncateText(doc, c.chapter, 68), MARGIN + 3, y + 2.2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(...COLOR_SLATE);
      doc.text(truncateText(doc, c.subject, 28), MARGIN + 74, y + 2.2);
      const splitLabel =
        c.partial > 0
          ? `${c.correct}C/${c.wrong}W/${c.partial}P/${c.unattempted}U`
          : `${c.correct}C/${c.wrong}W/${c.unattempted}U`;
      doc.text(splitLabel, MARGIN + 104, y + 2.2);

      drawProgressBar(doc, MARGIN + 130, y - 0.1, 34, 2.5, c.accuracy, bandRgb(c.accuracy));
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(...bandDarkRgb(c.accuracy));
      doc.text(`${Math.round(c.accuracy)}%`, PAGE_W - MARGIN - 2, y + 2.2, { align: 'right' });

      doc.setDrawColor(...COLOR_BORDER);
      doc.setLineWidth(0.15);
      doc.line(MARGIN, y + 4.4, PAGE_W - MARGIN, y + 4.4);
      y += 6.2;
    }
    y += 4;
  }

  // Time-Sink Traps Summary
  if (timeSinks.trapCount > 0) {
    if (y > BOTTOM_LIMIT - 28) {
      doc.addPage();
      y = 18;
    }
    y = drawSectionHeading(
      doc,
      `Time-Sink Traps (${timeSinks.trapCount} Qs | ${timeSinks.totalMinutesLost}m lost | +${timeSinks.estimatedRecoverableMarks} rec. | Chem>1m30s Phy>2m30s Math>3m30s)`,
      y
    );
    for (const trap of timeSinks.items.slice(0, 8)) {
      if (y > BOTTOM_LIMIT - 7) {
        doc.addPage();
        y = 18;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(...COLOR_NAVY);
      doc.text(
        truncateText(doc, `Q.${trap.qNo} ${trap.subject}${trap.chapter ? ` - ${trap.chapter}` : ''}`, 88),
        MARGIN + 3,
        y + 2
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      doc.setTextColor(...COLOR_SLATE);
      doc.text(
        truncateText(doc, `${trap.paperTitle} (${trap.status === 'wrong' ? 'Wrong' : 'Skipped'})`, 62),
        MARGIN + 94,
        y + 2
      );
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...COLOR_ROSE);
      doc.text(formatDurationShort(trap.activeTimeSeconds), PAGE_W - MARGIN - 2, y + 2, {
        align: 'right',
      });
      y += 5.4;
    }
    y += 3;
  }

  // Combined Exam History Table
  const historyRows = [
    ...attempts.map((a) => ({
      dateMs: a.submittedAt,
      source: 'CBT',
      title: a.paperTitle,
      score: `${a.totalScore}/${a.maxMarks}`,
      accuracy: `${a.accuracy.toFixed(1)}%`,
      time: formatDurationShort(a.totalTimeSeconds),
    })),
    ...offlineAnalyses.map((o) => ({
      dateMs: o.testDate,
      source: 'Offline',
      title: o.title,
      score: `${o.totalScore}/${o.maxMarks}`,
      accuracy: `${o.accuracy.toFixed(1)}%`,
      time: '-',
    })),
  ]
    .sort((a, b) => b.dateMs - a.dateMs)
    .slice(0, 25);

  if (historyRows.length > 0) {
    if (y > BOTTOM_LIMIT - 28) {
      doc.addPage();
      y = 18;
    }
    y = drawSectionHeading(doc, `Test History Included (${historyRows.length})`, y);

    for (let i = 0; i < historyRows.length; i += 1) {
      if (y > BOTTOM_LIMIT - 6) {
        doc.addPage();
        y = 18;
      }
      const r = historyRows[i];
      if (i % 2 === 1) {
        doc.setFillColor(250, 252, 255);
        doc.rect(MARGIN, y - 2.6, CONTENT_W, 5.2, 'F');
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(...(r.source === 'CBT' ? COLOR_PRIMARY : COLOR_EMERALD_DARK));
      doc.text(r.source, MARGIN + 2.5, y + 0.9);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...COLOR_NAVY);
      doc.text(truncateText(doc, r.title, 82), MARGIN + 18, y + 0.9);

      doc.setTextColor(...COLOR_SLATE);
      doc.text(
        new Date(r.dateMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' }),
        MARGIN + 104,
        y + 0.9
      );

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...COLOR_PRIMARY_DARK);
      doc.text(r.score, MARGIN + 130, y + 0.9);

      doc.setTextColor(...COLOR_EMERALD_DARK);
      doc.text(r.accuracy, MARGIN + 152, y + 0.9);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...COLOR_SLATE);
      doc.text(r.time, PAGE_W - MARGIN - 2, y + 0.9, { align: 'right' });
      y += 5.2;
    }
  }

  applyRunningFooters(doc, `Analytics Summary | ${windowLabel}`);
  return doc;
}

/**
 * Triggers a native share sheet on mobile (if PDF file sharing is supported)
 * or falls back seamlessly to a direct offline file download (never uses window.open).
 */
export async function shareOrDownloadPdfDocument(
  doc: jsPDF,
  filename: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = doc.output('blob');

  if (typeof navigator !== 'undefined' && typeof File !== 'undefined' && navigator.share) {
    try {
      const file = new File([blob], filename, { type: 'application/pdf' });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: filename.replace(/\.pdf$/i, ''),
        });
        return 'shared';
      }
    } catch (err) {
      // User canceled share sheet -> don't force an extra download
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to standard download on unsupported environments
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return 'downloaded';
}

export async function exportAttemptPdfReport(
  attempt: ExamAttempt
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const doc = generateAttemptPdfDocument(attempt);
  const filename = slugifyPdfFilename(attempt.paperTitle, 'attempt-report');
  return shareOrDownloadPdfDocument(doc, filename);
}

export async function exportAnalyticsSummaryPdfReport(
  input: AnalyticsSummaryPdfInput
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const doc = generateAnalyticsSummaryPdfDocument(input);
  const suffix = `analytics-${input.timeWindow.replace(/_/g, '-')}`;
  const filename = slugifyPdfFilename(`${input.displayName}-jee`, suffix);
  return shareOrDownloadPdfDocument(doc, filename);
}

export interface MistakesPdfInput {
  items: MistakeNotebookItem[];
  title: string;
  filterSummary: string;
  studentName?: string;
}

function stripHtmlForPdf(html: string): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&minus;/gi, '-')
    .replace(/&deg;/gi, ' deg')
    .replace(/&alpha;/gi, 'alpha')
    .replace(/&beta;/gi, 'beta')
    .replace(/&gamma;/gi, 'gamma')
    .replace(/&delta;/g, 'delta')
    .replace(/&Delta;/g, 'Delta')
    .replace(/&epsilon;/gi, 'eps')
    .replace(/&theta;/gi, 'theta')
    .replace(/&lambda;/gi, 'lambda')
    .replace(/&mu;/gi, 'mu')
    .replace(/&pi;/gi, 'pi')
    .replace(/&rho;/gi, 'rho')
    .replace(/&phi;/gi, 'phi')
    .replace(/&sigma;/gi, 'sigma')
    .replace(/&omega;/g, 'omega')
    .replace(/&Omega;/g, 'ohm')
    .replace(/&le;/gi, '<=')
    .replace(/&ge;/gi, '>=')
    .replace(/&ne;/gi, '!=')
    .replace(/&approx;/gi, '~=')
    .replace(/&times;/gi, 'x')
    .replace(/&divide;/gi, '/')
    .replace(/&plusmn;/gi, '±')
    .replace(/&infin;/gi, 'inf')
    .replace(/&sum;/gi, 'sum')
    .replace(/&radic;/gi, 'sqrt')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function formatMistakeStatusBadge(item: MistakeNotebookItem): {
  label: string;
  bg: [number, number, number];
  fg: [number, number, number];
} {
  if (item.latestStatus === 'wrong') {
    return { label: item.bookmarked ? 'WRONG | MARKED' : 'WRONG', bg: COLOR_ROSE_SOFT, fg: COLOR_ROSE };
  }
  if (item.latestStatus === 'unattempted') {
    return { label: item.bookmarked ? 'LEFT | MARKED' : 'LEFT', bg: COLOR_AMBER_SOFT, fg: COLOR_AMBER };
  }
  if (item.latestStatus === 'partial') {
    return { label: item.bookmarked ? 'PARTIAL | MARKED' : 'PARTIAL', bg: COLOR_BLUE_SOFT, fg: COLOR_PRIMARY_DARK };
  }
  return { label: 'MARKED', bg: COLOR_BLUE_SOFT, fg: COLOR_PRIMARY_DARK };
}

export function generateMistakesPdfDocument(input: MistakesPdfInput): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const dateLabel = new Date().toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const wrongCount = input.items.filter((i) => i.latestStatus === 'wrong').length;
  const leftCount = input.items.filter((i) => i.latestStatus === 'unattempted').length;
  const markedCount = input.items.filter((i) => i.bookmarked).length;

  let y = drawHeroBanner(
    doc,
    'Revision Sheet',
    input.title || 'Mistake Notebook',
    `${input.items.length} Questions\n${dateLabel}`
  );

  // Filter & Summary strip
  doc.setFillColor(...COLOR_SURFACE);
  doc.setDrawColor(...COLOR_BORDER);
  doc.setLineWidth(0.3);
  doc.roundedRect(MARGIN, y, CONTENT_W, 13, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...COLOR_NAVY);
  doc.text(truncateText(doc, `Filter: ${input.filterSummary}`, CONTENT_W - 72), MARGIN + 4, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...COLOR_SLATE);
  doc.text(
    pdfSafeText(
      `Wrong: ${wrongCount}  |  Left: ${leftCount}  |  Marked: ${markedCount}${
        input.studentName ? `  |  Student: ${input.studentName}` : ''
      }`
    ),
    MARGIN + 4,
    y + 10
  );
  y += 18;

  if (input.items.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...COLOR_SLATE);
    doc.text('No questions match the selected filters.', MARGIN, y + 10);
    applyRunningFooters(doc, input.title || 'Mistake Notebook');
    return doc;
  }

  y = drawSectionHeading(doc, 'Filtered Questions & Remarks', y);

  input.items.forEach((item, idx) => {
    const badge = formatMistakeStatusBadge(item);
    const rawSnippet = pdfSafeText(stripHtmlForPdf(item.question.questionHtml));
    const snippet = rawSnippet.length > 260 ? `${rawSnippet.slice(0, 257)}...` : rawSnippet;
    const rawRemark = pdfSafeText((item.remark || item.note || '').trim());
    const remarkText = rawRemark.length > 900 ? `${rawRemark.slice(0, 897)}...` : rawRemark;
    const answerText = pdfSafeText(item.correctAnswer || 'N/A');
    const chapterLine = pdfSafeText(
      `${item.subject} > ${item.chapter || 'General'}${item.topic ? ` (${item.topic})` : ''}  |  ${item.paperTitle}`
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    const snippetLines = snippet ? doc.splitTextToSize(snippet, CONTENT_W - 10) : [];
    const maxSnippetLines = snippetLines.slice(0, 3);
    if (snippetLines.length > 3 && maxSnippetLines.length > 0) {
      const last = String(maxSnippetLines[2]).trimEnd();
      maxSnippetLines[2] = last.length > 3 ? `${last.slice(0, -3).trimEnd()}...` : `${last}...`;
    }

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    const rawRemarkLines = remarkText
      ? doc.splitTextToSize(`Remark: ${remarkText}`, CONTENT_W - 12)
      : [];
    const remarkLines = rawRemarkLines.slice(0, 14);
    if (rawRemarkLines.length > 14 && remarkLines.length > 0) {
      const last = String(remarkLines[13]).trimEnd();
      remarkLines[13] = last.length > 3 ? `${last.slice(0, -3).trimEnd()}...` : `${last}...`;
    }

    const reasonLineH = item.reasonTag ? 4.5 : 0;
    const snippetH = maxSnippetLines.length > 0 ? maxSnippetLines.length * 3.8 + 1.5 : 0;
    const remarkH = remarkLines.length > 0 ? remarkLines.length * 3.7 + 3.5 : 0;
    const cardH = Math.max(20, 14 + snippetH + reasonLineH + remarkH);

    if (y + cardH > BOTTOM_LIMIT) {
      doc.addPage();
      y = 14;
    }

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...COLOR_BORDER);
    doc.setLineWidth(0.3);
    doc.roundedRect(MARGIN, y, CONTENT_W, cardH, 2.5, 2.5, 'FD');

    // Left accent stripe
    doc.setFillColor(...badge.fg);
    doc.rect(MARGIN, y + 1.5, 1.4, cardH - 3, 'F');

    // Index + Chapter/Subject header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    doc.setTextColor(...COLOR_NAVY);
    const headerTitle = `Q${idx + 1} (Paper Q.${item.qNo})  -  ${chapterLine}`;
    doc.text(truncateText(doc, headerTitle, CONTENT_W - 44), MARGIN + 4.5, y + 5.5);

    // Status pill
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    const badgeW = Math.max(16, doc.getTextWidth(badge.label) + 5);
    doc.setFillColor(...badge.bg);
    doc.roundedRect(MARGIN + CONTENT_W - badgeW - 3.5, y + 2.3, badgeW, 4.8, 1.5, 1.5, 'F');
    doc.setTextColor(...badge.fg);
    doc.text(badge.label, MARGIN + CONTENT_W - 3.5 - badgeW / 2, y + 5.6, { align: 'center' });

    let cy = y + 10;

    // Optional snippet
    if (maxSnippetLines.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...COLOR_SLATE);
      doc.text(maxSnippetLines, MARGIN + 4.5, cy);
      cy += maxSnippetLines.length * 3.8 + 1.2;
    }

    // Answer key + Reason tag row
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...COLOR_EMERALD_DARK);
    doc.text(truncateText(doc, `Answer Key: ${answerText}`, 68), MARGIN + 4.5, cy + 0.5);

    if (item.reasonTag) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...COLOR_PRIMARY_DARK);
      doc.text(pdfSafeText(`Reason: ${item.reasonTag}`), MARGIN + 76, cy + 0.5);
    }
    cy += 4.2 + (item.reasonTag ? 0.3 : 0);

    // Personal remark / note
    if (remarkLines.length > 0) {
      const boxH = remarkLines.length * 3.7 + 2.6;
      doc.setFillColor(...COLOR_BLUE_SOFT);
      doc.roundedRect(MARGIN + 4.5, cy - 1.5, CONTENT_W - 9, boxH, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.8);
      doc.setTextColor(...COLOR_NAVY);
      doc.text(remarkLines, MARGIN + 6.5, cy + 1.8);
    }

    y += cardH + 3.2;
  });

  applyRunningFooters(doc, input.title || 'Mistake Notebook');
  return doc;
}

export async function exportMistakesPdfReport(
  input: MistakesPdfInput
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const doc = generateMistakesPdfDocument(input);
  const filename = slugifyPdfFilename(input.title || 'mistakes', 'revision-sheet');
  return shareOrDownloadPdfDocument(doc, filename);
}

