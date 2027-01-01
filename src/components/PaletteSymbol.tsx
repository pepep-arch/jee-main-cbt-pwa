import React from 'react';
import type { PaletteStatus } from '../types/exam';

interface PaletteSymbolProps {
  status: PaletteStatus;
  label: string | number;
  isCurrent?: boolean;
  size?: 'sm' | 'md';
  onClick?: () => void;
  selectIndex?: number;
  onSelectIndex?: (index: number) => void;
  ariaLabel?: string;
}

export const PaletteSymbol: React.FC<PaletteSymbolProps> = React.memo(({
  status,
  label,
  isCurrent = false,
  size = 'md',
  onClick,
  selectIndex,
  onSelectIndex,
  ariaLabel,
}) => {
  const dimensions = size === 'sm' ? 'h-8 w-8 text-xs' : 'h-10 w-10 text-sm';

  let styleClasses = '';
  let shapeClasses = 'rounded-md';

  switch (status) {
    case 'not_visited':
      styleClasses = 'bg-slate-100 text-slate-700 border border-slate-300';
      shapeClasses = 'rounded-md';
      break;
    case 'not_answered':
      styleClasses = 'bg-[#DC2626] text-white border border-[#B91C1C]';
      shapeClasses = 'rounded-t-md rounded-b-xl';
      break;
    case 'answered':
      styleClasses = 'bg-[#16A34A] text-white border border-[#15803D]';
      shapeClasses = 'rounded-t-xl rounded-b-md';
      break;
    case 'marked_for_review':
      styleClasses = 'bg-[#7C3AED] text-white border border-[#6D28D9]';
      shapeClasses = 'rounded-full';
      break;
    case 'answered_and_marked':
      styleClasses = 'bg-[#7C3AED] text-white border border-[#6D28D9]';
      shapeClasses = 'rounded-full';
      break;
  }

  const ringClass = isCurrent ? 'ring-2 ring-offset-2 ring-[#1E3A8A]' : '';
  const baseClass = `relative inline-flex items-center justify-center font-mono font-semibold tabular-nums select-none transition-transform duration-150 ${dimensions} ${styleClasses} ${shapeClasses} ${ringClass}`;

  const dot =
    status === 'answered_and_marked' ? (
      <span
        aria-hidden="true"
        className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-[#16A34A] border-2 border-white flex items-center justify-center"
      />
    ) : null;

  const isInteractive = Boolean(onClick || (onSelectIndex && selectIndex !== undefined));
  if (isInteractive) {
    const handlePress = () => {
      if (onSelectIndex && selectIndex !== undefined) {
        onSelectIndex(selectIndex);
      } else {
        onClick?.();
      }
    };
    return (
      <button
        type="button"
        onClick={handlePress}
        aria-label={ariaLabel || `Question ${label}`}
        aria-current={isCurrent ? 'step' : undefined}
        className={`${baseClass} cursor-pointer hover:brightness-95 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] focus-visible:ring-offset-1`}
      >
        <span>{label}</span>
        {dot}
      </button>
    );
  }

  return (
    <span className={baseClass} aria-hidden="true">
      <span>{label}</span>
      {dot}
    </span>
  );
});

export type SolutionPaletteStatus =
  | 'correct'
  | 'wrong'
  | 'partial'
  | 'unattempted'
  | 'marked_correct'
  | 'marked_wrong'
  | 'marked_partial'
  | 'marked_unattempted';

export interface SolutionPaletteSymbolProps {
  status: SolutionPaletteStatus;
  label: string | number;
  isCurrent?: boolean;
  size?: 'sm' | 'tablet' | 'md';
  dimmed?: boolean;
  onClick?: () => void;
  selectIndex?: number;
  onSelectIndex?: (index: number) => void;
  ariaLabel?: string;
}

export const SolutionPaletteSymbol: React.FC<SolutionPaletteSymbolProps> = React.memo(({
  status,
  label,
  isCurrent = false,
  size = 'tablet',
  dimmed = false,
  onClick,
  selectIndex,
  onSelectIndex,
  ariaLabel,
}) => {
  const dimensions =
    size === 'sm'
      ? 'h-8 w-8 text-xs'
      : size === 'tablet'
        ? 'h-9 w-9 text-xs'
        : 'h-10 w-10 text-sm';

  let styleClasses = '';
  let hasMarkedDot = false;

  switch (status) {
    case 'correct':
      styleClasses = 'bg-[#16A34A] text-white border border-[#15803D]';
      break;
    case 'wrong':
      styleClasses = 'bg-[#DC2626] text-white border border-[#B91C1C]';
      break;
    case 'partial':
      styleClasses = 'bg-[#D97706] text-white border border-[#B45309]';
      break;
    case 'unattempted':
      styleClasses = 'bg-[#F1F5F9] text-[#475569] border border-[#CBD5E1]';
      break;
    case 'marked_correct':
      styleClasses = 'bg-[#16A34A] text-white border border-[#15803D]';
      hasMarkedDot = true;
      break;
    case 'marked_wrong':
      styleClasses = 'bg-[#DC2626] text-white border border-[#B91C1C]';
      hasMarkedDot = true;
      break;
    case 'marked_partial':
      styleClasses = 'bg-[#D97706] text-white border border-[#B45309]';
      hasMarkedDot = true;
      break;
    case 'marked_unattempted':
      styleClasses = 'bg-[#7C3AED] text-white border border-[#6D28D9]';
      break;
  }

  const ringClass = isCurrent ? 'ring-2 ring-offset-2 ring-[#4F46E5]' : '';
  const dimClass = dimmed ? 'opacity-30' : '';
  const baseClass = `relative inline-flex items-center justify-center rounded-md font-mono font-semibold tabular-nums select-none transition-all duration-150 ${dimensions} ${styleClasses} ${ringClass} ${dimClass}`;

  const markedDot = hasMarkedDot ? (
    <span
      aria-hidden="true"
      className="absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full bg-[#7C3AED] border-2 border-white"
    />
  ) : null;

  const isInteractive = Boolean(onClick || (onSelectIndex && selectIndex !== undefined));
  if (isInteractive) {
    const handlePress = () => {
      if (onSelectIndex && selectIndex !== undefined) {
        onSelectIndex(selectIndex);
      } else {
        onClick?.();
      }
    };
    return (
      <button
        type="button"
        onClick={handlePress}
        aria-label={ariaLabel || `Question ${label}`}
        aria-current={isCurrent ? 'step' : undefined}
        className={`${baseClass} cursor-pointer hover:brightness-95 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-1`}
      >
        <span>{label}</span>
        {markedDot}
      </button>
    );
  }

  return (
    <span className={baseClass} aria-hidden="true">
      <span>{label}</span>
      {markedDot}
    </span>
  );
});

SolutionPaletteSymbol.displayName = 'SolutionPaletteSymbol';

