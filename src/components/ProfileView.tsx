import React, { useEffect, useState } from 'react';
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
  Loader2,
  LogOut,
  RefreshCw,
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
  TimerMode,
  UserPreferences,
} from '../types/exam';
import {
  FOURTH_STAT_META,
  getAvatarInitial,
  sanitizeUsername,
} from '../utils/appPrefs';
import { isAdminEmail } from '../utils/adminConfig';
import {
  loadExamFontScale,
  saveExamFontScale,
} from '../utils/examPrefs';
import { friendlyAuthError } from '../utils/cloudSync';
import { registerOverlayBackHandler } from '../utils/historyNav';
import { scrollFieldIntoViewOnFocus, useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { DeveloperAdminPanel } from './DeveloperAdminPanel';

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
}

type ActiveSheet = null | 'target_exam' | 'edit_profile' | 'cloud_auth';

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
  const [authBusy, setAuthBusy] = useState(false);
  const [draftTargetExam, setDraftTargetExam] = useState<TargetExamType>(prefs.targetExam);
  const [draftTargetYear, setDraftTargetYear] = useState(prefs.targetYear);
  const [draftTargetScore, setDraftTargetScore] = useState(prefs.targetScore);

  const isSignedIn = Boolean(authUser);
  const isAdmin = Boolean(authUser && isAdminEmail(authUser.email));
  const totalAnalysesCount =
    storageSummary.analysisCount + (storageSummary.offlineAnalysisCount ?? 0);

  useBodyScrollLock(Boolean(sheet));

  useEffect(() => {
    if (!sheet) return;
    const unregister = registerOverlayBackHandler('profile-sheet', () => {
      if (!authBusy) setSheet(null);
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !authBusy) setSheet(null);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKey);
    };
  }, [sheet, authBusy]);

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
    setSheet('cloud_auth');
  };

  const openTargetExam = () => {
    setDraftTargetExam(prefs.targetExam);
    setDraftTargetYear(prefs.targetYear);
    setDraftTargetScore(prefs.targetScore);
    setSheet('target_exam');
  };

  const handleSelectFont = (scale: ExamFontScale) => {
    setFontScale(scale);
    saveExamFontScale(scale);
  };

  const handleCloudFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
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

  const handleGoogleClick = async () => {
    setAuthError(null);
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
    <div className="space-y-5 ui-fade-in">
      {/* Screen Title Row (Notification bell lives in persistent top bar) */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
          Profile
        </h1>
      </div>

      {/* User Summary Header Card */}
      <section className="app-card flex items-center gap-4 rounded-3xl p-5">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[#E6EEFE] font-display text-2xl font-bold text-[#2563EB]">
          {getAvatarInitial(prefs.displayName)}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <h2 className="truncate font-display text-xl font-bold text-[#0F172A]">
              Hi, {prefs.displayName}
            </h2>
            <button
              type="button"
              onClick={openEditProfile}
              className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-[#2563EB] transition-colors hover:bg-[#EFF6FF]"
            >
              Edit
            </button>
          </div>
          <p className="truncate text-xs text-[#64748B]">
            @{prefs.username}
            {authUser?.email || prefs.email
              ? ` · ${authUser?.email || prefs.email}`
              : ' · Local profile'}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-[11px] font-semibold ${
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
                onClick={() => void onResendVerification()}
                className="rounded-full bg-[#FFFBEB] px-2.5 py-0.5 text-[11px] font-semibold text-[#B45309] hover:underline"
              >
                Verify email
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
            onClick={() => {
              if (!isSignedIn) {
                openCloudAuth();
              } else {
                onUpdatePrefs({ storageMode: 'cloud' });
                void onSyncCloudNow();
              }
            }}
            aria-pressed={prefs.storageMode === 'cloud'}
            className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-all sm:text-sm ${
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
            ? 'Your papers, attempts, mistake notes, offline analyses, and preferences sync securely with Firebase Firestore.'
            : isSignedIn
              ? 'Signed in, currently saving to Local Device only. Switch to Cloud Sync anytime to push & pull with Firestore.'
              : '100% offline IndexedDB mode — no login required. Sign in anytime to sync across devices with Firebase.'}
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
              {syncingCloud ? 'Syncing with Firebase...' : 'Sync Now'}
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
        />
      )}

      {/* Group 1: Exam Experience (Inline Instant Controls) */}
      <section className="app-card rounded-3xl p-5 space-y-4">
        <h2 className="font-display text-base font-bold text-[#0F172A]">Exam Experience</h2>

        {/* Inline Font Size */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-[#0F172A]">Question Font Size</span>
            <span className="font-mono text-[11px] text-[#64748B]">
              {fontScale === 'sm' ? '90%' : fontScale === 'lg' || fontScale === 'xl' ? '115%' : '100%'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#EEF2F8] p-1" role="group" aria-label="Question font size">
            {(
              [
                { id: 'sm', label: 'Small' },
                { id: 'md', label: 'Default' },
                { id: 'lg', label: 'Large' },
              ] as const
            ).map((opt) => {
              const active = opt.id === 'lg' ? fontScale === 'lg' || fontScale === 'xl' : fontScale === opt.id;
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

      {/* Group 3: Data & Diagnostics */}
      <section className="app-card overflow-hidden rounded-3xl">
        <div className="px-5 pb-3 pt-5">
          <h2 className="font-display text-base font-bold text-[#0F172A]">Data &amp; Diagnostics</h2>
          <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[#64748B] font-mono tabular-nums">
            <Database className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
            <span className="font-sans font-semibold text-[#0F172A]">Local Device Storage</span>
            <span aria-hidden="true">·</span>
            <span>{storageSummary.paperCount} papers</span>
            <span aria-hidden="true">·</span>
            <span>{storageSummary.attemptCount} attempts</span>
            <span aria-hidden="true">·</span>
            <span>{totalAnalysesCount} analyses</span>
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

          {isSignedIn && (
            <button
              type="button"
              onClick={() => void onCloudSignOut()}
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
            className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0F172A]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            onClick={() => {
              if (!authBusy) setSheet(null);
            }}
          >
            <div
              className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-[0_-12px_40px_-8px_rgba(15,23,42,0.25)] sm:rounded-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* 1. Sticky Header */}
              <div className="shrink-0 flex items-center justify-between gap-3 border-b border-[#EEF2F8] px-5 pt-4 pb-3">
                <h3 className="font-display text-lg font-bold text-[#0F172A]">
                  {sheet === 'target_exam' && 'Target Exam & Score'}
                  {sheet === 'edit_profile' && 'Edit Profile'}
                  {sheet === 'cloud_auth' &&
                    (authMode === 'signup' ? 'Create Cloud Account' : 'Sign In to Cloud')}
                </h3>
                <button
                  type="button"
                  disabled={authBusy}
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
                          onClick={() => setDraftTargetExam(exam)}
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
                          value={draftTargetYear}
                          onFocus={scrollFieldIntoViewOnFocus}
                          onChange={(e) => setDraftTargetYear(Number(e.target.value) || 2027)}
                          className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A] font-mono"
                        />
                      </label>
                      <label className="block text-xs font-semibold text-[#64748B]">
                        Target Score
                        <input
                          type="number"
                          min={1}
                          max={500}
                          value={draftTargetScore}
                          onFocus={scrollFieldIntoViewOnFocus}
                          onChange={(e) => setDraftTargetScore(Number(e.target.value) || 250)}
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
                      Email (optional in Local mode)
                      <input
                        type="email"
                        value={draftEmail}
                        onFocus={scrollFieldIntoViewOnFocus}
                        onChange={(e) => setDraftEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-base sm:text-sm text-[#0F172A]"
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

                    {authError && (
                      <p className="rounded-xl bg-[#FEF2F2] p-2.5 text-xs font-medium text-[#DC2626]">
                        {authError}
                      </p>
                    )}

                    <p className="text-center text-[11px] leading-relaxed text-[#64748B]">
                      Powered by Firebase Auth &amp; Firestore. Local offline mode always stays available.
                    </p>
                  </form>
                )}
              </div>

              {/* 3. Sticky Action Footer */}
              <div className="shrink-0 space-y-2 border-t border-[#EEF2F8] bg-white px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                {sheet === 'target_exam' && (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdatePrefs({
                        targetExam: draftTargetExam,
                        targetYear: Math.max(2025, Math.min(2035, Math.round(draftTargetYear))),
                        targetScore: Math.max(1, Math.min(500, Math.round(draftTargetScore))),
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
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
