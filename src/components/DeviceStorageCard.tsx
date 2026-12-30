import React, { useCallback, useEffect, useState } from 'react';
import { Bell, FolderCheck, HardDrive, Loader2, RefreshCw } from 'lucide-react';
import {
  ANDROID_STORAGE_ROOT,
  ANDROID_SUBFOLDER_BACKUP,
  ANDROID_SUBFOLDER_EXPORTS_OTHERS,
  ANDROID_SUBFOLDER_EXPORTS_TEST_RESULTS,
  DAILY_AUTO_BACKUP_FILENAME,
  hasNativeAllFilesAccess,
  hasNativeBackupFolderSupport,
  requestNativeAllFilesAccess,
} from '../utils/fileDownload';
import {
  type AutoBackupMeta,
  hasNativeNotificationPermission,
  hasNativeNotificationsBridge,
  openNativeNotificationSettings,
  readAutoBackupMeta,
  requestNativeNotificationPermission,
} from '../utils/appNotifications';

interface DeviceStorageCardProps {
  onRunAutoBackupNow?: () => Promise<AutoBackupMeta | null>;
}

function formatBackupTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export const DeviceStorageCard: React.FC<DeviceStorageCardProps> = ({
  onRunAutoBackupNow,
}) => {
  const isNativeFolder = hasNativeBackupFolderSupport();
  const isNativeNotif = hasNativeNotificationsBridge();
  const isNativeApp = isNativeFolder || isNativeNotif;

  const [storageGranted, setStorageGranted] = useState<boolean | null>(() =>
    hasNativeAllFilesAccess()
  );
  const [notifGranted, setNotifGranted] = useState<boolean | null>(() =>
    hasNativeNotificationPermission()
  );
  const [backupMeta, setBackupMeta] = useState<AutoBackupMeta | null>(() =>
    readAutoBackupMeta()
  );
  const [backingUp, setBackingUp] = useState(false);

  const refreshStatus = useCallback(() => {
    setStorageGranted(hasNativeAllFilesAccess());
    setNotifGranted(hasNativeNotificationPermission());
    setBackupMeta(readAutoBackupMeta());
  }, []);

  useEffect(() => {
    const onNativeChange = () => refreshStatus();
    window.addEventListener('jee-cbt-native-permissions-changed', onNativeChange);
    window.addEventListener('focus', onNativeChange);
    return () => {
      window.removeEventListener('jee-cbt-native-permissions-changed', onNativeChange);
      window.removeEventListener('focus', onNativeChange);
    };
  }, [refreshStatus]);

  const handleBackupNow = async () => {
    if (!onRunAutoBackupNow || backingUp) return;
    setBackingUp(true);
    try {
      const next = await onRunAutoBackupNow();
      if (next) setBackupMeta(next);
      else refreshStatus();
    } finally {
      setBackingUp(false);
    }
  };

  return (
    <section className="app-card overflow-hidden rounded-3xl">
      <div className="px-5 pb-3 pt-5">
        <div className="flex items-center gap-2">
          <HardDrive className="h-4.5 w-4.5 shrink-0 text-[#2563EB]" aria-hidden="true" />
          <h2 className="font-display text-base font-bold text-[#0F172A]">
            Device Folder &amp; Notifications
          </h2>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
          {isNativeApp
            ? 'Files are organized directly under Internal storage so backups and exports stay separate from Downloads.'
            : 'In the Android APK, backups and exports are saved directly inside these folders on Internal storage:'}
        </p>

        <div className="mt-3 rounded-2xl border border-[#E6ECF5] bg-[#F8FAFC] p-3.5 font-mono text-[11px] leading-relaxed text-[#334155]">
          <p className="font-semibold text-[#0F172A]">{ANDROID_STORAGE_ROOT}/</p>
          <p className="pl-3">
            ├─ <span className="font-semibold text-[#1E3A8A]">{ANDROID_SUBFOLDER_BACKUP}/</span>
            <span className="font-sans text-[#64748B]"> {DAILY_AUTO_BACKUP_FILENAME} (auto-updated daily)</span>
          </p>
          <p className="pl-3">
            ├─ <span className="font-semibold text-[#1E3A8A]">{ANDROID_SUBFOLDER_EXPORTS_TEST_RESULTS}/</span>
            <span className="font-sans text-[#64748B]"> Result JSONs, PDFs, scorecards</span>
          </p>
          <p className="pl-3">
            └─ <span className="font-semibold text-[#1E3A8A]">{ANDROID_SUBFOLDER_EXPORTS_OTHERS}/</span>
            <span className="font-sans text-[#64748B]"> Manual backups, bug reports, templates</span>
          </p>
        </div>
      </div>

      {isNativeApp && (
        <div className="divide-y divide-[#EEF2F8] border-t border-[#EEF2F8]">
          {isNativeFolder && (
            <div className="flex min-h-[60px] items-center justify-between gap-3 px-5 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <FolderCheck
                  className={`h-5 w-5 shrink-0 ${
                    storageGranted ? 'text-[#16A34A]' : 'text-[#D97706]'
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#0F172A]">All Files Access</p>
                  <p className="text-xs text-[#64748B]">
                    {storageGranted
                      ? 'Granted — saving directly to Internal storage/jee cbt'
                      : 'Needed to create Internal storage/jee cbt folders'}
                  </p>
                </div>
              </div>
              {storageGranted ? (
                <span className="shrink-0 rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-bold text-[#059669]">
                  Granted
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => requestNativeAllFilesAccess()}
                  className="shrink-0 rounded-xl bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1E3A8A]"
                >
                  Grant Access
                </button>
              )}
            </div>
          )}

          {isNativeNotif && (
            <div className="flex min-h-[60px] items-center justify-between gap-3 px-5 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <Bell
                  className={`h-5 w-5 shrink-0 ${
                    notifGranted ? 'text-[#16A34A]' : 'text-[#475569]'
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#0F172A]">App Notifications</p>
                  <p className="text-xs text-[#64748B]">
                    {notifGranted
                      ? 'Enabled for daily backups, PYQ updates & study alerts'
                      : 'Allow alerts for backups, new PYQs & revision reminders'}
                  </p>
                </div>
              </div>
              {notifGranted ? (
                <button
                  type="button"
                  onClick={() => openNativeNotificationSettings()}
                  className="shrink-0 rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-bold text-[#059669]"
                >
                  Enabled
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => requestNativeNotificationPermission()}
                  className="shrink-0 rounded-xl border border-[#DCE5F2] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1E3A8A] hover:bg-[#EFF6FF]"
                >
                  Allow
                </button>
              )}
            </div>
          )}

          {isNativeFolder && (
            <div className="flex min-h-[60px] items-center justify-between gap-3 px-5 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#0F172A]">Daily Auto-Backup</p>
                <p className="text-xs text-[#64748B]">
                  {backupMeta?.status === 'ok'
                    ? `Last updated ${formatBackupTime(backupMeta.lastAt)}`
                    : backupMeta?.status === 'needs_permission'
                      ? 'Waiting for All Files Access permission'
                      : backupMeta?.status === 'error'
                        ? backupMeta.error || 'Last backup failed'
                        : 'Updates automatically once per day when app opens'}
                </p>
              </div>
              <button
                type="button"
                disabled={backingUp || !storageGranted}
                onClick={() => void handleBackupNow()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#DCE5F2] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50"
              >
                {backingUp ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Update Now
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
