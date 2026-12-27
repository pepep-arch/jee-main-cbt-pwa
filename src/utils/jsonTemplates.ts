import type { RawTestPaper } from '../types/exam';
import { SAMPLE_OFFLINE_ANALYSIS_TEMPLATE } from './offlineAnalysis';

/**
 * Clean, ready-to-edit Test Paper `.json` format demonstrating:
 *  - MCQ, MSQ, and Numerical question types
 *  - Optional `sections`, `markingScheme`, and `allowCalculator`
 *  - Optional `percentileData` (marks-vs-percentile table + optional rank)
 *    Remove `percentileData` to hide percentile display for that paper.
 */
export const TEST_IMPORT_FORMAT_TEMPLATE: RawTestPaper = {
  testId: 'jee-main-2025-24-jan-s1-template',
  title: 'JEE Main 2025 — 24 Jan Shift 1 (Format Template)',
  subtitle: 'Universal CBT Test Paper Schema Example',
  examType: 'PYQ 2025',
  tags: ['JEE Main', '2025', 'Template'],
  durationMinutes: 180,
  allowCalculator: false,
  subjects: ['Physics', 'Chemistry', 'Mathematics'],
  sections: [
    { name: 'Sec A', subject: 'Physics', markingScheme: { correct: 4, wrong: -1 } },
    { name: 'Sec B', subject: 'Physics', maxAttempt: 5, markingScheme: { correct: 4, wrong: -1 } },
  ],
  markingScheme: {
    mcq: { correct: 4, wrong: -1 },
    msq: { correct: 4, wrong: -2, partial: true },
    numerical: { correct: 4, wrong: -1 },
    text: { correct: 4, wrong: 0 },
  },
  percentileData: {
    label: 'JEE Main 2025 · 24 Jan Shift 1',
    totalCandidates: 1300000,
    table: [
      { marks: 280, percentile: 99.98, rank: 260 },
      { marks: 240, percentile: 99.8, rank: 2600 },
      { marks: 200, percentile: 99.2, rank: 10400 },
      { marks: 160, percentile: 97.9, rank: 27300 },
      { marks: 120, percentile: 94.8, rank: 67600 },
      { marks: 80, percentile: 87.0, rank: 169000 },
      { marks: 40, percentile: 65.0, rank: 455000 },
      { marks: 0, percentile: 15.0, rank: 1105000 },
    ],
  },
  questions: [
    {
      id: 'PHY-1',
      qNo: 1,
      subject: 'Physics',
      section: 'Sec A',
      type: 'MCQ',
      chapter: 'Kinematics',
      topic: 'Projectile Motion',
      questionHtml: 'A projectile is launched with speed $20\\text{ m/s}$ at $30^\\circ$. Find the time of flight ($g = 10\\text{ m/s}^2$).',
      options: [
        { key: 'A', html: '$1\\text{ s}$' },
        { key: 'B', html: '$2\\text{ s}$' },
        { key: 'C', html: '$3\\text{ s}$' },
        { key: 'D', html: '$4\\text{ s}$' },
      ],
      correctAnswer: 'B',
      solutionHtml: '$T = \\frac{2u\\sin\\theta}{g} = \\frac{2 \\times 20 \\times 0.5}{10} = 2\\text{ s}$.',
    },
    {
      id: 'PHY-2',
      qNo: 2,
      subject: 'Chemistry',
      section: 'Sec A',
      type: 'MSQ',
      chapter: 'Chemical Bonding',
      topic: 'Hybridization',
      questionHtml: 'Select all molecules with linear geometry (example MSQ).',
      options: [
        { key: 'A', html: '$\\text{CO}_2$' },
        { key: 'B', html: '$\\text{H}_2\\text{O}$' },
        { key: 'C', html: '$\\text{BeCl}_2$' },
        { key: 'D', html: '$\\text{SO}_2$' },
      ],
      correctAnswer: ['A', 'C'],
      solutionHtml: 'Both $\\text{CO}_2$ and $\\text{BeCl}_2$ are $sp$-hybridized and linear.',
    },
    {
      id: 'MAT-1',
      qNo: 3,
      subject: 'Mathematics',
      section: 'Sec B',
      type: 'NUMERICAL',
      chapter: 'Matrices and Determinants',
      topic: 'Determinants',
      questionHtml: 'Find the determinant of $\\begin{pmatrix} 3 & 1 \\\\ 2 & 4 \\end{pmatrix}$.',
      correctAnswer: 10,
      solutionHtml: '$3(4) - 1(2) = 10$.',
    },
  ],
};

/**
 * Offline Coaching / OMR Test Analysis `.json` format (mirrors parser defaults).
 */
export const OFFLINE_ANALYSIS_FORMAT_TEMPLATE = SAMPLE_OFFLINE_ANALYSIS_TEMPLATE;

/**
 * Post-Attempt External Analysis `.json` format (for importing inside Attempt Review).
 */
export const ATTEMPT_ANALYSIS_FORMAT_TEMPLATE = {
  title: 'Post-Attempt Mentor Analysis (Format Template)',
  testId: 'jee-main-2025-24-jan-s1-template',
  className: 'JEE 2026 Dropper',
  batch: 'Alpha-1',
  rank: 'AIR ~14,500 (Est.)',
  summary:
    'Strong accuracy in Physics and Chemistry. Main opportunity is reducing time on lengthy Mathematics integration problems.',
  teacherNote: 'Focus on timed PYQs for Definite Integration and revisit Electrostatics sign conventions.',
  predictedPercentile: '98.4 – 98.9 %ile (Est. AIR 14,500 – 20,800)',
  strengths: [
    'High accuracy (88%+) in Modern Physics & Thermodynamics',
    'Disciplined skipping of low-confidence Numerical questions',
  ],
  weaknesses: [
    'Silly sign errors in Electrostatics MCQs',
    'Time sink on definite integration (>4 min per question)',
  ],
  actionPlan: [
    {
      priority: 'High',
      subject: 'Mathematics',
      chapter: 'Definite Integration',
      recommendation: 'Solve 20 timed PYQs under 2.5 minutes each before next mock.',
    },
    {
      priority: 'Medium',
      subject: 'Physics',
      chapter: 'Electrostatics',
      recommendation: 'Re-attempt flagged questions from Mistake Notebook.',
    },
  ],
  chapterBreakdown: [
    {
      subject: 'Physics',
      chapter: 'Kinematics',
      accuracy: 90,
      avgTimeSeconds: 78,
      note: 'Fast and accurate — maintain pace.',
    },
    {
      subject: 'Mathematics',
      chapter: 'Definite Integration',
      accuracy: 40,
      avgTimeSeconds: 245,
      note: 'Review King rule & symmetry shortcuts.',
    },
  ],
  questions: [
    {
      questionId: 'PHY-1',
      status: 'wrong',
      reasonTag: 'Silly Mistake',
      remark: 'Forgot to halve the angle in $\\sin(30^\\circ)$ during speed check.\n\n**Formula:** $T = \\frac{2u\\sin\\theta}{g}$',
      bookmarked: true,
      toRevise: true,
    },
  ],
};

/**
 * Compact percentile map example showcasing the alternative `{ "marks": percentile }` schema.
 */
export const PERCENTILE_MAP_FORMAT_EXAMPLE = {
  note: 'Copy either percentileData (array with optional rank) OR marksVsPercentile (simple map) into any Test Paper JSON.',
  marksVsPercentile: {
    '280': 99.98,
    '240': 99.8,
    '200': 99.2,
    '160': 97.9,
    '120': 94.8,
    '80': 87.0,
    '40': 65.0,
    '0': 15.0,
  },
};
