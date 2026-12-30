import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, FileDown, FileText, Loader2, X } from 'lucide-react';
import type { ExamAttempt } from '../types/exam';
import { buildResultExportPayload, type ResultExportOptions } from '../utils/scoring';
import { registerOverlayBackHandler } from '../utils/historyNav';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface ExportResultModalProps {
  attempt: ExamAttempt;
  onClose: () => void;
  onConfirmExport: (attempt: ExamAttempt, options: ResultExportOptions) => void;
}

export const ExportResultModal: React.FC<ExportResultModalProps> = ({
  attempt,
  onClose,
  onConfirmExport,
}) => {
  const [includeQuestionsAndSolutions, setIncludeQuestionsAndSolutions] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useBodyScrollLock(true);

  const handleCopyJson = async () => {
    setCopyError(null);
    const json = JSON.stringify(
      buildResultExportPayload(attempt, { includeQuestionsAndSolutions }),
      null,
      2
    );
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(json);
      } else {
        const ta = document.createElement('textarea');
        ta.value = json;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (!ok) throw new Error('Clipboard copy not supported.');
      }
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 2500);
    } catch (err) {
      setCopyError(err instanceof Error ? err.message : 'Could not copy JSON.');
    }
  };

  useEffect(() => {
    return registerOverlayBackHandler('export-result-modal', () => {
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

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-result-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-xl sm:max-w-md sm:rounded-2xl">
        <div className="shrink-0 flex items-center justify-between gap-2 border-b border-slate-100 px-5 pt-4 pb-3">
          <div className="flex items-center gap-2">
            <FileDown className="h-4 w-4 text-[#1E3A8A]" aria-hidden="true" />
            <h2 id="export-result-modal-title" className="text-base font-bold text-slate-900">
              Export Attempt Report
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-4 px-5 py-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
            <p className="font-bold text-slate-900">{attempt.paperTitle}</p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-600 tabular-nums">
              Score {attempt.totalScore}/{attempt.maxMarks} · {attempt.questionTelemetry.length}{' '}
              questions · Timing &amp; accuracy breakdown
            </p>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 transition-colors hover:border-slate-300">
            <input
              type="checkbox"
              checked={includeQuestionsAndSolutions}
              onChange={(e) => setIncludeQuestionsAndSolutions(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
            />
            <span className="text-xs leading-relaxed text-slate-700">
              <strong className="block text-slate-900">
                Include question text &amp; solutions for AI review
              </strong>
              Off by default to keep exported files small. Enable to include full question stems, MCQ options, and solutions.
            </span>
          </label>
          {copyError && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {copyError}
            </p>
          )}
        </div>

        <div className="shrink-0 flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-white px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleCopyJson()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            {copiedJson ? (
              <Check className="h-3.5 w-3.5 text-[#059669]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copiedJson ? 'Copied JSON!' : 'Copy JSON'}
          </button>
          <button
            type="button"
            disabled={exportingPdf}
            onClick={async () => {
              if (exportingPdf) return;
              setCopyError(null);
              setExportingPdf(true);
              try {
                const { exportAttemptPdfReport } = await import('../utils/pdfReport');
                await exportAttemptPdfReport(attempt);
                onClose();
              } catch (err) {
                setCopyError(
                  err instanceof Error ? err.message : 'Could not export PDF report.'
                );
              } finally {
                setExportingPdf(false);
              }
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-[#1E3A8A] transition-colors hover:bg-blue-100 disabled:opacity-60"
          >
            {exportingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            {exportingPdf ? 'Building PDF...' : 'Download PDF'}
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirmExport(attempt, { includeQuestionsAndSolutions });
              onClose();
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#172D6E]"
          >
            <FileDown className="h-3.5 w-3.5" />
            Download File
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
