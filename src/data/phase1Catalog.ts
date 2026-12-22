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

const PYQ_INDEX_CACHE_KEY = 'jee_cbt_pyq_index_cache_v1';

export function getCachedPyqIndex(): PyqCatalogEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PYQ_INDEX_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? normalizePyqIndexArray(parsed) : [];
  } catch {
    return [];
  }
}

function saveCachedPyqIndex(entries: PyqCatalogEntry[]): void {
  if (typeof window === 'undefined' || entries.length === 0) return;
  try {
    window.localStorage.setItem(PYQ_INDEX_CACHE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizePyqIndexArray(data: unknown[]): PyqCatalogEntry[] {
  const entries: PyqCatalogEntry[] = [];
  for (const raw of data) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const filePath = typeof item.filePath === 'string' ? item.filePath.trim() : '';
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!id || !filePath || !title) continue;
    entries.push({
      id,
      year: typeof item.year === 'number' ? item.year : 2026,
      session: typeof item.session === 'string' ? item.session : undefined,
      shiftLabel: typeof item.shiftLabel === 'string' ? item.shiftLabel : '',
      title,
      badge: typeof item.badge === 'string' && item.badge.trim() ? item.badge.trim() : 'OFFICIAL',
      questionCount: typeof item.questionCount === 'number' ? item.questionCount : 75,
      durationMinutes: typeof item.durationMinutes === 'number' ? item.durationMinutes : 180,
      markingLabel: typeof item.markingLabel === 'string' ? item.markingLabel : '+4 / -1',
      filePath,
    });
  }
  return entries;
}

/**
 * Loads the lightweight PYQ manifest from /pyqs/index.json and caches it locally for offline access.
 */
export async function fetchStaticPyqIndex(): Promise<PyqCatalogEntry[]> {
  try {
    const res = await fetch('/pyqs/index.json', { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`Failed to load PYQ catalog index (${res.status}).`);
    }
    const data = await res.json();
    if (!Array.isArray(data)) return getCachedPyqIndex();
    const entries = normalizePyqIndexArray(data);
    if (entries.length > 0) {
      saveCachedPyqIndex(entries);
    }
    return entries;
  } catch (err) {
    const cached = getCachedPyqIndex();
    if (cached.length > 0) return cached;
    throw err;
  }
}

