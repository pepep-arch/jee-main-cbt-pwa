import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Eye,
  EyeOff,
  FileJson2,
  Loader2,
  MailCheck,
  MessageSquarePlus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import type {
  DeveloperNotification,
  PublicPaperCategory,
  PublicPaperEntry,
  PyqCatalogEntry,
  TestPaper,
  UserRequestItem,
  UserRequestStatus,
} from '../types/exam';
import {
  PUBLIC_PAPER_CHUNK_CHARS,
  PUBLIC_PAPER_INLINE_LIMIT_BYTES,
  estimateByteSize,
} from '../utils/cloudSync';
import {
  deriveBulkPaperMetadata,
  formatFileSizeCompact,
} from '../utils/bulkPaperMeta';
import { inspectTestPaperJson } from '../utils/paperValidator';
import { validateAndNormalizePaper } from '../utils/scoring';
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  MAINTENANCE_ETA_MAX_LENGTH,
  MAINTENANCE_MESSAGE_MAX_LENGTH,
  MIN_SUPPORTED_VERSION_MAX_LENGTH,
  sanitizeMinSupportedVersion,
  type MaintenanceStatus,
} from '../utils/maintenance';
import { getAppVersion } from '../utils/appVersion';
import { friendlyFirestoreError } from '../utils/firestoreErrors';

type BulkItemStatus = 'ready' | 'uploading' | 'published' | 'error';

interface BulkQueueItem {
  id: string;
  filename: string;
  fileSizeBytes: number;
  title: string;
  year: number;
  session: string;
  shift: string;
  shiftLabel: string;
  questionCount: number;
  willChunk: boolean;
  estChunks: number;
  paper: TestPaper | null;
  status: BulkItemStatus;
  error?: string;
}

interface DeveloperAdminPanelProps {
  adminEmail: string;
  emailVerified: boolean;
  publicPapers: PublicPaperEntry[];
  pyqCatalog: PyqCatalogEntry[];
  notifications: DeveloperNotification[];
  pyqCatalogIsLive: boolean;
  notificationsAreLive: boolean;
  onResendVerification: () => Promise<void>;
  onPublishPublicPaper: (params: {
    category: PublicPaperCategory;
    year: number;
    shiftLabel: string;
    title: string;
    badge: string;
    paper: TestPaper;
    alsoNotify: boolean;
    onProgress?: (label: string) => void;
  }) => Promise<void>;
  onTogglePublicPaperHidden: (entry: PublicPaperEntry) => Promise<void>;
  onDeletePublicPaper: (entry: PublicPaperEntry) => Promise<void>;
  onDeletePyq: (pyqId: string) => Promise<void>;
  onPublishNotification: (params: {
    badge: DeveloperNotification['badge'];
    title: string;
    body: string;
  }) => Promise<void>;
  onDeleteNotification: (notifId: string) => Promise<void>;
  userRequests: UserRequestItem[];
  userRequestsLoading: boolean;
  onRefreshUserRequests: () => Promise<void>;
  onUpdateUserRequestStatus: (params: {
    requestId: string;
    status: UserRequestStatus;
    adminNote?: string;
  }) => Promise<void>;
  onDeleteUserRequest: (requestId: string) => Promise<void>;
  maintenanceStatus: MaintenanceStatus;
  maintenanceEnvOverride?: boolean;
  onSaveMaintenanceStatus: (params: {
    maintenanceMode: boolean;
    message: string;
    eta?: string;
    minSupportedVersion?: string;
  }) => Promise<void>;
}

const REQUEST_STATUS_STYLE: Record<UserRequestStatus, { label: string; className: string }> = {
  open: { label: 'Open', className: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]' },
  planned: { label: 'Planned', className: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]' },
  done: { label: 'Done', className: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]' },
  declined: { label: 'Closed', className: 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]' },
};

const ADMIN_YEARS = [2027, 2026, 2025, 2024, 2023, 2022, 2021, 2020];

