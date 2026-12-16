import React, { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import {
  computeElapsedSeconds,
  computeRemainingSeconds,
  formatCountdown,
} from '../utils/scoring';

interface ExamTimerProps {
  startedAt: number;
  durationSeconds: number;
  untimed?: boolean;
  onExpire: () => void;
}

/**
 * Isolated memoized timer badge that updates once per second from wall-clock time
 * without causing the parent ExamInterface tree to re-render on every tick.
 * Supports both countdown mode and count-up untimed stopwatch mode.
 */
export const ExamTimer: React.FC<ExamTimerProps> = React.memo(
  ({ startedAt, durationSeconds, untimed = false, onExpire }) => {
    const isUntimed = untimed || durationSeconds <= 0;
    const [displaySeconds, setDisplaySeconds] = useState<number>(() =>
      isUntimed
        ? computeElapsedSeconds(startedAt)
        : computeRemainingSeconds(startedAt, durationSeconds)
    );
    const expiredRef = useRef(false);
    const onExpireRef = useRef(onExpire);
    onExpireRef.current = onExpire;

    useEffect(() => {
      expiredRef.current = false;

      const sync = () => {
        if (isUntimed) {
          const elapsed = computeElapsedSeconds(startedAt, Date.now());
          setDisplaySeconds((prev) => (prev === elapsed ? prev : elapsed));
          return;
        }
        const next = computeRemainingSeconds(startedAt, durationSeconds, Date.now());
        setDisplaySeconds((prev) => (prev === next ? prev : next));
        if (next <= 0 && !expiredRef.current) {
          expiredRef.current = true;
          onExpireRef.current();
        }
      };

      sync();
      const interval = window.setInterval(sync, 1000);
      const handleVisibilityOrFocus = () => sync();

      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
      window.addEventListener('focus', handleVisibilityOrFocus);

      return () => {
        window.clearInterval(interval);
        document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
        window.removeEventListener('focus', handleVisibilityOrFocus);
      };
    }, [durationSeconds, isUntimed, startedAt]);

    const isLowTime = !isUntimed && displaySeconds <= 600;

    return (
      <div
        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-sm font-bold tabular-nums sm:text-base ${
          isLowTime ? 'bg-[#DC2626] text-white' : 'bg-white/15 text-white'
        }`}
        aria-label={
          isUntimed
            ? `Elapsed time ${formatCountdown(displaySeconds)}`
            : `Time remaining ${formatCountdown(displaySeconds)}`
        }
      >
        <Clock className="h-4 w-4 shrink-0" />
        {isUntimed && (
          <span className="hidden text-[11px] font-sans font-semibold uppercase tracking-wide text-blue-100 sm:inline">
            Untimed
          </span>
        )}
        <span>{formatCountdown(displaySeconds)}</span>
      </div>
    );
  }
);

ExamTimer.displayName = 'ExamTimer';
