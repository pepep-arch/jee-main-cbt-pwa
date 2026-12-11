import React, { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { computeRemainingSeconds, formatCountdown } from '../utils/scoring';

interface ExamTimerProps {
  startedAt: number;
  durationSeconds: number;
  onExpire: () => void;
}

/**
 * Isolated memoized countdown badge that updates once per second from wall-clock time
 * without causing the parent ExamInterface tree to re-render on every tick.
 */
export const ExamTimer: React.FC<ExamTimerProps> = React.memo(
  ({ startedAt, durationSeconds, onExpire }) => {
    const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
      computeRemainingSeconds(startedAt, durationSeconds)
    );
    const expiredRef = useRef(false);
    const onExpireRef = useRef(onExpire);
    onExpireRef.current = onExpire;

    useEffect(() => {
      expiredRef.current = false;

      const sync = () => {
        const next = computeRemainingSeconds(startedAt, durationSeconds, Date.now());
        setRemainingSeconds((prev) => (prev === next ? prev : next));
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
    }, [startedAt, durationSeconds]);

    const isLowTime = remainingSeconds <= 600;

    return (
      <div
        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-sm font-bold tabular-nums sm:text-base ${
          isLowTime ? 'bg-[#DC2626] text-white' : 'bg-white/15 text-white'
        }`}
        aria-label={`Time remaining ${formatCountdown(remainingSeconds)}`}
      >
        <Clock className="h-4 w-4 shrink-0" />
        <span>{formatCountdown(remainingSeconds)}</span>
      </div>
    );
  }
);

ExamTimer.displayName = 'ExamTimer';
