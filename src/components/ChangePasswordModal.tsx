import React, { useEffect, useState } from 'react';
import { AlertCircle, Eye, EyeOff, KeyRound, X } from 'lucide-react';
import {
  type AuthorizedUsername,
  MIN_CUSTOM_PASSWORD_LENGTH,
  changeCustomPassword,
} from '../utils/entryLock';
import { registerOverlayBackHandler } from '../utils/historyNav';

interface ChangePasswordModalProps {
  currentUser: AuthorizedUsername;
  onClose: () => void;
  onPasswordChanged: () => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  currentUser,
  onClose,
  onPasswordChanged,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return registerOverlayBackHandler('change-password-modal', onClose);
  }, [onClose]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const res = changeCustomPassword(currentUser, currentPassword, newPassword, confirmPassword);
    if (res.valid) {
      onPasswordChanged();
      onClose();
      return;
    }
    setError(res.error ?? 'Failed to update password');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-password-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3.5">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
              <h2 id="change-password-title" className="text-base font-bold text-slate-900">
                Change Entry Password
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Signed in as <span className="font-semibold text-slate-700">{currentUser}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close change password modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5" noValidate>
          <div>
            <label
              htmlFor="change-current-pw"
              className="block text-xs font-semibold text-slate-700"
            >
              Current Password
            </label>
            <input
              id="change-current-pw"
              type={showPasswords ? 'text' : 'password'}
              value={currentPassword}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                if (error) setError(null);
              }}
              autoComplete="current-password"
              placeholder="Enter current password"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
            />
          </div>

          <div>
            <label htmlFor="change-new-pw" className="block text-xs font-semibold text-slate-700">
              New Password
            </label>
            <input
              id="change-new-pw"
              type={showPasswords ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                if (error) setError(null);
              }}
              autoComplete="new-password"
              placeholder={`At least ${MIN_CUSTOM_PASSWORD_LENGTH} characters`}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
            />
          </div>

          <div>
            <label
              htmlFor="change-confirm-pw"
              className="block text-xs font-semibold text-slate-700"
            >
              Confirm New Password
            </label>
            <input
              id="change-confirm-pw"
              type={showPasswords ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (error) setError(null);
              }}
              autoComplete="new-password"
              placeholder="Re-enter new password"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowPasswords((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            {showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showPasswords ? 'Hide passwords' : 'Show passwords'}
          </button>

          {error && (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-xs font-medium text-[#DC2626]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-[#17395B]"
            >
              Update Password
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
