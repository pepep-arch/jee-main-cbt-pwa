import React, { Suspense, lazy, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { User } from 'firebase/auth';
import {
  ArchiveRestore,
  Bug,
  ChevronRight,
  Cloud,
  CloudCog,
  Database,
  Download,
  FileJson2,
  FileText,
  Folder,
  Loader2,
  LogOut,
  Mail,
  MessageSquarePlus,
  Monitor,
  Moon,
  RefreshCw,
  Send,
  Sun,
  Target,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  DeveloperNotification,
  ExamFontScale,
  FourthStatKind,
  PublicPaperCategory,
  PublicPaperEntry,
  PyqCatalogEntry,
  StorageSummary,
  TargetExamType,
  TestPaper,
  ThemeMode,
  TimerMode,
  UserPreferences,
  UserRequestItem,
  UserRequestKind,
  UserRequestStatus,
} from '../types/exam';
import {
  FOURTH_STAT_META,
  getAvatarInitial,
  sanitizeUsername,
} from '../utils/appPrefs';
import { ADMIN_EMAIL, isAdminEmail } from '../utils/adminConfig';
import {
  FONT_SCALE_META,
  loadExamFontScale,
  saveExamFontScale,
} from '../utils/examPrefs';
import { friendlyAuthError, sendPasswordReset } from '../utils/cloudSync';
import { registerOverlayBackHandler } from '../utils/historyNav';
import { scrollFieldIntoViewOnFocus, useBodyScrollLock } from '../hooks/useBodyScrollLock';
import {
  ATTEMPT_ANALYSIS_FORMAT_TEMPLATE,
  OFFLINE_ANALYSIS_FORMAT_TEMPLATE,
  TEST_IMPORT_FORMAT_TEMPLATE,
} from '../utils/jsonTemplates';
const DeveloperAdminPanel = lazy(() =>
  import('./DeveloperAdminPanel').then((m) => ({ default: m.DeveloperAdminPanel }))
);
import { DEFAULT_MAINTENANCE_MESSAGE, type MaintenanceStatus } from '../utils/maintenance';

interface ProfileViewProps {
  prefs: UserPreferences;
  storageSummary: StorageSummary;
  bugReportsCount: number;
  authUser: User | null;
  syncingCloud: boolean;
  publicPapers: PublicPaperEntry[];
  pyqCatalog: PyqCatalogEntry[];
  notifications: DeveloperNotification[];
  pyqCatalogIsLive: boolean;
  notificationsAreLive: boolean;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onBackupData: () => Promise<void>;
  onRunAutoBackupNow?: () => Promise<AutoBackupMeta | null>;
  onTriggerRestore: () => void;
  onOpenBugReports: () => void;
  onEmailSignUp: (params: {
    email: string;
    password: string;
    username: string;
    displayName: string;
  }) => Promise<void>;
  onEmailSignIn: (params: { email: string; password: string }) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
  onCloudSignOut: () => Promise<void>;
  onSyncCloudNow: () => Promise<void>;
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
  onSubmitUserRequest: (params: {
    kind: UserRequestKind;
    title: string;
    details: string;
    examMeta?: string;
  }) => Promise<void>;
  onRefreshUserRequests: () => Promise<void>;
  onUpdateUserRequestStatus: (params: {
    requestId: string;
    status: UserRequestStatus;
    adminNote?: string;
  }) => Promise<void>;
  onDeleteUserRequest: (requestId: string) => Promise<void>;
  maintenanceStatus?: MaintenanceStatus;
  maintenanceEnvOverride?: boolean;
  onSaveMaintenanceStatus?: (params: {
    maintenanceMode: boolean;
    message: string;
    eta?: string;
    minSupportedVersion?: string;
  }) => Promise<void>;
  folderCount?: number;
  savedFolderQuestionsCount?: number;
  onOpenFiles?: () => void;
}

type ActiveSheet =
  | null
  | 'target_exam'
  | 'edit_profile'
  | 'cloud_auth'
  | 'request_sheet'
  | 'formats_sheet';

import { downloadJsonFile, openExternalDownloadUrl } from '../utils/fileDownload';
import type { AutoBackupMeta } from '../utils/appNotifications';
import { DeviceStorageCard } from './DeviceStorageCard';

const USER_REQUEST_BADGE: Record<UserRequestStatus, { label: string; className: string }> = {
  open: { label: 'Open', className: 'bg-[#FFFBEB] text-[#B45309]' },
  planned: { label: 'Planned', className: 'bg-[#EFF6FF] text-[#1D4ED8]' },
  done: { label: 'Done', className: 'bg-[#ECFDF5] text-[#047857]' },
  declined: { label: 'Closed', className: 'bg-[#F1F5F9] text-[#475569]' },
};

export const ProfileView: React.FC<ProfileViewProps> = ({
  prefs,
  storageSummary,
  bugReportsCount,
  authUser,
  syncingCloud,
  publicPapers,
  pyqCatalog,
  notifications,
  pyqCatalogIsLive,
  notificationsAreLive,
  onUpdatePrefs,
  onBackupData,
  onRunAutoBackupNow,
  onTriggerRestore,
  onOpenBugReports,
  onEmailSignUp,
  onEmailSignIn,
  onGoogleSignIn,
  onCloudSignOut,
  onSyncCloudNow,
  onResendVerification,
  onPublishPublicPaper,
  onTogglePublicPaperHidden,
  onDeletePublicPaper,
  onDeletePyq,
  onPublishNotification,
  onDeleteNotification,
  userRequests,
  userRequestsLoading,
  onSubmitUserRequest,
  onRefreshUserRequests,
  onUpdateUserRequestStatus,
  onDeleteUserRequest,
  maintenanceStatus,
  maintenanceEnvOverride = false,
  onSaveMaintenanceStatus,
  folderCount = 0,
  savedFolderQuestionsCount = 0,
  onOpenFiles,
}) => {
  const [sheet, setSheet] = useState<ActiveSheet>(null);
  const [fontScale, setFontScale] = useState<ExamFontScale>(() => loadExamFontScale());

  // Editable draft states
  const [draftName, setDraftName] = useState(prefs.displayName);
  const [draftUsername, setDraftUsername] = useState(prefs.username);
  const [draftEmail, setDraftEmail] = useState(prefs.email);
  const [draftPassword, setDraftPassword] = useState('');
  const [authMode, setAuthMode] = useState<'signup' | 'login'>('signup');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authResetMessage, setAuthResetMessage] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyCooldown, setVerifyCooldown] = useState(0);
  const [draftTargetExam, setDraftTargetExam] = useState<TargetExamType>(prefs.targetExam);
  const [draftTargetYear, setDraftTargetYear] = useState(prefs.targetYear);
  const [draftTargetYearText, setDraftTargetYearText] = useState(String(prefs.targetYear));
  const [draftTargetScore, setDraftTargetScore] = useState(prefs.targetScore);
  const [draftTargetScoreText, setDraftTargetScoreText] = useState(String(prefs.targetScore));
  const [targetScoreDraft, setTargetScoreDraft] = useState<string | null>(null);

  // Request QP / Feature draft state
  const [reqKind, setReqKind] = useState<UserRequestKind>('qp');
  const [reqExamMeta, setReqExamMeta] = useState('');
  const [reqTitle, setReqTitle] = useState('');
  const [reqDetails, setReqDetails] = useState('');
  const [reqBusy, setReqBusy] = useState(false);
  const [reqFeedback, setReqFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [formatDownloadError, setFormatDownloadError] = useState<string | null>(null);

  const isSignedIn = Boolean(authUser);
  const isAdmin = Boolean(authUser && isAdminEmail(authUser.email));
  const myRequests = authUser
    ? userRequests.filter((r) => r.requesterUid === authUser.uid)
    : [];
  const openRequestsCount = userRequests.filter((r) => r.status === 'open').length;
  const totalAnalysesCount =
    storageSummary.analysisCount + (storageSummary.offlineAnalysisCount ?? 0);

  useBodyScrollLock(Boolean(sheet));

  useEffect(() => {
    if (verifyCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setVerifyCooldown((c) => Math.max(0, c - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [verifyCooldown]);

  useEffect(() => {
    setFormatDownloadError(null);
    if (!sheet) return;
    const unregister = registerOverlayBackHandler('profile-sheet', () => {
      if (!authBusy && !reqBusy) setSheet(null);
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !authBusy && !reqBusy) setSheet(null);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKey);
    };
  }, [sheet, authBusy, reqBusy]);

  const openEditProfile = () => {
    setDraftName(prefs.displayName);
    setDraftUsername(prefs.username);
    setDraftEmail(prefs.email || authUser?.email || '');
    setSheet('edit_profile');
  };

  const openCloudAuth = () => {
    setDraftName(prefs.displayName === 'Student' ? '' : prefs.displayName);
    setDraftUsername(prefs.username);
    setDraftEmail(prefs.email);
    setDraftPassword('');
    setAuthError(null);
    setAuthResetMessage(null);
    setSheet('cloud_auth');
  };

  const openTargetExam = () => {
    setDraftTargetExam(prefs.targetExam);
    setDraftTargetYear(prefs.targetYear);
    setDraftTargetYearText(String(prefs.targetYear));
    setDraftTargetScore(prefs.targetScore);
    setDraftTargetScoreText(String(prefs.targetScore));
    setSheet('target_exam');
  };

  const openRequestSheet = () => {
    setReqFeedback(null);
    setSheet('request_sheet');
    if (authUser) {
      void onRefreshUserRequests();
    }
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReqFeedback(null);
    if (!authUser) {
      setReqFeedback({
        type: 'error',
        text: 'Sign in to send your request directly to the developer.',
      });
      return;
    }
    if (!reqTitle.trim() || !reqDetails.trim()) {
      setReqFeedback({
        type: 'error',
        text: 'Please fill in both the title and details.',
      });
      return;
    }
    setReqBusy(true);
    try {
      await onSubmitUserRequest({
        kind: reqKind,
        title: reqTitle.trim(),
        details: reqDetails.trim(),
        examMeta: reqExamMeta.trim() || undefined,
      });
      setReqTitle('');
      setReqDetails('');
      setReqExamMeta('');
      setReqFeedback({
        type: 'success',
        text:
          reqKind === 'qp'
            ? 'QP request sent to the developer! Track status below.'
            : 'Feature suggestion sent to the developer! Track status below.',
      });
    } catch (err) {
      setReqFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not send request. Please try again.',
      });
    } finally {
      setReqBusy(false);
    }
  };

  const requestMailtoHref = (() => {
    const subject = `[${reqKind === 'qp' ? 'QP Request' : 'Feature Request'}] ${
      reqTitle.trim() || 'JEE Main CBT App'
    }`;
    const body = [
      `Type: ${reqKind === 'qp' ? 'Question Paper (QP)' : 'Feature / Improvement'}`,
      reqExamMeta.trim()
        ? `${reqKind === 'qp' ? 'Exam / Shift' : 'Area'}: ${reqExamMeta.trim()}`
        : null,
      `Title: ${reqTitle.trim() || '(not specified)'}`,
      '',
      reqDetails.trim() || '(add details here)',
    ]
      .filter(Boolean)
      .join('\n');
    return `mailto:${encodeURIComponent(ADMIN_EMAIL)}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(body)}`;
  })();

  const handleSelectFont = (scale: ExamFontScale) => {
    setFontScale(scale);
    saveExamFontScale(scale);
  };

  const handleCloudFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthResetMessage(null);
    const cleanEmail = draftEmail.trim();
    const cleanUser = sanitizeUsername(draftUsername || cleanEmail.split('@')[0] || 'jee_aspirant');
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthError('Enter a valid email address.');
      return;
    }
    if (draftPassword.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }
    setAuthBusy(true);
    try {
      if (authMode === 'signup') {
        await onEmailSignUp({
          email: cleanEmail,
          password: draftPassword,
          username: cleanUser,
          displayName: draftName.trim() || cleanUser,
        });
      } else {
        await onEmailSignIn({
          email: cleanEmail,
          password: draftPassword,
        });
      }
      setDraftPassword('');
      setSheet(null);
    } catch (err) {
      setAuthError(friendlyAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setAuthError(null);
    setAuthResetMessage(null);
    const cleanEmail = draftEmail.trim();
    if (!cleanEmail) {
      setAuthError('Enter your email address above first.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAuthError('Enter a valid email address.');
      return;
    }
    setResetBusy(true);
    try {
      await sendPasswordReset(cleanEmail);
      setAuthResetMessage('Password reset link sent. Check your inbox (and spam folder).');
    } catch (err) {
      setAuthError(friendlyAuthError(err));
    } finally {
      setResetBusy(false);
    }
  };

  const handleGoogleClick = async () => {
    setAuthError(null);
    setAuthResetMessage(null);
    setAuthBusy(true);
    try {
      await onGoogleSignIn();
      setSheet(null);
    } catch (err) {
      setAuthError(friendlyAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const activeTimerMode: TimerMode = prefs.defaultTimerMode ?? 'default';

  return (
    <div className="mx-auto max-w-3xl space-y-5 ui-fade-in">
      {/* Screen Title Row (Notification bell lives in persistent top bar) */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
          Profile
        </h1>
      </div>

      {/* User Summary Header Card */}
      <section className="app-card paper-hero-dark flex items-center gap-4 rounded-3xl p-5">
        <div className="paper-avatar-indigo flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[#E6EEFE] font-display text-2xl font-bold text-[#2563EB]">
          {getAvatarInitial(prefs.displayName)}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <h2 className="paper-hero-title truncate font-display text-xl font-bold text-[#0F172A]">
              Hi, {prefs.displayName}
            </h2>
            <button
              type="button"
              onClick={openEditProfile}
              className="paper-hero-ghost-btn shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-[#2563EB] transition-colors hover:bg-[#EFF6FF]"
            >
              Edit
            </button>
          </div>
          <p className="paper-hero-sub truncate text-xs text-[#64748B]">
            @{prefs.username}
            {authUser?.email || prefs.email
              ? ` · ${authUser?.email || prefs.email}`
              : ' · Local profile'}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span
              className={`paper-hero-badge inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-[11px] font-semibold ${
                isSignedIn && prefs.storageMode === 'cloud'
                  ? 'bg-[#ECFDF5] text-[#059669]'
                  : 'bg-[#EEF2F8] text-[#475569]'
              }`}
            >
              <Cloud className="h-3 w-3" aria-hidden="true" />
              {isSignedIn && prefs.storageMode === 'cloud' ? 'Cloud Synced' : 'Local Device'}
            </span>
            {isSignedIn && !authUser?.emailVerified && (
              <button
                type="button"
                disabled={verifyBusy || verifyCooldown > 0}
                onClick={() => {
                  if (verifyBusy || verifyCooldown > 0) return;
                  setVerifyBusy(true);
                  void onResendVerification()
                    .then(() => {
                      setVerifyCooldown(60);
                    })
                    .catch(() => {
                      // Parent toast handles error feedback.
                    })
                    .finally(() => {
                      setVerifyBusy(false);
                    });
                }}
                className="rounded-full bg-[#FFFBEB] px-2.5 py-0.5 text-[11px] font-semibold text-[#B45309] hover:underline disabled:cursor-not-allowed disabled:opacity-60"
              >
                {verifyBusy
                  ? 'Sending...'
                  : verifyCooldown > 0
                    ? `Resend in ${verifyCooldown}s`
                    : 'Verify email'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Account & Storage Mode Card */}
      <section className="app-card rounded-3xl p-5 space-y-3">
        <h2 className="font-display text-base font-bold text-[#0F172A]">Account &amp; Storage Mode</h2>
        <div
          className="grid grid-cols-2 gap-1 rounded-2xl bg-[#EEF2F8] p-1"
          role="group"
          aria-label="Storage mode"
        >
          <button
            type="button"
            onClick={() => onUpdatePrefs({ storageMode: 'local' })}
            aria-pressed={prefs.storageMode === 'local'}
            className={`min-h-[42px] rounded-xl px-3 text-xs font-semibold transition-all sm:text-sm ${
              prefs.storageMode === 'local'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            Local Device
          </button>
          <button
            type="button"
            disabled={syncingCloud}
            onClick={() => {
              if (!isSignedIn) {
                openCloudAuth();
              } else {
                onUpdatePrefs({ storageMode: 'cloud' });
                void onSyncCloudNow();
              }
            }}
            aria-pressed={prefs.storageMode === 'cloud'}
            className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-all disabled:opacity-60 sm:text-sm ${
              prefs.storageMode === 'cloud'
                ? 'bg-[#2563EB] text-white shadow-xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <CloudCog className="h-4 w-4" aria-hidden="true" />
            Cloud Sync
          </button>
        </div>

        <p className="text-xs leading-relaxed text-[#64748B]">
          {isSignedIn && prefs.storageMode === 'cloud'
            ? 'Auto-syncs silently in the background after exam submissions, imports, and mistake edits while staying instant offline.'
            : isSignedIn
              ? 'Signed in — saving on this device only. Turn on Cloud Backup anytime to sync across devices.'
              : 'Works completely offline — no login required. Sign in anytime to back up your progress across devices.'}
        </p>

        {isSignedIn ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={syncingCloud}
              onClick={() => void onSyncCloudNow()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE5F2] bg-[#F8FBFF] px-3.5 py-2 text-xs font-semibold text-[#2563EB] transition-colors hover:bg-[#EFF6FF] disabled:opacity-60"
            >
              {syncingCloud ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {syncingCloud
                ? 'Syncing...'
                : prefs.storageMode === 'cloud'
                  ? 'Sync Now'
                  : 'Sync to Cloud Once'}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={openCloudAuth}
              className="inline-flex min-h-[44px] flex-1 min-w-[140px] items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
            >
              <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Email &amp; Password
            </button>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleGoogleClick()}
              className="inline-flex min-h-[44px] flex-1 min-w-[140px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE5F2] bg-white px-4 py-2.5 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-60"
            >
              Continue with Google
            </button>
          </div>
        )}
      </section>

      {/* Private Developer Admin Panel (Strictly visible only to VITE_ADMIN_EMAIL) */}
      {isAdmin && authUser && (
        <Suspense
          fallback={
            <div className="app-card rounded-3xl p-5 text-sm font-medium text-[#64748B]">
              Loading Developer Admin Panel…
            </div>
          }
        >
          <DeveloperAdminPanel
            adminEmail={authUser.email ?? ''}
            emailVerified={Boolean(authUser.emailVerified)}
            publicPapers={publicPapers}
            pyqCatalog={pyqCatalog}
            notifications={notifications}
            pyqCatalogIsLive={pyqCatalogIsLive}
            notificationsAreLive={notificationsAreLive}
            onResendVerification={onResendVerification}
            onPublishPublicPaper={onPublishPublicPaper}
            onTogglePublicPaperHidden={onTogglePublicPaperHidden}
            onDeletePublicPaper={onDeletePublicPaper}
            onDeletePyq={onDeletePyq}
            onPublishNotification={onPublishNotification}
            onDeleteNotification={onDeleteNotification}
            userRequests={userRequests}
            userRequestsLoading={userRequestsLoading}
            onRefreshUserRequests={onRefreshUserRequests}
            onUpdateUserRequestStatus={onUpdateUserRequestStatus}
            onDeleteUserRequest={onDeleteUserRequest}
            maintenanceStatus={
              maintenanceStatus ?? {
                maintenanceMode: false,
                message: DEFAULT_MAINTENANCE_MESSAGE,
                verifiedAt: 0,
              }
            }
            maintenanceEnvOverride={maintenanceEnvOverride}
            onSaveMaintenanceStatus={
              onSaveMaintenanceStatus ?? (async () => {})
            }
          />
        </Suspense>
      )}

      {/* Group 1: Exam Experience (Inline Instant Controls) */}
      <section className="app-card rounded-3xl p-5 space-y-4">
        <h2 className="font-display text-base font-bold text-[#0F172A]">Exam Experience</h2>

        {/* Display Theme Switcher (Light | Dark | Paper | System) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-[#0F172A]">Display Theme</span>
            <span className="text-[11px] font-medium text-[#64748B]">
              {prefs.themeMode === 'dark'
                ? 'Dark Mode'
                : prefs.themeMode === 'warm'
                  ? 'Paper Mode'
                  : prefs.themeMode === 'system'
                    ? 'Matches Device'
                    : 'Light Mode'}
            </span>
          </div>
          <div
            className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#EEF2F8] p-1 sm:grid-cols-4"
            role="group"
            aria-label="Display theme"
          >
            {(
              [
                { id: 'light', label: 'Light', Icon: Sun },
                { id: 'dark', label: 'Dark', Icon: Moon },
                { id: 'warm', label: 'Paper', Icon: FileText },
                { id: 'system', label: 'System', Icon: Monitor },
              ] as Array<{ id: ThemeMode; label: string; Icon: React.ComponentType<{ className?: string }> }>
            ).map(({ id, label, Icon }) => {
              const active = (prefs.themeMode ?? 'light') === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdatePrefs({ themeMode: id })}
                  className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-all ${
                    active ? 'paper-theme-active bg-white text-[#2563EB] shadow-2xs' : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Inline Font Size */}
        <div className="space-y-2 border-t border-[#EEF2F8] pt-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-[#0F172A]">Question Font Size</span>
            <span className="font-mono text-[11px] text-[#64748B]">
              {FONT_SCALE_META[fontScale].label}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5 rounded-2xl bg-[#EEF2F8] p-1" role="group" aria-label="Question font size">
            {(
              [
                { id: 'sm', label: 'Small' },
                { id: 'md', label: 'Default' },
                { id: 'lg', label: 'Large' },
                { id: 'xl', label: 'XL' },
              ] as const
            ).map((opt) => {
              const active = fontScale === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelectFont(opt.id)}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold transition-all ${
                    active ? 'bg-white text-[#2563EB] shadow-2xs' : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Inline Keyboard Shortcuts Toggle */}
        <div className="flex items-center justify-between gap-3 border-t border-[#EEF2F8] pt-3.5">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#0F172A]">Keyboard Shortcuts</p>
            <p className="text-xs text-[#64748B]">
              Keys 1–4 / A–D, N/→, P/←, M (Mark), C (Clear) in live exams.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={prefs.keyboardShortcutsEnabled}
            aria-label="Toggle keyboard shortcuts"
            onClick={() =>
              onUpdatePrefs({ keyboardShortcutsEnabled: !prefs.keyboardShortcutsEnabled })
            }
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
              prefs.keyboardShortcutsEnabled ? 'bg-[#2563EB]' : 'bg-[#CBD5E1]'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                prefs.keyboardShortcutsEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Inline Default Rough Scratchpad Toggle (Default OFF) */}
        <div className="flex items-center justify-between gap-3 border-t border-[#EEF2F8] pt-3.5">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#0F172A]">Default Rough Scratchpad</p>
            <p className="text-xs text-[#64748B]">
              Off by default. Enables an optional drawing pad in the exam header for rough work.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(prefs.defaultAllowScratchpad)}
            aria-label="Toggle default rough scratchpad"
            onClick={() =>
              onUpdatePrefs({ defaultAllowScratchpad: !prefs.defaultAllowScratchpad })
            }
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
              prefs.defaultAllowScratchpad ? 'bg-[#2563EB]' : 'bg-[#CBD5E1]'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                prefs.defaultAllowScratchpad ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Inline Soft Pacing Alert Toggle (Default ON) */}
        <div className="flex items-center justify-between gap-3 border-t border-[#EEF2F8] pt-3.5">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#0F172A]">Soft Pacing Alert</p>
            <p className="text-xs text-[#64748B]">
              Gentle subject-aware time cue (1m 30s Chem, 2m 30s Phy, 3m 30s Math) during practice (off in Strict Mode).
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={prefs.softPacingAlertEnabled !== false}
            aria-label="Toggle soft pacing alert"
            onClick={() =>
              onUpdatePrefs({ softPacingAlertEnabled: prefs.softPacingAlertEnabled === false })
            }
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
              prefs.softPacingAlertEnabled !== false ? 'bg-[#2563EB]' : 'bg-[#CBD5E1]'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                prefs.softPacingAlertEnabled !== false ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Inline Default Timer Mode */}
        <div className="space-y-2 border-t border-[#EEF2F8] pt-3.5">
          <span className="block text-sm font-medium text-[#0F172A]">Default Timer Mode</span>
          <div
            className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#EEF2F8] p-1"
            role="group"
            aria-label="Default timer mode"
          >
            {(
              [
                { id: 'default', label: 'Paper Default' },
                { id: 'custom', label: 'Custom' },
                { id: 'untimed', label: 'Untimed' },
              ] as const
            ).map((opt) => {
              const active = activeTimerMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdatePrefs({ defaultTimerMode: opt.id })}
                  className={`min-h-[38px] rounded-xl px-1.5 text-[11px] font-semibold transition-all sm:text-xs ${
                    active ? 'bg-white text-[#2563EB] shadow-2xs' : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Group 2: Dashboard & Goals (Inline 4th Stat Selector + Target Exam/Score) */}
      <section className="app-card overflow-hidden rounded-3xl">
        <div className="space-y-3 p-5">
          <h2 className="font-display text-base font-bold text-[#0F172A]">Dashboard &amp; Goals</h2>
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-[#64748B]">
              4th Home Stat Card
            </span>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="4th Home Stat Card">
              {(['best_score', 'study_streak', 'focus_exits', 'target_score'] as FourthStatKind[]).map(
                (kind) => {
                  const meta = FOURTH_STAT_META[kind];
                  const selected = prefs.fourthStatKind === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onUpdatePrefs({ fourthStatKind: kind })}
                      className={`min-h-[42px] rounded-2xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                          : 'border-[#E6ECF5] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      {meta.shortLabel}
                    </button>
                  );
                }
              )}
            </div>
          </div>

          <div className="space-y-2 border-t border-[#EEF2F8] pt-3.5">
            {(() => {
              const maxScore = prefs.targetExam === 'JEE Advanced' ? 360 : 300;
              return (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="profile-target-score" className="text-xs font-semibold text-[#64748B]">
                      Target Score Goal (0–{maxScore})
                    </label>
                    <span className="font-mono text-[11px] font-semibold text-[#2563EB] tabular-nums">
                      {prefs.targetScore > 0 ? `${prefs.targetScore} / ${maxScore}` : 'Off'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={0}
                      max={maxScore}
                      step={5}
                      aria-label="Target score slider"
                      value={Math.min(maxScore, Math.max(0, prefs.targetScore))}
                      onChange={(e) => onUpdatePrefs({ targetScore: Number(e.target.value) })}
                      className="h-2 flex-1 cursor-pointer accent-[#2563EB]"
                    />
                    <input
                      id="profile-target-score"
                      type="number"
                      min={0}
                      max={maxScore}
                      value={targetScoreDraft ?? String(prefs.targetScore)}
                      onFocus={(e) => {
                        setTargetScoreDraft(String(prefs.targetScore));
                        scrollFieldIntoViewOnFocus(e);
                      }}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setTargetScoreDraft(raw);
                        if (raw.trim() === '') return;
                        const val = Number(raw);
                        if (!Number.isFinite(val)) return;
                        onUpdatePrefs({ targetScore: Math.max(0, Math.min(maxScore, Math.round(val))) });
                      }}
                      onBlur={() => {
                        const raw = (targetScoreDraft ?? '').trim();
                        if (raw === '') {
                          onUpdatePrefs({ targetScore: 0 });
                        } else {
                          const val = Number(raw);
                          if (Number.isFinite(val)) {
                            onUpdatePrefs({ targetScore: Math.max(0, Math.min(maxScore, Math.round(val))) });
                          }
                        }
                        setTargetScoreDraft(null);
                      }}
                      className="w-20 rounded-xl border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-center font-mono text-sm font-semibold text-[#0F172A] tabular-nums"
                    />
                  </div>
                </>
              );
            })()}
            <p className="text-[11px] text-[#64748B]">
              Shown as a dashed goal line on your Analysis trend chart (set 0 to hide).
            </p>
          </div>

          <div className="space-y-2 border-t border-[#EEF2F8] pt-3.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="profile-target-exam-date" className="text-xs font-semibold text-[#64748B]">
                Target Exam Date (optional)
              </label>
              {prefs.targetExamDate ? (
                <button
                  type="button"
                  onClick={() => onUpdatePrefs({ targetExamDate: '' })}
                  className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                >
                  Clear
                </button>
              ) : (
                <span className="text-[11px] font-medium text-[#94A3B8]">Not set</span>
              )}
            </div>
            <div className="relative">
              <input
                id="profile-target-exam-date"
                type="date"
                value={prefs.targetExamDate ?? ''}
                onFocus={scrollFieldIntoViewOnFocus}
                onChange={(e) => onUpdatePrefs({ targetExamDate: e.target.value })}
                aria-label="Target Exam Date"
                className={`w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-sm focus:border-[#2563EB] focus:outline-none ${
                  prefs.targetExamDate ? 'text-[#0F172A]' : 'text-transparent'
                }`}
              />
              {!prefs.targetExamDate && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-[#64748B]"
                >
                  Select exam date
                </span>
              )}
            </div>
            {(() => {
              if (!prefs.targetExamDate || !/^\d{4}-\d{2}-\d{2}$/.test(prefs.targetExamDate)) return null;
              const [y, m, d] = prefs.targetExamDate.split('-').map(Number);
              const targetMs = new Date(y, m - 1, d).getTime();
              const today = new Date();
              const todayMs = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
              if (targetMs >= todayMs) return null;
              return (
                <p role="status" className="text-[11px] font-medium text-[#B45309]">
                  This date has passed — Smart Retry date capping is inactive until you pick an upcoming date.
                </p>
              );
            })()}
            <p className="text-[11px] text-[#64748B]">
              Caps Smart Retry reviews so every question comes back at least 3 days before exam day.
            </p>
          </div>

          <div className="space-y-2 border-t border-[#EEF2F8] pt-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#64748B]">Daily Retry Goal</span>
              <span className="font-mono text-[11px] font-semibold text-[#2563EB] tabular-nums">
                {prefs.dailyRetryGoal ?? 10} Qs / day
              </span>
            </div>
            <div
              className="grid grid-cols-5 gap-1.5"
              role="group"
              aria-label="Daily Retry Goal target"
            >
              {([5, 10, 15, 20, 30] as const).map((goal) => {
                const active = (prefs.dailyRetryGoal ?? 10) === goal;
                return (
                  <button
                    key={goal}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdatePrefs({ dailyRetryGoal: goal })}
                    className={`min-h-[40px] rounded-xl border font-mono text-xs font-bold tabular-nums transition-colors ${
                      active
                        ? 'border-[#2563EB] bg-[#2563EB] text-white'
                        : 'border-[#DCE5F2] bg-white text-[#334155] hover:border-[#93C5FD] hover:bg-[#EFF6FF]'
                    }`}
                  >
                    {goal}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[#64748B]">
              Sets both your Dashboard progress ring and the number of questions in each Daily Retry session.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openTargetExam}
          className="flex min-h-[58px] w-full items-center gap-3.5 border-t border-[#EEF2F8] px-5 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
        >
          <Target className="h-5 w-5 shrink-0 text-[#475569]" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-[#0F172A]">Target Exam &amp; Score</p>
            <p className="text-xs text-[#64748B] font-mono tabular-nums">
              {prefs.targetExam} {prefs.targetYear} · Target {prefs.targetScore}
            </p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
        </button>
      </section>

      {/* Custom Question Folders ("Files") Entry Card */}
      {onOpenFiles && (
        <section>
          <button
            type="button"
            onClick={onOpenFiles}
            className="flex min-h-[70px] w-full items-center gap-3.5 rounded-2xl border border-[#E8E6E0] bg-white px-5 py-3.5 text-left shadow-2xs transition-colors hover:border-[#C7D2FE] hover:bg-[#FAFAF8]"
          >
            <Folder className="h-5 w-5 shrink-0 text-[#4F46E5]" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-bold text-[#111827]">Files</p>
              <p className="mt-0.5 font-mono text-xs text-[#6B7280] tabular-nums">
                {folderCount} {folderCount === 1 ? 'folder' : 'folders'} · {savedFolderQuestionsCount}{' '}
                {savedFolderQuestionsCount === 1 ? 'saved question' : 'saved questions'}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#9CA3AF]" aria-hidden="true" />
          </button>
        </section>
      )}

      {/* Device Folder & Native Notifications */}
      <DeviceStorageCard onRunAutoBackupNow={onRunAutoBackupNow} />

      {/* Group 3: Data & Diagnostics */}
      <section className="app-card overflow-hidden rounded-3xl">
        <div className="px-5 pb-3 pt-5">
          <h2 className="font-display text-base font-bold text-[#0F172A]">Data &amp; Diagnostics</h2>
          <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[#64748B] font-mono tabular-nums">
            <Database className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
            <span className="font-sans font-semibold text-[#0F172A]">Local Device Storage</span>
            <span aria-hidden="true">·</span>
            <span>
              {storageSummary.paperCount} {storageSummary.paperCount === 1 ? 'paper' : 'papers'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {storageSummary.attemptCount} {storageSummary.attemptCount === 1 ? 'attempt' : 'attempts'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {totalAnalysesCount} {totalAnalysesCount === 1 ? 'analysis' : 'analyses'}
            </span>
          </p>
        </div>

        <div className="divide-y divide-[#EEF2F8] border-t border-[#EEF2F8]">
          <button
            type="button"
            onClick={() => void onBackupData()}
            className="flex min-h-[56px] w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
          >
            <Download className="h-5 w-5 shrink-0 text-[#475569]" aria-hidden="true" />
            <span className="flex-1 text-sm font-medium text-[#0F172A]">
              Backup Data (.json)
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onTriggerRestore}
            className="flex min-h-[56px] w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
          >
            <ArchiveRestore className="h-5 w-5 shrink-0 text-[#475569]" aria-hidden="true" />
            <span className="flex-1 text-sm font-medium text-[#0F172A]">
              Restore Data (.json)
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={openRequestSheet}
            className="flex min-h-[58px] w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
          >
            <MessageSquarePlus className="h-5 w-5 shrink-0 text-[#2563EB]" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[#0F172A]">Request QP or Feature</p>
              <p className="text-xs text-[#64748B]">
                Ask for a missing paper or suggest an app improvement
              </p>
            </div>
            {(isAdmin ? openRequestsCount : myRequests.length) > 0 && (
              <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#2563EB] tabular-nums">
                {isAdmin ? openRequestsCount : myRequests.length}
              </span>
            )}
            <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setSheet('formats_sheet')}
            className="flex min-h-[58px] w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
          >
            <FileJson2 className="h-5 w-5 shrink-0 text-[#2563EB]" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[#0F172A]">Download Sample Files</p>
              <p className="text-xs text-[#64748B]">
                Templates for Test Papers &amp; Analyses
              </p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenBugReports}
            className="flex min-h-[56px] w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
          >
            <Bug className="h-5 w-5 shrink-0 text-[#475569]" aria-hidden="true" />
            <span className="flex-1 text-sm font-medium text-[#0F172A]">
              Saved Bug Reports
            </span>
            {bugReportsCount > 0 && (
              <span className="rounded-full bg-[#EEF2F8] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#334155] tabular-nums">
                {bugReportsCount}
              </span>
            )}
            <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
          </button>

          <AppUpdateCheckRow />

          {isSignedIn && (
            <button
              type="button"
              onClick={() => {
                void onCloudSignOut().catch(() => {
                  // Parent feedback banner handles sign-out errors without unhandled rejections.
                });
              }}
              className="flex min-h-[56px] w-full items-center gap-3.5 px-5 py-3 text-left text-[#DC2626] transition-colors hover:bg-[#FEF2F2]"
            >
              <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="flex-1 text-sm font-semibold">Sign Out</span>
            </button>
          )}
        </div>
      </section>

      {/* Modals / Bottom Sheets rendered via Portal ABOVE bottom nav (z-[80]) */}
      {sheet &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0F172A]/45 sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            onClick={() => {
              if (!authBusy && !reqBusy) setSheet(null);
            }}
          >
            <div
              className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-[0_-12px_40px_-8px_rgba(15,23,42,0.25)] sm:max-w-md sm:rounded-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* 1. Sticky Header */}
              <div className="shrink-0 flex items-center justify-between gap-3 border-b border-[#EEF2F8] px-5 pt-4 pb-3">
                <h3 className="font-display text-lg font-bold text-[#0F172A]">
                  {sheet === 'target_exam' && 'Target Exam & Score'}
                  {sheet === 'edit_profile' && 'Edit Profile'}
                  {sheet === 'request_sheet' && 'Request QP or Feature'}
                  {sheet === 'formats_sheet' && 'Download Sample Files'}
                  {sheet === 'cloud_auth' &&
                    (authMode === 'signup' ? 'Create Cloud Account' : 'Sign In to Cloud')}
                </h3>
                <button
                  type="button"
                  disabled={authBusy || reqBusy}
                  onClick={() => setSheet(null)}
                  aria-label="Close settings dialog"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0] disabled:opacity-50"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* 2. Scrollable Body */}
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
                {sheet === 'target_exam' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-2">
                      {(['JEE Main', 'JEE Advanced'] as TargetExamType[]).map((exam) => (
                        <button
                          key={exam}
                          type="button"
                          onClick={() => {
                            setDraftTargetExam(exam);
                            const nextMax = exam === 'JEE Advanced' ? 360 : 300;
                            const rawScore =
                              draftTargetScoreText.trim() !== '' && Number.isFinite(Number(draftTargetScoreText))
                                ? Math.round(Number(draftTargetScoreText))
                                : draftTargetScore;
                            const clamped = Math.max(0, Math.min(nextMax, rawScore));
                            setDraftTargetScore(clamped);
                            setDraftTargetScoreText(String(clamped));
                          }}
                          className={`min-h-[44px] rounded-2xl border text-sm font-semibold transition-colors ${
                            draftTargetExam === exam
                              ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                              : 'border-[#E6ECF5] text-[#475569]'
                          }`}
                        >
                          {exam}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block text-xs font-semibold text-[#64748B]">
                        Target Year
                        <input
                          type="number"
                          min={2025}
                          max={2035}
                          value={draftTargetYearText}
                          onFocus={scrollFieldIntoViewOnFocus}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setDraftTargetYearText(raw);
                            const val = Number(raw);
                            if (raw.trim() !== '' && Number.isFinite(val)) {
                              setDraftTargetYear(Math.round(val));
                            }
                          }}
                          onBlur={() => {
                            const clamped = Math.max(
                              2025,
                              Math.min(2035, Number.isFinite(Number(draftTargetYearText)) && draftTargetYearText.trim() !== '' ? Math.round(Number(draftTargetYearText)) : prefs.targetYear)
                            );
                            setDraftTargetYear(clamped);
                            setDraftTargetYearText(String(clamped));
                          }}
                          className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A] font-mono"
                        />
                      </label>
                      <label className="block text-xs font-semibold text-[#64748B]">
                        Target Score (0–{draftTargetExam === 'JEE Advanced' ? 360 : 300})
                        <input
                          type="number"
                          min={0}
                          max={draftTargetExam === 'JEE Advanced' ? 360 : 300}
                          value={draftTargetScoreText}
                          onFocus={scrollFieldIntoViewOnFocus}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setDraftTargetScoreText(raw);
                            const maxScore = draftTargetExam === 'JEE Advanced' ? 360 : 300;
                            const val = Number(raw);
                            if (raw.trim() !== '' && Number.isFinite(val)) {
                              setDraftTargetScore(Math.max(0, Math.min(maxScore, Math.round(val))));
                            }
                          }}
                          onBlur={() => {
                            const maxScore = draftTargetExam === 'JEE Advanced' ? 360 : 300;
                            const parsed = Number(draftTargetScoreText);
                            const clamped =
                              draftTargetScoreText.trim() !== '' && Number.isFinite(parsed)
                                ? Math.max(0, Math.min(maxScore, Math.round(parsed)))
                                : prefs.targetScore;
                            setDraftTargetScore(clamped);
                            setDraftTargetScoreText(String(clamped));
                          }}
                          className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A] font-mono"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {sheet === 'edit_profile' && (
                  <div className="space-y-3.5">
                    <label className="block text-xs font-semibold text-[#64748B]">
                      Display Name
                      <input
                        type="text"
                        value={draftName}
                        onFocus={scrollFieldIntoViewOnFocus}
                        onChange={(e) => setDraftName(e.target.value)}
                        placeholder="e.g. Suveash"
                        className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A]"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-[#64748B]">
                      Username
                      <input
                        type="text"
                        value={draftUsername}
                        onFocus={scrollFieldIntoViewOnFocus}
                        onChange={(e) => setDraftUsername(e.target.value)}
                        placeholder="e.g. suveash_jee"
                        className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A]"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-[#64748B]">
                      {isSignedIn
                        ? 'Signed-in Email (managed by account)'
                        : 'Email (optional in Local mode)'}
                      <input
                        type="email"
                        readOnly={isSignedIn}
                        value={isSignedIn ? authUser?.email || draftEmail : draftEmail}
                        onFocus={scrollFieldIntoViewOnFocus}
                        onChange={(e) => {
                          if (!isSignedIn) setDraftEmail(e.target.value);
                        }}
                        placeholder="you@example.com"
                        className={`mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A] ${
                          isSignedIn ? 'bg-[#F8FAFC] text-[#64748B] cursor-not-allowed' : ''
                        }`}
                      />
                    </label>
                  </div>
                )}

                {sheet === 'cloud_auth' && (
                  <form
                    id="cloud-auth-form"
                    onSubmit={(e) => void handleCloudFormSubmit(e)}
                    className="space-y-3.5"
                  >
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#EEF2F8] p-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('signup');
                          setAuthError(null);
                          setAuthResetMessage(null);
                        }}
                        className={`min-h-[38px] rounded-lg py-1.5 text-xs font-semibold ${
                          authMode === 'signup'
                            ? 'bg-white text-[#2563EB] shadow-2xs'
                            : 'text-[#64748B]'
                        }`}
                      >
                        Sign Up
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('login');
                          setAuthError(null);
                          setAuthResetMessage(null);
                        }}
                        className={`min-h-[38px] rounded-lg py-1.5 text-xs font-semibold ${
                          authMode === 'login'
                            ? 'bg-white text-[#2563EB] shadow-2xs'
                            : 'text-[#64748B]'
                        }`}
                      >
                        Log In
                      </button>
                    </div>

                    {authMode === 'signup' && (
                      <>
                        <label className="block text-xs font-semibold text-[#64748B]">
                          Display Name
                          <input
                            type="text"
                            autoComplete="name"
                            value={draftName}
                            onFocus={scrollFieldIntoViewOnFocus}
                            onChange={(e) => setDraftName(e.target.value)}
                            placeholder="e.g. Suveash"
                            className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A]"
                          />
                        </label>
                        <label className="block text-xs font-semibold text-[#64748B]">
                          Username
                          <input
                            type="text"
                            autoComplete="username"
                            value={draftUsername}
                            onFocus={scrollFieldIntoViewOnFocus}
                            onChange={(e) => setDraftUsername(e.target.value)}
                            placeholder="suveash_jee"
                            className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A]"
                          />
                        </label>
                      </>
                    )}

                    <label className="block text-xs font-semibold text-[#64748B]">
                      Email
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={draftEmail}
                        onFocus={scrollFieldIntoViewOnFocus}
                        onChange={(e) => setDraftEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A]"
                      />
                    </label>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-[#64748B]">
                        Password
                        <input
                          type="password"
                          required
                          autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                          value={draftPassword}
                          onFocus={scrollFieldIntoViewOnFocus}
                          onChange={(e) => setDraftPassword(e.target.value)}
                          placeholder="At least 6 characters"
                          className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A]"
                        />
                      </label>
                      {authMode === 'login' && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={authBusy || resetBusy}
                            onClick={() => void handleForgotPassword()}
                            className="text-xs font-medium text-[#2563EB] transition-colors hover:text-[#1D4ED8] hover:underline disabled:opacity-50"
                          >
                            {resetBusy ? 'Sending reset link...' : 'Forgot password?'}
                          </button>
                        </div>
                      )}
                    </div>

                    {authError && (
                      <p
                        role="alert"
                        className="rounded-xl bg-[#FEF2F2] p-2.5 text-xs font-medium text-[#DC2626]"
                      >
                        {authError}
                      </p>
                    )}

                    {authResetMessage && (
                      <p
                        role="status"
                        className="rounded-xl bg-[#ECFDF5] p-2.5 text-xs font-medium text-[#047857]"
                      >
                        {authResetMessage}
                      </p>
                    )}

                    <p className="text-center text-[11px] leading-relaxed text-[#64748B]">
                      Encrypted cloud backup. Saving on this device always stays available.
                    </p>
                  </form>
                )}

                {sheet === 'request_sheet' && (
                  <div className="space-y-4">
                    <form
                      id="user-request-form"
                      onSubmit={(e) => void handleRequestSubmit(e)}
                      className="space-y-3.5"
                    >
                      <div
                        className="grid grid-cols-2 gap-1 rounded-2xl bg-[#EEF2F8] p-1"
                        role="group"
                        aria-label="Request type"
                      >
                        <button
                          type="button"
                          aria-pressed={reqKind === 'qp'}
                          onClick={() => {
                            setReqKind('qp');
                            setReqFeedback(null);
                          }}
                          className={`min-h-[40px] rounded-xl px-2 text-xs font-semibold transition-all ${
                            reqKind === 'qp'
                              ? 'bg-white text-[#2563EB] shadow-2xs'
                              : 'text-[#64748B] hover:text-[#0F172A]'
                          }`}
                        >
                          Question Paper (QP)
                        </button>
                        <button
                          type="button"
                          aria-pressed={reqKind === 'feature'}
                          onClick={() => {
                            setReqKind('feature');
                            setReqFeedback(null);
                          }}
                          className={`min-h-[40px] rounded-xl px-2 text-xs font-semibold transition-all ${
                            reqKind === 'feature'
                              ? 'bg-white text-[#2563EB] shadow-2xs'
                              : 'text-[#64748B] hover:text-[#0F172A]'
                          }`}
                        >
                          Feature / Upgrade
                        </button>
                      </div>

                      <label className="block text-xs font-semibold text-[#64748B]">
                        {reqKind === 'qp' ? 'Paper Title' : 'Feature Title'}
                        <input
                          type="text"
                          required
                          maxLength={160}
                          value={reqTitle}
                          onFocus={scrollFieldIntoViewOnFocus}
                          onChange={(e) => setReqTitle(e.target.value)}
                          placeholder={
                            reqKind === 'qp'
                              ? 'e.g. JEE Main 2025 April Shift 2'
                              : 'e.g. Formula sheet quick-view in review'
                          }
                          className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A]"
                        />
                      </label>

                      <label className="block text-xs font-semibold text-[#64748B]">
                        {reqKind === 'qp'
                          ? 'Exam / Year / Shift (optional)'
                          : 'App Area (optional)'}
                        <input
                          type="text"
                          maxLength={120}
                          value={reqExamMeta}
                          onFocus={scrollFieldIntoViewOnFocus}
                          onChange={(e) => setReqExamMeta(e.target.value)}
                          placeholder={
                            reqKind === 'qp'
                              ? 'e.g. JEE Main · 2025 · 4 Apr S2'
                              : 'e.g. Analysis, Live Exam, Mistake Notebook'
                          }
                          className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A]"
                        />
                      </label>

                      <label className="block text-xs font-semibold text-[#64748B]">
                        Details
                        <textarea
                          required
                          rows={3}
                          maxLength={2000}
                          value={reqDetails}
                          onFocus={scrollFieldIntoViewOnFocus}
                          onChange={(e) => setReqDetails(e.target.value)}
                          placeholder={
                            reqKind === 'qp'
                              ? 'Add any details such as subject-wise split, memory-based vs official, or answer key notes...'
                              : 'Describe what would help you study or practice better...'
                          }
                          className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A]"
                        />
                      </label>

                      {!isSignedIn && (
                        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#BFDBFE] bg-[#EFF6FF] p-3 text-xs text-[#1E3A8A]">
                          <p className="min-w-0 flex-1 font-medium leading-snug">
                            Sign in to send directly to the developer&apos;s inbox and track replies.
                          </p>
                          <a
                            href={requestMailtoHref}
                            className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl border border-[#93C5FD] bg-white px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-[#F8FBFF]"
                          >
                            <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                            Email Instead
                          </a>
                        </div>
                      )}

                      {reqFeedback && (
                        <p
                          role="status"
                          className={`rounded-xl p-2.5 text-xs font-medium ${
                            reqFeedback.type === 'success'
                              ? 'bg-[#ECFDF5] text-[#065F46]'
                              : 'bg-[#FEF2F2] text-[#DC2626]'
                          }`}
                        >
                          {reqFeedback.text}
                        </p>
                      )}
                    </form>

                    {isSignedIn && (
                      <div className="space-y-2 border-t border-[#EEF2F8] pt-3.5">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wide text-[#64748B]">
                            My Submitted Requests ({myRequests.length})
                          </h4>
                          {userRequestsLoading && (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563EB]" aria-hidden="true" />
                          )}
                        </div>
                        {myRequests.length === 0 ? (
                          <p className="rounded-2xl bg-[#F8FAFC] p-3 text-xs text-[#64748B]">
                            You haven&apos;t sent any requests yet.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {myRequests.map((req) => {
                              const badge = USER_REQUEST_BADGE[req.status];
                              return (
                                <div
                                  key={req.id}
                                  className="rounded-2xl border border-[#E6ECF5] bg-[#F8FAFC] p-3 space-y-1.5"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                                    <span className="text-[10px] font-bold uppercase tracking-wide text-[#2563EB]">
                                      {req.kind === 'qp' ? 'QP Request' : 'Feature'}
                                    </span>
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.className}`}
                                    >
                                      {badge.label}
                                    </span>
                                  </div>
                                  <p className="text-xs font-bold text-[#0F172A] break-words">
                                    {req.title}
                                  </p>
                                  <p className="text-[11px] text-[#475569] line-clamp-3">
                                    {req.details}
                                  </p>
                                  {req.adminNote && (
                                    <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-1.5 text-[11px] text-[#1E3A8A]">
                                      <span className="font-bold">Developer note:</span> {req.adminNote}
                                    </div>
                                  )}
                                  <p className="text-[10px] text-[#94A3B8]">{req.relativeTime}</p>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {sheet === 'formats_sheet' && (
                  <div className="space-y-3">
                    <p className="text-xs leading-relaxed text-[#64748B]">
                      Download ready-to-use sample JSON files you can edit and import into your
                      library or analysis dashboard.
                    </p>
                    <div className="space-y-2.5">
                      {[
                        {
                          title: 'Sample Test Paper',
                          subtitle: 'MCQ, MSQ, Numerical question template',
                          filename: 'Test_Import_Format.json',
                          payload: TEST_IMPORT_FORMAT_TEMPLATE,
                        },
                        {
                          title: 'Sample Offline Analysis',
                          subtitle: 'Coaching / OMR test summary for Analysis',
                          filename: 'Offline_Analysis_Format.json',
                          payload: OFFLINE_ANALYSIS_FORMAT_TEMPLATE,
                        },
                        {
                          title: 'Sample Attempt Analysis',
                          subtitle: 'Mentor/external insights for Attempt Review',
                          filename: 'Attempt_Analysis_Format.json',
                          payload: ATTEMPT_ANALYSIS_FORMAT_TEMPLATE,
                        },
                      ].map((item) => (
                        <button
                          key={item.filename}
                          type="button"
                          onClick={() => {
                            setFormatDownloadError(null);
                            void downloadJsonFile(item.filename, item.payload).catch((err) => {
                              setFormatDownloadError(
                                err instanceof Error
                                  ? err.message
                                  : `Could not download ${item.filename}.`
                              );
                            });
                          }}
                          className="flex min-h-[62px] w-full items-center gap-3 rounded-2xl border border-[#DCE5F2] bg-[#F8FBFF] px-3.5 py-3 text-left transition-colors hover:border-[#93C5FD] hover:bg-[#EFF6FF]"
                        >
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#2563EB] shadow-2xs">
                            <FileJson2 className="h-4.5 w-4.5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-[#0F172A]">{item.title}</p>
                            <p className="text-[11px] leading-snug text-[#64748B]">
                              {item.subtitle}
                            </p>
                          </div>
                          <Download className="h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                    {formatDownloadError && (
                      <p className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                        {formatDownloadError}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* 3. Sticky Action Footer */}
              <div className="shrink-0 space-y-2 border-t border-[#EEF2F8] bg-white px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                {sheet === 'target_exam' && (
                  <button
                    type="button"
                    onClick={() => {
                      const maxScore = draftTargetExam === 'JEE Advanced' ? 360 : 300;
                      const parsedYear = Number(draftTargetYearText);
                      const nextYear =
                        draftTargetYearText.trim() !== '' && Number.isFinite(parsedYear)
                          ? Math.max(2025, Math.min(2035, Math.round(parsedYear)))
                          : prefs.targetYear;
                      const parsedScore = Number(draftTargetScoreText);
                      const nextScore =
                        draftTargetScoreText.trim() !== '' && Number.isFinite(parsedScore)
                          ? Math.max(0, Math.min(maxScore, Math.round(parsedScore)))
                          : 0;
                      onUpdatePrefs({
                        targetExam: draftTargetExam,
                        targetYear: nextYear,
                        targetScore: nextScore,
                      });
                      setSheet(null);
                    }}
                    className="min-h-[46px] w-full rounded-2xl bg-[#2563EB] text-sm font-semibold text-white hover:bg-[#1E3A8A]"
                  >
                    Save Changes
                  </button>
                )}

                {sheet === 'edit_profile' && (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdatePrefs({
                        displayName: draftName.trim() || 'Student',
                        username: sanitizeUsername(draftUsername),
                        email: draftEmail.trim(),
                      });
                      setSheet(null);
                    }}
                    className="min-h-[46px] w-full rounded-2xl bg-[#2563EB] text-sm font-semibold text-white hover:bg-[#1E3A8A]"
                  >
                    Save Changes
                  </button>
                )}

                {sheet === 'cloud_auth' && (
                  <>
                    <button
                      type="submit"
                      form="cloud-auth-form"
                      disabled={authBusy}
                      className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] text-sm font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-60"
                    >
                      {authBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                      {authMode === 'signup' ? 'Create Account & Sync' : 'Sign In & Sync'}
                    </button>
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => void handleGoogleClick()}
                      className="inline-flex min-h-[44px] w-full items-center justify-center rounded-2xl border border-[#DCE5F2] bg-white text-sm font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-60"
                    >
                      Continue with Google
                    </button>
                  </>
                )}

                {sheet === 'request_sheet' && (
                  isSignedIn ? (
                    <button
                      type="submit"
                      form="user-request-form"
                      disabled={reqBusy}
                      className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] text-sm font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-60"
                    >
                      {reqBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="h-4 w-4" aria-hidden="true" />
                      )}
                      {reqKind === 'qp' ? 'Send QP Request' : 'Send Feature Request'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={openCloudAuth}
                      className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] text-sm font-semibold text-white hover:bg-[#1E3A8A]"
                    >
                      <UserCheck className="h-4 w-4" aria-hidden="true" />
                      Sign In to Send Directly
                    </button>
                  )
                )}

                {sheet === 'formats_sheet' && (
                  <button
                    type="button"
                    onClick={() => setSheet(null)}
                    className="min-h-[46px] w-full rounded-2xl bg-[#2563EB] text-sm font-semibold text-white hover:bg-[#1E3A8A]"
                  >
                    Done
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

interface AppUpdateState {
  status: 'idle' | 'checking' | 'available' | 'up_to_date' | 'error';
  latestVersion?: string;
  downloadUrl?: string;
  releaseUrl?: string;
  message?: string;
}

const AppUpdateCheckRow: React.FC = () => {
  const [updateState, setUpdateState] = useState<AppUpdateState>({ status: 'idle' });

  const checkForUpdate = async () => {
    setUpdateState({ status: 'checking' });
    const { fetchLatestApkRelease } = await import('../utils/appUpdate');
    const result = await fetchLatestApkRelease();
    if (result.status === 'available') {
      setUpdateState({
        status: 'available',
        latestVersion: result.latestVersion,
        downloadUrl: result.downloadUrl,
        releaseUrl: result.releaseUrl,
        message: result.message,
      });
    } else {
      setUpdateState({
        status: 'error',
        message: result.message,
        releaseUrl: result.releaseUrl,
      });
    }
  };

  return (
    <div className="px-5 py-3.5">
      <div className="flex items-center gap-3.5">
        <Download className="h-5 w-5 shrink-0 text-[var(--accent-indigo)]" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-[#0F172A]">App Updates (APK)</p>
          <p className="text-xs text-[#64748B]">
            Check &amp; download the newest Android APK directly from here
          </p>
        </div>
        <button
          type="button"
          disabled={updateState.status === 'checking'}
          onClick={() => void checkForUpdate()}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full bg-[var(--bg-obsidian)] px-3.5 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
        >
          {updateState.status === 'checking' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {updateState.status === 'checking' ? 'Checking...' : 'Check'}
        </button>
      </div>

      {updateState.status === 'available' && updateState.downloadUrl && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--accent-indigo-bd)] bg-[var(--accent-indigo-bg)] px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[var(--accent-indigo)]">
              {updateState.message}
            </p>
            <p className="text-[11px] text-[#475569]">
              Tap Download APK to install directly over your current app.
            </p>
          </div>
          <a
            href={updateState.downloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              if (openExternalDownloadUrl(updateState.downloadUrl!)) {
                e.preventDefault();
              }
            }}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent-indigo)] px-4 py-1.5 text-xs font-bold text-white hover:bg-[var(--accent-indigo-hv)] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download APK
          </a>
        </div>
      )}

      {updateState.status === 'error' && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E2E0D8] bg-[#F8FAFC] px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-[#475569]">{updateState.message}</p>
          {updateState.releaseUrl && (
            <a
              href={updateState.releaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                if (openExternalDownloadUrl(updateState.releaseUrl!)) {
                  e.preventDefault();
                }
              }}
              className="text-xs font-bold text-[var(--accent-indigo)] hover:underline whitespace-nowrap"
            >
              Open Builds
            </a>
          )}
        </div>
      )}
    </div>
  );
};

