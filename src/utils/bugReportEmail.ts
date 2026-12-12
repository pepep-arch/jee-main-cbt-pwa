import type { BugReport } from '../types/exam';

export const SUPPORT_EMAIL = 'jeeanalysis25@gmail.com';

export const ACCESS_REQUEST_MAILTO = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
  'Request Access - JEE Main CBT App'
)}&body=${encodeURIComponent(
  'Hi,\n\nI would like to request a username to try the JEE Main CBT Mock Test App.\n\nName: \nTarget JEE Year: '
)}`;

const MAX_MAILTO_URL_LENGTH = 1900;

function truncateForMailto(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const suffix = '\n\n[Truncated — attach the downloaded .json file for full details.]';
  const keep = Math.max(0, maxChars - suffix.length);
  return `${text.slice(0, keep).trimEnd()}${suffix}`;
}

export function buildBugReportEmailBody(report: BugReport): string {
  const lines: string[] = [
    `Bug Report ID: ${report.reportId}`,
    `Category: ${report.category}`,
    `Time: ${report.context.timestamp}`,
    '',
    'What went wrong:',
    report.description,
  ];

  if (report.stepsToReproduce) {
    lines.push('', 'Steps to reproduce:', report.stepsToReproduce);
  }

  lines.push('', 'App Context:');
  lines.push(`- View: ${report.context.view}`);
  if (report.context.testId || report.context.paperTitle) {
    lines.push(
      `- Paper: ${[report.context.testId, report.context.paperTitle].filter(Boolean).join(' · ')}`
    );
  }
  if (typeof report.context.qNo === 'number' || report.context.questionId) {
    const qLabel = [
      typeof report.context.qNo === 'number' ? `Q.${report.context.qNo}` : '',
      report.context.questionId ? `(${report.context.questionId})` : '',
    ]
      .filter(Boolean)
      .join(' ');
    lines.push(`- Question: ${qLabel}`);
  }
  lines.push(`- Viewport: ${report.context.viewport}`);

  return lines.join('\n');
}

function buildSafeMailto(subject: string, body: string): string {
  const prefix = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=`;
  const initial = `${prefix}${encodeURIComponent(body)}`;
  if (initial.length <= MAX_MAILTO_URL_LENGTH) {
    return initial;
  }

  // Binary-search max raw body length that fits safely within mailto URL limits
  let low = 0;
  let high = body.length;
  let best = `${prefix}${encodeURIComponent(truncateForMailto(body, 200))}`;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = `${prefix}${encodeURIComponent(truncateForMailto(body, mid))}`;
    if (candidate.length <= MAX_MAILTO_URL_LENGTH) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return best;
}

export function buildBugReportMailto(report: BugReport): string {
  const subject = `[JEE Main CBT Bug] ${report.category} (${report.reportId})`;
  const body = buildBugReportEmailBody(report);
  return buildSafeMailto(subject, body);
}

export function buildAllBugReportsMailto(reports: BugReport[]): string {
  const count = reports.length;
  const subject = `[JEE Main CBT Bugs] ${count} Saved Bug Report${count === 1 ? '' : 's'}`;
  const blocks = reports.map((report, index) => {
    const header = `--- Report ${index + 1} of ${count} ---`;
    return `${header}\n${buildBugReportEmailBody(report)}`;
  });
  const body = blocks.join('\n\n');
  return buildSafeMailto(subject, body);
}
