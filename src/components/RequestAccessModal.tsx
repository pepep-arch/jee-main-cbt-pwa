import React, { useEffect, useState } from 'react';
import { Check, Copy, Mail, Send, ShieldCheck, X } from 'lucide-react';
import { dismissOverlaySilently, registerOverlayBackHandler } from '../utils/historyNav';

export const ACCESS_REQUEST_EMAIL = 'suv.22012010@gmail.com';
export const ACCESS_REQUEST_MAILTO =
  'mailto:suv.22012010@gmail.com?subject=Request%20Access%20-%20JEE%20Main%20CBT%20App&body=Hi%2C%0A%0AI%20would%20like%20to%20request%20a%20username%20to%20try%20the%20JEE%20Main%20CBT%20Mock%20Test%20App.%0A%0AName%3A%20%0ATarget%20JEE%20Year%3A%20';

interface RequestAccessModalProps {
  onClose: () => void;
  onGoToSignIn: () => void;
}

export const RequestAccessModal: React.FC<RequestAccessModalProps> = ({
  onClose,
  onGoToSignIn,
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    return registerOverlayBackHandler('request-access-modal', onClose);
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

  const handleCopyEmail = async () => {
    let didCopy = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(ACCESS_REQUEST_EMAIL);
        didCopy = true;
      }
    } catch {
      didCopy = false;
    }

    if (!didCopy) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = ACCESS_REQUEST_EMAIL;
        textarea.setAttribute('readonly', 'true');
        textarea.className = 'fixed -top-full left-0 opacity-0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        didCopy = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        didCopy = false;
      }
    }

    if (didCopy) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="request-access-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1E3A8A]/10 text-[#1E3A8A]">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="request-access-title"
                className="font-display text-lg font-bold tracking-tight text-[#0F2942]"
              >
                Request Access to Try
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Invite-only mock test access · Free for JEE aspirants
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close request access modal"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <p className="text-sm leading-relaxed text-slate-600">
            Access to the JEE Main CBT Mock Test App is currently invite-only. Send a short email
            with your name and target JEE year to receive your authorized username, then return
            here to set your own password and start practicing completely offline.
          </p>

          {/* Direct Email Box */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#F4F6F8] px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Mail className="h-4 w-4 shrink-0 text-[#1E3A8A]" aria-hidden="true" />
              <span className="truncate font-mono text-xs font-medium text-slate-800 sm:text-sm">
                {ACCESS_REQUEST_EMAIL}
              </span>
            </div>
            {copied && (
              <span
                role="status"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-700"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Copied
              </span>
            )}
          </div>

          {/* Primary + Copy Actions */}
          <div className="flex flex-col gap-2.5 pt-1 sm:flex-row">
            <a
              href={ACCESS_REQUEST_MAILTO}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#1E3A8A] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#172D6E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] focus-visible:ring-offset-2 whitespace-nowrap"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              Send Email Request
            </a>
            <button
              type="button"
              onClick={() => void handleCopyEmail()}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] focus-visible:ring-offset-2 whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  Email Copied
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  Copy Email Address
                </>
              )}
            </button>
          </div>

          <div className="border-t border-slate-100 pt-3.5 text-center text-xs text-slate-500">
            Already received your authorized username?{' '}
            <button
              type="button"
              onClick={() => {
                dismissOverlaySilently('request-access-modal');
                onClose();
                onGoToSignIn();
              }}
              className="font-semibold text-[#1E3A8A] underline underline-offset-2 hover:text-[#172D6E]"
            >
              Sign in now
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
