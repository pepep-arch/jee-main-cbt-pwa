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
  MAX_IMPORT_FILE_BYTES,
  inspectOfflineAnalysisJson,
  inspectTestPaperJson,
  type OfflineValidationResult,
  type PaperValidationResult,
} from '../utils/paperValidator';
import { formatFileSizeCompact } from '../utils/bulkPaperMeta';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface BatchImportRow {
  id: string;
  filename: string;
  fileSizeBytes: number;
  title: string;
  meta: string;
  status: 'validating' | 'importing' | 'imported' | 'error';
  error?: string;
}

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
  const [batchRows, setBatchRows] = useState<BatchImportRow[]>([]);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    imported: number;
    failed: number;
    activeFile: string;
  } | null>(null);
  const [batchSummary, setBatchSummary] = useState<{
    imported: number;
    total: number;
    failed: number;
  } | null>(null);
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
    setBatchRows([]);
    setBatchProgress(null);
    setBatchSummary(null);
    setLocalError(null);
  };

  const handleFilesSelected = async (fileList: FileList | File[] | null | undefined) => {
    const files = fileList ? Array.from(fileList) : [];
    if (files.length === 0) return;

    // Single file: preserve existing live validation preview + Confirm & Import flow
    if (files.length === 1) {
      const file = files[0];
      setBatchRows([]);
      setBatchProgress(null);
      setBatchSummary(null);
      setLocalError(null);
      setPaperCheck(null);
      setOfflineCheck(null);
      const sizeMb = file.size / (1024 * 1024);
      if (file.size > MAX_IMPORT_FILE_BYTES) {
        setStagedFile(null);
        setLocalError(
          `File "${file.name}" is ${sizeMb.toFixed(1)} MB and exceeds the 15 MB import limit.`
        );
        return;
      }
      setStagedFile(file);
      setBusy(true);
      setBusyLabel(
        sizeMb >= 0.4
          ? `Checking ${file.name} (${sizeMb.toFixed(1)} MB)...`
          : 'Checking file...'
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
          err instanceof Error ? err.message : 'Could not read the selected file.'
        );
        setStagedFile(null);
      } finally {
        setBusy(false);
        setBusyLabel('Checking...');
      }
      return;
    }

    // Batch (2+ files): validate and import all selected .json files sequentially
    setStagedFile(null);
    setPaperCheck(null);
    setOfflineCheck(null);
    setLocalError(null);
    setBatchSummary(null);

    const initialRows: BatchImportRow[] = files.map((f, idx) => ({
      id: `${f.name}-${f.size}-${idx}-${Date.now()}`,
      filename: f.name,
      fileSizeBytes: f.size,
      title: f.name.replace(/\.json$/i, ''),
      meta: '',
      status: 'validating',
    }));
    setBatchRows(initialRows);
    setBusy(true);

    let importedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const rowId = initialRows[i].id;
      const unitLabel = mode === 'paper' ? 'papers' : 'analyses';
      setBusyLabel(`Importing ${i + 1} / ${files.length} ${unitLabel}...`);
      setBatchProgress({
        current: i + 1,
        total: files.length,
        imported: importedCount,
        failed: failedCount,
        activeFile: file.name,
      });

      try {
        if (file.size > MAX_IMPORT_FILE_BYTES) {
          failedCount += 1;
          const sizeMb = file.size / (1024 * 1024);
          setBatchRows((prev) =>
            prev.map((row) =>
              row.id === rowId
                ? {
                    ...row,
                    status: 'error',
                    error: `Exceeds 15 MB import limit (${sizeMb.toFixed(1)} MB).`,
                  }
                : row
            )
          );
          continue;
        }
        const text = await file.text();
        if (mode === 'paper') {
          const check = inspectTestPaperJson(text, file.size);
          if (!check.ok || !check.preview) {
            failedCount += 1;
            const firstErr = check.errors[0];
            const errMsg = firstErr
              ? `${firstErr.location}: ${firstErr.message}`
              : 'Invalid test paper file.';
            setBatchRows((prev) =>
              prev.map((row) =>
                row.id === rowId ? { ...row, status: 'error', error: errMsg } : row
              )
            );
            continue;
          }

          setBatchRows((prev) =>
            prev.map((row) =>
              row.id === rowId
                ? {
                    ...row,
                    title: check.preview?.title || row.title,
                    meta: `${check.preview?.questionCount ?? 0} Qs`,
                    status: 'importing',
                  }
                : row
            )
          );

          const result = await onImportTestPaper(file);
          if (result && result.ok === false) {
            failedCount += 1;
            setBatchRows((prev) =>
              prev.map((row) =>
                row.id === rowId
                  ? { ...row, status: 'error', error: result.error || 'Import failed.' }
                  : row
              )
            );
          } else {
            importedCount += 1;
            setBatchRows((prev) =>
              prev.map((row) => (row.id === rowId ? { ...row, status: 'imported' } : row))
            );
          }
        } else {
          const check = inspectOfflineAnalysisJson(text, file.size);
          if (!check.ok || !check.preview) {
            failedCount += 1;
            const firstErr = check.errors[0];
            const errMsg = firstErr
              ? `${firstErr.location}: ${firstErr.message}`
              : 'Invalid offline analysis file.';
            setBatchRows((prev) =>
              prev.map((row) =>
                row.id === rowId ? { ...row, status: 'error', error: errMsg } : row
              )
            );
            continue;
          }

          setBatchRows((prev) =>
            prev.map((row) =>
              row.id === rowId
                ? {
                    ...row,
                    title: check.preview?.title || row.title,
                    meta: `${check.preview?.totalScore ?? 0}/${check.preview?.maxMarks ?? 0}`,
                    status: 'importing',
                  }
                : row
            )
          );

          const result = await onImportOfflineAnalysis(file);
          if (result && result.ok === false) {
            failedCount += 1;
            setBatchRows((prev) =>
              prev.map((row) =>
                row.id === rowId
                  ? { ...row, status: 'error', error: result.error || 'Import failed.' }
                  : row
              )
            );
          } else {
            importedCount += 1;
            setBatchRows((prev) =>
              prev.map((row) => (row.id === rowId ? { ...row, status: 'imported' } : row))
            );
          }
        }
      } catch (err) {
        failedCount += 1;
        setBatchRows((prev) =>
          prev.map((row) =>
            row.id === rowId
              ? {
                  ...row,
                  status: 'error',
                  error: err instanceof Error ? err.message : 'Failed to import file.',
                }
              : row
          )
        );
      }
    }

    setBatchSummary({ imported: importedCount, total: files.length, failed: failedCount });
    setBatchProgress(null);
    setBusy(false);
    setBusyLabel('Validating...');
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
        setLocalError(result.error || 'Import failed. Check your file and try again.');
        return;
      }
      onClose();
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Could not save the selected file.'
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
          multiple
          accept=".json,application/json,text/json"
          className="hidden"
          aria-label={
            mode === 'paper'
              ? 'Choose test paper file or files'
              : 'Choose offline analysis file or files'
          }
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            const files = e.target.files ? Array.from(e.target.files) : [];
            e.target.value = '';
            void handleFilesSelected(files);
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

          {/* Batch Import Results View when 2+ files are selected/dropped */}
          {batchRows.length > 0 ? (
            <div className="mt-4 space-y-3">
              {/* Progress Bar during sequential batch import */}
              {batchProgress && (
                <div className="space-y-2 rounded-2xl border border-[#BFDBFE] bg-[#F8FBFF] p-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#1E3A8A]">
                    <span className="truncate">
                      Importing {batchProgress.current} / {batchProgress.total}{' '}
                      {mode === 'paper' ? 'papers' : 'analyses'}…
                    </span>
                    <span className="shrink-0 font-mono tabular-nums">
                      {Math.round((batchProgress.current / batchProgress.total) * 100)}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                    <div
                      className="h-full rounded-full bg-[#2563EB] transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.round((batchProgress.current / batchProgress.total) * 100))}%`,
                      }}
                    />
                  </div>
                  <p className="truncate text-[11px] text-[#64748B]">{batchProgress.activeFile}</p>
                </div>
              )}

              {/* Completion Summary Banner */}
              {batchSummary && !batchProgress && (
                <div
                  role="status"
                  className={`flex items-start gap-2.5 rounded-2xl border p-4 ${
                    batchSummary.failed > 0 && batchSummary.imported === 0
                      ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                      : batchSummary.failed > 0
                        ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                        : 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                  }`}
                >
                  {batchSummary.failed > 0 && batchSummary.imported === 0 ? (
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#DC2626]" aria-hidden="true" />
                  ) : batchSummary.failed > 0 ? (
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706]" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#059669]" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-bold">
                      Imported {batchSummary.imported} / {batchSummary.total}{' '}
                      {mode === 'paper' ? 'papers' : 'analyses'}
                    </p>
                    <p className="text-xs opacity-85">
                      {batchSummary.failed > 0
                        ? `${batchSummary.failed} failed validation or import. Review errors below.`
                        : 'All selected files were validated and saved locally.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Per-File Status Rows */}
              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
                {batchRows.map((row) => (
                  <div
                    key={row.id}
                    className="min-w-0 rounded-xl border border-[#E6ECF5] bg-white px-3 py-2 space-y-0.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-[#0F172A]">{row.title}</p>
                        <p className="truncate text-[10px] text-[#64748B]">
                          {row.filename}
                          {row.meta ? ` · ${row.meta}` : ''} ·{' '}
                          {formatFileSizeCompact(row.fileSizeBytes)}
                        </p>
                      </div>
                      <span className="shrink-0">
                        {row.status === 'validating' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10px] font-bold text-[#475569]">
                            <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
                            Checking
                          </span>
                        )}
                        {row.status === 'importing' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold text-[#B45309]">
                            <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
                            Importing
                          </span>
                        )}
                        {row.status === 'imported' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-bold text-[#047857]">
                            <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                            Imported
                          </span>
                        )}
                        {row.status === 'error' && (
                          <span className="rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-bold text-[#DC2626]">
                            Error
                          </span>
                        )}
                      </span>
                    </div>
                    {row.status === 'error' && row.error && (
                      <p className="break-words text-[10px] font-medium text-[#DC2626]">
                        {row.error}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : activeCheck ? (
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
                        {activeCheck.ok ? 'Valid File — Ready to Import' : 'Check Failed'}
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
                  {(offlineCheck.preview.className ||
                    offlineCheck.preview.batch ||
                    offlineCheck.preview.rank !== undefined) && (
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-semibold text-[#475569]">
                      {offlineCheck.preview.className && (
                        <span className="rounded-full border border-[#E2E0D8] bg-white px-2 py-0.5">
                          {offlineCheck.preview.className}
                        </span>
                      )}
                      {offlineCheck.preview.batch && (
                        <span className="rounded-full border border-[#E2E0D8] bg-white px-2 py-0.5">
                          Batch: {offlineCheck.preview.batch}
                        </span>
                      )}
                      {offlineCheck.preview.rank !== undefined && (
                        <span className="rounded-full border border-[#E2E0D8] bg-white px-2 py-0.5">
                          Rank: {offlineCheck.preview.rank}
                        </span>
                      )}
                    </div>
                  )}
                  {(offlineCheck.preview.questionCount > 0 || offlineCheck.preview.remarkCount > 0) && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                      <span className="rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-[#4F46E5]">
                        {offlineCheck.preview.questionCount} Q
                        {offlineCheck.preview.questionCount === 1 ? '' : 's'}
                      </span>
                      {offlineCheck.preview.wrongCount > 0 && (
                        <span className="rounded-full bg-[#FEF2F2] px-2.5 py-0.5 text-[#DC2626]">
                          {offlineCheck.preview.wrongCount} Wrong
                        </span>
                      )}
                      {offlineCheck.preview.leftCount > 0 && (
                        <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-[#475569]">
                          {offlineCheck.preview.leftCount} Left
                        </span>
                      )}
                      {offlineCheck.preview.toReviseCount > 0 && (
                        <span className="rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[#059669]">
                          {offlineCheck.preview.toReviseCount} To-Revise
                        </span>
                      )}
                      {offlineCheck.preview.bookmarkedCount > 0 && (
                        <span className="rounded-full bg-[#FFFBEB] px-2.5 py-0.5 text-[#B45309]">
                          {offlineCheck.preview.bookmarkedCount} Starred
                        </span>
                      )}
                      {offlineCheck.preview.remarkCount > 0 && (
                        <span className="text-[#1E3A8A]">
                          · All will merge into Mistakes &amp; Notes
                        </span>
                      )}
                    </div>
                  )}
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
                void handleFilesSelected(e.dataTransfer.files);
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
                  ? 'Checking file...'
                  : mode === 'paper'
                    ? 'Select Test Paper(s) (.json)'
                    : 'Select Offline Analysis (.json)'}
              </h3>
              <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-[#64748B]">
                {mode === 'paper'
                  ? 'Choose a file to preview it, or select multiple files to import them all at once.'
                  : 'Import coaching or pen-and-paper analyses. Optional per-question remark, reasonTag, and bookmarked fields sync automatically into Mistakes.'}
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
                {busy ? busyLabel : 'Choose .json File(s)'}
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
          {showSampleTemplatesBanner && !activeCheck && batchRows.length === 0 && (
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
          {batchRows.length > 0 ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  clearPreview();
                  fileInputRef.current?.click();
                }}
                className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-2xl border border-[#DCE5F2] bg-white px-4 py-2.5 text-sm font-semibold text-[#334155] transition-colors hover:bg-[#F8FAFC] disabled:opacity-60"
              >
                Import More
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_8px_18px_-6px_rgba(37,99,235,0.55)] transition-colors hover:bg-[#1E3A8A] disabled:opacity-65"
              >
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    {busyLabel}
                  </>
                ) : (
                  'Done'
                )}
              </button>
            </div>
          ) : canConfirmImport ? (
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
              {busy ? busyLabel : 'Choose .json File(s)'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
