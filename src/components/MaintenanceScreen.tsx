import React, { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  Clock,
  Download,
  Loader2,
  LogOut,
  Play,
  RefreshCw,
  ShieldCheck,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { JeeLogoMark } from './AppBrand';
import { getAppVersion, isNativeAndroidShell } from '../utils/appVersion';
import { pwaUpdateController } from '../utils/pwaUpdate';
import { openExternalDownloadUrl } from '../utils/fileDownload';
import type { ApkUpdateInfo } from '../utils/appUpdate';

interface MaintenanceScreenProps {
  message: string;
  eta?: string;
  isOfflineUnverified?: boolean;
  isUpdateRequired?: boolean;
  requiredVersion?: string;
  checking: boolean;
  signedInEmail?: string | null;
  isNonAdminSignedIn?: boolean;
  canResumeOfflineStrictExam?: boolean;
  offlineStrictExamTitle?: string;
  onResumeOfflineStrictExam?: () => void;
  onRefreshStatus: () => Promise<void> | void;
  onDeveloperSignIn: () => Promise<void>;
  onSignOut?: () => Promise<void>;
}

export const MaintenanceScreen: React.FC<MaintenanceScreenProps> = ({
  message,
  eta,
  isOfflineUnverified = false,
  isUpdateRequired = false,
  requiredVersion,
  checking,
  signedInEmail,
  isNonAdminSignedIn = false,
  canResumeOfflineStrictExam = false,
  offlineStrictExamTitle,
  onResumeOfflineStrictExam,
  onRefreshStatus,
  onDeveloperSignIn,
  onSignOut,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateNotice, setUpdateNotice] = useState<string | null>(null);
  const [apkInfo, setApkInfo] = useState<ApkUpdateInfo | null>(null);

  const isAndroidApk = isNativeAndroidShell();
  const appVersion = getAppVersion();

  const runUpdateCheck = async (auto = false) => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    if (!auto) setUpdateNotice(null);
    try {
      if (isAndroidApk || isUpdateRequired) {
        const { fetchLatestApkRelease } = await import('../utils/appUpdate');
        const info = await fetchLatestApkRelease();
        setApkInfo(info);
        if (!isAndroidApk && !auto) {
          const swResult = await pwaUpdateController.checkAndApplyUpdate();
          if (swResult === 'updated') {
            setUpdateNotice('Update found — reloading app…');
          } else if (swResult === 'offline') {
            setUpdateNotice('No internet connection. Reconnect and try again.');
          } else if (swResult === 'up_to_date' && info.status !== 'available') {
            setUpdateNotice('You are on the latest web version.');
          }
        }
        return;
      }

      const swResult = await pwaUpdateController.checkAndApplyUpdate();
      if (swResult === 'updated') {
        setUpdateNotice('Update found — reloading app…');
      } else if (swResult === 'offline') {
        if (!auto) setUpdateNotice('No internet connection. Reconnect and try again.');
      } else if (swResult === 'error') {
        if (!auto) setUpdateNotice('Could not check for updates right now. Try again shortly.');
      } else if (!auto) {
        setUpdateNotice(`You are on the latest version (v${appVersion}).`);
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  // Automatically check for a waiting/newer PWA build or latest APK when blocked on maintenance/update_required
  useEffect(() => {
    if (isOfflineUnverified) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void runUpdateCheck(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOfflineUnverified, isUpdateRequired]);

  const handleDevSignIn = async () => {
    if (signingIn) return;
    setAuthNotice(null);
    setSigningIn(true);
    try {
      await onDeveloperSignIn();
    } catch (err) {
      setAuthNotice(
        err instanceof Error ? err.message : 'Sign-in could not be completed. Please try again.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    if (!onSignOut || signingOut) return;
    setAuthNotice(null);
    setSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F4F0] text-[#0F172A] flex flex-col items-center justify-between px-4 py-8 sm:py-12">
      {/* Top Brand Header */}
      <header className="flex items-center gap-3 pt-[var(--safe-top)]">
        <JeeLogoMark size="sm" />
        <span className="font-display text-lg font-bold tracking-tight text-[#0F172A]">
          JEE CBT
        </span>
      </header>

      {/* Center Maintenance / Update Card */}
      <main className="w-full max-w-md my-8">
        <section
          role="alert"
          aria-live="polite"
          className="rounded-2xl border border-[#E8E6E0] bg-white p-7 sm:p-8 text-center shadow-[0_8px_30px_-12px_rgba(15,23,42,0.08)] space-y-5"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E0E7FF] bg-[#EEF2FF] text-[#4F46E5]">
            {isOfflineUnverified ? (
              <WifiOff className="h-7 w-7" aria-hidden="true" />
            ) : isUpdateRequired ? (
              <ArrowDownToLine className="h-7 w-7" aria-hidden="true" />
            ) : (
              <Wrench className="h-7 w-7" aria-hidden="true" />
            )}
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
              {isUpdateRequired ? 'Update Required' : 'Under Maintenance'}
            </h1>
            <p className="text-sm leading-relaxed text-[#475569]">{message}</p>
            {isUpdateRequired && requiredVersion && (
              <p className="font-mono text-[11px] font-medium text-[#64748B]">
                Current: v{appVersion} · Required: v{requiredVersion}+
              </p>
            )}
          </div>

          {eta && !isUpdateRequired && (
            <div className="flex justify-center">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E8E6E0] bg-[#F5F4F0] px-3.5 py-1.5 font-mono text-xs font-medium text-[#334155]">
                <Clock className="h-3.5 w-3.5 text-[#4F46E5]" aria-hidden="true" />
                <span>Expected back: {eta}</span>
              </span>
            </div>
          )}

          {canResumeOfflineStrictExam && onResumeOfflineStrictExam && (
            <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-left space-y-2.5">
              <p className="text-xs font-semibold text-[#92400E]">
                Saved Strict-Mode Exam Available Offline
              </p>
              <p className="text-[11px] leading-relaxed text-[#B45309]">
                You can resume{' '}
                <span className="font-semibold">
                  {offlineStrictExamTitle || 'your strict-mode exam'}
                </span>{' '}
                without internet. All other tabs remain locked until status is verified online.
              </p>
              <button
                type="button"
                onClick={onResumeOfflineStrictExam}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full bg-[#D97706] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#B45309]"
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Resume Strict-Mode Exam</span>
              </button>
            </div>
          )}

          <div className="space-y-2.5">
            {apkInfo?.status === 'available' && apkInfo.downloadUrl && (isAndroidApk || isUpdateRequired) && (
              <a
                href={apkInfo.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (openExternalDownloadUrl(apkInfo.downloadUrl!)) {
                    e.preventDefault();
                  }
                }}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#059669] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#047857]"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Download Latest APK ({apkInfo.latestVersion})</span>
              </a>
            )}

            <button
              type="button"
              disabled={checking}
              onClick={() => void onRefreshStatus()}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#4F46E5] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#4338CA] active:bg-[#3730A3] disabled:cursor-not-allowed disabled:opacity-70"
            >
              {checking ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{checking ? 'Checking Status…' : 'Refresh Status'}</span>
            </button>

            <button
              type="button"
              disabled={checkingUpdate}
              onClick={() => void runUpdateCheck(false)}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full border border-[#DCE5F2] bg-[#F8FAFC] px-4 py-2 text-xs font-semibold text-[#334155] transition-colors hover:bg-[#EEF2F8] disabled:cursor-not-allowed disabled:opacity-70"
            >
              {checkingUpdate ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5 text-[#4F46E5]" aria-hidden="true" />
              )}
              <span>{checkingUpdate ? 'Checking for Update…' : 'Check for App Update'}</span>
            </button>
          </div>

          {updateNotice && (
            <p className="rounded-xl border border-[#DCE5F2] bg-[#F8FAFC] px-3 py-2 text-xs font-medium text-[#334155]">
              {updateNotice}
            </p>
          )}

          {isNonAdminSignedIn && (
            <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E] space-y-1.5">
              <p>
                Signed in as{' '}
                <span className="font-mono font-semibold">{signedInEmail || 'your account'}</span>,
                which does not have developer access during maintenance.
              </p>
              {onSignOut && (
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => void handleSignOut()}
                  className="inline-flex items-center gap-1 font-semibold text-[#B45309] underline-offset-2 hover:underline disabled:opacity-60"
                >
                  <LogOut className="h-3 w-3" aria-hidden="true" />
                  <span>{signingOut ? 'Signing out…' : 'Sign out & switch account'}</span>
                </button>
              )}
            </div>
          )}

          {authNotice && (
            <p className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
              {authNotice}
            </p>
          )}
        </section>
      </main>

      {/* Subtle Developer Sign-In Footer */}
      <footer className="pb-[var(--safe-bottom)] text-center space-y-1.5">
        <p className="font-mono text-[10px] text-[#94A3B8]">v{appVersion}</p>
        <button
          type="button"
          disabled={signingIn}
          onClick={() => void handleDevSignIn()}
          className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-[#64748B] transition-colors hover:bg-[#ECEAE4] hover:text-[#0F172A] disabled:opacity-60"
        >
          {signingIn ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5 text-[#4F46E5]" aria-hidden="true" />
          )}
          <span>{signingIn ? 'Signing in…' : 'Developer Sign In'}</span>
        </button>
      </footer>
    </div>
  );
};
