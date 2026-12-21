import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Bug,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  Send,
  X,
} from 'lucide-react';
import type { BugReport, BugReportCategory, BugReportContext } from '../types/exam';
import { registerOverlayBackHandler } from '../utils/historyNav';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { SUPPORT_EMAIL, buildBugReportMailto } from '../utils/bugReportEmail';

export const BUG_REPORT_CATEGORIES: ReadonlyArray<{
  id: BugReportCategory;
  label?: string;
  hint: string;
}> = [
  {
    id: 'Question / Answer Key Error',
    hint: 'Wrong key, typo in question stem, or incorrect option mapping',
  },
  {
    id: 'Math / Diagram Rendering',
    hint: 'Broken KaTeX formula, clipped equation, or blank/misaligned SVG/image',
  },
  {
    id: 'Timer / Strict Mode',
    hint: 'Countdown drift, focus exit false positive, or offline check issue',
  },
  {
    id: 'Navigation / Scrolling',
    hint: 'Back button behavior, palette jump, or scroll jump/jank',
  },
  {
    id: 'Import / Export JSON',
    label: 'Import / Export Files',
    hint: 'Test paper, Result file, Analysis file, or Backup/Restore issue',
  },
  {
    id: 'UI / Layout',
    hint: 'Overlap, cut-off button, mobile portrait/landscape spacing issue',
  },
  {
    id: 'Other',
    hint: 'Any other unexpected behavior or suggestion',
  },
];

interface BugReportModalProps {
  context: Omit<BugReportContext, 'viewport' | 'timestamp'>;
  onClose: () => void;
  onSubmitReport: (report: BugReport) => Promise<void>;
  onDownloadReport: (report: BugReport) => void;
}

