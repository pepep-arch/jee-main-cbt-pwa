import React from 'react';
import { Star } from 'lucide-react';
import type { StarRating } from '../types/exam';

export const STAR_RATING_LABELS: Record<Exclude<StarRating, 0>, string> = {
  1: 'Low',
  2: 'Basic',
  3: 'Medium',
  4: 'High',
  5: 'Revise Regularly',
};

interface StarRatingPickerProps {
  value: StarRating;
  onChange: (next: StarRating) => void;
  size?: 'sm' | 'md';
  showLabel?: boolean;
  ariaLabel?: string;
  className?: string;
}

/**
 * Compact 1–5 star revision priority picker.
 * Tapping star N sets starRating = N; tapping the active star N again clears it to 0.
 */
export const StarRatingPicker: React.FC<StarRatingPickerProps> = ({
  value,
  onChange,
  size = 'sm',
  showLabel = true,
  ariaLabel = 'Revision priority rating',
  className = '',
}) => {
  const starSizeCls = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5 md:h-4 md:w-4';
  const btnSizeCls = size === 'md' ? 'h-8 w-8' : 'h-7 w-7 md:h-8 md:w-8';
  const label = value === 0 ? null : STAR_RATING_LABELS[value];

  return (
    <div
      className={`inline-flex items-center gap-1 rounded-xl border px-1.5 py-0.5 transition-colors ${
        value > 0
          ? 'border-amber-300 bg-amber-50/90 text-amber-900'
          : 'border-[#DCE5F2] bg-white text-[#64748B]'
      } ${className}`}
      role="group"
      aria-label={ariaLabel}
    >
      <div className="inline-flex items-center gap-0.5">
        {([1, 2, 3, 4, 5] as const).map((n) => {
          const filled = n <= value;
          const isCurrent = n === value;
          const hint = isCurrent
            ? `Clear ${n} star rating`
            : `Set ${n} star priority (${STAR_RATING_LABELS[n]})`;
          return (
            <button
              key={n}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange(isCurrent ? 0 : n);
              }}
              aria-label={hint}
              aria-pressed={isCurrent}
              title={hint}
              className={`inline-flex ${btnSizeCls} items-center justify-center rounded-lg transition-transform hover:scale-110 focus:outline-none focus:ring-2 focus:ring-amber-400/50`}
            >
              <Star
                className={`${starSizeCls} transition-colors ${
                  filled
                    ? 'fill-amber-400 text-amber-500'
                    : 'text-slate-300 hover:text-amber-400'
                }`}
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>
      {showLabel && label && (
        <span
          className={`pr-1 text-[10px] font-bold whitespace-nowrap ${
            value >= 4 ? 'text-amber-800' : 'text-amber-700/85'
          }`}
        >
          {value}★ {label}
        </span>
      )}
    </div>
  );
};
