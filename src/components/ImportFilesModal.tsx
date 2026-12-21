import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  FileJson2,
  Info,
  Loader2,
  X,
} from 'lucide-react';
import { registerOverlayBackHandler } from '../utils/historyNav';
import {
  inspectOfflineAnalysisJson,
  inspectTestPaperJson,
  type OfflineValidationResult,
  type PaperValidationResult,
} from '../utils/paperValidator';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

export interface ImportActionResult {
  ok: boolean;
  error?: string;
}

interface ImportFilesModalProps {
  initialMode?: 'paper' | 'offline';
  showSampleTemplatesBanner: boolean;
  onClose: () => void;
  onImportTestPaper: (file: File) => Promise<ImportActionResult | void>;
  onImportOfflineAnalysis: (file: File) => Promise<ImportActionResult | void>;
  onDownloadSampleTest: () => void;
  onDownloadSampleAnalysis: () => void;
  onConsumeSampleTemplates: () => void;
}

export const ImportFilesModal: React.FC<ImportFilesModalProps> = ({
  initialMode = 'paper',
  showSampleTemplatesBanner,
  onClose,
  onImportTestPaper,
  onImportOfflineAnalysis,
  onDownloadSampleTest,
  onDownloadSampleAnalysis,
  onConsumeSampleTemplates,
}) => {
  const [mode, setMode] = useState<'paper' | 'offline'>(initialMode);
  const [isDragging, setIsDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('Validating...');
  const [localError, setLocalError] = useState<string | null>(null);
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [paperCheck, setPaperCheck] = useState<PaperValidationResult | null>(null);
  const [offlineCheck, setOfflineCheck] = useState<OfflineValidationResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  useBodyScrollLock(true);

  useEffect(() => {
    return registerOverlayBackHandler('import-files-modal', () => {
      if (!busy) onClose();
    });
  }, [onClose, busy]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  const clearPreview = () => {
    setStagedFile(null);
    setPaperCheck(null);
    setOfflineCheck(null);
    setLocalError(null);
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setLocalError(null);
    setPaperCheck(null);
    setOfflineCheck(null);
    setStagedFile(file);
    setBusy(true);
    const sizeMb = file.size / (1024 * 1024);
    setBusyLabel(
      sizeMb >= 0.4 ? `Validating ${file.name} (${sizeMb.toFixed(1)} MB)...` : 'Validating JSON...'
    );
    try {
      const text = await file.text();
      if (mode === 'paper') {
        setPaperCheck(inspectTestPaperJson(text, file.size));
      } else {
        setOfflineCheck(inspectOfflineAnalysisJson(text, file.size));
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Could not read or parse the selected JSON file.'
      );
      setStagedFile(null);
    } finally {
      setBusy(false);
      setBusyLabel('Validating...');
    }
  };

  const handleConfirmImport = async () => {
    if (!stagedFile) return;
    setLocalError(null);
    setBusy(true);
    setBusyLabel('Importing...');
    try {
      const result =
        mode === 'paper'
          ? await onImportTestPaper(stagedFile)
          : await onImportOfflineAnalysis(stagedFile);
      if (result && result.ok === false) {
        setLocalError(result.error || 'Import failed. Check your JSON file and try again.');
        return;
      }
      onClose();
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Could not save the selected JSON file.'
      );
    } finally {
      setBusy(false);
      setBusyLabel('Importing...');
    }
  };

  const activeCheck = mode === 'paper' ? paperCheck : offlineCheck;
  const canConfirmImport = Boolean(stagedFile && activeCheck?.ok && !busy);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0F172A]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Import Files"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-[0_-12px_40px_-8px_rgba(15,23,42,0.2)] sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Hidden file input strictly INSIDE stopPropagation container (fixes Android silent unmount!) */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json,text/json"
          className="hidden"
          aria-label={
            mode === 'paper' ? 'Choose test paper JSON file' : 'Choose offline analysis JSON file'
          }
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            void handleFileSelected(f);
          }}
        />

        {/* Sticky Header */}
        <div className="shrink-0 border-b border-[#EEF2F8] px-5 pt-3 pb-3">
          <div
            className="mx-auto mb-2.5 h-1.5 w-11 rounded-full bg-[#CBD5E1] sm:hidden"
            aria-hidden="true"
          />
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-xl font-bold text-[#0F172A]">Import &amp; Validate</h2>
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              aria-label="Close import modal"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569] transition-colors hover:bg-[#E2E8F0] hover:text-[#0F172A] disabled:opacity-50"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {/* 2-Option Segmented Toggle */}
          <div
            className="grid grid-cols-2 gap-1 rounded-2xl bg-[#EEF2F8] p-1"
            role="tablist"
            aria-label="Import file type"
          >
            <button
              type="button"
              role="tab"
              disabled={busy}
              aria-selected={mode === 'paper'}
              onClick={() => {
                setMode('paper');
                clearPreview();
              }}
              className={`min-h-[42px] rounded-xl px-2 py-2 text-[11px] font-semibold transition-all whitespace-nowrap sm:px-3 sm:text-sm ${
                mode === 'paper'
                  ? 'bg-[#2563EB] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Test Paper (.json)
            </button>
            <button
              type="button"
              role="tab"
              disabled={busy}
              aria-selected={mode === 'offline'}
              onClick={() => {
                setMode('offline');
                clearPreview();
              }}
              className={`min-h-[42px] rounded-xl px-2 py-2 text-[11px] font-semibold transition-all whitespace-nowrap sm:px-3 sm:text-sm ${
                mode === 'offline'
                  ? 'bg-[#2563EB] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Offline Analysis (.json)
            </button>
          </div>

          {/* Live Validation Preview when a file is selected */}
          {activeCheck ? (
            <div className="mt-4 space-y-3">
              <div
                className={`rounded-2xl border p-4 ${
                  activeCheck.ok
                    ? 'border-[#A7F3D0] bg-[#ECFDF5]'
                    : 'border-[#FECACA] bg-[#FEF2F2]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    {activeCheck.ok ? (
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#059669]" aria-hidden="true" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#DC2626]" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-bold ${
                          activeCheck.ok ? 'text-[#065F46]' : 'text-[#991B1B]'
                        }`}
                      >
                        {activeCheck.ok ? 'Valid JSON — Ready to Import' : 'Validation Failed'}
                      </p>
                      <p className="truncate text-xs text-[#475569]">
                        {stagedFile?.name} · {(activeCheck.fileSizeBytes / 1024).toFixed(1)} KB
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      clearPreview();
                      fileInputRef.current?.click();
                    }}
                    className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2563EB] shadow-2xs hover:bg-[#EFF6FF]"
                  >
                    Change
                  </button>
                </div>

                {activeCheck.errors.length > 0 && (
                  <ul className="mt-3 space-y-1.5 text-xs text-[#991B1B]">
                    {activeCheck.errors.map((err, i) => (
                      <li key={i} className="rounded-xl bg-white/80 px-3 py-2">
                        <span className="font-mono font-bold">{err.location}:</span> {err.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Paper Preview Card */}
              {mode === 'paper' && paperCheck?.preview && (
                <div className="rounded-2xl border border-[#DCE5F2] bg-[#F8FBFF] p-4 space-y-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[10px] font-bold text-[#2563EB]">
                        {paperCheck.preview.examType}
                      </span>
                      {paperCheck.preview.hasPercentileData && (
                        <span className="rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[10px] font-bold text-[#047857]">
                          Percentile Data Detected
                        </span>
                      )}
                      {paperCheck.preview.hasPassages && (
                        <span className="rounded-full bg-[#EEF2F8] px-2.5 py-0.5 text-[10px] font-bold text-[#334155]">
                          Passages
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1.5 font-display text-base font-bold text-[#0F172A]">
                      {paperCheck.preview.title}
                    </h3>
                  </div>

                  <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                    <div className="rounded-xl bg-white p-2.5 text-center border border-[#E6ECF5]">
                      <p className="font-sans text-[10px] text-[#64748B]">Questions</p>
                      <p className="mt-0.5 text-sm font-bold text-[#0F172A]">
                        {paperCheck.preview.questionCount}
                      </p>
                    </div>
                    <div className="rounded-xl bg-white p-2.5 text-center border border-[#E6ECF5]">
                      <p className="font-sans text-[10px] text-[#64748B]">Max Marks</p>
                      <p className="mt-0.5 text-sm font-bold text-[#2563EB]">
                        {paperCheck.preview.totalMarks}
                      </p>
                    </div>
                    <div className="rounded-xl bg-white p-2.5 text-center border border-[#E6ECF5]">
                      <p className="font-sans text-[10px] text-[#64748B]">Duration</p>
                      <p className="mt-0.5 text-sm font-bold text-[#0F172A]">
                        {paperCheck.preview.durationMinutes
                          ? `${paperCheck.preview.durationMinutes}m`
                          : 'Untimed'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[11px] font-medium text-[#475569]">
                    {paperCheck.preview.subjects.length > 0 && (
                      <span className="rounded-lg bg-white border border-[#E6ECF5] px-2 py-1">
                        {paperCheck.preview.subjects.join(' · ')}
                      </span>
                    )}
                    <span className="rounded-lg bg-white border border-[#E6ECF5] px-2 py-1 font-mono">
                      MCQ:{paperCheck.preview.typeCounts.MCQ}
                      {paperCheck.preview.typeCounts.MSQ > 0
                        ? ` MSQ:${paperCheck.preview.typeCounts.MSQ}`
                        : ''}
                      {paperCheck.preview.typeCounts.NUMERICAL > 0
                        ? ` NUM:${paperCheck.preview.typeCounts.NUMERICAL}`
                        : ''}
                      {paperCheck.preview.typeCounts.TEXT > 0
                        ? ` TXT:${paperCheck.preview.typeCounts.TEXT}`
                        : ''}
                    </span>
                    {paperCheck.preview.chapterCount > 0 && (
                      <span className="rounded-lg bg-white border border-[#E6ECF5] px-2 py-1">
                        {paperCheck.preview.chapterCount} chapters
                      </span>
                    )}
                  </div>

                  {paperCheck.preview.sampleQuestions.length > 0 && (
                    <div className="space-y-1.5 border-t border-[#E6ECF5] pt-2.5">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                        Sample Preview
                      </p>
                      {paperCheck.preview.sampleQuestions.map((sq) => (
                        <div
                          key={sq.qNo}
                          className="rounded-xl border border-[#E6ECF5] bg-white px-3 py-2 text-xs"
                        >
                          <p className="font-mono text-[10px] font-semibold text-[#2563EB]">
                            Q.{sq.qNo} · {sq.subject} · {sq.type}
                            {sq.chapter ? ` · ${sq.chapter}` : ''}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-[#334155]">{sq.excerpt}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Offline Analysis Preview Card */}
              {mode === 'offline' && offlineCheck?.preview && (
                <div className="rounded-2xl border border-[#DCE5F2] bg-[#F8FBFF] p-4 space-y-2.5">
                  <h3 className="font-display text-base font-bold text-[#0F172A]">
                    {offlineCheck.preview.title}
                  </h3>
                  <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                    <div className="rounded-xl bg-white p-2.5 text-center border border-[#E6ECF5]">
                      <p className="font-sans text-[10px] text-[#64748B]">Score</p>
                      <p className="mt-0.5 text-sm font-bold text-[#2563EB]">
                        {offlineCheck.preview.totalScore}/{offlineCheck.preview.maxMarks}
                      </p>
                    </div>
                    <div className="rounded-xl bg-white p-2.5 text-center border border-[#E6ECF5]">
                      <p className="font-sans text-[10px] text-[#64748B]">Accuracy</p>
                      <p className="mt-0.5 text-sm font-bold text-[#059669]">
                        {offlineCheck.preview.accuracy.toFixed(1)}%
                      </p>
                    </div>
                    <div className="rounded-xl bg-white p-2.5 text-center border border-[#E6ECF5]">
                      <p className="font-sans text-[10px] text-[#64748B]">Subjects</p>
                      <p className="mt-0.5 text-sm font-bold text-[#0F172A]">
                        {offlineCheck.preview.subjectCount}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Warnings */}
              {activeCheck.warnings.length > 0 && (
                <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 space-y-1">
                  <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#B45309]">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    Notes ({activeCheck.warnings.length})
                  </p>
                  <ul className="space-y-1 text-[11px] leading-snug text-[#92400E]">
                    {activeCheck.warnings.map((w, i) => (
                      <li key={i}>• {w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            /* Dashed Dropzone */
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!busy) setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (busy) return;
                const f = e.dataTransfer.files?.[0];
                void handleFileSelected(f);
              }}
              className={`mt-5 flex flex-col items-center rounded-3xl border-2 border-dashed px-5 py-8 text-center transition-colors ${
                isDragging
                  ? 'border-[#1E3A8A] bg-[#EFF6FF]'
                  : 'border-[#2563EB]/60 bg-[#F8FBFF]'
              }`}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
                {busy ? (
                  <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
                ) : (
                  <CloudUpload className="h-7 w-7" aria-hidden="true" />
                )}
              </div>
              <h3 className="mt-3 font-display text-lg font-bold text-[#0F172A]">
                {busy
                  ? 'Validating JSON schema...'
                  : mode === 'paper'
                    ? 'Select Test Paper (.json)'
                    : 'Select Offline Analysis (.json)'}
              </h3>
              <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-[#64748B]">
                {mode === 'paper'
                  ? 'Preview question count, subjects, marks, percentile table, and schema warnings before importing.'
                  : 'Validate coaching or pen-and-paper test JSON before adding it to your charts.'}
              </p>

              <button
                type="button"
                disabled={busy}
                onClick={(e) => {
                  e.stopPropagation();
                  clearPreview();
                  fileInputRef.current?.click();
                }}
                className="mt-5 inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white shadow-[0_8px_18px_-6px_rgba(37,99,235,0.55)] transition-colors hover:bg-[#1E3A8A] disabled:opacity-65"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <FileJson2 className="h-4 w-4" aria-hidden="true" />
                )}
                {busy ? busyLabel : 'Choose .json File'}
              </button>
            </div>
          )}

          {localError && (
            <div
              role="alert"
              className="mt-4 flex w-full items-start gap-2 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-left text-xs font-medium text-[#991B1B]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
              <span className="break-words">{localError}</span>
            </div>
          )}

          {/* One-Time-Only First-Time Guide Sample Templates Banner */}
          {showSampleTemplatesBanner && !activeCheck && (
            <div className="mt-4 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-4">
              <div className="flex items-start justify-between gap-2">
                <span className="rounded-md bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-bold tracking-wide text-[#B45309]">
                  FIRST-TIME GUIDE
                </span>
                <button
                  type="button"
                  aria-label="Dismiss sample templates guide"
                  onClick={onConsumeSampleTemplates}
                  className="rounded-full p-1 text-[#92400E] transition-colors hover:bg-[#FEF3C7]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <p className="mt-2 text-sm font-bold text-[#0F172A]">Sample Templates</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onDownloadSampleTest();
                    onConsumeSampleTemplates();
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E6ECF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
                >
                  <FileJson2 className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                  Sample Test_01.json
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDownloadSampleAnalysis();
                    onConsumeSampleTemplates();
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E6ECF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
                >
                  <FileJson2 className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
                  Sample Analysis_01.json
                </button>
              </div>
              <p className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] text-[#78716C]">
                <Info className="h-3.5 w-3.5" aria-hidden="true" />
                Disappears after first use
              </p>
            </div>
          )}
        </div>

        {/* Sticky Action Footer */}
        <div className="shrink-0 border-t border-[#EEF2F8] bg-white px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {canConfirmImport ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConfirmImport()}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white shadow-[0_8px_18px_-6px_rgba(37,99,235,0.55)] transition-colors hover:bg-[#1E3A8A] disabled:opacity-65"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              )}
              {busy
                ? busyLabel
                : mode === 'paper'
                  ? `Confirm & Import (${paperCheck?.preview?.questionCount ?? 0} Qs)`
                  : 'Confirm & Import Analysis'}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                clearPreview();
                fileInputRef.current?.click();
              }}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white shadow-[0_8px_18px_-6px_rgba(37,99,235,0.55)] transition-colors hover:bg-[#1E3A8A] disabled:opacity-65"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <FileJson2 className="h-4 w-4" aria-hidden="true" />
              )}
              {busy ? busyLabel : 'Choose .json File'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
