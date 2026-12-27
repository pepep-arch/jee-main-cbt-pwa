import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bug, Check, Copy, Download, Send, Trash2, X } from 'lucide-react';
import type { BugReport } from '../types/exam';
import { dismissOverlaySilently, registerOverlayBackHandler } from '../utils/historyNav';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import {
  SUPPORT_EMAIL,
  buildAllBugReportsMailto,
  buildBugReportMailto,
} from '../utils/bugReportEmail';

interface BugReportsDrawerProps {
  reports: BugReport[];
  onClose: () => void;
  onNewReport: () => void;
  onDownloadReport: (report: BugReport) => void;
  onDownloadAllReports: () => void;
  onDeleteReport: (reportId: string) => void;
  onClearAllReports: () => void;
}

export const BugReportsDrawer: React.FC<BugReportsDrawerProps> = ({
  reports,
  onClose,
  onNewReport,
  onDownloadReport,
  onDownloadAllReports,
  onDeleteReport,
  onClearAllReports,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useBodyScrollLock(true);

  useEffect(() => {
    return registerOverlayBackHandler('bug-reports-drawer', () => {
      onCloseRef.current();
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const copySingleReport = async (report: BugReport) => {
    const text = JSON.stringify(report, null, 2);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedId(report.reportId);
    window.setTimeout(() => setCopiedId((cur) => (cur === report.reportId ? null : cur)), 1800);
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex justify-end bg-slate-900/50"
      role="dialog"
      aria-modal="true"
      aria-label="Saved Bug Reports"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-[100dvh] w-full max-w-md flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-[#0F2942] px-4 py-3.5 text-white shrink-0">
          <div className="flex items-center gap-2">
            <Bug className="h-4 w-4 text-[#26AF8B]" aria-hidden="true" />
            <h2 className="text-sm font-bold">Saved Bug Reports ({reports.length})</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Saved Bug Reports"
            className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Actions Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              dismissOverlaySilently('bug-reports-drawer');
              onClose();
              onNewReport();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#172D6E]"
          >
            <Bug className="h-3.5 w-3.5" />
            New Report
          </button>

          {reports.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <a
                href={buildAllBugReportsMailto(reports)}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-[#1E3A8A] hover:bg-blue-100"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Email All
              </a>
              <button
                type="button"
                onClick={onDownloadAllReports}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Download className="h-3.5 w-3.5" />
                Export All
              </button>
              {confirmClearAll ? (
                <div className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-1.5 py-1">
                  <span className="px-1 text-[11px] font-semibold text-[#DC2626]">
                    Clear all?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClearAll(false);
                      onClearAllReports();
                    }}
                    className="rounded-md bg-[#DC2626] px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-[#B91C1C]"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#DC2626] hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear All
                </button>
              )}
            </div>
          )}
        </div>

        {/* Reports List */}
        <div className="exam-scroll-container min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          {reports.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6 text-center">
              <p className="text-sm font-semibold text-slate-800">No bug reports logged yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Use Report Bug from the Dashboard, Exam, or Scorecard anytime to log issues offline
                and email them to <span className="font-mono text-slate-700">{SUPPORT_EMAIL}</span>.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {reports.map((report) => (
                <article
                  key={report.reportId}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-block rounded bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-[#1E3A8A]">
                        {report.category}
                      </span>
                      <p className="mt-1 font-mono text-[10px] text-slate-500">
                        {report.reportId} · {new Date(report.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteReport(report.reportId)}
                      aria-label={`Delete bug report ${report.reportId}`}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-[#DC2626] shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
                    {report.description}
                  </p>

                  {report.stepsToReproduce && (
                    <p className="rounded bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 whitespace-pre-wrap">
                      <strong className="text-slate-700">Steps:</strong> {report.stepsToReproduce}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10px] text-slate-500">
                    <span>view:{report.context.view}</span>
                    {report.context.testId && <span>paper:{report.context.testId}</span>}
                    {typeof report.context.qNo === 'number' && (
                      <span>Q.{report.context.qNo}</span>
                    )}
                    <span>{report.context.viewport}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
                    <a
                      href={buildBugReportMailto(report)}
                      className="inline-flex items-center gap-1 rounded-md bg-[#1E3A8A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#172D6E]"
                    >
                      <Send className="h-3 w-3" aria-hidden="true" />
                      Send Email
                    </a>
                    <button
                      type="button"
                      onClick={() => void copySingleReport(report)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {copiedId === report.reportId ? (
                        <>
                          <Check className="h-3 w-3 text-[#16A34A]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy Report
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadReport(report)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1E3A8A] hover:bg-blue-50"
                    >
                      <Download className="h-3 w-3" />
                      Download File
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
