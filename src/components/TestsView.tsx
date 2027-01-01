import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  Cloud,
  Download,
  HelpCircle,
  Loader2,
  Percent,
  Play,
  RefreshCw,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ExamAttempt, PassageItem, PublicPaperEntry, PyqCatalogEntry, Question, TestPaper } from '../types/exam';
import { buildMistakeMetaId } from '../utils/mistakeNotebook';
import {
  MISC_TEST_CATEGORY_LABEL,
  computePaperMaxMarks,
  getEffectiveExamCategory,
  getPaperSubjects,
  isStandard300MarkExam,
} from '../utils/scoring';
import { resolveQuestionMarkingScheme } from '../utils/testParser';

export type TestsSubView = 'local' | 'cloud' | 'pyqs';

interface TestsViewProps {
  subView: TestsSubView;
  onChangeSubView?: (sub: TestsSubView) => void;
  papers: TestPaper[];
  attempts?: ExamAttempt[];
  staticPyqCatalog?: PyqCatalogEntry[];
  pyqCatalog: PyqCatalogEntry[];
  publicPapers?: PublicPaperEntry[];
  loadingPublicPaperId?: string | null;
  pyqYears: readonly number[];
  cloudSignedIn: boolean;
  cloudEmail?: string | null;
  storageMode?: 'local' | 'cloud';
  syncingCloud?: boolean;
  pyqCatalogIsLive?: boolean;
  onStartPaper: (paper: TestPaper) => void;
  onStartPublicPaper?: (entry: PublicPaperEntry) => void;
  onStartPyqEntry?: (entry: PyqCatalogEntry) => void;
  onRequestDeletePaper: (paper: TestPaper) => void;
  onOpenImportPaper: () => void;
  onDownloadAll2026Pyqs?: () => Promise<void>;
  downloadingAllPyqs?: boolean;
  pyqDownloadProgress?: { done: number; total: number } | null;
  bookmarkedCount?: number;
  onOpenBookmarked?: () => void;
  onOpenProfileCloud: () => void;
  onSyncCloudNow?: () => void;
}

const SESSION_JAN = 'January (Session 1)';
const SESSION_APR = 'April (Session 2)';
const SESSION_OTHER = 'Other Shifts';

type SessionFilter = 'all' | 'jan' | 'apr';

function inferSessionLabel(entry: {
  session?: string;
  shiftLabel?: string;
  title?: string;
  id?: string;
}): string {
  const s = (entry.session ?? '').toLowerCase();
  if (s.includes('jan') || s.includes('session 1')) return SESSION_JAN;
  if (s.includes('apr') || s.includes('session 2')) return SESSION_APR;

  const combined = `${entry.shiftLabel ?? ''} ${entry.title ?? ''} ${entry.id ?? ''}`.toLowerCase();
  if (/\bjan(uary)?\b/.test(combined) || /jan\d{2}/.test(combined) || combined.includes('session 1')) {
    return SESSION_JAN;
  }
  if (/\bapr(il)?\b/.test(combined) || /apr\d{2}/.test(combined) || combined.includes('session 2')) {
    return SESSION_APR;
  }
  return SESSION_OTHER;
}

function getChronologicalSortKey(entry: {
  year: number;
  session: string;
  shiftLabel?: string;
  title: string;
}): [number, number, number, number, string] {
  const sessionRank =
    entry.session === SESSION_JAN ? 1 : entry.session === SESSION_APR ? 2 : 3;
  const text = `${entry.shiftLabel ?? ''} ${entry.title}`;
  const dayMatch =
    text.match(/\b(\d{1,2})\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i) ??
    text.match(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s*(\d{1,2})\b/i);
  const day = dayMatch ? Number(dayMatch[1]) : 99;
  const shiftMatch = text.match(/shift\s*(\d+)/i);
  const shift = shiftMatch ? Number(shiftMatch[1]) : 99;
  return [entry.year, sessionRank, day, shift, entry.title];
}

function formatMarkingLabel(paper: TestPaper): string {
  const mcq = paper.markingScheme?.mcq;
  if (!mcq) return '+4/-1';
  const pos = mcq.correct >= 0 ? `+${mcq.correct}` : `${mcq.correct}`;
  const neg = mcq.wrong === 0 ? '0' : `${mcq.wrong}`;
  return `${pos}/${neg}`;
}

