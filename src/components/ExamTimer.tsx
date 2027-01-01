import React, { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import {
  computeRemainingSeconds,
  formatCountdown,
} from '../utils/scoring';

interface ExamTimerProps {
  startedAt: number;
  durationSeconds: number;
  untimed?: boolean;
  paused?: boolean;
  pausedAt?: number | null;
  totalPausedMs?: number;
  onExpire: () => void;
}

/**
 * Isolated memoized timer badge that updates once per second from wall-clock time
 * without causing the parent ExamInterface tree to re-render on every tick.
 * Supports both countdown mode and pausable count-up untimed stopwatch mode.
 */
export const ExamTimer: React.FC<ExamTimerProps> = React.memo(
  ({
    startedAt,
    durationSeconds,
    untimed = false,
    paused = false,
    pausedAt = null,
    totalPausedMs = 0,
    onExpire,
  }) => {
    const isUntimed = untimed || durationSeconds <= 0;
    const computeUntimedElapsed = (nowMs: number) => {
      const effectiveNow = paused && pausedAt ? pausedAt : nowMs;
      return Math.max(0, Math.floor((effectiveNow - startedAt - totalPausedMs) / 1000));
    };

    const computeTimedRemaining = (nowMs: number) => {
      const effectiveNow = paused && pausedAt ? pausedAt : nowMs;
      return computeRemainingSeconds(startedAt, durationSeconds, effectiveNow, totalPausedMs, paused ? pausedAt : null);
    };

    const [displaySeconds, setDisplaySeconds] = useState<number>(() =>
      isUntimed
        ? computeUntimedElapsed(Date.now())
        : computeTimedRemaining(Date.now())
    );
    const expiredRef = useRef(false);
    const onExpireRef = useRef(onExpire);
    onExpireRef.current = onExpire;

    useEffect(() => {
      expiredRef.current = false;

      const sync = () => {
        if (isUntimed) {
          const effectiveNow = paused && pausedAt ? pausedAt : Date.now();
          const elapsed = Math.max(0, Math.floor((effectiveNow - startedAt - totalPausedMs) / 1000));
          setDisplaySeconds((prev) => (prev === elapsed ? prev : elapsed));
          return;
        }
        const effectiveNow = paused && pausedAt ? pausedAt : Date.now();
        const next = computeRemainingSeconds(startedAt, durationSeconds, effectiveNow, totalPausedMs, paused ? pausedAt : null);
        setDisplaySeconds((prev) => (prev === next ? prev : next));
        if (!paused && next <= 0 && !expiredRef.current) {
          expiredRef.current = true;
          onExpireRef.current();
        }
      };

      sync();
      if (paused) {
        return;
      }
      const interval = window.setInterval(sync, 1000);
      const handleVisibilityOrFocus = () => sync();

      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
      window.addEventListener('focus', handleVisibilityOrFocus);

      return () => {
        window.clearInterval(interval);
        document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
        window.removeEventListener('focus', handleVisibilityOrFocus);
      };
    }, [durationSeconds, isUntimed, paused, pausedAt, startedAt, totalPausedMs]);

    const isLowTime = !isUntimed && displaySeconds <= 600;

    return (
      <div
        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-mono text-[13px] font-bold tabular-nums sm:gap-1.5 sm:px-2.5 sm:text-sm xl:py-1.5 ${
          paused
            ? 'bg-amber-400/90 text-slate-950'
            : isLowTime
              ? 'bg-[#DC2626] text-white'
              : 'bg-white/15 text-white'
        }`}
        aria-label={
          isUntimed
            ? paused
              ? `Paused at ${formatCountdown(displaySeconds)}`
              : `Elapsed time ${formatCountdown(displaySeconds)}`
            : `Time remaining ${formatCountdown(displaySeconds)}`
        }
      >
        <Clock className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
        {isUntimed && (
          <span
            className={`hidden text-[11px] font-sans font-semibold uppercase tracking-wide lg:inline ${
              paused ? 'text-slate-900' : 'text-blue-100'
            }`}
          >
            {paused ? 'Paused' : 'Untimed'}
          </span>
        )}
        <span>{formatCountdown(displaySeconds)}</span>
      </div>
    );
  }
);

ExamTimer.displayName = 'ExamTimer';
