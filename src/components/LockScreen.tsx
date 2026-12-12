import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  LockKeyhole,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  type AuthorizedUsername,
  MIN_CUSTOM_PASSWORD_LENGTH,
  hasAnyPasswordConfigured,
  hasPasswordForUser,
  resolveAuthorizedUsername,
  setupCustomPassword,
  verifyEntryCredentials,
} from '../utils/entryLock';

interface LockScreenProps {
  onUnlock: (username: AuthorizedUsername) => void;
  onBackToHome?: () => void;
}

export const LockScreen: React.FC<LockScreenProps> = ({ onUnlock, onBackToHome }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const usernameInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const confirmInputRef = useRef<HTMLInputElement>(null);

  const canonicalUser = useMemo(() => resolveAuthorizedUsername(username), [username]);

  // Show per-user setup if this recognized user hasn't set a password yet,
  // OR if nobody has configured a password on this device yet.
  const isSetupMode = useMemo(() => {
    if (canonicalUser) {
      return !hasPasswordForUser(canonicalUser);
    }
    return !hasAnyPasswordConfigured();
  }, [canonicalUser]);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (isSetupMode) {
      const result = setupCustomPassword(username, password, confirmPassword);
      if (result.valid && result.username) {
        setError(null);
        setUsername('');
        setPassword('');
        setConfirmPassword('');
        onUnlock(result.username);
        return;
      }

      setError(result.error ?? 'Unable to save password');
      if (!username.trim() || result.error?.toLowerCase().includes('username')) {
        usernameInputRef.current?.focus();
      } else if (result.error?.toLowerCase().includes('match')) {
        confirmInputRef.current?.focus();
        confirmInputRef.current?.select();
      } else {
        passwordInputRef.current?.focus();
        passwordInputRef.current?.select();
      }
      return;
    }

    const result = verifyEntryCredentials(username, password);
    if (result.valid && result.username) {
      setError(null);
      setUsername('');
      setPassword('');
      onUnlock(result.username);
      return;
    }

    setError(result.error ?? 'Invalid username or password');
    if (!username.trim()) {
      usernameInputRef.current?.focus();
    } else {
      passwordInputRef.current?.focus();
      passwordInputRef.current?.select();
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F4F6F8] px-4 py-8">
      <div className="w-full max-w-sm">
        {onBackToHome && (
          <div className="mb-3">
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-[#0F2942]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              About / Home
            </button>
          </div>
        )}
        <div className="w-full rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-8">
        {/* JEE Minimal Navy Badge Logo (#0F2942 + #26AF8B pill & dot) */}
        <div className="flex flex-col items-center text-center">
          <div
            className="h-16 w-16 overflow-hidden rounded-2xl shadow-sm ring-1 ring-slate-900/5"
            aria-hidden="true"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 512 512"
              className="h-full w-full"
            >
              <rect width="512" height="512" fill="#0F2942" />
              <g>
                <path
                  fill="#FFFFFF"
                  d="M165 166h37v79c0 31-18 47-47 47-26 0-40-15-40-40v-8h34v6c0 9 3 13 9 13 5 0 7-4 7-14v-83z"
                />
                <path
                  fill="#FFFFFF"
                  d="M214 166h85v30h-49v17h41v29h-41v18h49v30h-85V166z"
                />
                <path
                  fill="#FFFFFF"
                  d="M311 166h85v30h-49v17h41v29h-41v18h49v30h-85V166z"
                />
                <rect x="160" y="326" width="152" height="24" rx="12" fill="#26AF8B" />
                <circle cx="342" cy="338" r="12" fill="#26AF8B" />
              </g>
            </svg>
          </div>

          <h1 className="mt-4 text-xl font-bold tracking-tight text-[#0F2942]">
            JEE Main CBT
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            {isSetupMode
              ? canonicalUser
                ? `First-time setup for ${canonicalUser}. Choose your own password to continue.`
                : 'First-time setup. Enter your authorized username and set your own password.'
              : 'Authorized access only. Sign in with your username and password.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          {/* Username Field */}
          <div>
            <label
              htmlFor="entry-username-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Username
            </label>
            <div className="relative mt-1.5">
              <span
                className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400"
                aria-hidden="true"
              >
                <User className="h-4 w-4" />
              </span>
              <input
                ref={usernameInputRef}
                id="entry-username-input"
                type="text"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Enter authorized username"
                autoComplete="username"
                autoCapitalize="words"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                aria-invalid={error ? 'true' : 'false'}
                aria-describedby={error ? 'entry-auth-error' : undefined}
                className={`w-full rounded-lg border bg-white py-2.5 pl-9 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 ${
                  error
                    ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-red-200'
                    : 'border-slate-300 focus:border-[#0F2942] focus:ring-[#0F2942]/15'
                }`}
              />
            </div>
          </div>

          {/* Password Field */}
          <div>
            <label
              htmlFor="entry-password-input"
              className="block text-xs font-semibold text-slate-700"
            >
              {isSetupMode ? 'Create Password' : 'Password'}
            </label>
            <div className="relative mt-1.5">
              <span
                className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400"
                aria-hidden="true"
              >
                <Lock className="h-4 w-4" />
              </span>
              <input
                ref={passwordInputRef}
                id="entry-password-input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={
                  isSetupMode
                    ? `Choose a password (min ${MIN_CUSTOM_PASSWORD_LENGTH} chars)`
                    : 'Enter password'
                }
                autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={error ? 'true' : 'false'}
                aria-describedby={error ? 'entry-auth-error' : undefined}
                className={`w-full rounded-lg border bg-white py-2.5 pl-9 pr-11 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 ${
                  error
                    ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-red-200'
                    : 'border-slate-300 focus:border-[#0F2942] focus:ring-[#0F2942]/15'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 flex items-center justify-center px-3 text-slate-500 transition-colors hover:text-slate-800 focus:outline-none focus-visible:text-[#0F2942]"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Confirm Password Field (Per-User First-Time Setup) */}
          {isSetupMode && (
            <div>
              <label
                htmlFor="entry-confirm-password-input"
                className="block text-xs font-semibold text-slate-700"
              >
                Confirm Password
              </label>
              <div className="relative mt-1.5">
                <span
                  className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400"
                  aria-hidden="true"
                >
                  <ShieldCheck className="h-4 w-4" />
                </span>
                <input
                  ref={confirmInputRef}
                  id="entry-confirm-password-input"
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Re-enter your password"
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-invalid={error ? 'true' : 'false'}
                  aria-describedby={error ? 'entry-auth-error' : undefined}
                  className={`w-full rounded-lg border bg-white py-2.5 pl-9 pr-11 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 ${
                    error
                      ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-red-200'
                      : 'border-slate-300 focus:border-[#0F2942] focus:ring-[#0F2942]/15'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  aria-pressed={showConfirmPassword}
                  className="absolute inset-y-0 right-0 flex items-center justify-center px-3 text-slate-500 transition-colors hover:text-slate-800 focus:outline-none focus-visible:text-[#0F2942]"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          )}

          {error && (
            <p
              id="entry-auth-error"
              role="alert"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#DC2626]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}

          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F2942] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#17395B] focus:outline-none focus:ring-2 focus:ring-[#26AF8B] focus:ring-offset-2"
          >
            <LockKeyhole className="h-4 w-4" aria-hidden="true" />
            {isSetupMode ? 'Set Password & Unlock' : 'Unlock'}
          </button>
        </form>
        </div>
      </div>
    </main>
  );
};
