import React, { useRef, useState } from 'react';
import { AlertCircle, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { verifyEntryPassword } from '../utils/entryLock';

interface LockScreenProps {
  onUnlock: () => void;
}

export const LockScreen: React.FC<LockScreenProps> = ({ onUnlock }) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (verifyEntryPassword(password)) {
      setError(null);
      setPassword('');
      onUnlock();
      return;
    }

    setError('Incorrect password');
    inputRef.current?.focus();
    inputRef.current?.select();
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F4F6F8] px-4 py-8">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-8">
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
            Enter your password to unlock this exam workspace.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <div>
            <label
              htmlFor="entry-password-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Password
            </label>
            <div className="relative mt-1.5">
              <input
                ref={inputRef}
                id="entry-password-input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Enter password"
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                aria-invalid={error ? 'true' : 'false'}
                aria-describedby={error ? 'entry-password-error' : undefined}
                className={`w-full rounded-lg border bg-white py-2.5 pl-3.5 pr-11 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 ${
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

            {error && (
              <p
                id="entry-password-error"
                role="alert"
                className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#DC2626]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {error}
              </p>
            )}
          </div>

          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F2942] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#17395B] focus:outline-none focus:ring-2 focus:ring-[#26AF8B] focus:ring-offset-2"
          >
            <LockKeyhole className="h-4 w-4" aria-hidden="true" />
            Unlock
          </button>
        </form>
      </div>
    </main>
  );
};
