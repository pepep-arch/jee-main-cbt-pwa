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
import { validateAndNormalizePaper } from '../utils/scoring';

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
}) => {
  const [tab, setTab] = useState<'paper' | 'notif' | 'manage' | 'requests'>('paper');
  const [requestFilter, setRequestFilter] = useState<'all' | 'open' | 'qp' | 'feature'>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<string, UserRequestStatus>>({});
  const [busy, setBusy] = useState(false);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [status, setStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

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
  const fileRef = useRef<HTMLInputElement>(null);

  // Notification post state
  const [notifBadge, setNotifBadge] = useState<DeveloperNotification['badge']>('NEW PYQ');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');

  // Inline delete confirm state
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: 'public_paper' | 'pyq' | 'notif' | 'request';
    id: string;
    label: string;
    entry?: PublicPaperEntry;
  } | null>(null);

  const openRequestsCount = userRequests.filter((r) => r.status === 'open').length;
  const filteredRequests = userRequests.filter((r) => {
    if (requestFilter === 'open') return r.status === 'open';
    if (requestFilter === 'qp') return r.kind === 'qp';
    if (requestFilter === 'feature') return r.kind === 'feature';
    return true;
  });

  const willChunk = parsedBytes > PUBLIC_PAPER_INLINE_LIMIT_BYTES;
  const estChunks = willChunk ? Math.ceil(parsedBytes / PUBLIC_PAPER_CHUNK_CHARS) : 0;

  const handlePaperFile = async (file: File | undefined) => {
    setFileError(null);
    setParsedPaper(null);
    setParsedBytes(0);
    if (!file) return;
    try {
      const text = await file.text();
      const raw = JSON.parse(text);
      const normalized = validateAndNormalizePaper(raw);
      const bytes = estimateByteSize(normalized);
      setParsedPaper(normalized);
      setParsedBytes(bytes);
      if (!paperTitle.trim()) {
        setPaperTitle(normalized.title || `JEE Main ${year} — ${shiftLabel}`);
      }
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Invalid test JSON file.');
    }
  };

  const handlePublishSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
        text: `Published "${paperTitle.trim()}" to ${category === 'pyq' ? 'Tests → PYQs' : 'Tests → Cloud (Public Papers)'}${willChunk ? ' (auto-chunked)' : ''}.`,
      });
      setParsedPaper(null);
      setParsedBytes(0);
      setPaperTitle('');
    } catch (err) {
      setStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to publish paper.',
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

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setBusy(true);
    setStatus(null);
    try {
      if (confirmDelete.kind === 'public_paper' && confirmDelete.entry) {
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
              Verify your email to enable live admin publishing (required by Firestore security rules).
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
              : 'border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
          }`}
        >
          {status.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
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
              Year
              <select
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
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
                onChange={(e) => setPaperBadge(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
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

          <label className="block text-xs font-semibold text-[#64748B]">
            {category === 'pyq' ? 'Shift Label' : 'Series / Subtitle'}
            <input
              type="text"
              value={shiftLabel}
              onChange={(e) => setShiftLabel(e.target.value)}
              placeholder={category === 'pyq' ? 'e.g. Jan Shift 1' : 'e.g. Full Syllabus Mock'}
              className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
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
              className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
            />
          </label>

          <div>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                void handlePaperFile(f);
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#93C5FD] bg-[#F8FBFF] px-4 py-3 text-xs font-semibold text-[#2563EB] transition-colors hover:bg-[#EFF6FF]"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              {parsedPaper ? 'Replace Test Paper (.json)' : 'Choose Any CBT Paper (.json)'}
            </button>
            {fileError && <p className="mt-1.5 text-xs font-medium text-[#DC2626]">{fileError}</p>}
            {parsedPaper && (
              <div className="mt-2 flex items-center gap-2 rounded-xl bg-[#ECFDF5] px-3 py-2 text-xs text-[#065F46]">
                <FileJson2 className="h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
                <span className="truncate font-medium">
                  Ready: {parsedPaper.questions.length} Qs ·{' '}
                  {parsedPaper.durationMinutes ? `${parsedPaper.durationMinutes} min` : 'Untimed'} ·{' '}
                  {parsedPaper.totalMarks} marks ·{' '}
                  {parsedBytes >= 1024 * 1024
                    ? `${(parsedBytes / (1024 * 1024)).toFixed(2)} MB`
                    : `${(parsedBytes / 1024).toFixed(0)} KB`}
                  {willChunk ? ` · Auto-chunked (${estChunks} parts)` : ''}
                </span>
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
            Also post a Developer Notification
          </label>

          <button
            type="submit"
            disabled={busy || !parsedPaper || !emailVerified}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {progressLabel
              ? progressLabel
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
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#64748B]">
              Published Papers ({publicPapers.length})
            </h3>
            {publicPapers.length === 0 ? (
              <p className="rounded-2xl bg-[#F8FAFC] p-3 text-xs text-[#64748B]">
                No papers published to public_papers yet.
              </p>
            ) : (
              <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {publicPapers.map((entry) => (
                  <div
                    key={entry.id}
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
                        {entry.isChunked ? ` · ${entry.chunkCount} chunks` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy || !emailVerified}
                        aria-label={entry.isHidden ? `Show ${entry.title}` : `Hide ${entry.title}`}
                        title={entry.isHidden ? 'Show to everyone' : 'Hide from users'}
                        onClick={() => void onTogglePublicPaperHidden(entry)}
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
                ))}
              </div>
            )}
          </div>

          {pyqCatalogIsLive && pyqCatalog.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#64748B]">
                Legacy PYQs ({pyqCatalog.length})
              </h3>
              <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
                {pyqCatalog.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-[#E6ECF5] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[#0F172A]">{item.title}</p>
                      <p className="text-[11px] text-[#64748B]">
                        {item.year} · {item.questionCount} Qs
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Delete published PYQ ${item.title}`}
                      onClick={() =>
                        setConfirmDelete({ kind: 'pyq', id: item.id, label: item.title })
                      }
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#FEE2E2] text-[#EF4444] hover:bg-[#FEF2F2]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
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
                No live notifications posted to Firestore yet.
              </p>
            ) : (
              <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                {notifications.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-[#E6ECF5] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[#0F172A]">{item.title}</p>
                      <p className="text-[11px] text-[#64748B]">
                        {item.badge} · {item.relativeTime}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Delete notification ${item.title}`}
                      onClick={() =>
                        setConfirmDelete({ kind: 'notif', id: item.id, label: item.title })
                      }
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#FEE2E2] text-[#EF4444] hover:bg-[#FEF2F2]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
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

      {/* Inline Delete Confirmation */}
      {confirmDelete && (
        <div className="space-y-2.5 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-3.5">
          <p className="text-xs font-semibold text-[#991B1B]">
            Permanently delete <strong>{confirmDelete.label}</strong> for all users?
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(null)}
              className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConfirmDelete()}
              className="rounded-xl bg-[#EF4444] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#DC2626]"
            >
              {busy ? 'Deleting...' : 'Delete'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
