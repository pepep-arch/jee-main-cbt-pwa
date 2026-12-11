import React from 'react';
import type { Question, QuestionRuntimeState } from '../types/exam';
import { SUBJECTS } from '../utils/scoring';

interface SubmitExamModalProps {
  paperTitle: string;
  questions: Question[];
  questionStates: Record<string, QuestionRuntimeState>;
  onReturn: () => void;
  onConfirmSubmit: () => void;
}

export const SubmitExamModal: React.FC<SubmitExamModalProps> = ({
  paperTitle,
  questions,
  questionStates,
  onReturn,
  onConfirmSubmit,
}) => {
  const rows = SUBJECTS.map((subject) => {
    const subjQs = questions.filter((q) => q.subject === subject);
    let answered = 0;
    let notAnswered = 0;
    let marked = 0;
    let ansAndMark = 0;
    let notVisited = 0;

    for (const q of subjQs) {
      const st = questionStates[q.id]?.status ?? 'not_visited';
      if (st === 'answered') answered += 1;
      else if (st === 'not_answered') notAnswered += 1;
      else if (st === 'marked_for_review') marked += 1;
      else if (st === 'answered_and_marked') ansAndMark += 1;
      else notVisited += 1;
    }

    return {
      subject,
      total: subjQs.length,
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="submit-exam-modal-title"
    >
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6">
        <h2 id="submit-exam-modal-title" className="text-lg font-bold text-slate-900">
          Confirm Examination Submission
        </h2>
        <p className="mt-1 text-xs text-slate-600">{paperTitle}</p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[480px] border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700">
                <th className="px-3 py-2.5">Subject</th>
                <th className="px-3 py-2.5 text-right text-[#16A34A]">Answered</th>
                <th className="px-3 py-2.5 text-right text-[#DC2626]">Not Ans.</th>
                <th className="px-3 py-2.5 text-right text-[#7C3AED]">Marked</th>
                <th className="px-3 py-2.5 text-right text-[#7C3AED]">Ans &amp; Mark</th>
                <th className="px-3 py-2.5 text-right text-slate-500">Not Visited</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono tabular-nums text-slate-800">
              {rows.map((r) => (
                <tr key={r.subject}>
                  <td className="px-3 py-2.5 font-sans font-semibold text-slate-900">
                    {r.subject}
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
              <tr className="bg-slate-50 font-bold text-slate-900">
                <td className="px-3 py-2.5 font-sans">Total ({totals.total})</td>
                <td className="px-3 py-2.5 text-right text-[#16A34A]">{totals.answered}</td>
                <td className="px-3 py-2.5 text-right text-[#DC2626]">{totals.notAnswered}</td>
                <td className="px-3 py-2.5 text-right text-[#7C3AED]">{totals.marked}</td>
                <td className="px-3 py-2.5 text-right text-[#7C3AED]">{totals.ansAndMark}</td>
                <td className="px-3 py-2.5 text-right text-slate-600">{totals.notVisited}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <p className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900">
          Total questions evaluated under NTA rules:{' '}
          <strong className="font-mono tabular-nums">
            {totals.answered + totals.ansAndMark} / {totals.total}
          </strong>{' '}
          (includes both Answered and Answered &amp; Marked for Review). Once submitted, answers cannot be modified.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onReturn}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Return to Test
          </button>
          <button
            type="button"
            onClick={onConfirmSubmit}
            className="rounded-lg bg-[#16A34A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#15803D]"
          >
            Confirm &amp; Submit
          </button>
        </div>
      </div>
    </div>
  );
};
