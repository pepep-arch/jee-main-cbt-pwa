import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  useBodyScrollLock(showIOSGuide);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Smartphone className="h-3.5 w-3.5" />
          Install PWA
        </button>

        {showIOSGuide &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="ios-install-title"
              onClick={() => setShowIOSGuide(false)}
            >
              <div
                className="w-full max-w-sm rounded-t-3xl border border-slate-200 bg-white p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-xl sm:rounded-xl sm:pb-6"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 id="ios-install-title" className="text-base font-bold text-slate-900">
                    Install JEE Main CBT on iOS
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    aria-label="Close iOS install instructions"
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-600">
                  <li>Tap the <strong>Share</strong> icon in your Safari toolbar.</li>
                  <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                  <li>Launch <strong>JEE CBT</strong> from your home screen for 100% offline mock exams.</li>
                </ol>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="mt-5 min-h-[44px] w-full rounded-lg bg-[#1E3A8A] py-2.5 text-sm font-semibold text-white hover:bg-[#172D6E]"
                >
                  Done
                </button>
              </div>
            </div>,
            document.body
          )}
      </>
    );
  }

  return null;
};

interface OfflineHeaderBadgeProps {
  variant?: 'light' | 'dark';
  className?: string;
}

export const OfflineHeaderBadge: React.FC<OfflineHeaderBadgeProps> = ({
  variant = 'light',
  className = '',
}) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  const toneClasses =
    variant === 'dark'
      ? 'border-amber-300/40 bg-amber-400/20 text-amber-100'
      : 'border-amber-300 bg-amber-50 text-amber-900';

  return (
    <span
      role="status"
      aria-live="polite"
      title="Offline — running from local device storage"
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${toneClasses} ${className}`}
    >
      <WifiOff className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>Offline</span>
    </span>
  );
};
