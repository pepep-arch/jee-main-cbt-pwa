import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Question, QuestionRuntimeState, TestPaper } from '../types/exam';
import { getPaperSubjects } from '../utils/scoring';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface SubmitExamModalProps {
  paper: TestPaper;
  questions: Question[];
  questionStates: Record<string, QuestionRuntimeState>;
  hasUnsavedSelection?: boolean;
  isSubmitting?: boolean;
  onReturn: () => void;
  onConfirmSubmit: () => void;
}

export const SubmitExamModal: React.FC<SubmitExamModalProps> = ({
  paper,
  questions,
  questionStates,
  hasUnsavedSelection = false,
  isSubmitting = false,
  onReturn,
  onConfirmSubmit,
}) => {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const subjects = getPaperSubjects(paper);
  const useSubjects = subjects.length > 0;
  useBodyScrollLock(true);

  const groups: Array<{ label: string; qs: Question[] }> = useSubjects
    ? subjects.map((subject) => ({
        label: subject,
        qs: questions.filter((q) => q.subject === subject),
      }))
    : (() => {
        const secMap = new Map<string, Question[]>();
        for (const q of questions) {
          const sec = q.section || 'A';
          const arr = secMap.get(sec) ?? [];
          arr.push(q);
          secMap.set(sec, arr);
        }
        return Array.from(secMap.entries()).map(([sec, qs]) => ({
          label: secMap.size > 1 ? `Section ${sec}` : 'All Questions',
          qs,
        }));
      })();

  const rows = groups.map(({ label, qs }) => {
    let answered = 0;
    let notAnswered = 0;
    let marked = 0;
    let ansAndMark = 0;
    let notVisited = 0;

    for (const q of qs) {
      const st = questionStates[q.id]?.status ?? 'not_visited';
      if (st === 'answered') answered += 1;
      else if (st === 'not_answered') notAnswered += 1;
      else if (st === 'marked_for_review') marked += 1;
      else if (st === 'answered_and_marked') ansAndMark += 1;
      else notVisited += 1;
    }

    return {
      label,
      total: qs.length,
      answered,
      notAnswered,
      marked,
      ansAndMark,
      notVisited,
    };
  });

  const totals = rows.reduce(
    (acc, r) => ({
      total: acc.total + r.total,
      answered: acc.answered + r.answered,
      notAnswered: acc.notAnswered + r.notAnswered,
      marked: acc.marked + r.marked,
      ansAndMark: acc.ansAndMark + r.ansAndMark,
      notVisited: acc.notVisited + r.notVisited,
    }),
    { total: 0, answered: 0, notAnswered: 0, marked: 0, ansAndMark: 0, notVisited: 0 }
  );

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const container = modalRef.current;
    const getFocusable = () =>
      container
        ? Array.from(
            container.querySelectorAll<HTMLElement>(
              'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            )
          )
        : [];
    const focusables = getFocusable();
    focusables[0]?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onReturn();
        return;
      }
      if (e.key === 'Tab') {
        const list = getFocusable();
        if (list.length === 0) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previouslyFocused?.focus?.();
    };
  }, [onReturn]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="submit-exam-modal-title"
    >
      <div
        ref={modalRef}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-xl"
      >
        <div className="shrink-0 border-b border-slate-100 px-5 pt-4 pb-3 sm:px-6">
          <h2 id="submit-exam-modal-title" className="text-lg font-bold text-slate-900">
            Confirm Test Submission
          </h2>
          <p className="mt-1 truncate text-xs text-slate-600">{paper.title}</p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
          <div className="w-full max-w-full overflow-x-auto -mx-1 px-1">
            <table className="w-full min-w-[480px] border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700">
                <th className="px-3 py-2.5">{useSubjects ? 'Subject' : 'Section'}</th>
                <th className="px-3 py-2.5 text-right text-[#16A34A]">Answered</th>
                <th className="px-3 py-2.5 text-right text-[#DC2626]">Not Ans.</th>
                <th className="px-3 py-2.5 text-right text-[#7C3AED]">Marked</th>
                <th className="px-3 py-2.5 text-right text-[#7C3AED]">Ans &amp; Mark</th>
                <th className="px-3 py-2.5 text-right text-slate-500">Not Visited</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono tabular-nums text-slate-800">
              {rows.map((r) => (
                <tr key={r.label}>
                  <td className="px-3 py-2.5 font-sans font-semibold text-slate-900">
                    {r.label}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-[#16A34A]">
                    {r.answered}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-[#DC2626]">
                    {r.notAnswered}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-[#7C3AED]">
                    {r.marked}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-[#7C3AED]">
                    {r.ansAndMark}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-500">{r.notVisited}</td>
                </tr>
              ))}
              {rows.length > 1 && (
                <tr className="bg-slate-50 font-bold text-slate-900">
                  <td className="px-3 py-2.5 font-sans">Total ({totals.total})</td>
                  <td className="px-3 py-2.5 text-right text-[#16A34A]">{totals.answered}</td>
                  <td className="px-3 py-2.5 text-right text-[#DC2626]">{totals.notAnswered}</td>
                  <td className="px-3 py-2.5 text-right text-[#7C3AED]">{totals.marked}</td>
                  <td className="px-3 py-2.5 text-right text-[#7C3AED]">{totals.ansAndMark}</td>
                  <td className="px-3 py-2.5 text-right text-slate-600">{totals.notVisited}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900">
          Total questions submitted for evaluation:{' '}
          <strong className="font-mono tabular-nums">
            {totals.answered + totals.ansAndMark} / {totals.total}
          </strong>{' '}
          (includes both Answered and Answered &amp; Marked for Review). Once submitted, answers cannot be modified.
        </p>

        {hasUnsavedSelection && (
          <p className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900">
            Your current selection is not saved. Return to the test and click Save &amp; Next to include it.
          </p>
        )}

        </div>

        <div className="shrink-0 flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 bg-white px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onReturn}
            className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
          >
            Return to Test
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirmSubmit}
            className="min-h-[44px] flex-1 rounded-lg bg-[#16A34A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#15803D] disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none"
          >
            {isSubmitting ? 'Submitting…' : 'Confirm & Submit'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