export const BugReportModal: React.FC<BugReportModalProps> = ({
  context,
  onClose,
  onSubmitReport,
  onDownloadReport,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<BugReportCategory | null>(null);
  const [step, setStep] = useState<'category' | 'details' | 'submitted'>('category');
  const [description, setDescription] = useState('');
  const [stepsToReproduce, setStepsToReproduce] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [savedReport, setSavedReport] = useState<BugReport | null>(null);
  const [copied, setCopied] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const autoContext: BugReportContext = useMemo(
    () => ({
      ...context,
      viewport:
        typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown',
      timestamp: new Date().toISOString(),
    }),
    [context]
  );

  useBodyScrollLock(true);

  useEffect(() => {
    return registerOverlayBackHandler('bug-report-modal', () => {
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

  const handleSelectCategory = (cat: BugReportCategory) => {
    setSelectedCategory(cat);
    setError(null);
    setStep('details');
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedCategory) {
      setStep('category');
      setError('Please select a bug category first.');
      return;
    }
    const cleanDesc = description.trim();
    if (!cleanDesc) {
      setError('Please describe the issue before submitting.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const now = Date.now();
      const report: BugReport = {
        reportId: `BUG-${now}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        category: selectedCategory,
        description: cleanDesc,
        stepsToReproduce: stepsToReproduce.trim() || undefined,
        context: {
          ...autoContext,
          timestamp: new Date(now).toISOString(),
        },
        createdAt: now,
      };
      await onSubmitReport(report);
      setSavedReport(report);
      setStep('submitted');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save bug report.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyJson = async () => {
    if (!savedReport) return;
    const text = JSON.stringify(savedReport, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for restricted iframe clipboard permissions
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const modal = (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/55 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bug-report-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-[#0F2942] px-5 py-3.5 text-white shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Bug className="h-4 w-4 text-[#26AF8B] shrink-0" aria-hidden="true" />
            <h2 id="bug-report-modal-title" className="truncate text-sm font-bold sm:text-base">
              Report a Bug
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {step !== 'submitted' && (
              <span className="rounded bg-white/15 px-2 py-0.5 font-mono text-[11px] font-semibold">
                Step {step === 'category' ? '1' : '2'} of 2
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close bug report modal"
              className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="exam-scroll-container flex-1 overflow-y-auto p-5">
          {step === 'category' && (
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  1. Select a Category <span className="text-[#DC2626]">*</span>
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Choose the category that best describes the issue to continue.
                </p>
              </div>

              <div
                className="space-y-2"
                role="radiogroup"
                aria-label="Bug report category"
              >
                {BUG_REPORT_CATEGORIES.map((cat) => {
                  const isSelected = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => handleSelectCategory(cat.id)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'border-[#1E3A8A] bg-blue-50/70 ring-1 ring-[#1E3A8A]'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 sm:text-sm">
                          {cat.label ?? cat.id}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">{cat.hint}</p>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 'details' && selectedCategory && (
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {/* Selected Category Pill + Change Link */}
              <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-blue-700">Selected Category</p>
                  <p className="truncate text-xs font-bold text-[#1E3A8A] sm:text-sm">
                    {BUG_REPORT_CATEGORIES.find((c) => c.id === selectedCategory)?.label ??
                      selectedCategory}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep('category');
                    setError(null);
                  }}
                  className="rounded-md px-2.5 py-1 text-xs font-semibold text-[#1E3A8A] underline underline-offset-2 hover:bg-blue-100 shrink-0"
                >
                  Change
                </button>
              </div>

              {/* Description (Required) */}
              <div>
                <label
                  htmlFor="bug-description-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  What went wrong? <span className="text-[#DC2626]">*</span>
                </label>
                <textarea
                  id="bug-description-input"
                  rows={3}
                  required
                  autoFocus
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Describe the bug clearly (e.g., formula clipped, wrong answer key, unexpected jump)..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                />
              </div>

              {/* Steps to Reproduce (Optional) */}
              <div>
                <label
                  htmlFor="bug-steps-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Steps to reproduce <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <textarea
                  id="bug-steps-input"
                  rows={2}
                  value={stepsToReproduce}
                  onChange={(e) => setStepsToReproduce(e.target.value)}
                  placeholder="1. Open Q.12  2. Tap option B..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/15"
                />
              </div>

              {/* Auto-Attached Read-Only Context */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Auto-Attached Context (Read-Only)
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 font-mono text-[11px] text-slate-700">
                  <div>
                    <dt className="inline text-slate-500">View: </dt>
                    <dd className="inline font-semibold">{autoContext.view}</dd>
                  </div>
                  <div>
                    <dt className="inline text-slate-500">Viewport: </dt>
                    <dd className="inline font-semibold">{autoContext.viewport}</dd>
                  </div>
                  {autoContext.testId && (
                    <div className="col-span-2 truncate">
                      <dt className="inline text-slate-500">Paper: </dt>
                      <dd className="inline font-semibold">
                        {autoContext.testId}
                        {autoContext.paperTitle ? ` · ${autoContext.paperTitle}` : ''}
                      </dd>
                    </div>
                  )}
                  {(typeof autoContext.qNo === 'number' || autoContext.questionId) && (
                    <div className="col-span-2 truncate">
                      <dt className="inline text-slate-500">Question: </dt>
                      <dd className="inline font-semibold">
                        {typeof autoContext.qNo === 'number' ? `Q.${autoContext.qNo}` : ''}
                        {autoContext.questionId ? ` (${autoContext.questionId})` : ''}
                      </dd>
                    </div>
                  )}
                  <div className="col-span-2 truncate">
                    <dt className="inline text-slate-500">Timestamp: </dt>
                    <dd className="inline">{autoContext.timestamp}</dd>
                  </div>
                </dl>
              </div>

              {error && (
                <p
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-medium text-[#DC2626]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !description.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#172D6E] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Bug className="h-3.5 w-3.5" />
                  {submitting ? 'Saving...' : 'Submit Bug Report'}
                </button>
              </div>
            </form>
          )}

          {step === 'submitted' && savedReport && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#16A34A]" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-emerald-950">
                    Bug Report Saved &amp; Ready to Send
                  </h3>
                  <p className="mt-0.5 text-xs text-emerald-800">
                    Saved locally under <strong className="font-mono">{savedReport.reportId}</strong> (
                    {BUG_REPORT_CATEGORIES.find((c) => c.id === savedReport.category)?.label ??
                      savedReport.category}
                    ). Send it to{' '}
                    <strong className="font-mono">{SUPPORT_EMAIL}</strong> below, or copy/download the
                    report anytime from Dashboard &rarr; Saved Bug Reports.
                  </p>
                </div>
              </div>

              {savedReport.context.view === 'exam' && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  In an active exam? Your report is safely saved on this device—you can email it
                  after submitting from Dashboard &rarr; Saved Bug Reports so you don&apos;t leave
                  the exam screen.
                </p>
              )}

              <div className="space-y-2">
                <a
                  href={buildBugReportMailto(savedReport)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A8A] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#172D6E] whitespace-nowrap"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  Send to {SUPPORT_EMAIL}
                </a>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyJson()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                        Copied Report
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy Report
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDownloadReport(savedReport)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Bug Report
                  </button>
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modal, document.body);
};
