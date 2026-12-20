import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Cloud,
  CloudDownload,
  CloudUpload,
  LogOut,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  ExamAttempt,
  ImportedAnalysis,
  MistakeMeta,
  TestPaper,
} from '../types/exam';
import { auth } from '../firebase';
import {
  type CloudBackupSummary,
  fetchCloudBackupSummary,
  pullCloudBackupRecords,
  pushLocalBackupToCloud,
  signInWithGoogleForBackup,
  signOutFromBackup,
} from '../utils/cloudSync';
import { registerOverlayBackHandler } from '../utils/historyNav';

interface CloudBackupModalProps {
  papers: TestPaper[];
  attempts: ExamAttempt[];
  mistakeMeta: MistakeMeta[];
  analyses: ImportedAnalysis[];
  onClose: () => void;
  onMergeCloudRecords: (records: {
    papers: TestPaper[];
    attempts: ExamAttempt[];
    mistakeMeta: MistakeMeta[];
    analyses: ImportedAnalysis[];
  }) => Promise<{
    papersAdded: number;
    attemptsAdded: number;
    analysesAdded: number;
    mistakeMetaMerged: number;
  }>;
}

export const CloudBackupModal: React.FC<CloudBackupModalProps> = ({
  papers,
  attempts,
  mistakeMeta,
  analyses,
  onClose,
  onMergeCloudRecords,
}) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [summary, setSummary] = useState<CloudBackupSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    return registerOverlayBackHandler('cloud-backup-modal', onClose);
  }, [onClose]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      setSummary(null);
      return;
    }
    let cancelled = false;
    setLoadingSummary(true);
    fetchCloudBackupSummary(user.uid)
      .then((res) => {
        if (!cancelled) setSummary(res);
      })
      .catch(() => {
        if (!cancelled) setSummary(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingSummary(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const handleSignIn = async () => {
    setStatusMsg(null);
    setBusyLabel('Opening Google sign-in...');
    try {
      await signInWithGoogleForBackup();
      setStatusMsg({
        type: 'success',
        text: 'Signed in. You can now back up or restore your local data across devices.',
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Google sign-in could not be completed. Check your connection and try again.',
      });
    } finally {
      setBusyLabel(null);
    }
  };

  const handleSignOut = async () => {
    setStatusMsg(null);
    setBusyLabel('Signing out...');
    try {
      await signOutFromBackup();
      setSummary(null);
      setStatusMsg({
        type: 'success',
        text: 'Signed out. All tests and attempts remain safely stored on this device.',
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Sign-out failed.',
      });
    } finally {
      setBusyLabel(null);
    }
  };

  const handlePushBackup = async () => {
    if (!user) return;
    setStatusMsg(null);
    setBusyLabel('Preparing backup...');
    try {
      const result = await pushLocalBackupToCloud({
        user,
        papers,
        attempts,
        mistakeMeta,
        analyses,
        onProgress: (label) => setBusyLabel(label),
      });
      const updatedSummary = await fetchCloudBackupSummary(user.uid);
      setSummary(updatedSummary);
      if (result.skippedOversized.length > 0) {
        setStatusMsg({
          type: 'warning',
          text: `Backed up ${result.papersSynced} papers, ${result.attemptsSynced} attempts, ${result.mistakeMetaSynced} notes, and ${result.analysesSynced} analyses. Skipped ${result.skippedOversized.length} oversized item(s) over 900KB.`,
        });
      } else {
        setStatusMsg({
          type: 'success',
          text: `Cloud backup complete: ${result.papersSynced} papers, ${result.attemptsSynced} attempts, ${result.mistakeMetaSynced} notes, ${result.analysesSynced} analyses.`,
        });
      }
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text:
          err instanceof Error && err.message.includes('Quota exceeded')
            ? 'Daily cloud backup quota reached. Try again tomorrow or use local JSON Backup.'
            : err instanceof Error
              ? err.message
              : 'Cloud backup failed.',
      });
    } finally {
      setBusyLabel(null);
    }
  };

  const handlePullRestore = async () => {
    if (!user) return;
    setStatusMsg(null);
    setBusyLabel('Downloading cloud backup...');
    try {
      const remote = await pullCloudBackupRecords(user.uid);
      setBusyLabel('Merging into device storage...');
      const merged = await onMergeCloudRecords(remote);
      setStatusMsg({
        type: 'success',
        text: `Merged from cloud: +${merged.papersAdded} papers, +${merged.attemptsAdded} attempts, +${merged.analysesAdded} analyses, ${merged.mistakeMetaMerged} notes updated.`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Cloud restore failed.',
      });
    } finally {
      setBusyLabel(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Optional Cloud Backup"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Cloud className="h-5 w-5 text-[#1E3A8A]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Cloud Backup (Optional)</h2>
              <p className="text-xs text-slate-500">
                Offline-first stays default. Sign in only if you want cross-device sync.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cloud backup dialog"
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {statusMsg && (
            <div
              role="status"
              className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                statusMsg.type === 'error'
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : statusMsg.type === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          {!authReady ? (
            <div className="py-6 text-center text-xs text-slate-500">Checking account status...</div>
          ) : !user ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                <p className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]" aria-hidden="true" />
                  <span>
                    All your tests, scores, mistakes, and notes already work offline on this device.
                    Signing in with Google lets you save a private cloud backup tied to your account
                    and pull it onto another phone or laptop.
                  </span>
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 p-3">
                  <p className="text-slate-500">Papers</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                    {papers.length}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <p className="text-slate-500">Attempts</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                    {attempts.length}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <p className="text-slate-500">Notes</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                    {mistakeMeta.length}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <p className="text-slate-500">Analyses</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                    {analyses.length}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={Boolean(busyLabel)}
                onClick={() => void handleSignIn()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A8A] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#172D6E] disabled:opacity-60"
              >
                {busyLabel ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <Cloud className="h-4 w-4" />
                )}
                {busyLabel ?? 'Sign in with Google for Cloud Backup'}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">
                    {user.displayName || 'Signed-in Account'}
                  </p>
                  <p className="truncate text-xs text-slate-500">{user.email}</p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(busyLabel)}
                  onClick={() => void handleSignOut()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="font-semibold text-slate-700">On this device</p>
                  <p className="mt-1 font-mono text-slate-600 tabular-nums">
                    {papers.length} papers · {attempts.length} attempts
                  </p>
                  <p className="mt-0.5 font-mono text-slate-500 tabular-nums">
                    {mistakeMeta.length} notes · {analyses.length} analyses
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="font-semibold text-slate-700">In cloud backup</p>
                  {loadingSummary ? (
                    <p className="mt-1 text-slate-400">Checking...</p>
                  ) : summary ? (
                    <>
                      <p className="mt-1 font-mono text-slate-600 tabular-nums">
                        {summary.paperCount} papers · {summary.attemptCount} attempts
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {summary.updatedAtMs
                          ? `Last synced ${new Date(summary.updatedAtMs).toLocaleString()}`
                          : `${summary.mistakeMetaCount} notes · ${summary.analysisCount} analyses`}
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 text-slate-500">No cloud backup saved yet.</p>
                  )}
                </div>
              </div>

              {busyLabel && (
                <p className="flex items-center justify-center gap-2 text-xs font-medium text-[#1E3A8A]">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  {busyLabel}
                </p>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={Boolean(busyLabel)}
                  onClick={() => void handlePushBackup()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1E3A8A] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#172D6E] disabled:opacity-60 sm:text-sm"
                >
                  <CloudUpload className="h-4 w-4" />
                  Back Up to Cloud
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyLabel)}
                  onClick={() => void handlePullRestore()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 sm:text-sm"
                >
                  <CloudDownload className="h-4 w-4" />
                  Merge from Cloud
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Merging from cloud never deletes local papers or attempts — it only adds missing
                items and keeps the newest bookmark/note edits.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
