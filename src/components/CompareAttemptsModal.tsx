import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, TrendingDown, TrendingUp, X } from 'lucide-react';
import type { ExamAttempt, OfflineTestAnalysis } from '../types/exam';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { registerOverlayBackHandler } from '../utils/historyNav';
import {
  type ComparableTestRecord,
  buildUnifiedComparison,
  toComparableFromAttempt,
  toComparableFromOffline,
} from '../utils/compareAttempts';
import { formatDurationShort } from '../utils/scoring';

interface CompareAttemptsModalProps {
  attempts: ExamAttempt[];
  offlineAnalyses?: OfflineTestAnalysis[];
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
  if (delta === null || !Number.isFinite(delta)) {
    return (
      <span className="inline-flex items-center rounded-full bg-[#F5F4F0] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#94A3B8] tabular-nums">
        —
      </span>
    );
  }
  if (Math.abs(delta) < 0.001) {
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

function formatNullableInt(value: number | null): string {
  return value === null ? '—' : String(value);
}

function formatNullableDuration(seconds: number | null): string {
  return seconds === null ? '—' : formatDurationShort(seconds);
}

export const CompareAttemptsModal: React.FC<CompareAttemptsModalProps> = ({
  attempts,
  offlineAnalyses = [],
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

  const sorted = useMemo<ComparableTestRecord[]>(() => {
    const items = [
      ...attempts.map(toComparableFromAttempt),
      ...offlineAnalyses.map(toComparableFromOffline),
    ];
    return items.sort((x, y) => y.dateMs - x.dateMs);
  }, [attempts, offlineAnalyses]);

  // Match raw ID or namespaced ID for backward compatibility
  const resolveInitialId = (rawOrNs: string | undefined, fallbackIdx: number): string => {
    if (rawOrNs) {
      const exact = sorted.find((r) => r.id === rawOrNs || r.rawId === rawOrNs);
      if (exact) return exact.id;
    }
    return sorted[fallbackIdx]?.id ?? sorted[0]?.id ?? '';
  };

  // Default: A = second most recent (baseline/older), B = most recent (target/newer)
  const [baseId, setBaseId] = useState<string>(() => resolveInitialId(initialBaseId, 1));
  const [targetId, setTargetId] = useState<string>(() => resolveInitialId(initialTargetId, 0));

  // Keep baseId/targetId valid if records change and guard against A === B when >= 2 exist
  useEffect(() => {
    if (sorted.length === 0) return;
    const hasBase = sorted.some((r) => r.id === baseId);
    const hasTarget = sorted.some((r) => r.id === targetId);
    const nextTarget = hasTarget ? targetId : sorted[0].id;
    let nextBase = hasBase ? baseId : (sorted[1]?.id ?? sorted[0].id);
    if (sorted.length >= 2 && nextBase === nextTarget) {
      const alt = sorted.find((r) => r.id !== nextTarget);
      if (alt) nextBase = alt.id;
    }
    if (nextTarget !== targetId) setTargetId(nextTarget);
    if (nextBase !== baseId) setBaseId(nextBase);
  }, [baseId, targetId, sorted]);

  const baseRecord = useMemo(
    () => sorted.find((r) => r.id === baseId) ?? sorted[1] ?? sorted[0],
    [baseId, sorted]
  );
  const targetRecord = useMemo(
    () => sorted.find((r) => r.id === targetId) ?? sorted[0],
    [targetId, sorted]
  );

  const cmp = useMemo(() => {
    if (!baseRecord || !targetRecord) return null;
    return buildUnifiedComparison(baseRecord, targetRecord);
  }, [baseRecord, targetRecord]);

  const formatOptionLabel = (r: ComparableTestRecord) => {
    const dt = new Date(r.dateMs).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
    });
    const srcTag = r.source === 'offline' ? '[Offline]' : '[CBT]';
    const title = r.title.length > 28 ? `${r.title.slice(0, 26)}…` : r.title;
    return `${srcTag} ${title} · ${dt} (${r.score}/${r.maxMarks})`;
  };

  const hasOfflineSelection = cmp ? cmp.a.source === 'offline' || cmp.b.source === 'offline' : false;

  const modal = (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0F172A]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Compare Tests"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-[#E8E6E0] bg-white shadow-2xl sm:max-h-[88dvh] sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E8E6E0] px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#4F46E5]">
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-base font-bold text-[#0F172A]">
                Compare Tests
              </h2>
              <p className="text-[11px] text-[#64748B]">
                CBT &amp; Offline · Delta shows Test B vs Test A
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comparison"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F5F4F0] text-[#475569] hover:bg-[#E8E6E0]"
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
                Test A (Baseline)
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
                className="w-full rounded-xl border border-[#E8E6E0] bg-[#F5F4F0]/60 px-3 py-2.5 text-base font-medium text-[#0F172A] focus:border-[#4F46E5] focus:outline-none sm:text-xs"
              >
                {sorted.map((r) => (
                  <option
                    key={r.id}
                    value={r.id}
                    disabled={sorted.length >= 2 && r.id === targetId}
                  >
                    {formatOptionLabel(r)}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#4F46E5]">
                Test B (Compare To)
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
                className="w-full rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] px-3 py-2.5 text-base font-medium text-[#0F172A] focus:border-[#4F46E5] focus:outline-none sm:text-xs"
              >
                {sorted.map((r) => (
                  <option
                    key={r.id}
                    value={r.id}
                    disabled={sorted.length >= 2 && r.id === baseId}
                  >
                    {formatOptionLabel(r)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {cmp && (
            <>
              {/* Source badges summary */}
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                <span className="rounded-full border border-[#E8E6E0] bg-[#F5F4F0] px-2.5 py-0.5 text-[#334155]">
                  A: {cmp.a.source === 'offline' ? 'Offline' : 'CBT'}
                </span>
                <span className="text-[#94A3B8]">vs</span>
                <span className="rounded-full border border-[#C7D2FE] bg-[#EEF2FF] px-2.5 py-0.5 text-[#4F46E5]">
                  B: {cmp.b.source === 'offline' ? 'Offline' : 'CBT'}
                </span>
                {hasOfflineSelection && (
                  <span className="text-[10px] font-normal text-[#64748B]">
                    Offline tests show — for unavailable timing metrics
                  </span>
                )}
              </div>

              {/* Key Takeaways */}
              <div className="rounded-2xl border border-[#C7D2FE] bg-[#EEF2FF]/70 p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#4338CA]">
                  Key Shifts (B vs A)
                </p>
                <ul className="mt-2 space-y-1.5 text-xs text-[#334155]">
                  {cmp.takeaways.map((line, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#4F46E5]" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Overall Metrics Comparison Grid */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <div className="rounded-2xl border border-[#E8E6E0] bg-white p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">Score</span>
                    <DeltaPill delta={cmp.deltas.score} />
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                    A: <strong className="text-[#0F172A]">{cmp.a.score}</strong>/{cmp.a.maxMarks}
                  </p>
                  <p className="font-mono text-sm font-bold text-[#4F46E5] tabular-nums">
                    B: {cmp.b.score}/{cmp.b.maxMarks}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#E8E6E0] bg-white p-3">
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

                <div className="rounded-2xl border border-[#E8E6E0] bg-white p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">Attempted</span>
                    <DeltaPill delta={cmp.deltas.attempted} />
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                    A: <strong className="text-[#0F172A]">{formatNullableInt(cmp.a.attempted)}</strong>
                  </p>
                  <p className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                    B: {formatNullableInt(cmp.b.attempted)}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#E8E6E0] bg-white p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">Correct</span>
                    <DeltaPill delta={cmp.deltas.correct} />
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                    A: <strong className="text-[#0F172A]">{formatNullableInt(cmp.a.correct)}</strong>
                  </p>
                  <p className="font-mono text-sm font-bold text-[#059669] tabular-nums">
                    B: {formatNullableInt(cmp.b.correct)}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#E8E6E0] bg-white p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">Wrong</span>
                    <DeltaPill delta={cmp.deltas.wrong} invert />
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                    A: <strong className="text-[#0F172A]">{formatNullableInt(cmp.a.wrong)}</strong>
                  </p>
                  <p className="font-mono text-sm font-bold text-[#DC2626] tabular-nums">
                    B: {formatNullableInt(cmp.b.wrong)}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#E8E6E0] bg-white p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">Skipped</span>
                    <DeltaPill delta={cmp.deltas.unattempted} invert />
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                    A: <strong className="text-[#0F172A]">{formatNullableInt(cmp.a.unattempted)}</strong>
                  </p>
                  <p className="font-mono text-sm font-bold text-[#475569] tabular-nums">
                    B: {formatNullableInt(cmp.b.unattempted)}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#E8E6E0] bg-white p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">Avg / Q</span>
                    <DeltaPill delta={cmp.deltas.avgSecPerAttempted} suffix="s" invert />
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                    A: <strong className="text-[#0F172A]">{formatNullableDuration(cmp.a.avgSecPerAttempted)}</strong>
                  </p>
                  <p className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                    B: {formatNullableDuration(cmp.b.avgSecPerAttempted)}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#E8E6E0] bg-white p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">Neg. Leak</span>
                    <DeltaPill delta={cmp.deltas.negativeLeak} invert />
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                    A:{' '}
                    <strong className="text-[#0F172A]">
                      {cmp.a.negativeLeak === null
                        ? '—'
                        : cmp.a.negativeLeak > 0
                          ? `-${cmp.a.negativeLeak}`
                          : '0'}
                    </strong>
                  </p>
                  <p
                    className={`font-mono text-sm font-bold tabular-nums ${
                      cmp.b.negativeLeak === null
                        ? 'text-[#94A3B8]'
                        : cmp.b.negativeLeak > 0
                          ? 'text-[#DC2626]'
                          : 'text-[#059669]'
                    }`}
                  >
                    B:{' '}
                    {cmp.b.negativeLeak === null
                      ? '—'
                      : cmp.b.negativeLeak > 0
                        ? `-${cmp.b.negativeLeak}`
                        : '0'}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#E8E6E0] bg-white p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">Focus Exits</span>
                    <DeltaPill delta={cmp.deltas.focusExits} invert />
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[#64748B] tabular-nums">
                    A: <strong className="text-[#0F172A]">{formatNullableInt(cmp.a.focusExits)}</strong>
                  </p>
                  <p className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                    B: {formatNullableInt(cmp.b.focusExits)}
                  </p>
                </div>
              </div>

              {/* Subject-wise Comparison */}
              {cmp.subjects.length > 0 && (
                <div className="rounded-2xl border border-[#E8E6E0] bg-white p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#475569]">
                    Subject-wise Breakdown
                  </h3>
                  <div className="mt-3 w-full max-w-full overflow-x-auto -mx-1 px-1">
                    <table className="w-full min-w-[440px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E8E6E0] text-[11px] font-semibold text-[#64748B]">
                          <th className="py-2 pr-2">Subject</th>
                          <th className="px-2 py-2 text-right">A Score</th>
                          <th className="px-2 py-2 text-right">B Score</th>
                          <th className="px-2 py-2 text-right">Δ Score</th>
                          <th className="pl-2 py-2 text-right">Δ Acc</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F5F4F0] font-mono tabular-nums">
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

              {/* Chapter-wise Biggest Improvements & Recurring Weak Chapters */}
              {(cmp.improvedChapters.length > 0 || cmp.recurringWeakChapters.length > 0) && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {cmp.improvedChapters.length > 0 && (
                    <div className="rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5]/60 p-3.5">
                      <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#065F46]">
                        Biggest Chapter Gains
                      </h3>
                      <ul className="mt-2 space-y-2 text-xs">
                        {cmp.improvedChapters.map((ch) => (
                          <li
                            key={`${ch.subject}::${ch.chapter}`}
                            className="flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-[#0F172A]">{ch.chapter}</p>
                              <p className="font-mono text-[10px] text-[#047857]">
                                {ch.subject} · {ch.aAccuracy}% → {ch.bAccuracy}%
                              </p>
                            </div>
                            <DeltaPill delta={ch.accuracyDelta} suffix="%" />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {cmp.recurringWeakChapters.length > 0 && (
                    <div className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2]/60 p-3.5">
                      <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#991B1B]">
                        Recurring Weak Chapters
                      </h3>
                      <ul className="mt-2 space-y-2 text-xs">
                        {cmp.recurringWeakChapters.map((ch) => (
                          <li
                            key={`${ch.subject}::${ch.chapter}`}
                            className="flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-[#0F172A]">{ch.chapter}</p>
                              <p className="font-mono text-[10px] text-[#B91C1C]">
                                {ch.subject} · {ch.aAccuracy}% → {ch.bAccuracy}%
                              </p>
                            </div>
                            <span className="shrink-0 rounded-full bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-[#DC2626] tabular-nums">
                              {ch.bWrong}W
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Behavior Shifts (shown cleanly with — when Offline) */}
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-2xl border border-[#E8E6E0] bg-[#F5F4F0]/50 p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-[#475569]">R→W Switches</span>
                    <DeltaPill delta={cmp.deltas.rightToWrong} invert />
                  </div>
                  <p className="mt-1 font-mono text-xs text-[#64748B] tabular-nums">
                    A: {formatNullableInt(cmp.a.rightToWrong)} → B:{' '}
                    <strong className="text-[#0F172A]">
                      {formatNullableInt(cmp.b.rightToWrong)}
                    </strong>
                  </p>
                </div>
                <div className="rounded-2xl border border-[#E8E6E0] bg-[#F5F4F0]/50 p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-[#475569]">W→R Fixes</span>
                    <DeltaPill delta={cmp.deltas.wrongToRight} />
                  </div>
                  <p className="mt-1 font-mono text-xs text-[#64748B] tabular-nums">
                    A: {formatNullableInt(cmp.a.wrongToRight)} → B:{' '}
                    <strong className="text-[#0F172A]">
                      {formatNullableInt(cmp.b.wrongToRight)}
                    </strong>
                  </p>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[#E8E6E0] bg-white px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => {
              const prevA = baseId;
              setBaseId(targetId);
              setTargetId(prevA);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E8E6E0] bg-white px-3.5 py-2 text-xs font-semibold text-[#334155] hover:bg-[#F5F4F0]"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            Swap A/B
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl bg-[#4F46E5] px-5 py-2 text-xs font-semibold text-white hover:bg-[#4338CA]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
};
