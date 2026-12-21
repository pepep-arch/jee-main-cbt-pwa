import type { DeveloperNotification, PyqCatalogEntry } from '../types/exam';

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

export function getLocalPyqCatalog(): PyqCatalogEntry[] {
  return [];
}
