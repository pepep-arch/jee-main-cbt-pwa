import React, { useState } from 'react';
import { Clock, Loader2, LogOut, RefreshCw, ShieldCheck, WifiOff, Wrench } from 'lucide-react';
import { JeeLogoMark } from './AppBrand';

interface MaintenanceScreenProps {
  message: string;
  eta?: string;
  isOfflineUnverified?: boolean;
  checking: boolean;
  signedInEmail?: string | null;
  isNonAdminSignedIn?: boolean;
  onRefreshStatus: () => Promise<void> | void;
  onDeveloperSignIn: () => Promise<void>;
  onSignOut?: () => Promise<void>;
}

export const MaintenanceScreen: React.FC<MaintenanceScreenProps> = ({
  message,
  eta,
  isOfflineUnverified = false,
  checking,
  signedInEmail,
  isNonAdminSignedIn = false,
  onRefreshStatus,
  onDeveloperSignIn,
  onSignOut,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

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

      {/* Center Maintenance Card */}
      <main className="w-full max-w-md my-8">
        <section
          role="alert"
          aria-live="polite"
          className="rounded-2xl border border-[#E8E6E0] bg-white p-7 sm:p-8 text-center shadow-[0_8px_30px_-12px_rgba(15,23,42,0.08)] space-y-5"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E0E7FF] bg-[#EEF2FF] text-[#4F46E5]">
            {isOfflineUnverified ? (
              <WifiOff className="h-7 w-7" aria-hidden="true" />
            ) : (
              <Wrench className="h-7 w-7" aria-hidden="true" />
            )}
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
              Under Maintenance
            </h1>
            <p className="text-sm leading-relaxed text-[#475569]">{message}</p>
          </div>

          {eta && (
            <div className="flex justify-center">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E8E6E0] bg-[#F5F4F0] px-3.5 py-1.5 font-mono text-xs font-medium text-[#334155]">
                <Clock className="h-3.5 w-3.5 text-[#4F46E5]" aria-hidden="true" />
                <span>Expected back: {eta}</span>
              </span>
            </div>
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
      <footer className="pb-[var(--safe-bottom)] text-center space-y-2">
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
