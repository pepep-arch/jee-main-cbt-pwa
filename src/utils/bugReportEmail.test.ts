import test from 'node:test';
import assert from 'node:assert/strict';
import type { BugReport } from '../types/exam';
import {
  ACCESS_REQUEST_MAILTO,
  SUPPORT_EMAIL,
  buildAllBugReportsMailto,
  buildBugReportEmailBody,
  buildBugReportMailto,
} from './bugReportEmail';

const sampleReport: BugReport = {
  reportId: 'BUG-1734000000000-ABCD',
  category: 'Math / Diagram Rendering',
  description: 'Equation overlaps on narrow screen.',
  stepsToReproduce: '1. Open Q.14\n2. Resize to 360px',
  context: {
    view: 'exam',
    testId: 'JEE-2027-SAMPLE-01',
    paperTitle: 'Sample Mock 1',
    qNo: 14,
    questionId: 'PHY-14',
    viewport: '360x780',
    timestamp: '2026-12-12T10:00:00.000Z',
  },
  createdAt: 1734000000000,
};

test('SUPPORT_EMAIL and ACCESS_REQUEST_MAILTO target jeeanalysis25@gmail.com', () => {
  assert.equal(SUPPORT_EMAIL, 'jeeanalysis25@gmail.com');
  assert.ok(ACCESS_REQUEST_MAILTO.startsWith('mailto:jeeanalysis25@gmail.com?'));
  assert.ok(!ACCESS_REQUEST_MAILTO.includes('suv.22012010'));
});

test('buildBugReportMailto formats subject, description, steps, and context for jeeanalysis25@gmail.com', () => {
  const url = buildBugReportMailto(sampleReport);
  assert.ok(url.startsWith('mailto:jeeanalysis25@gmail.com?'));
  const decoded = decodeURIComponent(url);
  assert.ok(decoded.includes('Math / Diagram Rendering'));
  assert.ok(decoded.includes('BUG-1734000000000-ABCD'));
  assert.ok(decoded.includes('Equation overlaps on narrow screen.'));
  assert.ok(decoded.includes('1. Open Q.14'));
  assert.ok(decoded.includes('Q.14 (PHY-14)'));
  assert.ok(decoded.includes('JEE-2027-SAMPLE-01'));
  assert.ok(url.length <= 1900);
});

test('buildBugReportMailto caps extremely long descriptions safely within mailto URL limits', () => {
  const hugeReport: BugReport = {
    ...sampleReport,
    description: 'Long issue detail '.repeat(400),
  };
  const body = buildBugReportEmailBody(hugeReport);
  assert.ok(body.length > 5000);
  const url = buildBugReportMailto(hugeReport);
  assert.ok(url.startsWith('mailto:jeeanalysis25@gmail.com?'));
  assert.ok(url.length <= 1900);
  assert.ok(decodeURIComponent(url).includes('Truncated'));
});

test('buildAllBugReportsMailto combines multiple reports targeting jeeanalysis25@gmail.com within URL limits', () => {
  const reports: BugReport[] = [
    sampleReport,
    {
      ...sampleReport,
      reportId: 'BUG-1734000000001-EFGH',
      category: 'UI / Layout',
      description: 'Second report',
      stepsToReproduce: undefined,
    },
  ];
  const url = buildAllBugReportsMailto(reports);
  assert.ok(url.startsWith('mailto:jeeanalysis25@gmail.com?'));
  const decoded = decodeURIComponent(url);
  assert.ok(decoded.includes('2 Saved Bug Reports'));
  assert.ok(decoded.includes('BUG-1734000000000-ABCD'));
  assert.ok(decoded.includes('BUG-1734000000001-EFGH'));
  assert.ok(url.length <= 1900);
});