export const DeveloperAdminPanel: React.FC<DeveloperAdminPanelProps> = ({
  adminEmail,
  emailVerified,
  publicPapers,
  pyqCatalog,
  notifications,
  pyqCatalogIsLive,
  notificationsAreLive,
  onResendVerification,
  onPublishPublicPaper,
  onTogglePublicPaperHidden,
  onDeletePublicPaper,
  onDeletePyq,
  onPublishNotification,
  onDeleteNotification,
  userRequests,
  userRequestsLoading,
  onRefreshUserRequests,
  onUpdateUserRequestStatus,
  onDeleteUserRequest,
  maintenanceStatus,
  maintenanceEnvOverride = false,
  onSaveMaintenanceStatus,
}) => {
  const [tab, setTab] = useState<'paper' | 'notif' | 'manage' | 'requests'>('paper');
  const [maintEnabled, setMaintEnabled] = useState<boolean>(maintenanceStatus.maintenanceMode);
  const [maintMessage, setMaintMessage] = useState<string>(
    maintenanceStatus.message || DEFAULT_MAINTENANCE_MESSAGE
  );
  const [maintEta, setMaintEta] = useState<string>(maintenanceStatus.eta ?? '');
  const [maintMinVersion, setMaintMinVersion] = useState<string>(
    maintenanceStatus.minSupportedVersion ?? ''
  );
  const [maintDirty, setMaintDirty] = useState<boolean>(false);
  const [maintSaving, setMaintSaving] = useState<boolean>(false);
  const [maintFeedback, setMaintFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const currentAppVersion = getAppVersion();
  const [requestFilter, setRequestFilter] = useState<'all' | 'open' | 'qp' | 'feature'>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<string, UserRequestStatus>>({});
  const [busy, setBusy] = useState(false);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [status, setStatus] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  React.useEffect(() => {
    if (maintDirty) return;
    setMaintEnabled(maintenanceStatus.maintenanceMode);
    setMaintMessage(maintenanceStatus.message || DEFAULT_MAINTENANCE_MESSAGE);
    setMaintEta(maintenanceStatus.eta ?? '');
    setMaintMinVersion(maintenanceStatus.minSupportedVersion ?? '');
  }, [
    maintDirty,
    maintenanceStatus.maintenanceMode,
    maintenanceStatus.message,
    maintenanceStatus.eta,
    maintenanceStatus.minSupportedVersion,
  ]);

  const handleSaveMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    setMaintFeedback(null);
    const trimmedMinVersion = maintMinVersion.trim();
    if (trimmedMinVersion && !sanitizeMinSupportedVersion(trimmedMinVersion)) {
      setMaintFeedback({
        type: 'error',
        text: 'Minimum version must look like 1.1.0 (digits and dots, optional v prefix).',
      });
      return;
    }
    setMaintSaving(true);
    try {
      await onSaveMaintenanceStatus({
        maintenanceMode: maintEnabled,
        message: maintMessage.trim() || DEFAULT_MAINTENANCE_MESSAGE,
        eta: maintEta.trim() || undefined,
        minSupportedVersion: trimmedMinVersion || undefined,
      });
      setMaintDirty(false);
      setMaintFeedback({
        type: 'success',
        text: maintEnabled
          ? 'Maintenance Mode is now ON for all non-admin users.'
          : trimmedMinVersion
            ? `App is LIVE (minimum version ${trimmedMinVersion} enforced).`
            : 'App is now LIVE for all users.',
      });
    } catch (err) {
      setMaintFeedback({
        type: 'error',
        text: formatPublishError(err),
      });
    } finally {
      setMaintSaving(false);
    }
  };

  // Paper upload state
  const [category, setCategory] = useState<PublicPaperCategory>('pyq');
  const [year, setYear] = useState<number>(2026);
  const [shiftLabel, setShiftLabel] = useState('Jan Shift 1');
  const [paperTitle, setPaperTitle] = useState('');
  const [paperBadge, setPaperBadge] = useState('OFFICIAL');
  const [alsoNotify, setAlsoNotify] = useState(true);
  const [parsedPaper, setParsedPaper] = useState<TestPaper | null>(null);
  const [parsedBytes, setParsedBytes] = useState<number>(0);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [bulkQueue, setBulkQueue] = useState<BulkQueueItem[]>([]);
  const [bulkProgress, setBulkProgress] = useState<{
    current: number;
    total: number;
    activeFile: string;
  } | null>(null);
  const [bulkSummary, setBulkSummary] = useState<{
    published: number;
    total: number;
    failed: number;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Notification post state
  const [notifBadge, setNotifBadge] = useState<DeveloperNotification['badge']>('NEW PYQ');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');

  // Inline delete confirm state
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: 'public_paper' | 'pyq' | 'notif' | 'request' | 'bulk_public_pyqs' | 'bulk_legacy_pyqs';
    id: string;
    label: string;
    entry?: PublicPaperEntry;
    count?: number;
  } | null>(null);

  const publishedPyqs = publicPapers.filter((p) => p.category === 'pyq');

  const openRequestsCount = userRequests.filter((r) => r.status === 'open').length;
  const filteredRequests = userRequests.filter((r) => {
    if (requestFilter === 'open') return r.status === 'open';
    if (requestFilter === 'qp') return r.kind === 'qp';
    if (requestFilter === 'feature') return r.kind === 'feature';
    return true;
  });

  const willChunk = parsedBytes > PUBLIC_PAPER_INLINE_LIMIT_BYTES;
  const estChunks = willChunk ? Math.ceil(parsedBytes / PUBLIC_PAPER_CHUNK_CHARS) : 0;

  const isBulkMode = bulkQueue.length > 0;
  const readyBulkItems = bulkQueue.filter((item) => item.status === 'ready' && item.paper);

  const clearBulkQueue = () => {
    setBulkQueue([]);
    setBulkProgress(null);
    setBulkSummary(null);
    setFileError(null);
    setAlsoNotify(true);
  };

  const handlePaperFiles = async (fileList: FileList | File[] | null | undefined) => {
    const files = fileList ? Array.from(fileList) : [];
    if (files.length === 0) return;

    setStatus(null);
    setBulkSummary(null);
    setBulkProgress(null);
    setFileError(null);

    // Single file: preserve existing editable Title / Year / Shift form
    if (files.length === 1) {
      setBulkQueue([]);
      setParsedPaper(null);
      setParsedBytes(0);
      const file = files[0];
      try {
        const text = await file.text();
        const raw = JSON.parse(text);
        const normalized = validateAndNormalizePaper(raw);
        const bytes = estimateByteSize(normalized);
        setParsedPaper(normalized);
        setParsedBytes(bytes);
        setPaperTitle(normalized.title || `JEE Main ${year} — ${shiftLabel}`);
      } catch (err) {
        setFileError(err instanceof Error ? err.message : 'Invalid test paper file.');
      }
      return;
    }

    // Multiple files: upfront validate & enter Bulk Publish Queue mode
    setParsedPaper(null);
    setParsedBytes(0);
    setBusy(true);
    setProgressLabel(`Validating ${files.length} files...`);

    const items: BulkQueueItem[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setProgressLabel(`Validating ${i + 1} of ${files.length}...`);
      try {
        const text = await file.text();
        const check = inspectTestPaperJson(text, file.size);
        if (!check.ok || !check.normalizedPaper) {
          const firstErr = check.errors[0];
          const errMsg = firstErr
            ? `${firstErr.location}: ${firstErr.message}`
            : 'Invalid test paper file.';
          items.push({
            id: `${file.name}-${file.size}-${i}-${Date.now()}`,
            filename: file.name,
            fileSizeBytes: file.size,
            title: file.name.replace(/\.json$/i, ''),
            year,
            session: '',
            shift: '',
            shiftLabel: shiftLabel.trim() || 'Official Shift',
            questionCount: 0,
            willChunk: false,
            estChunks: 0,
            paper: null,
            status: 'error',
            error: errMsg,
          });
          continue;
        }

        const normalized = check.normalizedPaper;
        const estimatedBytes = estimateByteSize(normalized);
        const needsChunk = estimatedBytes > PUBLIC_PAPER_INLINE_LIMIT_BYTES;
        const chunks = needsChunk ? Math.ceil(estimatedBytes / PUBLIC_PAPER_CHUNK_CHARS) : 0;
        const derived = deriveBulkPaperMetadata({
          paper: normalized,
          filename: file.name,
          fallbackYear: year,
          fallbackShiftLabel: shiftLabel,
          category,
        });

        items.push({
          id: `${file.name}-${file.size}-${i}-${Date.now()}`,
          filename: file.name,
          fileSizeBytes: estimatedBytes,
          title: derived.title,
          year: derived.year,
          session: derived.session,
          shift: derived.shift,
          shiftLabel: derived.shiftLabel,
          questionCount: normalized.questions.length,
          willChunk: needsChunk,
          estChunks: chunks,
          paper: normalized,
          status: 'ready',
        });
      } catch (err) {
        items.push({
          id: `${file.name}-${file.size}-${i}-${Date.now()}`,
          filename: file.name,
          fileSizeBytes: file.size,
          title: file.name.replace(/\.json$/i, ''),
          year,
          session: '',
          shift: '',
          shiftLabel: shiftLabel.trim() || 'Official Shift',
          questionCount: 0,
          willChunk: false,
          estChunks: 0,
          paper: null,
          status: 'error',
          error: err instanceof Error ? err.message : 'Failed to read file.',
        });
      }
    }

    setBulkQueue(items);
    if (items.length > 0) setAlsoNotify(false);
    setBusy(false);
    setProgressLabel(null);
  };

  const formatPublishError = (err: unknown): string => {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const code =
      err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
        ? (err as { code: string }).code
        : undefined;
    try {
      const parsed = JSON.parse(rawMsg) as { error?: string; operationType?: string; path?: string };
      if (parsed && typeof parsed === 'object' && typeof parsed.error === 'string') {
        const opCtx = parsed.operationType && parsed.path ? ` (${parsed.operationType} ${parsed.path})` : '';
        return `${friendlyFirestoreError(new Error(parsed.error))}${opCtx}`;
      }
    } catch {
      // Not a JSON-wrapped FirestoreErrorInfo
    }
    const friendly = friendlyFirestoreError(err);
    if (friendly !== rawMsg.trim()) {
      return code ? `${friendly} [${code}]` : friendly;
    }
    if (code && !rawMsg.toLowerCase().includes(code.toLowerCase())) {
      return `[${code}] ${rawMsg}`;
    }
    return rawMsg || 'Failed to publish paper.';
  };

  const handleBulkPublish = async () => {
    const queueSnapshot = bulkQueue;
    const toPublish = queueSnapshot.filter((item) => item.status === 'ready' && item.paper);
    if (toPublish.length === 0) return;

    setStatus(null);
    setBulkSummary(null);
    setBusy(true);

    let publishedCount = queueSnapshot.filter((item) => item.status === 'published').length;
    let failedCount = queueSnapshot.filter((item) => item.status === 'error').length;
    let lastError = '';

    for (let i = 0; i < toPublish.length; i++) {
      const item = toPublish[i];
      if (!item.paper) continue;

      setBulkProgress({
        current: i + 1,
        total: toPublish.length,
        activeFile: item.filename,
      });
      setProgressLabel(`Publishing ${i + 1} of ${toPublish.length}...`);
      setBulkQueue((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, status: 'uploading', error: undefined } : row))
      );

      try {
        await onPublishPublicPaper({
          category,
          year: item.year,
          shiftLabel:
            item.shiftLabel || (category === 'pyq' ? 'Official Shift' : 'Test Series'),
          title: item.title,
          badge: paperBadge.trim() || (category === 'pyq' ? 'OFFICIAL' : 'PUBLIC MOCK'),
          paper: item.paper,
          alsoNotify,
          onProgress: (lbl) => setProgressLabel(`${i + 1}/${toPublish.length} · ${lbl}`),
        });
        publishedCount += 1;
        setBulkQueue((prev) =>
          prev.map((row) => (row.id === item.id ? { ...row, status: 'published' } : row))
        );
      } catch (err) {
        failedCount += 1;
        const msg = formatPublishError(err);
        lastError = msg;
        setBulkQueue((prev) =>
          prev.map((row) => (row.id === item.id ? { ...row, status: 'error', error: msg } : row))
        );
      }
    }

    const total = queueSnapshot.length;
    setBulkSummary({ published: publishedCount, total, failed: failedCount });
    setStatus({
      type: failedCount > 0 ? (publishedCount === 0 ? 'error' : 'warning') : 'success',
      text:
        failedCount > 0
          ? `Published ${publishedCount} of ${total} papers (${failedCount} failed). ${lastError}`
          : `Published ${publishedCount} of ${total} papers to ${category === 'pyq' ? 'Tests → PYQs' : 'Tests → Cloud'}.`,
    });
    setBulkProgress(null);
    setProgressLabel(null);
    setBusy(false);
  };

  const handlePublishSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBulkMode) {
      await handleBulkPublish();
      return;
    }
    setStatus(null);
    if (!parsedPaper) {
      setStatus({ type: 'error', text: 'Upload a valid test paper .json file first.' });
      return;
    }
    if (!paperTitle.trim()) {
      setStatus({ type: 'error', text: 'Enter a Display Title for the paper.' });
      return;
    }
    setBusy(true);
    setProgressLabel('Preparing upload...');
    try {
      await onPublishPublicPaper({
        category,
        year,
        shiftLabel: shiftLabel.trim() || (category === 'pyq' ? 'Official Shift' : 'Test Series'),
        title: paperTitle.trim(),
        badge: paperBadge.trim() || (category === 'pyq' ? 'OFFICIAL' : 'PUBLIC MOCK'),
        paper: parsedPaper,
        alsoNotify,
        onProgress: (lbl) => setProgressLabel(lbl),
      });
      setStatus({
        type: 'success',
        text: `Published "${paperTitle.trim()}" to ${category === 'pyq' ? 'Tests → PYQs' : 'Tests → Cloud (Public Papers)'}${willChunk ? ' (split into parts)' : ''}.`,
      });
      setParsedPaper(null);
      setParsedBytes(0);
      setPaperTitle('');
    } catch (err) {
      setStatus({
        type: 'error',
        text: formatPublishError(err),
      });
    } finally {
      setBusy(false);
      setProgressLabel(null);
    }
  };

  const handlePublishNotifSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);
    if (!notifTitle.trim() || !notifBody.trim()) {
      setStatus({ type: 'error', text: 'Enter both a notification title and message body.' });
      return;
    }
    setBusy(true);
    try {
      await onPublishNotification({
        badge: notifBadge,
        title: notifTitle.trim(),
        body: notifBody.trim(),
      });
      setStatus({
        type: 'success',
        text: `Posted "${notifTitle.trim()}" to Developer Updates.`,
      });
      setNotifTitle('');
      setNotifBody('');
    } catch (err) {
      setStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to post notification.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleHidden = async (entry: PublicPaperEntry) => {
    setBusy(true);
    setStatus(null);
    try {
      await onTogglePublicPaperHidden(entry);
      setStatus({
        type: 'success',
        text: entry.isHidden
          ? `"${entry.title}" is now visible to everyone.`
          : `"${entry.title}" is now hidden from students.`,
      });
    } catch (err) {
      setStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update paper visibility.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setBusy(true);
    setStatus(null);
    setProgressLabel(null);
    try {
      if (confirmDelete.kind === 'bulk_public_pyqs') {
        const targets = publicPapers.filter((p) => p.category === 'pyq');
        let deleted = 0;
        let failed = 0;
        let lastError = '';
        for (let i = 0; i < targets.length; i++) {
          const item = targets[i];
          setProgressLabel(`Deleting ${i + 1} of ${targets.length} PYQs...`);
          try {
            await onDeletePublicPaper(item);
            deleted += 1;
          } catch (err) {
            failed += 1;
            lastError = formatPublishError(err);
          }
        }
        setStatus({
          type: failed > 0 ? (deleted === 0 ? 'error' : 'warning') : 'success',
          text:
            failed > 0
              ? `Deleted ${deleted} of ${targets.length} PYQs (${failed} failed). ${lastError}`.trim()
              : `Deleted ${deleted} of ${targets.length} PYQs`,
        });
      } else if (confirmDelete.kind === 'bulk_legacy_pyqs') {
        const targets = [...pyqCatalog];
        let deleted = 0;
        let failed = 0;
        let lastError = '';
        for (let i = 0; i < targets.length; i++) {
          const item = targets[i];
          setProgressLabel(`Deleting ${i + 1} of ${targets.length} PYQs...`);
          try {
            await onDeletePyq(item.id);
            deleted += 1;
          } catch (err) {
            failed += 1;
            lastError = formatPublishError(err);
          }
        }
        setStatus({
          type: failed > 0 ? (deleted === 0 ? 'error' : 'warning') : 'success',
          text:
            failed > 0
              ? `Deleted ${deleted} of ${targets.length} PYQs (${failed} failed). ${lastError}`.trim()
              : `Deleted ${deleted} of ${targets.length} PYQs`,
        });
      } else if (confirmDelete.kind === 'public_paper' && confirmDelete.entry) {
        await onDeletePublicPaper(confirmDelete.entry);
        setStatus({ type: 'success', text: `Deleted "${confirmDelete.label}".` });
      } else if (confirmDelete.kind === 'pyq') {
        await onDeletePyq(confirmDelete.id);
        setStatus({ type: 'success', text: `Deleted PYQ "${confirmDelete.label}".` });
      } else if (confirmDelete.kind === 'request') {
        await onDeleteUserRequest(confirmDelete.id);
        setStatus({ type: 'success', text: `Deleted request "${confirmDelete.label}".` });
      } else {
        await onDeleteNotification(confirmDelete.id);
        setStatus({ type: 'success', text: `Deleted update "${confirmDelete.label}".` });
      }
      setConfirmDelete(null);
    } catch (err) {
      setStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'Delete failed.',
      });
    } finally {
      setProgressLabel(null);
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Developer Admin Panel"
      className="app-card overflow-hidden rounded-3xl border border-[#BFDBFE] bg-white p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB]">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-base font-bold text-[#0F172A]">Developer Admin</h2>
            <p className="truncate max-w-[220px] text-[11px] text-[#64748B]">{adminEmail}</p>
          </div>
        </div>
        <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-[#2563EB]">
          ADMIN ONLY
        </span>
      </div>

      {!emailVerified && (
        <div className="flex flex-col gap-2 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
            <span>
              Verify your email to enable live admin publishing (required by cloud security rules).
            </span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onResendVerification()}
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl border border-[#FCD34D] bg-white px-3 py-1.5 text-xs font-semibold text-[#B45309] hover:bg-[#FEF3C7]"
          >
            <MailCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Send Verification
          </button>
        </div>
      )}

      {/* Maintenance Mode Control Card */}
      <form
        onSubmit={(e) => void handleSaveMaintenance(e)}
        aria-label="Maintenance Mode Controls"
        className="rounded-2xl border border-[#E8E6E0] bg-[#FAFAF8] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                maintenanceStatus.maintenanceMode || maintenanceEnvOverride
                  ? 'bg-[#FEF3C7] text-[#B45309]'
                  : 'bg-[#ECFDF5] text-[#047857]'
              }`}
            >
              <Wrench className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold text-[#0F172A]">Maintenance Mode</h3>
              <p className="text-[11px] text-[#64748B]">
                Blocks non-admins on launch or while online (admin always bypasses)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-wide ${
                maintenanceStatus.maintenanceMode || maintenanceEnvOverride
                  ? 'border border-[#FDE68A] bg-[#FEF3C7] text-[#B45309]'
                  : 'border border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]'
              }`}
            >
              {maintenanceStatus.maintenanceMode || maintenanceEnvOverride
                ? 'MAINTENANCE ON'
                : 'LIVE'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={maintEnabled}
              aria-label="Toggle Maintenance Mode"
              disabled={maintSaving}
              onClick={() => {
                setMaintEnabled((prev) => !prev);
                setMaintDirty(true);
                setMaintFeedback(null);
              }}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
                maintEnabled ? 'bg-[#D97706]' : 'bg-[#CBD5E1]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                  maintEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {maintenanceEnvOverride && (
          <p className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[11px] font-medium text-[#92400E]">
            Build-time override <span className="font-mono font-bold">VITE_MAINTENANCE_MODE=true</span> is active. Set it to <span className="font-mono">false</span> and rebuild to fully reopen access.
          </p>
        )}

        <label className="block text-xs font-semibold text-[#475569]">
          Maintenance Message
          <textarea
            rows={2}
            maxLength={MAINTENANCE_MESSAGE_MAX_LENGTH}
            value={maintMessage}
            disabled={maintSaving}
            onChange={(e) => {
              setMaintMessage(e.target.value);
              setMaintDirty(true);
            }}
            placeholder={DEFAULT_MAINTENANCE_MESSAGE}
            className="mt-1 w-full rounded-xl border border-[#E8E6E0] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none disabled:opacity-60"
          />
        </label>

        <label className="block text-xs font-semibold text-[#475569]">
          Estimated Return (ETA) <span className="font-normal text-[#94A3B8]">(optional)</span>
          <input
            type="text"
            maxLength={MAINTENANCE_ETA_MAX_LENGTH}
            value={maintEta}
            disabled={maintSaving}
            onChange={(e) => {
              setMaintEta(e.target.value);
              setMaintDirty(true);
            }}
            placeholder="e.g. Back in 30 mins"
            className="mt-1 w-full rounded-xl border border-[#E8E6E0] bg-white px-3 py-2 font-mono text-xs text-[#0F172A] focus:border-[#4F46E5] focus:outline-none disabled:opacity-60"
          />
        </label>

        <label className="block text-xs font-semibold text-[#475569]">
          Minimum Supported Version{' '}
          <span className="font-normal text-[#94A3B8]">
            (optional · current build v{currentAppVersion})
          </span>
          <input
            type="text"
            maxLength={MIN_SUPPORTED_VERSION_MAX_LENGTH}
            value={maintMinVersion}
            disabled={maintSaving}
            onChange={(e) => {
              setMaintMinVersion(e.target.value);
              setMaintDirty(true);
            }}
            placeholder={`e.g. ${currentAppVersion}`}
            className="mt-1 w-full rounded-xl border border-[#E8E6E0] bg-white px-3 py-2 font-mono text-xs text-[#0F172A] focus:border-[#4F46E5] focus:outline-none disabled:opacity-60"
          />
          <span className="mt-1 block text-[11px] font-normal text-[#64748B]">
            Leave blank to allow all app versions. Older builds that verify online will be asked to update.
          </span>
        </label>

        {maintFeedback && (
          <div
            role="status"
            className={`flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-medium ${
              maintFeedback.type === 'success'
                ? 'border border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                : 'border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
            }`}
          >
            {maintFeedback.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#059669]" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#DC2626]" aria-hidden="true" />
            )}
            <span>{maintFeedback.text}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={maintSaving || !emailVerified}
          className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#4F46E5] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-55"
        >
          {maintSaving ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{maintSaving ? 'Saving…' : 'Save & Apply'}</span>
        </button>
      </form>

      {/* Segmented Admin Tabs */}
      <div className="grid grid-cols-4 gap-1 rounded-2xl bg-[#EEF2F8] p-1" role="tablist">
        {(
          [
            { id: 'paper', label: 'Paper' },
            { id: 'notif', label: 'Update' },
            { id: 'manage', label: 'Manage' },
            { id: 'requests', label: 'Requests' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => {
              setTab(item.id);
              setStatus(null);
              setConfirmDelete(null);
            }}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1 truncate rounded-xl px-1 text-[11px] font-semibold transition-all whitespace-nowrap sm:px-2 sm:text-xs ${
              tab === item.id
                ? 'bg-white text-[#2563EB] shadow-2xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <span>{item.label}</span>
            {item.id === 'requests' && openRequestsCount > 0 && (
              <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2563EB] px-1 text-[9px] font-bold text-white tabular-nums">
                {openRequestsCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {status && (
        <div
          role="status"
          className={`flex items-start gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-medium ${
            status.type === 'success'
              ? 'border border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
              : status.type === 'warning'
                ? 'border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                : 'border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
          }`}
        >
          {status.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
          ) : status.type === 'warning' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
          )}
          <span>{status.text}</span>
        </div>
      )}

      {/* Tab 1: Publish Any Public Paper (PYQ or Public Mock / Test Series) */}
      {tab === 'paper' && (
        <form onSubmit={handlePublishSubmit} className="space-y-3">
          {/* Category Picker */}
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#EEF2F8] p-1" role="group" aria-label="Publish category">
            <button
              type="button"
              aria-pressed={category === 'pyq'}
              onClick={() => {
                setCategory('pyq');
                setPaperBadge('OFFICIAL');
                setBulkQueue((prev) =>
                  prev.map((item) => {
                    if (!item.paper || item.status === 'published') return item;
                    const derived = deriveBulkPaperMetadata({
                      paper: item.paper,
                      filename: item.filename,
                      fallbackYear: year,
                      fallbackShiftLabel: shiftLabel,
                      category: 'pyq',
                    });
                    return { ...item, ...derived };
                  })
                );
              }}
              className={`min-h-[36px] rounded-xl px-2 text-xs font-semibold transition-all ${
                category === 'pyq' ? 'bg-white text-[#2563EB] shadow-2xs' : 'text-[#64748B]'
              }`}
            >
              PYQ (Tests → PYQs)
            </button>
            <button
              type="button"
              aria-pressed={category === 'public_mock'}
              onClick={() => {
                setCategory('public_mock');
                setPaperBadge('TEST SERIES');
                setBulkQueue((prev) =>
                  prev.map((item) => {
                    if (!item.paper || item.status === 'published') return item;
                    const derived = deriveBulkPaperMetadata({
                      paper: item.paper,
                      filename: item.filename,
                      fallbackYear: year,
                      fallbackShiftLabel: shiftLabel,
                      category: 'public_mock',
                    });
                    return { ...item, ...derived };
                  })
                );
              }}
              className={`min-h-[36px] rounded-xl px-2 text-xs font-semibold transition-all ${
                category === 'public_mock' ? 'bg-white text-[#2563EB] shadow-2xs' : 'text-[#64748B]'
              }`}
            >
              Public Mock / Series
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-[#64748B]">
              {isBulkMode ? 'Fallback Year' : 'Year'}
              <select
                value={year}
                disabled={busy}
                onChange={(e) => setYear(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-base sm:text-sm text-[#0F172A] disabled:opacity-60"
              >
                {ADMIN_YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-[#64748B]">
              Badge
              <select
                value={paperBadge}
                disabled={busy}
                onChange={(e) => setPaperBadge(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-base sm:text-sm text-[#0F172A] disabled:opacity-60"
              >
                <option value="OFFICIAL">OFFICIAL</option>
                <option value="TEST SERIES">TEST SERIES</option>
                <option value="GRAND TEST">GRAND TEST</option>
                <option value="PART TEST">PART TEST</option>
                <option value="MEMORY BASED">MEMORY BASED</option>
                <option value="PUBLIC MOCK">PUBLIC MOCK</option>
              </select>
            </label>
          </div>

          {!isBulkMode && (
            <>
              <label className="block text-xs font-semibold text-[#64748B]">
                {category === 'pyq' ? 'Shift Label' : 'Series / Subtitle'}
                <input
                  type="text"
                  value={shiftLabel}
                  onChange={(e) => setShiftLabel(e.target.value)}
                  placeholder={category === 'pyq' ? 'e.g. Jan Shift 1' : 'e.g. Full Syllabus Mock'}
                  className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-base sm:text-sm text-[#0F172A]"
                />
              </label>

              <label className="block text-xs font-semibold text-[#64748B]">
                Display Title
                <input
                  type="text"
                  required
                  value={paperTitle}
                  onChange={(e) => setPaperTitle(e.target.value)}
                  placeholder={category === 'pyq' ? 'e.g. JEE Main 2026 — Jan Shift 1' : 'e.g. GTM-34 Full Mock'}
                  className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-base sm:text-sm text-[#0F172A]"
                />
              </label>
            </>
          )}

          {/* File Picker & Dropzone (Single or Multi-File) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!busy) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (busy) return;
              void handlePaperFiles(e.dataTransfer.files);
            }}
          >
            <input
              ref={fileRef}
              type="file"
              multiple
              accept=".json,application/json"
              className="hidden"
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                const files = e.target.files ? Array.from(e.target.files) : [];
                e.target.value = '';
                void handlePaperFiles(files);
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className={`flex min-h-[52px] w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed px-4 py-3 text-center text-xs font-semibold transition-colors disabled:opacity-60 ${
                isDragging
                  ? 'border-[#1E3A8A] bg-[#EFF6FF] text-[#1E3A8A]'
                  : 'border-[#93C5FD] bg-[#F8FBFF] text-[#2563EB] hover:bg-[#EFF6FF]'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                {isBulkMode
                  ? 'Replace Selection (Pick 1 or Multiple .json)'
                  : parsedPaper
                    ? 'Replace or Select Multiple (.json)'
                    : 'Choose or Drop 1 or Multiple Papers (.json)'}
              </span>
              <span className="text-[10px] font-medium text-[#64748B]">
                Select 2+ files to open the Bulk Publish Queue with auto-filled details
              </span>
            </button>

            {fileError && <p className="mt-1.5 text-xs font-medium text-[#DC2626]">{fileError}</p>}

            {/* Single-file ready summary */}
            {!isBulkMode && parsedPaper && (
              <div className="mt-2 flex items-center gap-2 rounded-xl bg-[#ECFDF5] px-3 py-2 text-xs text-[#065F46]">
                <FileJson2 className="h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
                <span className="min-w-0 truncate font-medium">
                  Ready: {parsedPaper.questions.length} Qs ·{' '}
                  {parsedPaper.durationMinutes ? `${parsedPaper.durationMinutes} min` : 'Untimed'} ·{' '}
                  {parsedPaper.totalMarks} marks · {formatFileSizeCompact(parsedBytes)}
                  {willChunk ? ` · split into ${estChunks} parts` : ''}
                </span>
              </div>
            )}

            {/* Bulk Publish Queue View */}
            {isBulkMode && (
              <div className="mt-3 min-w-0 space-y-2.5 rounded-2xl border border-[#DCE5F2] bg-[#F8FBFF] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0F172A]">
                      Bulk Publish Queue ({bulkQueue.length} files)
                    </p>
                    <p className="text-[10px] text-[#64748B]">
                      {readyBulkItems.length} ready ·{' '}
                      {bulkQueue.filter((i) => i.status === 'published').length} published ·{' '}
                      {bulkQueue.filter((i) => i.status === 'error').length} error
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {!busy && bulkQueue.some((i) => i.status === 'error' && i.paper) && (
                      <button
                        type="button"
                        onClick={() => {
                          setBulkSummary(null);
                          setBulkQueue((prev) =>
                            prev.map((row) =>
                              row.status === 'error' && row.paper
                                ? { ...row, status: 'ready', error: undefined }
                                : row
                            )
                          );
                        }}
                        className="shrink-0 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1 text-[11px] font-semibold text-[#92400E] hover:bg-[#FEF3C7]"
                      >
                        Retry Failed
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={clearBulkQueue}
                      className="shrink-0 rounded-lg border border-[#DCE5F2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#475569] hover:bg-[#F1F5F9] disabled:opacity-50"
                    >
                      Clear Queue
                    </button>
                  </div>
                </div>

                {/* Live Sequential Progress Bar */}
                {bulkProgress && (
                  <div className="space-y-1.5 rounded-xl border border-[#BFDBFE] bg-white p-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#1E3A8A]">
                      <span className="truncate">
                        Publishing {bulkProgress.current} of {bulkProgress.total}…
                      </span>
                      <span className="shrink-0 font-mono tabular-nums">
                        {Math.round((bulkProgress.current / bulkProgress.total) * 100)}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                      <div
                        className="h-full rounded-full bg-[#2563EB] transition-all duration-300"
                        style={{
                          width: `${Math.min(100, Math.round((bulkProgress.current / bulkProgress.total) * 100))}%`,
                        }}
                      />
                    </div>
                    <p className="truncate text-[10px] text-[#64748B]">{bulkProgress.activeFile}</p>
                  </div>
                )}

                {/* Completion Summary Banner */}
                {bulkSummary && !bulkProgress && (
                  <div
                    role="status"
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      bulkSummary.failed > 0 && bulkSummary.published === 0
                        ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                        : bulkSummary.failed > 0
                          ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                          : 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                    }`}
                  >
                    <span>
                      Published {bulkSummary.published} of {bulkSummary.total} papers
                      {bulkSummary.failed > 0 ? ` · ${bulkSummary.failed} failed` : ''}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {bulkQueue.some((i) => i.status === 'error' && i.paper) && (
                        <button
                          type="button"
                          onClick={() => {
                            setBulkSummary(null);
                            setBulkQueue((prev) =>
                              prev.map((row) =>
                                row.status === 'error' && row.paper
                                  ? { ...row, status: 'ready', error: undefined }
                                  : row
                              )
                            );
                          }}
                          className="rounded-lg border border-[#FDE68A] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#92400E] hover:bg-[#FEF3C7]"
                        >
                          Retry Failed
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={clearBulkQueue}
                        className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] shadow-2xs hover:bg-[#F8FAFC]"
                      >
                        Clear Queue
                      </button>
                    </div>
                  </div>
                )}

                {/* Queue Rows (Mobile-Safe, Zero Horizontal Overflow) */}
                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
                  {bulkQueue.map((item) => (
                    <div
                      key={item.id}
                      className="min-w-0 rounded-xl border border-[#E6ECF5] bg-white px-3 py-2 space-y-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-[#0F172A]">{item.title}</p>
                          <p className="truncate text-[10px] text-[#64748B]">{item.filename}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {item.status === 'ready' && (
                            <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[10px] font-bold text-[#2563EB]">
                              Ready
                            </span>
                          )}
                          {item.status === 'uploading' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold text-[#B45309]">
                              <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
                              Uploading…
                            </span>
                          )}
                          {item.status === 'published' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-bold text-[#047857]">
                              <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                              Published
                            </span>
                          )}
                          {item.status === 'error' && (
                            <span className="rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-bold text-[#DC2626]">
                              Error
                            </span>
                          )}
                          {!busy && item.status !== 'uploading' && (
                            <button
                              type="button"
                              aria-label={`Remove ${item.filename}`}
                              onClick={() =>
                                setBulkQueue((prev) => prev.filter((row) => row.id !== item.id))
                              }
                              className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#475569]"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium text-[#475569]">
                        <span className="rounded-md bg-[#F1F5F9] px-1.5 py-0.5 font-mono">
                          {item.year}
                        </span>
                        {item.session && (
                          <span className="rounded-md bg-[#F1F5F9] px-1.5 py-0.5">
                            {item.session}
                          </span>
                        )}
                        {item.shiftLabel && (
                          <span className="rounded-md bg-[#F1F5F9] px-1.5 py-0.5 truncate max-w-[140px]">
                            {item.shiftLabel}
                          </span>
                        )}
                        {item.questionCount > 0 && (
                          <span className="font-mono">{item.questionCount} Qs</span>
                        )}
                        <span className="font-mono text-[#64748B]">
                          {formatFileSizeCompact(item.fileSizeBytes)}
                        </span>
                        {item.willChunk && (
                          <span className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-1.5 py-0.5 font-bold text-[#B45309]">
                            Split into {item.estChunks} parts
                          </span>
                        )}
                      </div>

                      {item.status === 'error' && item.error && (
                        <p className="break-words text-[10px] font-medium text-[#DC2626]">
                          Error: {item.error}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#334155]">
            <input
              type="checkbox"
              checked={alsoNotify}
              onChange={(e) => setAlsoNotify(e.target.checked)}
              className="h-4 w-4 rounded border-[#CBD5E1] accent-[#2563EB]"
            />
            <span>
              Also post a Developer Notification
              {isBulkMode ? ' (1 per published paper)' : ''}
            </span>
          </label>

          <button
            type="submit"
            disabled={
              busy ||
              !emailVerified ||
              (isBulkMode ? readyBulkItems.length === 0 : !parsedPaper)
            }
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {progressLabel
              ? progressLabel
              : isBulkMode
                ? `Publish All (${readyBulkItems.length})`
                : category === 'pyq'
                  ? 'Publish to Tests → PYQs'
                  : 'Publish to Public Papers'}
          </button>
        </form>
      )}

      {/* Tab 2: Post Developer Notification */}
      {tab === 'notif' && (
        <form onSubmit={handlePublishNotifSubmit} className="space-y-3">
          <div>
            <p className="text-xs font-semibold text-[#64748B]">Badge</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {(['NEW PYQ', 'FEATURE', 'UPDATE'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setNotifBadge(b)}
                  className={`rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                    notifBadge === b
                      ? b === 'NEW PYQ'
                        ? 'bg-[#2563EB] text-white'
                        : b === 'FEATURE'
                          ? 'bg-[#10B981] text-white'
                          : 'bg-[#0F172A] text-white'
                      : 'bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]'
                  }`}
                >
                  {b}
                </button>
              ))}
            </div>
          </div>

          <label className="block text-xs font-semibold text-[#64748B]">
            Title
            <input
              type="text"
              required
              maxLength={160}
              value={notifTitle}
              onChange={(e) => setNotifTitle(e.target.value)}
              placeholder="e.g. GTM-34 Full Mock Added"
              className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
            />
          </label>

          <label className="block text-xs font-semibold text-[#64748B]">
            Message Body
            <textarea
              required
              rows={3}
              maxLength={2000}
              value={notifBody}
              onChange={(e) => setNotifBody(e.target.value)}
              placeholder="Write a concise update for all students..."
              className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
            />
          </label>

          <button
            type="submit"
            disabled={busy || !emailVerified}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />}
            Broadcast Notification
          </button>
        </form>
      )}

      {/* Tab 3: Manage Live Published Papers & Notifications */}
      {tab === 'manage' && (
        <div className="space-y-4">
          {/* Public Papers (public_papers collection w/ Hide/Show + Delete) */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#64748B]">
                Published Papers ({publicPapers.length})
              </h3>
              {publishedPyqs.length > 0 && (
                <button
                  type="button"
                  disabled={busy || !emailVerified}
                  onClick={() =>
                    setConfirmDelete({
                      kind: 'bulk_public_pyqs',
                      id: 'bulk_public_pyqs',
                      label: `all ${publishedPyqs.length} PYQs`,
                      count: publishedPyqs.length,
                    })
                  }
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-xl border border-[#FEE2E2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#DC2626] transition-colors hover:bg-[#FEF2F2] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  Delete All PYQs
                </button>
              )}
            </div>
            {confirmDelete?.kind === 'bulk_public_pyqs' && (
              <div className="space-y-2.5 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-3.5">
                <p className="text-xs font-semibold text-[#991B1B]">
                  Permanently delete all {confirmDelete.count ?? publishedPyqs.length} PYQs for all
                  users?
                </p>
                {progressLabel && busy && (
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#B91C1C]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    {progressLabel}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDelete(null)}
                    className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConfirmDelete()}
                    className="rounded-xl bg-[#EF4444] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#DC2626] disabled:opacity-60"
                  >
                    {busy ? 'Deleting...' : 'Delete All'}
                  </button>
                </div>
              </div>
            )}
            {publicPapers.length === 0 ? (
              <p className="rounded-2xl bg-[#F8FAFC] p-3 text-xs text-[#64748B]">
                No published papers yet.
              </p>
            ) : (
              <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {publicPapers.map((entry) => (
                  <div key={entry.id} className="space-y-2">
                    <div
                      className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 ${
                        entry.isHidden ? 'border-[#E2E8F0] bg-[#F8FAFC] opacity-80' : 'border-[#E6ECF5]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-xs font-bold text-[#0F172A]">{entry.title}</p>
                          {entry.isHidden && (
                            <span className="rounded-full bg-[#E2E8F0] px-1.5 py-0.5 text-[10px] font-bold text-[#475569]">
                              Hidden
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#64748B]">
                          {entry.category === 'pyq' ? `PYQ ${entry.year}` : 'Public Mock'} ·{' '}
                          {entry.questionCount} Qs
                          {entry.isChunked ? ` · ${entry.chunkCount} parts` : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy || !emailVerified}
                          aria-label={entry.isHidden ? `Show ${entry.title}` : `Hide ${entry.title}`}
                          title={entry.isHidden ? 'Show to everyone' : 'Hide from users'}
                          onClick={() => void handleToggleHidden(entry)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#DCE5F2] bg-white text-[#475569] hover:bg-[#F1F5F9]"
                        >
                          {entry.isHidden ? (
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busy || !emailVerified}
                          aria-label={`Delete published paper ${entry.title}`}
                          onClick={() =>
                            setConfirmDelete({
                              kind: 'public_paper',
                              id: entry.id,
                              label: entry.title,
                              entry,
                            })
                          }
                          className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#FEE2E2] bg-white text-[#EF4444] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    {confirmDelete?.kind === 'public_paper' && confirmDelete.id === entry.id && (
                      <div className="space-y-2 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-3">
                        <p className="text-xs font-semibold text-[#991B1B]">
                          Permanently delete <strong>{confirmDelete.label}</strong> for all users?
                        </p>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDelete(null)}
                            className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-50"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleConfirmDelete()}
                            className="rounded-xl bg-[#EF4444] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#DC2626] disabled:opacity-60"
                          >
                            {busy ? 'Deleting...' : 'Delete'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {pyqCatalogIsLive && pyqCatalog.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#64748B]">
                  Legacy PYQs ({pyqCatalog.length})
                </h3>
                <button
                  type="button"
                  disabled={busy || !emailVerified}
                  onClick={() =>
                    setConfirmDelete({
                      kind: 'bulk_legacy_pyqs',
                      id: 'bulk_legacy_pyqs',
                      label: `all ${pyqCatalog.length} PYQs`,
                      count: pyqCatalog.length,
                    })
                  }
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-xl border border-[#FEE2E2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#DC2626] transition-colors hover:bg-[#FEF2F2] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  Delete All PYQs
                </button>
              </div>
              {confirmDelete?.kind === 'bulk_legacy_pyqs' && (
                <div className="space-y-2.5 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-3.5">
                  <p className="text-xs font-semibold text-[#991B1B]">
                    Permanently delete all {confirmDelete.count ?? pyqCatalog.length} PYQs for all
                    users?
                  </p>
                  {progressLabel && busy && (
                    <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#B91C1C]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      {progressLabel}
                    </p>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDelete(null)}
                      className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleConfirmDelete()}
                      className="rounded-xl bg-[#EF4444] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#DC2626] disabled:opacity-60"
                    >
                      {busy ? 'Deleting...' : 'Delete All'}
                    </button>
                  </div>
                </div>
              )}
              <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
                {pyqCatalog.map((item) => (
                  <div key={item.id} className="space-y-2">
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#E6ECF5] px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#0F172A]">{item.title}</p>
                        <p className="text-[11px] text-[#64748B]">
                          {item.year} · {item.questionCount} Qs
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy || !emailVerified}
                        aria-label={`Delete published PYQ ${item.title}`}
                        onClick={() =>
                          setConfirmDelete({ kind: 'pyq', id: item.id, label: item.title })
                        }
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#FEE2E2] text-[#EF4444] hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    {confirmDelete?.kind === 'pyq' && confirmDelete.id === item.id && (
                      <div className="space-y-2 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-3">
                        <p className="text-xs font-semibold text-[#991B1B]">
                          Permanently delete <strong>{confirmDelete.label}</strong> for all users?
                        </p>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDelete(null)}
                            className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-50"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleConfirmDelete()}
                            className="rounded-xl bg-[#EF4444] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#DC2626] disabled:opacity-60"
                          >
                            {busy ? 'Deleting...' : 'Delete'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#64748B]">
                Posted Updates ({notificationsAreLive ? notifications.length : 0})
              </h3>
              {!notificationsAreLive && (
                <span className="text-[11px] text-[#94A3B8]">Showing local fallback</span>
              )}
            </div>
            {!notificationsAreLive || notifications.length === 0 ? (
              <p className="rounded-2xl bg-[#F8FAFC] p-3 text-xs text-[#64748B]">
                No live announcements posted yet.
              </p>
            ) : (
              <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                {notifications.map((item) => (
                  <div key={item.id} className="space-y-2">
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#E6ECF5] px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#0F172A]">{item.title}</p>
                        <p className="text-[11px] text-[#64748B]">
                          {item.badge} · {item.relativeTime}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy || !emailVerified}
                        aria-label={`Delete notification ${item.title}`}
                        onClick={() =>
                          setConfirmDelete({ kind: 'notif', id: item.id, label: item.title })
                        }
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#FEE2E2] text-[#EF4444] hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    {confirmDelete?.kind === 'notif' && confirmDelete.id === item.id && (
                      <div className="space-y-2 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-3">
                        <p className="text-xs font-semibold text-[#991B1B]">
                          Permanently delete <strong>{confirmDelete.label}</strong> for all users?
                        </p>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDelete(null)}
                            className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-50"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleConfirmDelete()}
                            className="rounded-xl bg-[#EF4444] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#DC2626] disabled:opacity-60"
                          >
                            {busy ? 'Deleting...' : 'Delete'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 4: User QP & Feature Requests Inbox */}
      {tab === 'requests' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter requests">
              {(
                [
                  { id: 'all', label: `All (${userRequests.length})` },
                  { id: 'open', label: `Open (${openRequestsCount})` },
                  { id: 'qp', label: 'QP' },
                  { id: 'feature', label: 'Feature' },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setRequestFilter(pill.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    requestFilter === pill.id
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#EEF2F8] text-[#475569] hover:bg-[#E2E8F0]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={userRequestsLoading}
              onClick={() => void onRefreshUserRequests()}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-xl border border-[#DCE5F2] bg-[#F8FBFF] px-2.5 py-1 text-[11px] font-semibold text-[#2563EB] hover:bg-[#EFF6FF] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3 w-3 ${userRequestsLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>
          </div>

          {userRequestsLoading && userRequests.length === 0 ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl bg-[#F8FAFC] p-6 text-xs text-[#64748B]">
              <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" aria-hidden="true" />
              Loading requests...
            </div>
          ) : filteredRequests.length === 0 ? (
            <div className="rounded-2xl bg-[#F8FAFC] p-5 text-center space-y-1">
              <MessageSquarePlus className="mx-auto h-5 w-5 text-[#94A3B8]" aria-hidden="true" />
              <p className="text-xs font-semibold text-[#475569]">No requests in this view yet.</p>
              <p className="text-[11px] text-[#64748B]">
                Student QP and feature requests submitted from Profile appear here.
              </p>
            </div>
          ) : (
            <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
              {filteredRequests.map((req) => {
                const stMeta = REQUEST_STATUS_STYLE[req.status];
                const draftStatus = statusDrafts[req.id] ?? req.status;
                const draftNote = replyDrafts[req.id] ?? req.adminNote ?? '';
                const isDirty =
                  draftStatus !== req.status || draftNote.trim() !== (req.adminNote ?? '').trim();
                return (
                  <div
                    key={req.id}
                    className="rounded-2xl border border-[#E6ECF5] bg-[#F8FBFF]/60 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                              req.kind === 'qp'
                                ? 'bg-[#DBEAFE] text-[#1D4ED8]'
                                : 'bg-[#E0E7FF] text-[#4338CA]'
                            }`}
                          >
                            {req.kind === 'qp' ? 'QP Request' : 'Feature'}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${stMeta.className}`}
                          >
                            {stMeta.label}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-[#0F172A] break-words">{req.title}</p>
                        {req.examMeta && (
                          <p className="text-[11px] font-medium text-[#2563EB]">{req.examMeta}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={busy || !emailVerified}
                        aria-label={`Delete request ${req.title}`}
                        onClick={() =>
                          setConfirmDelete({ kind: 'request', id: req.id, label: req.title })
                        }
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#FEE2E2] bg-white text-[#EF4444] hover:bg-[#FEF2F2] disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    {confirmDelete?.kind === 'request' && confirmDelete.id === req.id && (
                      <div className="space-y-2 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-3">
                        <p className="text-xs font-semibold text-[#991B1B]">
                          Permanently delete <strong>{confirmDelete.label}</strong> for all users?
                        </p>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDelete(null)}
                            className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-50"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleConfirmDelete()}
                            className="rounded-xl bg-[#EF4444] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#DC2626] disabled:opacity-60"
                          >
                            {busy ? 'Deleting...' : 'Delete'}
                          </button>
                        </div>
                      </div>
                    )}

                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#334155]">
                      {req.details}
                    </p>

                    <p className="text-[11px] text-[#64748B]">
                      From <span className="font-semibold text-[#0F172A]">{req.requesterName}</span>
                      {req.requesterEmail ? ` (${req.requesterEmail})` : ''} · {req.relativeTime}
                    </p>

                    {emailVerified && (
                      <div className="space-y-2 border-t border-[#E6ECF5] pt-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Status for ${req.title}`}
                            value={draftStatus}
                            onChange={(e) =>
                              setStatusDrafts((prev) => ({
                                ...prev,
                                [req.id]: e.target.value as UserRequestStatus,
                              }))
                            }
                            className="rounded-xl border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-base sm:text-xs font-semibold text-[#0F172A]"
                          >
                            <option value="open">Open</option>
                            <option value="planned">Planned</option>
                            <option value="done">Done</option>
                            <option value="declined">Closed</option>
                          </select>
                          <input
                            type="text"
                            maxLength={500}
                            value={draftNote}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({
                                ...prev,
                                [req.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional reply visible to student..."
                            className="min-w-[160px] flex-1 rounded-xl border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-base sm:text-xs text-[#0F172A]"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={busy || !isDirty}
                          onClick={() => {
                            void (async () => {
                              setBusy(true);
                              setStatus(null);
                              try {
                                await onUpdateUserRequestStatus({
                                  requestId: req.id,
                                  status: draftStatus,
                                  adminNote: draftNote,
                                });
                                setStatus({
                                  type: 'success',
                                  text: `Updated "${req.title}" to ${REQUEST_STATUS_STYLE[draftStatus].label}.`,
                                });
                              } catch (err) {
                                setStatus({
                                  type: 'error',
                                  text:
                                    err instanceof Error ? err.message : 'Failed to update request.',
                                });
                              } finally {
                                setBusy(false);
                              }
                            })();
                          }}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-45"
                        >
                          Save Update
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
