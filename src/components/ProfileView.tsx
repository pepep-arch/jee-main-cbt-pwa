import React, { useState } from 'react';
import {
  ArchiveRestore,
  Bug,
  ChevronRight,
  Cloud,
  CloudCog,
  Download,
  Gauge,
  LogOut,
  PlayCircle,
  Target,
  Type,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ExamFontScale,
  FourthStatKind,
  TargetExamType,
  UserPreferences,
} from '../types/exam';
import {
  FOURTH_STAT_META,
  getAvatarInitial,
  sanitizeUsername,
} from '../utils/appPrefs';
import {
  loadExamFontScale,
  saveExamFontScale,
} from '../utils/examPrefs';

interface ProfileViewProps {
  prefs: UserPreferences;
  bugReportsCount: number;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onBackupData: () => Promise<void>;
  onTriggerRestore: () => void;
  onOpenBugReports: () => void;
  onReplayEntryDemo: () => void;
}

type ActiveSheet =
  | null
  | 'fourth_stat'
  | 'exam_display'
  | 'target_exam'
  | 'edit_profile'
  | 'cloud_auth';

export const ProfileView: React.FC<ProfileViewProps> = ({
  prefs,
  bugReportsCount,
  onUpdatePrefs,
  onBackupData,
  onTriggerRestore,
  onOpenBugReports,
  onReplayEntryDemo,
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
  const [draftTargetExam, setDraftTargetExam] = useState<TargetExamType>(prefs.targetExam);
  const [draftTargetYear, setDraftTargetYear] = useState(prefs.targetYear);
  const [draftTargetScore, setDraftTargetScore] = useState(prefs.targetScore);

  const openEditProfile = () => {
    setDraftName(prefs.displayName);
    setDraftUsername(prefs.username);
    setDraftEmail(prefs.email);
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

  const handleCloudFormSubmit = (e: React.FormEvent) => {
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
    // Phase 1 local profile fallback — live Supabase Auth connects in Phase 2
    onUpdatePrefs({
      displayName: draftName.trim() || cleanUser,
      username: cleanUser,
      email: cleanEmail,
      storageMode: 'cloud',
      cloudSignedIn: true,
    });
    setSheet(null);
  };

  return (
    <div className="space-y-5 ui-fade-in">
      {/* Screen 5 Title Row (Notification bell lives in the persistent top bar) */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
          Profile
        </h1>
      </div>

      {/* User Summary Card */}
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
              className="text-xs font-semibold text-[#2563EB] hover:underline shrink-0"
            >
              Edit
            </button>
          </div>
          <p className="truncate text-xs text-[#64748B]">
            @{prefs.username}
            {prefs.email ? ` · ${prefs.email}` : ' · Local profile'}
          </p>
          <span
            className={`mt-1 inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-[11px] font-semibold ${
              prefs.storageMode === 'cloud'
                ? 'bg-[#ECFDF5] text-[#059669]'
                : 'bg-[#EEF2F8] text-[#475569]'
            }`}
          >
            <Cloud className="h-3 w-3" aria-hidden="true" />
            {prefs.storageMode === 'cloud'
              ? prefs.cloudSignedIn
                ? 'Cloud Ready (Local Fallback)'
                : 'Cloud Sync Selected'
              : 'Local Device'}
          </span>
        </div>
      </section>

      {/* Storage Mode Toggle Card */}
      <section className="app-card rounded-3xl p-5 space-y-3">
        <h2 className="font-display text-base font-bold text-[#0F172A]">Storage Mode</h2>
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[#EEF2F8] p-1">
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
              if (!prefs.cloudSignedIn) {
                openCloudAuth();
              } else {
                onUpdatePrefs({ storageMode: 'cloud' });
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
          {prefs.storageMode === 'cloud'
            ? 'Live Supabase sync connects in Phase 2. Your account details and tests stay safely stored locally on this device in the meantime.'
            : '100% offline IndexedDB mode — no login required. Switch to Cloud Sync anytime to set up your email & username.'}
        </p>
        {!prefs.cloudSignedIn && (
          <button
            type="button"
            onClick={openCloudAuth}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:underline"
          >
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Sign up / Log in with Email, Username &amp; Password
          </button>
        )}
      </section>

      {/* Customizations & Settings List */}
      <section className="app-card overflow-hidden rounded-3xl">
        <div className="px-5 pb-2 pt-5">
          <h2 className="font-display text-base font-bold text-[#0F172A]">
            Customizations &amp; Settings
          </h2>
        </div>

        <div className="divide-y divide-[#EEF2F8]">
          <button
            type="button"
            onClick={() => setSheet('fourth_stat')}
            className="flex min-h-[58px] w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
          >
            <Gauge className="h-5 w-5 shrink-0 text-[#475569]" aria-hidden="true" />
            <span className="flex-1 text-sm font-medium text-[#0F172A]">
              Customize 4th Stat Card ({FOURTH_STAT_META[prefs.fourthStatKind].shortLabel})
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setSheet('exam_display')}
            className="flex min-h-[58px] w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
          >
            <Type className="h-5 w-5 shrink-0 text-[#475569]" aria-hidden="true" />
            <span className="flex-1 text-sm font-medium text-[#0F172A]">
              Exam Display (Font Size &amp; Shortcuts)
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={openTargetExam}
            className="flex min-h-[58px] w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
          >
            <Target className="h-5 w-5 shrink-0 text-[#475569]" aria-hidden="true" />
            <span className="flex-1 text-sm font-medium text-[#0F172A]">
              Target Exam ({prefs.targetExam} {prefs.targetYear})
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => void onBackupData()}
            className="flex min-h-[58px] w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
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
            className="flex min-h-[58px] w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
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
            className="flex min-h-[58px] w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
          >
            <Bug className="h-5 w-5 shrink-0 text-[#475569]" aria-hidden="true" />
            <span className="flex-1 text-sm font-medium text-[#0F172A]">
              Saved Bug Reports{bugReportsCount > 0 ? ` (${bugReportsCount})` : ''}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onReplayEntryDemo}
            className="flex min-h-[58px] w-full items-center gap-3.5 px-5 py-3 text-left transition-colors hover:bg-[#F8FAFC]"
          >
            <PlayCircle className="h-5 w-5 shrink-0 text-[#475569]" aria-hidden="true" />
            <span className="flex-1 text-sm font-medium text-[#0F172A]">
              Replay Entry Demo
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
          </button>

          {prefs.cloudSignedIn && (
            <button
              type="button"
              onClick={() => onUpdatePrefs({ cloudSignedIn: false, storageMode: 'local' })}
              className="flex min-h-[58px] w-full items-center gap-3.5 px-5 py-3 text-left text-[#DC2626] transition-colors hover:bg-[#FEF2F2]"
            >
              <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="flex-1 text-sm font-semibold">Sign Out</span>
            </button>
          )}
        </div>
      </section>

      {/* Modals / Bottom Sheets for Settings */}
      {sheet && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/40 backdrop-blur-[2px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setSheet(null)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#0F172A]">
                {sheet === 'fourth_stat' && 'Customize 4th Stat Card'}
                {sheet === 'exam_display' && 'Exam Display'}
                {sheet === 'target_exam' && 'Target Exam & Score'}
                {sheet === 'edit_profile' && 'Edit Profile'}
                {sheet === 'cloud_auth' && (authMode === 'signup' ? 'Create Cloud Profile' : 'Log In to Cloud')}
              </h3>
              <button
                type="button"
                onClick={() => setSheet(null)}
                aria-label="Close settings dialog"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {sheet === 'fourth_stat' && (
              <div className="space-y-2.5">
                {(['best_score', 'study_streak', 'focus_exits', 'target_score'] as FourthStatKind[]).map(
                  (kind) => {
                    const meta = FOURTH_STAT_META[kind];
                    const selected = prefs.fourthStatKind === kind;
                    return (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => {
                          onUpdatePrefs({ fourthStatKind: kind });
                          setSheet(null);
                        }}
                        className={`w-full rounded-2xl border p-4 text-left transition-colors ${
                          selected
                            ? 'border-[#2563EB] bg-[#F8FBFF]'
                            : 'border-[#E6ECF5] bg-white hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <p className="text-sm font-bold text-[#0F172A]">{meta.label}</p>
                        <p className="mt-0.5 text-xs text-[#64748B]">{meta.description}</p>
                      </button>
                    );
                  }
                )}
              </div>
            )}

            {sheet === 'exam_display' && (
              <div className="space-y-5">
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">Question Font Size</p>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'sm', label: 'Small', sub: '90%' },
                        { id: 'md', label: 'Default', sub: '100%' },
                        { id: 'lg', label: 'Large', sub: '115%' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectFont(opt.id)}
                        className={`rounded-2xl border p-3 text-center transition-colors ${
                          fontScale === opt.id
                            ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                            : 'border-[#E6ECF5] bg-white text-[#334155] hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <span className="block text-sm font-bold">{opt.label}</span>
                        <span className="block font-mono text-[11px] opacity-75">{opt.sub}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[#E6ECF5] p-4">
                  <div>
                    <p className="text-sm font-bold text-[#0F172A]">Keyboard Shortcuts</p>
                    <p className="mt-0.5 text-xs text-[#64748B]">
                      Keys 1–4 / A–D, N/→, P/←, M (Mark), C (Clear) inside live exams.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.keyboardShortcutsEnabled}
                    onChange={(e) =>
                      onUpdatePrefs({ keyboardShortcutsEnabled: e.target.checked })
                    }
                    className="h-5 w-5 rounded border-[#CBD5E1] accent-[#2563EB]"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setSheet(null)}
                  className="min-h-[44px] w-full rounded-2xl bg-[#2563EB] text-sm font-semibold text-white hover:bg-[#1E3A8A]"
                >
                  Done
                </button>
              </div>
            )}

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
                      onChange={(e) => setDraftTargetYear(Number(e.target.value) || 2027)}
                      className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A] font-mono"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-[#64748B]">
                    Target Score
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={draftTargetScore}
                      onChange={(e) => setDraftTargetScore(Number(e.target.value) || 250)}
                      className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A] font-mono"
                    />
                  </label>
                </div>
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
                  className="min-h-[44px] w-full rounded-2xl bg-[#2563EB] text-sm font-semibold text-white hover:bg-[#1E3A8A]"
                >
                  Save Targets
                </button>
              </div>
            )}

            {sheet === 'edit_profile' && (
              <div className="space-y-3.5">
                <label className="block text-xs font-semibold text-[#64748B]">
                  Display Name
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="e.g. Suveash"
                    className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-sm text-[#0F172A]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#64748B]">
                  Username
                  <input
                    type="text"
                    value={draftUsername}
                    onChange={(e) => setDraftUsername(e.target.value)}
                    placeholder="e.g. suveash_jee"
                    className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-sm text-[#0F172A]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#64748B]">
                  Email (optional in Local mode)
                  <input
                    type="email"
                    value={draftEmail}
                    onChange={(e) => setDraftEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-sm text-[#0F172A]"
                  />
                </label>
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
                  className="mt-1 min-h-[44px] w-full rounded-2xl bg-[#2563EB] text-sm font-semibold text-white hover:bg-[#1E3A8A]"
                >
                  Save Profile
                </button>
              </div>
            )}

            {sheet === 'cloud_auth' && (
              <form onSubmit={handleCloudFormSubmit} className="space-y-3.5">
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#EEF2F8] p-1">
                  <button
                    type="button"
                    onClick={() => setAuthMode('signup')}
                    className={`rounded-lg py-1.5 text-xs font-semibold ${
                      authMode === 'signup' ? 'bg-white text-[#2563EB] shadow-2xs' : 'text-[#64748B]'
                    }`}
                  >
                    Sign Up
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode('login')}
                    className={`rounded-lg py-1.5 text-xs font-semibold ${
                      authMode === 'login' ? 'bg-white text-[#2563EB] shadow-2xs' : 'text-[#64748B]'
                    }`}
                  >
                    Log In
                  </button>
                </div>

                {authMode === 'signup' && (
                  <label className="block text-xs font-semibold text-[#64748B]">
                    Username
                    <input
                      type="text"
                      value={draftUsername}
                      onChange={(e) => setDraftUsername(e.target.value)}
                      placeholder="suveash_jee"
                      className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
                    />
                  </label>
                )}

                <label className="block text-xs font-semibold text-[#64748B]">
                  Email
                  <input
                    type="email"
                    required
                    value={draftEmail}
                    onChange={(e) => setDraftEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
                  />
                </label>

                <label className="block text-xs font-semibold text-[#64748B]">
                  Password
                  <input
                    type="password"
                    required
                    value={draftPassword}
                    onChange={(e) => setDraftPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="mt-1 w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
                  />
                </label>

                {authError && <p className="text-xs font-medium text-[#DC2626]">{authError}</p>}

                <p className="rounded-xl bg-[#F4F7FC] p-2.5 text-[11px] leading-relaxed text-[#64748B]">
                  Phase 1 saves this profile locally on your device. Live Supabase Cloud Sync and authentication wire in Phase 2 once keys are added.
                </p>

                <button
                  type="submit"
                  className="min-h-[46px] w-full rounded-2xl bg-[#2563EB] text-sm font-semibold text-white hover:bg-[#1E3A8A]"
                >
                  {authMode === 'signup' ? 'Save & Enable Cloud Mode' : 'Log In'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
