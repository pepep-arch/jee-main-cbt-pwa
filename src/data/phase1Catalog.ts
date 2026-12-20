import type { DeveloperNotification, PyqCatalogEntry } from '../types/exam';
import { SAMPLE_TEST_01_RAW } from './sampleTest';
import { validateAndNormalizePaper } from '../utils/scoring';

export const DEFAULT_DEVELOPER_NOTIFICATIONS: DeveloperNotification[] = [
  {
    id: 'notif-2026-jan-shifts',
    badge: 'NEW PYQ',
    title: 'JEE Main 2026 Jan Shift Papers Live',
    body: 'Official shift question papers are now available under Tests → PYQs. Start practicing with full NTA-style timing and analytics.',
    createdAt: '2026-12-20T06:30:00.000Z',
    relativeTime: '2 hours ago',
  },
  {
    id: 'notif-offline-coaching-tests',
    badge: 'FEATURE',
    title: 'Import Offline Coaching Tests',
    body: 'Upload your offline test analysis .json file to track overall and topic-wise progress alongside your CBT mock attempts.',
    createdAt: '2026-12-19T12:00:00.000Z',
    relativeTime: 'Yesterday',
  },
  {
    id: 'notif-exam-comfort',
    badge: 'UPDATE',
    title: 'Exam Font Scaling & Shortcuts',
    body: 'Customize question font size (Small / Default / Large) and toggle keyboard shortcuts directly from Profile → Exam Display.',
    createdAt: '2026-12-17T09:00:00.000Z',
    relativeTime: '3 days ago',
  },
];

export const PYQ_YEARS = [2026, 2025, 2024, 2023, 2022] as const;

function buildPyqPaper(testId: string, title: string, year: number) {
  const base = validateAndNormalizePaper({
    ...SAMPLE_TEST_01_RAW,
    testId,
    title,
    examType: `PYQ ${year}`,
    tags: ['OFFICIAL', 'PYQ', String(year)],
    subtitle: `Official JEE Main ${year} shift format practice paper (built-in Phase 1 local catalog)`,
  });
  return {
    ...base,
    importedAt: Date.UTC(year, 0, 27),
  };
}

let cachedCatalog: PyqCatalogEntry[] | null = null;

export function getLocalPyqCatalog(): PyqCatalogEntry[] {
  if (cachedCatalog) return cachedCatalog;
  cachedCatalog = [
    {
      id: 'pyq-2026-jan-s1',
      year: 2026,
      shiftLabel: 'Jan Shift 1',
      title: 'JEE Main 2026 — Jan Shift 1',
      badge: 'OFFICIAL',
      questionCount: 75,
      durationMinutes: 180,
      markingLabel: '+4/-1',
      paper: buildPyqPaper('PYQ-2026-JAN-S1', 'JEE Main 2026 — Jan Shift 1', 2026),
    },
    {
      id: 'pyq-2026-jan-s2',
      year: 2026,
      shiftLabel: 'Jan Shift 2',
      title: 'JEE Main 2026 — Jan Shift 2',
      badge: 'OFFICIAL',
      questionCount: 75,
      durationMinutes: 180,
      markingLabel: '+4/-1',
      paper: buildPyqPaper('PYQ-2026-JAN-S2', 'JEE Main 2026 — Jan Shift 2', 2026),
    },
    {
      id: 'pyq-2025-jan-s1',
      year: 2025,
      shiftLabel: 'Jan Shift 1',
      title: 'JEE Main 2025 — Jan Shift 1',
      badge: 'OFFICIAL',
      questionCount: 75,
      durationMinutes: 180,
      markingLabel: '+4/-1',
      paper: buildPyqPaper('PYQ-2025-JAN-S1', 'JEE Main 2025 — Jan Shift 1', 2025),
    },
    {
      id: 'pyq-2024-apr-s1',
      year: 2024,
      shiftLabel: 'Apr Shift 1',
      title: 'JEE Main 2024 — Apr Shift 1',
      badge: 'OFFICIAL',
      questionCount: 75,
      durationMinutes: 180,
      markingLabel: '+4/-1',
      paper: buildPyqPaper('PYQ-2024-APR-S1', 'JEE Main 2024 — Apr Shift 1', 2024),
    },
    {
      id: 'pyq-2023-jan-s1',
      year: 2023,
      shiftLabel: 'Jan Shift 1',
      title: 'JEE Main 2023 — Jan Shift 1',
      badge: 'OFFICIAL',
      questionCount: 75,
      durationMinutes: 180,
      markingLabel: '+4/-1',
      paper: buildPyqPaper('PYQ-2023-JAN-S1', 'JEE Main 2023 — Jan Shift 1', 2023),
    },
    {
      id: 'pyq-2022-jun-s1',
      year: 2022,
      shiftLabel: 'Jun Shift 1',
      title: 'JEE Main 2022 — Jun Shift 1',
      badge: 'OFFICIAL',
      questionCount: 75,
      durationMinutes: 180,
      markingLabel: '+4/-1',
      paper: buildPyqPaper('PYQ-2022-JUN-S1', 'JEE Main 2022 — Jun Shift 1', 2022),
    },
  ];
  return cachedCatalog;
}