export const TestsView: React.FC<TestsViewProps> = ({
  subView,
  onChangeSubView,
  papers,
  attempts = [],
  staticPyqCatalog = [],
  pyqCatalog,
  publicPapers = [],
  loadingPublicPaperId = null,
  pyqYears,
  cloudSignedIn,
  cloudEmail,
  storageMode = 'local',
  syncingCloud = false,
  pyqCatalogIsLive = false,
  onStartPaper,
  onStartPublicPaper,
  onStartPyqEntry,
  onRequestDeletePaper,
  onOpenImportPaper,
  onDownloadAll2026Pyqs,
  downloadingAllPyqs = false,
  pyqDownloadProgress = null,
  bookmarkedCount = 0,
  onOpenBookmarked,
  onOpenProfileCloud,
  onSyncCloudNow,
}) => {
  const visiblePublicMocks = useMemo(
    () => publicPapers.filter((p) => !p.isHidden && p.category === 'public_mock'),
    [publicPapers]
  );
  const visiblePublicPyqs = useMemo(
    () => publicPapers.filter((p) => !p.isHidden && p.category === 'pyq'),
    [publicPapers]
  );

  // Track papers completed in full CBT mock attempts only (exclude re-attempt & chapterwise mini-drills)
  const fullAttemptLookup = useMemo(() => {
    const ids = new Set<string>();
    const titles = new Set<string>();
    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    for (const a of attempts) {
      const tid = (a.testId ?? '').toLowerCase();
      if (tid.startsWith('reattempt-') || tid.startsWith('pyq2026-cw-')) continue;
      if (tid) ids.add(tid);
      if (a.paperTitle) {
        const nt = norm(a.paperTitle);
        if (nt) titles.add(nt);
      }
    }
    return {
      isAttempted: (candidateIds: Array<string | undefined>, title?: string) => {
        for (const id of candidateIds) {
          if (id && ids.has(id.toLowerCase())) return true;
        }
        if (title) {
          const nt = norm(title);
          if (nt && titles.has(nt)) return true;
        }
        return false;
      },
    };
  }, [attempts]);

  const availableYears = useMemo(() => {
    const yearSet = new Set<number>(pyqYears);
    for (const item of staticPyqCatalog) yearSet.add(item.year);
    for (const item of pyqCatalog) yearSet.add(item.year);
    for (const item of visiblePublicPyqs) yearSet.add(item.year);
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [pyqYears, staticPyqCatalog, pyqCatalog, visiblePublicPyqs]);
  const [pyqMode, setPyqMode] = useState<'yearwise' | 'chapterwise'>('yearwise');
  const [selectedYear, setSelectedYear] = useState<number>(availableYears[0] ?? 2026);
  const [sessionFilter, setSessionFilter] = useState<SessionFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [filtersBySubView, setFiltersBySubView] = useState<
    Record<TestsSubView, { searchQuery: string; notAttemptedOnly: boolean }>
  >({
    local: { searchQuery: '', notAttemptedOnly: false },
    cloud: { searchQuery: '', notAttemptedOnly: false },
    pyqs: { searchQuery: '', notAttemptedOnly: false },
  });
  const [subjectFilter, setSubjectFilter] = useState<string>('All');
  const [chapterFilter, setChapterFilter] = useState<string>('All');
  const [chapSubject, setChapSubject] = useState<string>('Physics');
  const [chapTimed, setChapTimed] = useState(false);
  const [chapSearch, setChapSearch] = useState('');
  const [showCachedCatalog, setShowCachedCatalog] = useState(false);
  const cloudSyncActive = cloudSignedIn && storageMode === 'cloud';

  const cachedCatalogPaperIdSet = useMemo(() => {
    const ids = new Set<string>();
    for (const item of staticPyqCatalog) {
      if (item.id) ids.add(item.id.toLowerCase());
      if (item.paper?.testId) ids.add(item.paper.testId.toLowerCase());
    }
    for (const item of pyqCatalog) {
      if (item.id) ids.add(item.id.toLowerCase());
      if (item.paper?.testId) ids.add(item.paper.testId.toLowerCase());
    }
    for (const item of publicPapers) {
      if (item.id) ids.add(item.id.toLowerCase());
      if (item.paper?.testId) ids.add(item.paper.testId.toLowerCase());
    }
    return ids;
  }, [staticPyqCatalog, pyqCatalog, publicPapers]);

  const isCachedCatalogPaper = (p: TestPaper): boolean =>
    cachedCatalogPaperIdSet.has(p.testId.toLowerCase());

  const cachedLocalCount = useMemo(
    () => papers.filter((p) => cachedCatalogPaperIdSet.has(p.testId.toLowerCase())).length,
    [papers, cachedCatalogPaperIdSet]
  );

  const localBasePapers = useMemo(
    () =>
      showCachedCatalog
        ? papers
        : papers.filter((p) => !cachedCatalogPaperIdSet.has(p.testId.toLowerCase())),
    [papers, showCachedCatalog, cachedCatalogPaperIdSet]
  );

  const searchQuery = filtersBySubView[subView].searchQuery;
  const notAttemptedOnly = filtersBySubView[subView].notAttemptedOnly;
  const setSearchQuery = (value: string) =>
    setFiltersBySubView((prev) => ({
      ...prev,
      [subView]: { ...prev[subView], searchQuery: value },
    }));
  const setNotAttemptedOnly = (value: boolean | ((prev: boolean) => boolean)) =>
    setFiltersBySubView((prev) => {
      const cur = prev[subView].notAttemptedOnly;
      const next = typeof value === 'function' ? value(cur) : value;
      return {
        ...prev,
        [subView]: { ...prev[subView], notAttemptedOnly: next },
      };
    });

  const pyq2026StaticIds = useMemo(
    () => staticPyqCatalog.filter((e) => e.year === 2026).map((e) => e.id),
    [staticPyqCatalog]
  );
  const pyq2026StaticIdSet = useMemo(
    () => new Set(pyq2026StaticIds.map((id) => id.toLowerCase())),
    [pyq2026StaticIds]
  );
  const cached2026StaticCount = useMemo(() => {
    const matched = new Set<string>();
    for (const p of papers) {
      const idLower = p.testId.toLowerCase();
      if (pyq2026StaticIdSet.has(idLower)) matched.add(idLower);
    }
    return matched.size;
  }, [papers, pyq2026StaticIdSet]);
  const cached2026Papers = useMemo(() => {
    return papers.filter((p) => {
      const testIdLower = p.testId.toLowerCase();
      if (pyq2026StaticIdSet.has(testIdLower)) return true;
      if (testIdLower.startsWith('pyq2026-cw-') || testIdLower.startsWith('reattempt-')) return false;
      const examTypeLower = (p.examType ?? '').toLowerCase();
      if (examTypeLower.includes('chapterwise')) return false;
      const isPyq =
        examTypeLower.includes('pyq') ||
        (p.tags ?? []).some((t) => t.toLowerCase().includes('pyq'));
      if (!isPyq) return false;
      return examTypeLower.includes('2026') || (p.title ?? '').toLowerCase().includes('2026');
    });
  }, [papers, pyq2026StaticIdSet]);

  const chapterwiseIndex = useMemo(() => {
    if (subView !== 'pyqs' || pyqMode !== 'chapterwise') {
      return {
        subjects: [] as string[],
        subjMap: new Map<string, Map<string, Array<{ question: Question; paper: TestPaper }>>>(),
      };
    }
    const subjDisplay = new Map<string, string>();
    const subjMap = new Map<string, Map<string, { label: string; rows: Array<{ question: Question; paper: TestPaper }> }>>();
    const seenQuestions = new Set<string>();
    const canonicalSubject = (raw: string): { key: string; label: string } => {
      const clean = raw.trim() || 'General';
      const low = clean.toLowerCase();
      if (low === 'maths' || low === 'math' || low === 'mathematics') {
        return { key: 'mathematics', label: 'Mathematics' };
      }
      if (low === 'physics' || low === 'phy') return { key: 'physics', label: 'Physics' };
      if (low === 'chemistry' || low === 'chem') return { key: 'chemistry', label: 'Chemistry' };
      return { key: low, label: clean };
    };
    for (const paper of cached2026Papers) {
      for (const q of paper.questions) {
        const dedupKey = `${paper.testId.toLowerCase()}::${q.id.toLowerCase()}`;
        if (seenQuestions.has(dedupKey)) continue;
        seenQuestions.add(dedupKey);
        const { key: sKey, label: sLabel } = canonicalSubject(q.subject || 'General');
        if (!subjDisplay.has(sKey)) subjDisplay.set(sKey, sLabel);
        const chap = (q.chapter || 'Uncategorized').trim();
        const cKey = chap.toLowerCase();
        let chMap = subjMap.get(sKey);
        if (!chMap) {
          chMap = new Map();
          subjMap.set(sKey, chMap);
        }
        let bucket = chMap.get(cKey);
        if (!bucket) {
          bucket = { label: chap, rows: [] };
          chMap.set(cKey, bucket);
        }
        bucket.rows.push({ question: q, paper });
      }
    }
    const order = new Map([
      ['physics', 0],
      ['chemistry', 1],
      ['mathematics', 2],
    ]);
    const subjects = Array.from(subjDisplay.keys())
      .sort((a, b) => {
        const ra = order.get(a) ?? 99;
        const rb = order.get(b) ?? 99;
        return ra !== rb ? ra - rb : a.localeCompare(b);
      })
      .map((k) => subjDisplay.get(k)!);
    const displaySubjMap = new Map<string, Map<string, Array<{ question: Question; paper: TestPaper }>>>();
    for (const [sKey, chMap] of subjMap.entries()) {
      const label = subjDisplay.get(sKey)!;
      const out = new Map<string, Array<{ question: Question; paper: TestPaper }>>();
      for (const bucket of chMap.values()) {
        out.set(bucket.label, bucket.rows);
      }
      displaySubjMap.set(label, out);
    }
    return { subjects, subjMap: displaySubjMap };
  }, [cached2026Papers, subView, pyqMode]);

  const activeChapSubject = chapterwiseIndex.subjects.includes(chapSubject)
    ? chapSubject
    : chapterwiseIndex.subjects[0] ?? 'Physics';

  const activeChapterEntries = useMemo(() => {
    const chMap = chapterwiseIndex.subjMap.get(activeChapSubject);
    if (!chMap) return [];
    return Array.from(chMap.entries())
      .map(([chapter, rows]) => ({ chapter, rows }))
      .sort((a, b) => b.rows.length - a.rows.length || a.chapter.localeCompare(b.chapter));
  }, [chapterwiseIndex, activeChapSubject]);

  const launchChapterwisePyq = (chapter: string, rows: Array<{ question: Question; paper: TestPaper }>) => {
    if (rows.length === 0) return;
    const nowMs = Date.now();
    const collectedPassages: Record<string, PassageItem> = {};
    const clonedQuestions: Question[] = rows.map((row, idx) => {
      const resolvedRule = resolveQuestionMarkingScheme(row.question, row.paper);
      const srcPassageId = row.question.passageId;
      const srcPassage = srcPassageId ? row.paper.passages?.[srcPassageId] : undefined;
      let nextPassageId = srcPassageId;
      if (srcPassageId && srcPassage) {
        const namespacedId = `${row.paper.testId}__${srcPassageId}`
          .replace(/[^a-zA-Z0-9_-]/g, '_');
        if (!collectedPassages[namespacedId]) {
          collectedPassages[namespacedId] = {
            ...srcPassage,
            id: namespacedId,
          };
        }
        nextPassageId = namespacedId;
      }
      return {
        ...row.question,
        id: `${row.paper.testId}__${row.question.id}__cw${idx + 1}`,
        qNo: idx + 1,
        subject: activeChapSubject,
        section: row.question.section || 'Sec A',
        sourceTag: row.paper.title,
        ...(nextPassageId ? { passageId: nextPassageId } : {}),
        ...(srcPassage && !row.question.passageHtml ? { passageHtml: srcPassage.html } : {}),
        markingScheme: resolvedRule,
        marks: resolvedRule.correct,
        negativeMarks: resolvedRule.wrong,
        originMetaId: buildMistakeMetaId(row.paper.testId, row.question.id),
        originTestId: row.paper.testId,
        originQuestionId: row.question.id,
      };
    });
    const baseScheme = rows[0].paper.markingScheme;
    const maxMarks = computePaperMaxMarks(clonedQuestions, undefined, baseScheme);
    const hasCollectedPassages = Object.keys(collectedPassages).length > 0;
    const paper: TestPaper = {
      testId: `PYQ2026-CW-${nowMs}`,
      title: `2026 PYQs: ${chapter}`,
      subtitle: `${activeChapSubject} · ${clonedQuestions.length} questions from JEE Main 2026 papers`,
      examType: 'PYQ 2026 Chapterwise',
      tags: ['PYQ 2026', 'Chapterwise', activeChapSubject],
      durationMinutes: chapTimed ? Math.max(5, clonedQuestions.length * 2) : null,
      subjects: [activeChapSubject],
      hasSubjects: true,
      ...(hasCollectedPassages ? { passages: collectedPassages } : {}),
      markingScheme: baseScheme,
      allowCalculator: false,
      questions: clonedQuestions,
      importedAt: nowMs,
      totalMarks: maxMarks,
      maxMarks,
      mcqCount: clonedQuestions.filter((q) => q.type === 'MCQ').length,
      msqCount: clonedQuestions.filter((q) => q.type === 'MSQ').length,
      numericalCount: clonedQuestions.filter((q) => q.type === 'NUMERICAL').length,
      textCount: clonedQuestions.filter((q) => q.type === 'TEXT').length,
    };
    onStartPaper(paper);
  };

  const categories = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of localBasePapers) {
      const cat = getEffectiveExamCategory(p);
      if (cat && !seen.has(cat)) {
        seen.add(cat);
        out.push(cat);
      }
    }
    return out;
  }, [localBasePapers]);

  const availableLocalSubjects = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of localBasePapers) {
      for (const s of getPaperSubjects(p)) {
        const clean = s.trim();
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          out.push(clean);
        }
      }
    }
    return out;
  }, [localBasePapers]);

  const availableLocalChapters = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const targetSubj = subjectFilter.toLowerCase();
    for (const p of localBasePapers) {
      if (categoryFilter !== 'All' && getEffectiveExamCategory(p) !== categoryFilter) continue;
      if (notAttemptedOnly && fullAttemptLookup.isAttempted([p.testId], p.title)) continue;
      for (const q of p.questions) {
        if (subjectFilter !== 'All' && (q.subject ?? '').trim().toLowerCase() !== targetSubj) {
          continue;
        }
        const ch = (q.chapter ?? '').trim();
        if (ch && !seen.has(ch.toLowerCase())) {
          seen.add(ch.toLowerCase());
          out.push(ch);
        }
      }
    }
    return out.sort((a, b) => a.localeCompare(b));
  }, [localBasePapers, subjectFilter, categoryFilter, notAttemptedOnly, fullAttemptLookup]);

  const filteredLocalPapers = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    const subjLower = subjectFilter.toLowerCase();
    const chapLower = chapterFilter.toLowerCase();
    return localBasePapers.filter((p) => {
      const effectiveCat = getEffectiveExamCategory(p);
      if (categoryFilter !== 'All' && effectiveCat !== categoryFilter) return false;
      if (notAttemptedOnly && fullAttemptLookup.isAttempted([p.testId], p.title)) return false;
      if (subjectFilter !== 'All') {
        const hasSubj = getPaperSubjects(p).some((s) => s.trim().toLowerCase() === subjLower);
        if (!hasSubj) return false;
      }
      if (chapterFilter !== 'All') {
        const hasChap = p.questions.some(
          (q) =>
            (subjectFilter === 'All' || (q.subject ?? '').trim().toLowerCase() === subjLower) &&
            (q.chapter ?? '').trim().toLowerCase() === chapLower
        );
        if (!hasChap) return false;
      }
      if (qLower) {
        const haystack = [
          p.title,
          p.examType ?? '',
          effectiveCat,
          ...(p.tags ?? []),
          ...getPaperSubjects(p),
          ...p.questions.map((q) => q.chapter ?? ''),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(qLower)) return false;
      }
      return true;
    });
  }, [localBasePapers, categoryFilter, searchQuery, subjectFilter, chapterFilter, notAttemptedOnly, fullAttemptLookup]);

  const filteredPublicMocks = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return visiblePublicMocks.filter((entry) => {
      if (
        notAttemptedOnly &&
        fullAttemptLookup.isAttempted([entry.id, entry.paper?.testId], entry.title)
      ) {
        return false;
      }
      if (qLower) {
        const hay = `${entry.title} ${entry.badge} ${entry.shiftLabel ?? ''}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
  }, [visiblePublicMocks, searchQuery, notAttemptedOnly, fullAttemptLookup]);

  const yearPyqs = useMemo(() => {
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    const normalizeTitle = (rawTitle: string): string =>
      rawTitle
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const registerKeys = (id: string, title: string, testId?: string) => {
      if (id) seenIds.add(id.toLowerCase());
      if (testId) seenIds.add(testId.toLowerCase());
      const normTitle = normalizeTitle(title);
      if (normTitle) seenTitles.add(normTitle);
    };
    const isSeen = (id: string, title: string, testId?: string) => {
      if (id && seenIds.has(id.toLowerCase())) return true;
      if (testId && seenIds.has(testId.toLowerCase())) return true;
      const normTitle = normalizeTitle(title);
      return Boolean(normTitle && seenTitles.has(normTitle));
    };

    const merged: Array<{
      id: string;
      year: number;
      session: string;
      shiftLabel: string;
      title: string;
      badge: string;
      questionCount: number;
      durationMinutes: number;
      markingLabel: string;
      publicEntry?: PublicPaperEntry;
      catalogEntry?: PyqCatalogEntry;
      paper?: TestPaper;
    }> = [];

    // 1. Static bundled /pyqs/index.json (highest priority — preferred over older Firestore duplicates)
    for (const entry of staticPyqCatalog) {
      if (entry.year !== selectedYear) continue;
      if (isSeen(entry.id, entry.title, entry.paper?.testId)) continue;
      registerKeys(entry.id, entry.title, entry.paper?.testId);
      merged.push({
        id: entry.id,
        year: entry.year,
        session: inferSessionLabel(entry),
        shiftLabel: entry.shiftLabel,
        title: entry.title,
        badge: entry.badge,
        questionCount: entry.questionCount,
        durationMinutes: entry.durationMinutes,
        markingLabel: entry.markingLabel,
        catalogEntry: entry,
        paper: entry.paper,
      });
    }

    // 2. Live Firestore public_papers (deduped by id/testId & normalized title)
    for (const pub of visiblePublicPyqs) {
      if (pub.year !== selectedYear) continue;
      if (isSeen(pub.id, pub.title, pub.paper?.testId)) continue;
      registerKeys(pub.id, pub.title, pub.paper?.testId);
      merged.push({
        id: pub.id,
        year: pub.year,
        session: inferSessionLabel({
          shiftLabel: pub.shiftLabel,
          title: pub.title,
          id: pub.id,
        }),
        shiftLabel: pub.shiftLabel,
        title: pub.title,
        badge: pub.badge,
        questionCount: pub.questionCount,
        durationMinutes: pub.durationMinutes,
        markingLabel: pub.markingLabel,
        publicEntry: pub,
        paper: pub.paper,
      });
    }

    // 3. Legacy Firestore public_pyqs (deduped by id/testId & normalized title)
    for (const entry of pyqCatalog) {
      if (entry.year !== selectedYear) continue;
      if (isSeen(entry.id, entry.title, entry.paper?.testId)) continue;
      registerKeys(entry.id, entry.title, entry.paper?.testId);
      merged.push({
        id: entry.id,
        year: entry.year,
        session: inferSessionLabel(entry),
        shiftLabel: entry.shiftLabel,
        title: entry.title,
        badge: entry.badge,
        questionCount: entry.questionCount,
        durationMinutes: entry.durationMinutes,
        markingLabel: entry.markingLabel,
        catalogEntry: entry,
        paper: entry.paper,
      });
    }

    merged.sort((a, b) => {
      const ka = getChronologicalSortKey(a);
      const kb = getChronologicalSortKey(b);
      for (let i = 0; i < 4; i += 1) {
        if (ka[i] !== kb[i]) return (ka[i] as number) - (kb[i] as number);
      }
      return ka[4].localeCompare(kb[4]);
    });

    return merged;
  }, [staticPyqCatalog, pyqCatalog, visiblePublicPyqs, selectedYear]);

  const sessionCounts = useMemo(() => {
    let jan = 0;
    let apr = 0;
    for (const item of yearPyqs) {
      if (item.session === SESSION_JAN) jan += 1;
      else if (item.session === SESSION_APR) apr += 1;
    }
    return { all: yearPyqs.length, jan, apr };
  }, [yearPyqs]);

  const groupedPyqs = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    const filtered = yearPyqs.filter((item) => {
      if (sessionFilter === 'jan' && item.session !== SESSION_JAN) return false;
      if (sessionFilter === 'apr' && item.session !== SESSION_APR) return false;
      if (
        notAttemptedOnly &&
        fullAttemptLookup.isAttempted(
          [item.id, item.paper?.testId, item.publicEntry?.id],
          item.title
        )
      ) {
        return false;
      }
      if (qLower) {
        const hay = `${item.title} ${item.shiftLabel} ${item.badge} ${item.session} ${item.year}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });

    const groups: Array<{ session: string; items: typeof filtered }> = [];
    for (const label of [SESSION_JAN, SESSION_APR, SESSION_OTHER]) {
      const items = filtered.filter((item) => item.session === label);
      if (items.length > 0) {
        groups.push({ session: label, items });
      }
    }
    return groups;
  }, [yearPyqs, sessionFilter, searchQuery, notAttemptedOnly, fullAttemptLookup]);

  const sourceSwitcher = onChangeSubView ? (
    <div
      role="tablist"
      aria-label="Test source"
      className="grid grid-cols-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-1"
    >
      {(
        [
          { id: 'local' as const, label: 'Local', sub: 'saved on device' },
          { id: 'cloud' as const, label: 'Cloud', sub: 'synced' },
          { id: 'pyqs' as const, label: 'PYQs', sub: 'official' },
        ] as const
      ).map((opt) => {
        const active = subView === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChangeSubView(opt.id)}
            className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl px-2 py-1.5 text-center ${
              active
                ? 'bg-[var(--bg-obsidian)] text-white'
                : 'text-[var(--text-primary)] hover:text-[var(--accent-indigo)]'
            }`}
          >
            <span className="text-xs font-bold leading-tight sm:text-sm">{opt.label}</span>
            <span
              className={`mt-0.5 text-[10px] font-medium leading-tight ${
                active ? 'text-[#A0A6B3]' : 'text-[var(--text-muted)]'
              }`}
            >
              {active ? 'Active' : opt.sub}
            </span>
          </button>
        );
      })}
    </div>
  ) : null;

  if (subView === 'pyqs') {
    const hasAnyPyqs =
      staticPyqCatalog.length > 0 || pyqCatalog.length > 0 || visiblePublicPyqs.length > 0;
    const totalVisible = groupedPyqs.reduce((sum, g) => sum + g.items.length, 0);
    const total2026 = pyq2026StaticIds.length || 19;
    const cachedCount = Math.min(total2026, cached2026StaticCount);
    const all2026Cached = total2026 > 0 && cachedCount >= total2026;
    const downloadPct = pyqDownloadProgress
      ? Math.round((pyqDownloadProgress.done / Math.max(1, pyqDownloadProgress.total)) * 100)
      : 0;

    return (
      <div className="space-y-5">
        {sourceSwitcher}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] lg:text-3xl">
              {pyqMode === 'chapterwise' ? 'Chapterwise 2026 PYQs' : 'Year-wise PYQs'}
            </h1>
            <p className="mt-1 text-sm text-[#64748B]">
              {pyqCatalogIsLive || hasAnyPyqs
                ? 'Official previous year papers, available offline'
                : 'No live papers available yet'}
            </p>
          </div>

          {/* Year-wise vs Chapterwise 2026 Segmented Control */}
          <div
            className="inline-grid grid-cols-2 gap-1 rounded-2xl bg-[#EEF2F8] p-1 self-start sm:self-auto"
            role="tablist"
            aria-label="PYQ view mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={pyqMode === 'yearwise'}
              onClick={() => setPyqMode('yearwise')}
              className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all whitespace-nowrap ${
                pyqMode === 'yearwise'
                  ? 'bg-white text-[#2563EB] shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Year-wise
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={pyqMode === 'chapterwise'}
              onClick={() => setPyqMode('chapterwise')}
              className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all whitespace-nowrap ${
                pyqMode === 'chapterwise'
                  ? 'bg-white text-[#2563EB] shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Chapterwise 2026
            </button>
          </div>
        </div>

        {/* One-tap Offline Download Banner for all 19 2026 PYQ Papers */}
        {onDownloadAll2026Pyqs && staticPyqCatalog.length > 0 && (
          <section className="app-card rounded-3xl p-4 sm:px-5 space-y-2.5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-[#0F172A]">
                  {all2026Cached
                    ? 'All 2026 PYQ papers saved offline'
                    : 'Offline Access for 2026 PYQs'}
                </p>
                <p className="text-xs text-[#64748B] font-mono tabular-nums">
                  {cachedCount} / {total2026} cached (~4.5 MB total)
                </p>
              </div>
              <button
                type="button"
                disabled={downloadingAllPyqs || all2026Cached}
                onClick={() => void onDownloadAll2026Pyqs()}
                className={`inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-2xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  all2026Cached
                    ? 'bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]'
                    : 'bg-[#2563EB] text-white hover:bg-[#1E3A8A] disabled:opacity-65'
                }`}
              >
                {downloadingAllPyqs ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Downloading ({pyqDownloadProgress?.done ?? 0}/{pyqDownloadProgress?.total ?? total2026})
                  </>
                ) : all2026Cached ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Ready Offline
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download All 2026 Papers
                  </>
                )}
              </button>
            </div>
            {downloadingAllPyqs && pyqDownloadProgress && (
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                <div
                  className="h-full rounded-full bg-[#2563EB] transition-all duration-200"
                  style={{ width: `${Math.min(100, downloadPct)}%` }}
                />
              </div>
            )}
          </section>
        )}

        {pyqMode === 'chapterwise' ? (
          <div className="space-y-4">
            {cached2026Papers.length === 0 ? (
              <section className="app-card rounded-3xl p-8 text-center space-y-3">
                <p className="text-sm font-bold text-[#0F172A]">
                  Save 2026 papers offline to browse chapters
                </p>
                <p className="mx-auto max-w-sm text-xs text-[#64748B]">
                  One tap downloads all 19 official 2026 shift papers (~4.5 MB) and groups every
                  question by Subject and Chapter.
                </p>
                {onDownloadAll2026Pyqs && (
                  <button
                    type="button"
                    disabled={downloadingAllPyqs}
                    onClick={() => void onDownloadAll2026Pyqs()}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl bg-[#2563EB] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-65"
                  >
                    {downloadingAllPyqs ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-4 w-4" aria-hidden="true" />
                    )}
                    {downloadingAllPyqs ? 'Downloading Papers...' : 'Download All 2026 Papers for Offline'}
                  </button>
                )}
              </section>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div
                    className="flex items-center gap-2 overflow-x-auto pb-0.5"
                    role="tablist"
                    aria-label="Filter 2026 PYQ chapters by subject"
                  >
                    {chapterwiseIndex.subjects.map((subj) => {
                      const active = subj === activeChapSubject;
                      return (
                        <button
                          key={subj}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setChapSubject(subj)}
                          className={`min-h-[38px] shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#0F172A] text-white'
                              : 'bg-[#EEF2F8] text-[#334155] hover:bg-[#E2E8F0]'
                          }`}
                        >
                          {subj}
                        </button>
                      );
                    })}
                  </div>

                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#475569]">
                    <input
                      type="checkbox"
                      checked={chapTimed}
                      onChange={(e) => setChapTimed(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#2563EB]"
                    />
                    Timed practice (2 min / Q)
                  </label>
                </div>

                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={chapSearch}
                    onChange={(e) => setChapSearch(e.target.value)}
                    placeholder={`Search ${activeChapSubject} chapters...`}
                    aria-label={`Search ${activeChapSubject} chapters`}
                    className="w-full rounded-2xl border border-[#DCE5F2] bg-white py-2.5 pl-10 pr-9 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
                  />
                  {chapSearch && (
                    <button
                      type="button"
                      onClick={() => setChapSearch('')}
                      aria-label="Clear chapter search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#475569]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {(() => {
                  const q = chapSearch.trim().toLowerCase();
                  const visibleChapters = q
                    ? activeChapterEntries.filter((c) => c.chapter.toLowerCase().includes(q))
                    : activeChapterEntries;
                  if (visibleChapters.length === 0) {
                    return (
                      <div className="app-card rounded-3xl p-6 text-center">
                        <p className="text-sm font-semibold text-[#0F172A]">
                          No {activeChapSubject} chapters match &ldquo;{chapSearch}&rdquo;
                        </p>
                        <button
                          type="button"
                          onClick={() => setChapSearch('')}
                          className="mt-2.5 rounded-full bg-[#EFF6FF] px-4 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#DBEAFE]"
                        >
                          Clear search
                        </button>
                      </div>
                    );
                  }
                  return (
                    <div className="grid grid-cols-1 min-w-0 gap-3 sm:grid-cols-2">
                      {visibleChapters.map(({ chapter, rows }) => (
                        <article
                          key={chapter}
                          className="app-card flex min-w-0 items-center justify-between gap-3 overflow-hidden rounded-2xl p-4 sm:px-5"
                        >
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate font-display text-sm font-bold text-[var(--text-primary)] sm:text-base">
                              {chapter}
                            </h3>
                            <p className="mt-0.5 font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                              {rows.length} Q{rows.length === 1 ? '' : 's'} ·{' '}
                              {chapTimed ? `${Math.max(5, rows.length * 2)}m timed` : 'Untimed'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => launchChapterwisePyq(chapter, rows)}
                            className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-full bg-[var(--accent-indigo)] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[var(--accent-indigo-hv)] whitespace-nowrap"
                          >
                            <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                            Practice
                          </button>
                        </article>
                      ))}
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        ) : (
          <>

        {/* Horizontal Year Filter Pills */}
        <div className="space-y-2">
          <div
            className="-mx-1 flex items-center gap-2.5 overflow-x-auto px-1 pt-1 pb-1"
            role="tablist"
            aria-label="Filter PYQs by year"
          >
            {availableYears.map((yr) => {
              const active = yr === selectedYear;
              return (
                <button
                  key={yr}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSelectedYear(yr);
                    setSessionFilter('all');
                  }}
                  className={`min-h-[42px] shrink-0 rounded-full px-5 py-2 text-sm font-semibold transition-all tabular-nums ${
                    active
                      ? 'paper-btn-obsidian bg-[#2563EB] text-white shadow-[0_6px_16px_-4px_rgba(37,99,235,0.5)]'
                      : 'bg-[#EEF2F8] text-[#334155] hover:bg-[#E2E8F0]'
                  }`}
                >
                  {yr}
                </button>
              );
            })}
          </div>

          {/* Session Filter Pills: All, Jan (Session 1), Apr (Session 2) */}
          {yearPyqs.length > 0 && (
            <div
              className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1"
              role="group"
              aria-label="Filter PYQs by session"
            >
              {(
                [
                  { id: 'all', label: 'All', badgeText: `${sessionCounts.all}` },
                  { id: 'jan', label: 'Session 1', badgeText: `Jan · ${sessionCounts.jan}` },
                  { id: 'apr', label: 'Session 2', badgeText: `Apr · ${sessionCounts.apr}` },
                ] as const
              ).map((pill) => {
                const active = sessionFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSessionFilter(pill.id)}
                    className={`inline-flex min-h-[38px] shrink-0 items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-semibold transition-all whitespace-nowrap tabular-nums ${
                      active
                        ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                        : 'border-[#E6ECF5] bg-white text-[#475569] hover:border-[#CBD5E1] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <span>{pill.label}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        active
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-[#EEF2F8] text-[#475569]'
                      }`}
                    >
                      {pill.badgeText}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={notAttemptedOnly}
                onClick={() => setNotAttemptedOnly((v) => !v)}
                className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                  notAttemptedOnly
                    ? 'border-[#16A34A] bg-[#ECFDF5] text-[#15803D]'
                    : 'border-[#E6ECF5] bg-white text-[#475569] hover:border-[#CBD5E1] hover:bg-[#F8FAFC]'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Not attempted yet
              </button>
            </div>
          )}

          {yearPyqs.length > 0 && (
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search shift, session, or paper title..."
                aria-label="Search PYQ papers"
                className="w-full rounded-2xl border border-[#DCE5F2] bg-white py-2.5 pl-10 pr-9 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#475569]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>

        {totalVisible === 0 ? (
          <div className="app-card rounded-3xl p-8 text-center">
            <p className="text-sm font-semibold text-[#0F172A]">
              {!hasAnyPyqs
                ? 'No PYQ papers published yet'
                : yearPyqs.length === 0
                  ? `No ${selectedYear} papers available yet`
                  : `No papers for ${selectedYear} match your current filters`}
            </p>
            <p className="mt-1 text-xs text-[#64748B]">
              {!hasAnyPyqs
                ? 'Official shift papers published by the developer will appear here.'
                : yearPyqs.length === 0
                  ? `Official ${selectedYear} shift papers will appear here once published. Try another year above.`
                  : 'Try clearing filters or choosing another year above.'}
            </p>
            {(searchQuery || notAttemptedOnly || sessionFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setNotAttemptedOnly(false);
                  setSessionFilter('all');
                }}
                className="mt-3 rounded-full bg-[#EFF6FF] px-4 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#DBEAFE]"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {groupedPyqs.map((group) => (
              <section key={group.session} className="space-y-3">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h2 className="font-display text-base font-bold tracking-tight text-[#0F172A] sm:text-lg">
                    {group.session}
                  </h2>
                  <span className="rounded-full bg-[#EEF2F8] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#475569] tabular-nums">
                    {group.items.length} {group.items.length === 1 ? 'paper' : 'papers'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:gap-3.5">
                  {group.items.map((entry) => {
                    const attempted = fullAttemptLookup.isAttempted(
                      [entry.id, entry.paper?.testId, entry.publicEntry?.id],
                      entry.title
                    );
                    return (
                    <article
                      key={entry.id}
                      className="app-card flex flex-col justify-between gap-3 rounded-2xl p-4 sm:flex-row sm:items-center lg:gap-4 lg:rounded-3xl lg:p-5"
                    >
                      <div className="min-w-0 space-y-1.5 lg:space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-block rounded-full bg-[#EFF6FF] px-3 py-0.5 text-[11px] font-bold tracking-wide text-[#2563EB]">
                            {entry.badge}
                          </span>
                          {attempted && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-bold text-[#059669]">
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              Attempted
                            </span>
                          )}
                          {entry.shiftLabel && (
                            <span className="text-xs font-medium text-[#64748B] tabular-nums">
                              {entry.shiftLabel}
                            </span>
                          )}
                        </div>
                        <h3 className="font-display text-base font-bold text-[#0F172A] lg:text-lg">
                          {entry.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#64748B] font-mono tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            {entry.questionCount} Qs
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            {entry.durationMinutes} min
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Percent className="h-3.5 w-3.5" aria-hidden="true" />
                            {entry.markingLabel}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={loadingPublicPaperId === entry.id}
                        onClick={() => {
                          if (entry.publicEntry && onStartPublicPaper) {
                            onStartPublicPaper(entry.publicEntry);
                          } else if (entry.catalogEntry && onStartPyqEntry) {
                            onStartPyqEntry(entry.catalogEntry);
                          } else if (entry.paper) {
                            onStartPaper(entry.paper);
                          }
                        }}
                        className="paper-btn-obsidian inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-full bg-[#2563EB] px-4 py-2 text-[13px] font-semibold text-white shadow-[0_6px_16px_-4px_rgba(37,99,235,0.45)] transition-colors hover:bg-[#1E3A8A] disabled:opacity-60 whitespace-nowrap md:min-h-[40px] lg:min-h-[42px] lg:px-5 lg:py-2.5 lg:text-sm"
                      >
                        {loadingPublicPaperId === entry.id ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            Loading...
                          </>
                        ) : (
                          <>
                            Start Test
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          </>
                        )}
                      </button>
                    </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
          </>
        )}
      </div>
    );
  }

  if (subView === 'cloud') {
    return (
      <div className="space-y-5">
        {sourceSwitcher}
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] lg:text-3xl">
            Cloud Papers
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Public developer papers &amp; your cross-device synced mocks
          </p>
        </div>

        {/* Public Papers (From Developer) — visible to everyone, including Local-mode guests */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-[#0F172A]">
              Public Papers (From Developer)
            </h2>
            <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-bold text-[#2563EB]">
              {searchQuery || notAttemptedOnly
                ? `${filteredPublicMocks.length} of ${visiblePublicMocks.length} Available`
                : `${visiblePublicMocks.length} Available`}
            </span>
          </div>

          {visiblePublicMocks.length > 0 && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search cloud mock papers..."
                  aria-label="Search cloud mock papers"
                  className="w-full rounded-2xl border border-[#DCE5F2] bg-white py-2 pl-10 pr-9 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#475569]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              <button
                type="button"
                aria-pressed={notAttemptedOnly}
                onClick={() => setNotAttemptedOnly((v) => !v)}
                className={`inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                  notAttemptedOnly
                    ? 'border-[#16A34A] bg-[#ECFDF5] text-[#15803D]'
                    : 'border-[#E6ECF5] bg-white text-[#475569] hover:border-[#CBD5E1] hover:bg-[#F8FAFC]'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Not attempted yet
              </button>
            </div>
          )}

          {filteredPublicMocks.length === 0 ? (
            <div className="app-card rounded-3xl p-6 text-center">
              <p className="text-sm font-semibold text-[#0F172A]">
                {visiblePublicMocks.length === 0
                  ? 'No public mock series published yet'
                  : 'No cloud papers match your filters'}
              </p>
              <p className="mt-1 text-xs text-[#64748B]">
                {visiblePublicMocks.length === 0
                  ? 'Developer-published mock tests will appear here automatically for everyone — no login needed.'
                  : 'Clear the search or unattempted filter to view all published mocks.'}
              </p>
              {(searchQuery || notAttemptedOnly) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setNotAttemptedOnly(false);
                  }}
                  className="mt-3 rounded-full bg-[#EFF6FF] px-4 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#DBEAFE]"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredPublicMocks.map((entry) => {
                const isLoading = loadingPublicPaperId === entry.id;
                const attempted = fullAttemptLookup.isAttempted(
                  [entry.id, entry.paper?.testId],
                  entry.title
                );
                return (
                  <article
                    key={entry.id}
                    className="app-card flex flex-col justify-between gap-3 rounded-2xl p-4 sm:flex-row sm:items-center lg:gap-4 lg:rounded-3xl lg:p-5"
                  >
                    <div className="min-w-0 space-y-1.5 lg:space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-block rounded-full bg-[#EFF6FF] px-3 py-0.5 text-[11px] font-bold tracking-wide text-[#2563EB]">
                          {entry.badge}
                        </span>
                        {attempted && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-bold text-[#059669]">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Attempted
                          </span>
                        )}
                        {entry.isChunked && (
                          <span className="text-[11px] font-medium text-[#64748B]">
                            {(entry.sizeBytes / (1024 * 1024)).toFixed(1)} MB · Offline Cached on Start
                          </span>
                        )}
                      </div>
                      <h3 className="font-display text-base font-bold text-[#0F172A] lg:text-lg">
                        {entry.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#64748B] font-mono tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          {entry.questionCount} Qs
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          {entry.durationMinutes > 0 ? `${entry.durationMinutes} min` : 'Untimed'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Percent className="h-3.5 w-3.5" aria-hidden="true" />
                          {entry.markingLabel}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => onStartPublicPaper?.(entry)}
                      className="paper-btn-obsidian inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-full bg-[#2563EB] px-4 py-2 text-[13px] font-semibold text-white shadow-[0_6px_16px_-4px_rgba(37,99,235,0.45)] transition-colors hover:bg-[#1E3A8A] disabled:opacity-60 whitespace-nowrap md:min-h-[40px] lg:min-h-[42px] lg:px-5 lg:py-2.5 lg:text-sm"
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          Downloading...
                        </>
                      ) : (
                        <>
                          Start Test
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Personal Firebase Cloud Sync Card */}
        <div className="app-card rounded-3xl p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
            <Cloud className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-3 font-display text-base font-bold text-[#0F172A]">
            {cloudSyncActive
              ? 'Personal Cloud Sync Active'
              : cloudSignedIn
                ? 'Signed In — Local Mode'
                : 'Sync Your Own Papers & History'}
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[#64748B]">
            {cloudSyncActive
              ? `Synced as ${cloudEmail ?? 'your account'}. Your papers, attempts, starred notes, and offline analyses stay backed up in cloud backup.`
              : cloudSignedIn
                ? `Signed in as ${cloudEmail ?? 'your account'}, but saving on this device only. Switch to Cloud Sync in Profile to back up across devices.`
                : 'Optional: sign in inside Profile with Email & Password or Google to back up your personal papers and attempts across devices.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            {cloudSyncActive && onSyncCloudNow && (
              <button
                type="button"
                disabled={syncingCloud}
                onClick={onSyncCloudNow}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
              >
                {syncingCloud ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                )}
                {syncingCloud ? 'Syncing...' : 'Sync Now'}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenProfileCloud}
              className={`inline-flex min-h-[42px] items-center justify-center rounded-2xl px-4 py-2 text-xs font-semibold transition-colors ${
                cloudSignedIn
                  ? 'border border-[#DCE5F2] bg-white text-[#0F172A] hover:bg-[#F8FAFC]'
                  : 'bg-[#2563EB] text-white hover:bg-[#1E3A8A]'
              }`}
            >
              {cloudSignedIn ? 'Manage Account' : 'Open Profile & Sign In'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Local papers (Ref: NO permanent Schema Templates & Sample Files card!)
  return (
    <div className="space-y-5">
      {sourceSwitcher}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] lg:text-3xl">
            Local Papers
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Saved offline on this device ({localBasePapers.length}
            {!showCachedCatalog && cachedLocalCount > 0 ? ` · ${cachedLocalCount} cached PYQ/Cloud hidden` : ''})
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenImportPaper}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] sm:text-sm whitespace-nowrap"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          Import Paper
        </button>
      </div>

      {onOpenBookmarked && bookmarkedCount > 0 && (
        <section className="app-card flex flex-col justify-between gap-3 rounded-3xl border-amber-200/80 bg-amber-50/40 p-4 sm:flex-row sm:items-center sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
              <Star className="h-5 w-5 fill-amber-400 text-amber-500" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-[#0F172A]">
                Bookmarked Questions ({bookmarkedCount})
              </p>
              <p className="text-xs text-[#64748B]">
                Filter your starred questions and private Markdown study notes in one place.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenBookmarked}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-full bg-amber-100 px-4 py-2 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-200/80 whitespace-nowrap"
          >
            View Starred
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </section>
      )}

      {papers.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, subject, or chapter..."
                aria-label="Search local test papers"
                className="w-full rounded-2xl border border-[#DCE5F2] bg-white py-2.5 pl-10 pr-9 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#475569]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {availableLocalChapters.length > 0 && (
              <select
                value={chapterFilter}
                onChange={(e) => setChapterFilter(e.target.value)}
                aria-label="Filter papers by chapter"
                className="rounded-2xl border border-[#DCE5F2] bg-white px-3.5 py-2.5 text-sm font-medium text-[#334155] focus:border-[#2563EB] focus:outline-none sm:max-w-[230px]"
              >
                <option value="All">All Chapters</option>
                {availableLocalChapters.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter local papers">
            {cachedLocalCount > 0 && (
              <button
                type="button"
                aria-pressed={showCachedCatalog}
                onClick={() => {
                  setShowCachedCatalog((v) => !v);
                  setCategoryFilter('All');
                }}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  showCachedCatalog
                    ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                    : 'border-[#DCE5F2] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                {showCachedCatalog
                  ? `Showing cached (${cachedLocalCount})`
                  : `Show cached PYQs & Cloud (${cachedLocalCount})`}
              </button>
            )}

            <button
              type="button"
              aria-pressed={notAttemptedOnly}
              onClick={() => setNotAttemptedOnly((v) => !v)}
              className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                notAttemptedOnly
                  ? 'border-[#16A34A] bg-[#ECFDF5] text-[#15803D]'
                  : 'border-[#DCE5F2] bg-white text-[#475569] hover:bg-[#F8FAFC]'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Not attempted yet
            </button>

            {availableLocalSubjects.length > 1 &&
              (['All', ...availableLocalSubjects] as const).map((subj) => (
                <button
                  key={`subj-${subj}`}
                  type="button"
                  aria-pressed={subjectFilter === subj}
                  onClick={() => {
                    setSubjectFilter(subj);
                    setChapterFilter('All');
                  }}
                  className={`min-h-[36px] shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    subjectFilter === subj
                      ? 'bg-[#0F172A] text-white'
                      : 'bg-[#EEF2F8] text-[#334155] hover:bg-[#E2E8F0]'
                  }`}
                >
                  {subj === 'All' ? 'All Subjects' : subj}
                </button>
              ))}

            {categories.length > 1 &&
              (['All', ...categories] as const).map((cat) => (
                <button
                  key={`cat-${cat}`}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`min-h-[36px] shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    categoryFilter === cat
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#EEF2F8] text-[#334155] hover:bg-[#E2E8F0]'
                  }`}
                >
                  {cat === 'All' ? 'All Types' : cat}
                </button>
              ))}
          </div>
        </div>
      )}

      {filteredLocalPapers.length === 0 ? (
        <div className="app-card rounded-3xl p-8 text-center">
          <p className="text-sm font-semibold text-[#0F172A]">
            {localBasePapers.length === 0
              ? cachedLocalCount > 0 && !showCachedCatalog
                ? 'No custom local papers imported yet'
                : 'No local papers imported yet'
              : 'No papers match your filters'}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            {localBasePapers.length === 0
              ? cachedLocalCount > 0 && !showCachedCatalog
                ? `You have ${cachedLocalCount} cached PYQ/Cloud paper${cachedLocalCount === 1 ? '' : 's'} hidden here — import your own .json or toggle them on.`
                : 'Tap Import in the top bar to upload a Test Paper (.json) file.'
              : 'Clear your search or filter chips to see all imported papers.'}
          </p>
          {localBasePapers.length === 0 && cachedLocalCount > 0 && !showCachedCatalog && (
            <button
              type="button"
              onClick={() => setShowCachedCatalog(true)}
              className="mt-3 rounded-full bg-[#EFF6FF] px-4 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#DBEAFE]"
            >
              Show cached PYQs &amp; Cloud ({cachedLocalCount})
            </button>
          )}
          {(searchQuery ||
            subjectFilter !== 'All' ||
            chapterFilter !== 'All' ||
            categoryFilter !== 'All' ||
            notAttemptedOnly) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSubjectFilter('All');
                setChapterFilter('All');
                setCategoryFilter('All');
                setNotAttemptedOnly(false);
              }}
              className="mt-3 rounded-full bg-[#EFF6FF] px-4 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#DBEAFE]"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:gap-3.5">
          {filteredLocalPapers.map((paper) => {
            const subjects = getPaperSubjects(paper);
            const durText =
              paper.durationMinutes && paper.durationMinutes > 0
                ? `${paper.durationMinutes} min`
                : 'Untimed';
            const attempted = fullAttemptLookup.isAttempted([paper.testId], paper.title);
            const isStd300 = isStandard300MarkExam(paper);
            const effectiveCategory = isStd300
              ? getEffectiveExamCategory(paper)
              : MISC_TEST_CATEGORY_LABEL;
            const isCached = isCachedCatalogPaper(paper);
            return (
              <article
                key={paper.testId}
                className="app-card flex flex-col justify-between gap-3 rounded-2xl p-4 sm:flex-row sm:items-center lg:gap-4 lg:rounded-3xl lg:p-5"
              >
                <div className="min-w-0 space-y-1.5 lg:space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        isStd300
                          ? 'text-xs font-bold text-[#2563EB]'
                          : 'inline-flex items-center rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-[11px] font-bold text-[#B45309]'
                      }
                    >
                      {effectiveCategory}
                    </span>
                    {isCached && (
                      <span className="inline-flex items-center rounded-full bg-[#EEF2F8] px-2 py-0.5 text-[10px] font-bold text-[#475569]">
                        Cached
                      </span>
                    )}
                    {attempted && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-bold text-[#059669]">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Attempted
                      </span>
                    )}
                    {subjects.length > 0 && (
                      <>
                        <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
                        <span className="text-xs text-[#64748B]">{subjects.join(', ')}</span>
                      </>
                    )}
                  </div>
                  <h2 className="font-display text-base font-bold text-[#0F172A] lg:text-lg">
                    {paper.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#64748B] font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      {paper.questions.length} Qs
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {durText}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Percent className="h-3.5 w-3.5" aria-hidden="true" />
                      {formatMarkingLabel(paper)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onStartPaper(paper)}
                    className="paper-btn-obsidian inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full bg-[#2563EB] px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-[#1E3A8A] whitespace-nowrap md:min-h-[40px] lg:min-h-[42px] lg:px-5 lg:py-2.5 lg:text-sm"
                  >
                    Start Test
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete paper ${paper.title}`}
                    onClick={() => onRequestDeletePaper(paper)}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#FEE2E2] bg-white text-[#EF4444] transition-colors hover:bg-[#FEF2F2] md:h-10 md:w-10 lg:h-11 lg:w-11"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
