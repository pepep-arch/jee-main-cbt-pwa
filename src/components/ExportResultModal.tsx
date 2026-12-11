import React, { useEffect, useRef, useState } from 'react';
import { FileDown, X } from 'lucide-react';
import type { ExamAttempt } from '../types/exam';
import type { ResultExportOptions } from '../utils/scoring';
import { registerOverlayBackHandler } from '../utils/historyNav';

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
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-result-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <FileDown className="h-4 w-4 text-[#1E3A8A]" aria-hidden="true" />
            <h2 id="export-result-modal-title" className="text-base font-bold text-slate-900">
              Export Result JSON
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
            <p className="font-bold text-slate-900">{attempt.paperTitle}</p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-600 tabular-nums">
              Score {attempt.totalScore}/{attempt.maxMarks} · {attempt.questionTelemetry.length}{' '}
              questions · Includes question type &amp; timing telemetry
            </p>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 transition-colors hover:border-slate-300">
            <input
              type="checkbox"
              checked={includeQuestionsAndSolutions}
              onChange={(e) => setIncludeQuestionsAndSolutions(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
            />
            <span className="text-xs leading-relaxed text-slate-700">
              <strong className="block text-slate-900">
                Include question text &amp; solutions for AI review
              </strong>
              Off by default to keep lightweight telemetry exports compact. Enable to export a
              self-contained JSON file with full question stems, MCQ options, and solutions.
            </span>
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onConfirmExport(attempt, { includeQuestionsAndSolutions });
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#172D6E]"
            >
              <FileDown className="h-3.5 w-3.5" />
              Download JSON
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
