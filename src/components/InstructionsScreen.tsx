import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { TestPaper } from '../types/exam';
import {
  verifyActiveInternetConnectivity,
  verifyDeviceCompletelyOffline,
} from '../hooks/usePWA';
import { PaletteSymbol } from './PaletteSymbol';

interface InstructionsScreenProps {
  paper: TestPaper;
  onCancel: () => void;
  onStartExam: (strictMode: boolean) => void;
}

export const InstructionsScreen: React.FC<InstructionsScreenProps> = ({
  paper,
  onCancel,
  onStartExam,
}) => {
  const [strictChoice, setStrictChoice] = useState<'yes' | 'no' | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [connectivityStatus, setConnectivityStatus] = useState<
    'idle' | 'checking' | 'online' | 'offline'
  >('idle');
  const [starting, setStarting] = useState(false);

  const checkOfflineStatus = async () => {
    setConnectivityStatus('checking');
    const navigatorOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const isOnlineNow = await verifyActiveInternetConnectivity(3500);
    const completelyOffline = navigatorOffline && !isOnlineNow;
    setConnectivityStatus(completelyOffline ? 'offline' : 'online');
    return completelyOffline;
  };

  useEffect(() => {
    if (strictChoice === 'yes') {
      void checkOfflineStatus();
    } else {
      setConnectivityStatus('idle');
    }
  }, [strictChoice]);

  // Auto-recheck offline status on browser online/offline events while on Instructions screen
  useEffect(() => {
    if (strictChoice !== 'yes') return;
    const handleOffline = () => void checkOfflineStatus();
    const handleOnline = () => void checkOfflineStatus();
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [strictChoice]);

  const handleStartClick = async () => {
    if (!agreed || !strictChoice) return;

    if (strictChoice === 'yes') {
      setStarting(true);
      const isCompletelyOffline = await verifyDeviceCompletelyOffline(2500);
      setConnectivityStatus(isCompletelyOffline ? 'offline' : 'online');
      setStarting(false);
      if (!isCompletelyOffline) {
        return;
      }
      onStartExam(true);
    } else {
      onStartExam(false);
    }
  };

  const canStart =
    agreed &&
    strictChoice !== null &&
    !starting &&
    (strictChoice === 'no' || connectivityStatus === 'offline');

  return (
    <div className="min-h-screen bg-[#F4F6F8] pb-12">
      {/* Top Institutional Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-[#1E3A8A] text-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/assets/aistudio/1796991996817_b594f91a.png"
              alt="JEE Main CBT logo"
              className="h-8 w-8 rounded-lg object-cover shrink-0 ring-1 ring-white/20"
            />
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold sm:text-lg">
                General Instructions — NTA JEE Main Paper 1 (CBT)
              </h1>
              <p className="truncate text-xs text-blue-100">{paper.title}</p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold tabular-nums text-blue-100 whitespace-nowrap shrink-0">
            {paper.durationMinutes} min · {paper.totalMarks} marks
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 pt-6 sm:px-6">
        {/* 1. Paper Structure & Marking Scheme Table */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <h2 className="text-base font-bold text-slate-900">
            1. Paper Structure &amp; Marking Scheme
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            The examination consists of <strong>{paper.questions.length} compulsory questions</strong>{' '}
            across Physics, Chemistry, and Mathematics for a total duration of{' '}
            <strong className="font-mono">{paper.durationMinutes} minutes</strong>. The test
            auto-submits immediately when the countdown reaches <span className="font-mono">00:00:00</span>.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[11px] sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 sm:text-xs">
                  <th className="px-1 py-2 sm:px-3.5 sm:py-2.5">Subject</th>
                  <th className="px-1 py-2 sm:px-3.5 sm:py-2.5">
                    Sec A<span className="block font-normal text-[10px] text-slate-500 sm:inline sm:ml-1 sm:font-semibold sm:text-xs sm:text-slate-700">(MCQ)</span>
                  </th>
                  <th className="px-1 py-2 sm:px-3.5 sm:py-2.5">
                    Sec B<span className="block font-normal text-[10px] text-slate-500 sm:inline sm:ml-1 sm:font-semibold sm:text-xs sm:text-slate-700">(Num.)</span>
                  </th>
                  <th className="px-1 py-2 sm:px-3.5 sm:py-2.5">Marking</th>
                  <th className="px-1 py-2 text-right sm:px-3.5 sm:py-2.5">Marks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-800">
                {(['Physics', 'Chemistry', 'Mathematics'] as const).map((subj) => {
                  const secA = paper.questions.filter(
                    (q) => q.subject === subj && q.section === 'A'
                  ).length;
                  const secB = paper.questions.filter(
                    (q) => q.subject === subj && q.section === 'B'
                  ).length;
                  const max =
                    secA * paper.markingScheme.mcq.correct +
                    secB * paper.markingScheme.numerical.correct;
                  return (
                    <tr key={subj}>
                      <td className="px-1 py-2 font-semibold sm:px-3.5 sm:py-2.5">{subj}</td>
                      <td className="px-1 py-2 font-mono tabular-nums sm:px-3.5 sm:py-2.5">
                        {secA} Qs{' '}
                        <span className="block font-sans text-[9.5px] leading-tight text-slate-500 sm:inline sm:text-xs">
                          (Compulsory)
                        </span>
                      </td>
                      <td className="px-1 py-2 font-mono tabular-nums sm:px-3.5 sm:py-2.5">
                        {secB} Qs{' '}
                        <span className="block font-sans text-[9.5px] leading-tight text-slate-500 sm:inline sm:text-xs">
                          (Compulsory)
                        </span>
                      </td>
                      <td className="px-1 py-2 font-mono whitespace-nowrap tabular-nums sm:px-3.5 sm:py-2.5">
                        +{paper.markingScheme.mcq.correct}/{paper.markingScheme.mcq.wrong}
                      </td>
                      <td className="px-1 py-2 text-right font-mono font-semibold tabular-nums sm:px-3.5 sm:py-2.5">
                        {max}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-slate-50 font-bold text-slate-900">
                  <td className="px-1 py-2 sm:px-3.5 sm:py-2.5">Total</td>
                  <td className="px-1 py-2 font-mono tabular-nums sm:px-3.5 sm:py-2.5">
                    {paper.mcqCount} MCQs
                  </td>
                  <td className="px-1 py-2 font-mono tabular-nums sm:px-3.5 sm:py-2.5">
                    {paper.numericalCount} Num.
                  </td>
                  <td className="px-1 py-2 font-mono tabular-nums sm:px-3.5 sm:py-2.5">
                    <span className="whitespace-nowrap sm:hidden">
                      +{paper.markingScheme.mcq.correct}/{paper.markingScheme.mcq.wrong}/0
                    </span>
                    <span className="hidden sm:inline">
                      +{paper.markingScheme.mcq.correct} Correct · {paper.markingScheme.mcq.wrong} Wrong · 0 Unattempted
                    </span>
                  </td>
                  <td className="px-1 py-2 text-right font-mono tabular-nums sm:px-3.5 sm:py-2.5">
                    {paper.totalMarks}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 2. Question Palette Symbols Legend */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <h2 className="text-base font-bold text-slate-900">
            2. Question Palette Symbols
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            The Question Palette displayed on the right side (or via the Palette drawer on mobile) shows the status of each question using official NTA indicators:
          </p>

          <ul className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <li className="flex items-center gap-3.5 text-sm text-slate-700">
              <PaletteSymbol status="not_visited" label="1" size="sm" />
              <span>You have <strong>not visited</strong> the question yet.</span>
            </li>
            <li className="flex items-center gap-3.5 text-sm text-slate-700">
              <PaletteSymbol status="not_answered" label="2" size="sm" />
              <span>You have <strong>not answered</strong> the question.</span>
            </li>
            <li className="flex items-center gap-3.5 text-sm text-slate-700">
              <PaletteSymbol status="answered" label="3" size="sm" />
              <span>You have <strong>answered</strong> the question.</span>
            </li>
            <li className="flex items-center gap-3.5 text-sm text-slate-700">
              <PaletteSymbol status="marked_for_review" label="4" size="sm" />
              <span>You have <strong>not answered</strong> the question, but have <strong>marked it for review</strong>.</span>
            </li>
            <li className="flex items-center gap-3.5 text-sm text-slate-700 sm:col-span-2">
              <PaletteSymbol status="answered_and_marked" label="5" size="sm" />
              <span>
                You have <strong>answered and marked for review</strong> — this{' '}
                <strong className="text-[#16A34A]">will be considered for evaluation</strong> per NTA rules.
              </span>
            </li>
          </ul>
        </section>

        {/* 3. Mandatory Strict Mode Prompt */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#1E3A8A]" />
            <h2 className="text-base font-bold text-slate-900">
              3. Do you want to attempt this test in Strict Mode?
            </h2>
          </div>
          <p className="mt-1.5 text-sm text-slate-600">
            Select an exam integrity mode before proceeding. Both modes save your answers and telemetry continuously to IndexedDB.
          </p>

          <div
            className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"
            role="radiogroup"
            aria-label="Strict Mode selection"
          >
            <button
              type="button"
              role="radio"
              aria-checked={strictChoice === 'yes'}
              onClick={() => setStrictChoice('yes')}
              className={`flex flex-col rounded-xl border p-4 text-left transition-colors ${
                strictChoice === 'yes'
                  ? 'border-[#1E3A8A] bg-blue-50/70 ring-1 ring-[#1E3A8A]'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <span className="text-sm font-bold text-slate-900">Yes (Strict Mode)</span>
              <span className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Requires device to be <strong>completely offline</strong> (Wi-Fi &amp; mobile data off / Airplane Mode). Restoring internet mid-exam or leaving the app for more than{' '}
                <strong className="text-[#DC2626]">30 consecutive seconds</strong> automatically submits and terminates the exam.
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={strictChoice === 'no'}
              onClick={() => setStrictChoice('no')}
              className={`flex flex-col rounded-xl border p-4 text-left transition-colors ${
                strictChoice === 'no'
                  ? 'border-[#1E3A8A] bg-blue-50/70 ring-1 ring-[#1E3A8A]'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <span className="text-sm font-bold text-slate-900">No (Standard Mode)</span>
              <span className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Works <strong>100% offline or online</strong>. Focus exits (timestamps and durations) are still logged in your post-exam telemetry without auto-terminating the test.
              </span>
            </button>
          </div>

          {/* Offline-Only Entry Gate Status for Strict Mode */}
          {strictChoice === 'yes' && (
            <div className="mt-4">
              {connectivityStatus === 'checking' && (
                <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs font-medium text-blue-900">
                  <Loader2 className="h-4 w-4 animate-spin text-[#1E3A8A]" />
                  Checking that device is completely offline for Strict Mode entry...
                </div>
              )}

              {connectivityStatus === 'offline' && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
                  <span className="inline-flex items-center gap-2">
                    <WifiOff className="h-4 w-4 text-[#16A34A]" />
                    Device is completely offline. Strict Mode unlocked.
                  </span>
                  <CheckCircle2 className="h-4 w-4 text-[#16A34A] shrink-0" />
                </div>
              )}

              {connectivityStatus === 'online' && (
                <div
                  role="alert"
                  className="flex flex-col justify-between gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-2.5">
                    <Wifi className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                    <div>
                      <p className="font-bold text-[#DC2626]">
                        Internet connection detected. Turn off Wi-Fi and mobile data (or enable Airplane Mode) to start Strict Mode.
                      </p>
                      <p className="mt-0.5 text-red-800">
                        Strict Mode runs strictly offline to prevent external lookups. Switch to Standard Mode if you want to stay online.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void checkOfflineStatus()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Re-check Offline Status
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 4. Declaration & Launch Controls */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
            />
            <span className="text-sm leading-relaxed text-slate-700">
              I have read and understood the instructions, marking scheme (+4 / -1), NTA question palette rules, and selected exam integrity mode. I am ready to begin the examination.
            </span>
          </label>

          {!strictChoice && (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-amber-700">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              Please choose Yes (Strict Mode) or No (Standard Mode) above before starting.
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canStart}
              onClick={handleStartClick}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1E3A8A] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#172D6E] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {starting && <Loader2 className="h-4 w-4 animate-spin" />}
              Start Examination
            </button>
          </div>
        </section>
      </main>
    </div>
  );
};
