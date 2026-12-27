import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, TrendingDown, TrendingUp, X } from 'lucide-react';
import type { ExamAttempt } from '../types/exam';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { registerOverlayBackHandler } from '../utils/historyNav';
import { buildAttemptComparison } from '../utils/compareAttempts';
import {
  ATTEMPT_CATEGORY_LABELS,
  formatDurationShort,
  isStandard300MarkExam,
  resolveAttemptCategory,
} from '../utils/scoring';

interface CompareAttemptsModalProps {
  attempts: ExamAttempt[];
  initialBaseId?: string;
  initialTargetId?: string;
  onClose: () => void;
}

function DeltaPill({
  delta,
  suffix = '',
  invert = false,
  formatAbs,
}: {
  delta: number | null;
  suffix?: string;
  invert?: boolean;
  formatAbs?: (abs: number) => string;
}) {
  if (delta === null || !Number.isFinite(delta) || Math.abs(delta) < 0.001) {
    return (
      <span className="inline-flex items-center rounded-full bg-[#F1F5F9] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#64748B] tabular-nums">
        0{suffix}
      </span>
    );
  }
  const isGood = invert ? delta < 0 : delta > 0;
  const sign = delta > 0 ? '+' : '−';
  const absText = formatAbs ? formatAbs(Math.abs(delta)) : String(Math.abs(delta));
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
        isGood ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#FEF2F2] text-[#DC2626]'
      }`}
    >
      {isGood ? (
        <TrendingUp className="h-3 w-3" aria-hidden="true" />
      ) : (
        <TrendingDown className="h-3 w-3" aria-hidden="true" />
      )}
      {sign}
      {absText}
      {suffix}
    </span>
  );
}

export const CompareAttemptsModal: React.FC<CompareAttemptsModalProps> = ({
  attempts,
  initialBaseId,
  initialTargetId,
  onClose,
}) => {
  useBodyScrollLock(true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const unregister = registerOverlayBackHandler('compare-attempts-modal', onClose);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unregister();
    };
  }, [onClose]);

  const sorted = useMemo(
    () => [...attempts].sort((x, y) => y.submittedAt - x.submittedAt),
    [attempts]
  );

  // Default: A = second most recent (baseline/older), B = most recent (target/newer)
  const [baseId, setBaseId] = useState<string>(() => {
    if (initialBaseId && sorted.some((a) => a.attemptId === initialBaseId)) {
      return initialBaseId;
    }
    return sorted[1]?.attemptId ?? sorted[0]?.attemptId ?? '';
  });
  const [targetId, setTargetId] = useState<string>(() => {
    if (initialTargetId && sorted.some((a) => a.attemptId === initialTargetId)) {
      return initialTargetId;
    }
    return sorted[0]?.attemptId ?? '';
  });

  // Guard against A === B when at least 2 attempts exist
  useEffect(() => {
    if (sorted.length < 2 || baseId !== targetId) return;
    const alt = sorted.find((a) => a.attemptId !== targetId);
    if (alt) setBaseId(alt.attemptId);
  }, [baseId, targetId, sorted]);

  const baseAttempt = useMemo(
    () => sorted.find((a) => a.attemptId === baseId) ?? sorted[1] ?? sorted[0],
    [baseId, sorted]
  );
  const targetAttempt = useMemo(
    () => sorted.find((a) => a.attemptId === targetId) ?? sorted[0],
    [targetId, sorted]
  );

  const cmp = useMemo(() => {
    if (!baseAttempt || !targetAttempt) return null;
    return buildAttemptComparison(baseAttempt, targetAttempt);
  }, [baseAttempt, targetAttempt]);

  const formatOptionLabel = (a: ExamAttempt) => {
    const dt = new Date(a.submittedAt).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
    });
    const title = a.paperTitle.length > 30 ? `${a.paperTitle.slice(0, 28)}…` : a.paperTitle;
    const tags: string[] = [];
    if (a.isPartialSubjectAttempt) {
      tags.push('Partial');
    } else {
      const cat = resolveAttemptCategory(a);
      if (cat === 'misc' || !isStandard300MarkExam(a)) tags.push('Misc');
      else if (cat !== 'gtm_official') tags.push(ATTEMPT_CATEGORY_LABELS[cat]);
    }
    if (a.includeInSubjectAnalysis === false || a.includeInAnalysis === false) {
      tags.push('Excluded');
    }
    const tagSuffix = tags.length > 0 ? ` [${tags.join(' · ')}]` : '';
    return `${title} (${a.totalScore}/${a.maxMarks} · ${dt})${tagSuffix}`;
  };

  const modal = (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0F172A]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Compare Mock Attempts"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-h-[88dvh] sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#EEF2F8] px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB]">
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-base font-bold text-[#0F172A]">
                Compare Mock Attempts
              </h2>
              <p className="text-[11px] text-[#64748B]">Delta shows Attempt B vs Attempt A</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comparison"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Selectors */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                Attempt A (Baseline)
              </span>
              <select
                value={baseId}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next === targetId && sorted.length >= 2) {
                    setTargetId(baseId);
                  }
                  setBaseId(next);
                }}
                className="w-full rounded-xl border border-[#DCE5F2] bg-[#F8FBFF] px-3 py-2.5 text-base font-medium text-[#0F172A] focus:border-[#2563EB] focus:outline-none sm:text-xs"
              >
                {sorted.map((a) => (
                  <option
                    key={a.attemptId}
                    value={a.attemptId}
                    disabled={sorted.length >= 2 && a.attemptId === targetId}
                  >
                    {formatOptionLabel(a)}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#2563EB]">
                Attempt B (Compare To)
              </span>
              <select
                value={targetId}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next === baseId && sorted.length >= 2) {
                    setBaseId(targetId);
                  }
                  setTargetId(next);
                }}
                className="w-full rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2.5 text-base font-medium text-[#0F172A] focus:border-[#2563EB] focus:outline-none sm:text-xs"
              >
                {sorted.map((a) => (
                  <option
                    key={a.attemptId}
                    value={a.attemptId}
                    disabled={sorted.length >= 2 && a.attemptId === baseId}
                  >
                    {formatOptionLabel(a)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {cmp && (
            <>
              {/* Key Takeaways */}
              <div className="rounded-2xl border border-[#BFDBFE] bg-[#F2F7FF] p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#1E3A8A]">
                  Key Shifts (B vs A)
                </p>
                <ul className="mt-2 space-y-1.5 text-xs text-[#334155]">
                  {cmp.takeaways.map((line, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#2563EB]" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Overall Metrics Comparison Grid */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <div className="rounded-2xl border border-[#DCE5F2] bg-white p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">Score</span>
                    <DeltaPill delta={cmp.deltas.score} />
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                    A: <strong className="text-[#0F172A]">{cmp.a.score}</strong>/{cmp.a.maxMarks}
                  </p>
                  <p className="font-mono text-sm font-bold text-[#2563EB] tabular-nums">
                    B: {cmp.b.score}/{cmp.b.maxMarks}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#DCE5F2] bg-white p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">Accuracy</span>
                    <DeltaPill delta={cmp.deltas.accuracy} suffix="%" />
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                    A: <strong className="text-[#0F172A]">{cmp.a.accuracy.toFixed(1)}%</strong>
                  </p>
                  <p className="font-mono text-sm font-bold text-[#059669] tabular-nums">
                    B: {cmp.b.accuracy.toFixed(1)}%
                  </p>
                </div>

                {(cmp.a.percentile !== null || cmp.b.percentile !== null) && (
                  <div className="rounded-2xl border border-[#DCE5F2] bg-white p-3">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-semibold text-[#64748B]">Percentile</span>
                      {cmp.deltas.percentile !== null && <DeltaPill delta={cmp.deltas.percentile} />}
                    </div>
                    <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                      A: <strong className="text-[#0F172A]">{cmp.a.percentile !== null ? cmp.a.percentile.toFixed(2) : '—'}</strong>
                    </p>
                    <p className="font-mono text-sm font-bold text-[#2563EB] tabular-nums">
                      B: {cmp.b.percentile !== null ? cmp.b.percentile.toFixed(2) : '—'}
                    </p>
                  </div>
                )}

                <div className="rounded-2xl border border-[#DCE5F2] bg-white p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">Neg. Leak</span>
                    <DeltaPill delta={cmp.deltas.negativeLeak} invert />
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                    A: <strong className="text-[#0F172A]">{cmp.a.negativeLeak > 0 ? `-${cmp.a.negativeLeak}` : '0'}</strong>
                  </p>
                  <p className={`font-mono text-sm font-bold tabular-nums ${cmp.b.negativeLeak > 0 ? 'text-[#DC2626]' : 'text-[#059669]'}`}>
                    B: {cmp.b.negativeLeak > 0 ? `-${cmp.b.negativeLeak}` : '0'}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#DCE5F2] bg-white p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">Avg / Q</span>
                    <DeltaPill delta={cmp.deltas.avgSecPerAttempted} suffix="s" invert />
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                    A: <strong className="text-[#0F172A]">{formatDurationShort(cmp.a.avgSecPerAttempted)}</strong>
                  </p>
                  <p className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                    B: {formatDurationShort(cmp.b.avgSecPerAttempted)}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#DCE5F2] bg-white p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">Focus Exits</span>
                    <DeltaPill delta={cmp.deltas.focusExits} invert />
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                    A: <strong className="text-[#0F172A]">{cmp.a.focusExits}</strong>
                  </p>
                  <p className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                    B: {cmp.b.focusExits}
                  </p>
                </div>
              </div>

              {/* Subject-wise Comparison */}
              {cmp.subjects.length > 0 && (
                <div className="rounded-2xl border border-[#DCE5F2] bg-white p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#475569]">
                    Subject-wise Breakdown
                  </h3>
                  <div className="mt-3 w-full max-w-full overflow-x-auto -mx-1 px-1">
                    <table className="w-full min-w-[440px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#EEF2F8] text-[11px] font-semibold text-[#64748B]">
                          <th className="py-2 pr-2">Subject</th>
                          <th className="px-2 py-2 text-right">A Score</th>
                          <th className="px-2 py-2 text-right">B Score</th>
                          <th className="px-2 py-2 text-right">Δ Score</th>
                          <th className="pl-2 py-2 text-right">Δ Acc</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9] font-mono tabular-nums">
                        {cmp.subjects.map((row) => (
                          <tr key={row.subject}>
                            <td className="py-2.5 pr-2 font-sans font-semibold text-[#0F172A]">
                              {row.subject}
                            </td>
                            <td className="px-2 py-2.5 text-right text-[#64748B]">
                              {row.aScore !== null ? `${row.aScore}/${row.aMaxMarks}` : '—'}
                            </td>
                            <td className="px-2 py-2.5 text-right font-bold text-[#0F172A]">
                              {row.bScore !== null ? `${row.bScore}/${row.bMaxMarks}` : '—'}
                            </td>
                            <td className="px-2 py-2.5 text-right">
                              <DeltaPill delta={row.scoreDelta} />
                            </td>
                            <td className="pl-2 py-2.5 text-right">
                              <DeltaPill delta={row.accuracyDelta} suffix="%" />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Behavior Shifts */}
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-2xl border border-[#DCE5F2] bg-[#F8FBFF] p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-[#475569]">R→W Switches</span>
                    <DeltaPill delta={cmp.deltas.rightToWrong} invert />
                  </div>
                  <p className="mt-1 font-mono text-xs text-[#64748B] tabular-nums">
                    A: {cmp.a.rightToWrong} → B: <strong className="text-[#0F172A]">{cmp.b.rightToWrong}</strong>
                  </p>
                </div>
                <div className="rounded-2xl border border-[#DCE5F2] bg-[#F8FBFF] p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-[#475569]">W→R Fixes</span>
                    <DeltaPill delta={cmp.deltas.wrongToRight} />
                  </div>
                  <p className="mt-1 font-mono text-xs text-[#64748B] tabular-nums">
                    A: {cmp.a.wrongToRight} → B: <strong className="text-[#0F172A]">{cmp.b.wrongToRight}</strong>
                  </p>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[#EEF2F8] bg-white px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => {
              const prevA = baseId;
              setBaseId(targetId);
              setTargetId(prevA);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE5F2] bg-white px-3.5 py-2 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            Swap A/B
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl bg-[#2563EB] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E3A8A]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
};
