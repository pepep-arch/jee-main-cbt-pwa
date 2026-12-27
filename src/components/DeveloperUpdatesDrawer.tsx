import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, CheckCheck } from 'lucide-react';
import type { DeveloperNotification } from '../types/exam';
import { registerOverlayBackHandler } from '../utils/historyNav';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { WaveBackdrop } from './AppBrand';

interface DeveloperUpdatesDrawerProps {
  notifications: DeveloperNotification[];
  readIds: string[];
  onMarkAllRead: () => void;
  onMarkOneRead: (id: string) => void;
  onClose: () => void;
}

export const DeveloperUpdatesDrawer: React.FC<DeveloperUpdatesDrawerProps> = ({
  notifications,
  readIds,
  onMarkAllRead,
  onMarkOneRead,
  onClose,
}) => {
  const readSet = new Set(readIds);
  const unreadCount = notifications.filter((n) => !readSet.has(n.id)).length;
  useBodyScrollLock(true);

  useEffect(() => {
    return registerOverlayBackHandler('developer-updates', onClose);
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex flex-col overflow-y-auto overscroll-contain bg-[#F4F7FC]"
      role="dialog"
      aria-modal="true"
      aria-label="Developer Updates"
    >
      <WaveBackdrop />

      <div className="relative z-10 mx-auto w-full max-w-2xl flex-1 px-4 pt-5 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back from Developer Updates"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#0F172A] shadow-xs border border-[#E6ECF5] transition-colors hover:bg-[#F8FAFC]"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <span className="text-xs font-medium text-[#64748B]">
            {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
          </span>
        </div>

        <div className="mt-4 flex items-end justify-between gap-3">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
            Developer Updates
          </h1>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-[#2563EB] transition-colors hover:text-[#1E3A8A] whitespace-nowrap shrink-0"
            >
              <CheckCheck className="h-4 w-4" aria-hidden="true" />
              Mark all read
            </button>
          )}
        </div>

        <div className="mt-5 space-y-3.5 pb-8">
          {notifications.length === 0 ? (
            <div className="app-card rounded-3xl p-8 text-center">
              <p className="text-sm font-semibold text-[#0F172A]">No updates yet</p>
              <p className="mt-1 text-xs text-[#64748B]">
                Developer announcements and new official PYQ alerts will appear here.
              </p>
            </div>
          ) : (
            notifications.map((item) => {
              const isUnread = !readSet.has(item.id);
              const badgeStyle =
                item.badge === 'NEW PYQ'
                  ? 'bg-[#EFF6FF] text-[#2563EB]'
                  : item.badge === 'FEATURE'
                    ? 'bg-[#ECFDF5] text-[#059669]'
                    : 'bg-[#F1F5F9] text-[#475569]';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (isUnread) onMarkOneRead(item.id);
                  }}
                  className={`app-card w-full rounded-3xl p-5 text-left transition-all hover:border-[#CBD5E1] ${
                    isUnread ? 'ring-1 ring-[#BFDBFE]/80' : 'opacity-90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {isUnread && (
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#2563EB]"
                          aria-label="Unread update"
                        />
                      )}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide ${badgeStyle}`}
                      >
                        {item.badge}
                      </span>
                    </div>
                    <span className="text-xs text-[#64748B] tabular-nums">{item.relativeTime}</span>
                  </div>
                  <h2 className="mt-3 font-display text-base font-bold text-[#0F172A]">
                    {item.title}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">{item.body}</p>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
