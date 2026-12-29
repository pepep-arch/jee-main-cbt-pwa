import React from 'react';
import { Folder } from 'lucide-react';
import { useLongPress } from '../hooks/useLongPress';

interface FolderIconButtonProps {
  folderCount: number;
  onClick: () => void;
  ariaLabel: string;
  className?: string;
}

export const FolderIconButton: React.FC<FolderIconButtonProps> = ({
  folderCount,
  onClick,
  ariaLabel,
  className = '',
}) => (
  <button
    type="button"
    data-no-longpress="true"
    onClick={(e) => {
      e.stopPropagation();
      onClick();
    }}
    title={folderCount > 0 ? `Saved in ${folderCount} folder${folderCount === 1 ? '' : 's'}` : 'Add to folder'}
    aria-label={ariaLabel}
    className={`relative inline-flex h-8 w-8 md:h-9 md:w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
      folderCount > 0
        ? 'border-[#C7D2FE] bg-[#EEF2FF] text-[#4F46E5] hover:bg-[#E0E7FF]'
        : 'border-[#E8E6E0] bg-white text-[#6B7280] hover:border-[#C7D2FE] hover:bg-[#EEF2FF]/60 hover:text-[#4F46E5]'
    } ${className}`}
  >
    <Folder className="h-3.5 w-3.5" aria-hidden="true" />
    {folderCount > 0 && (
      <span className="absolute -right-1.5 -top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#4F46E5] px-1 font-mono text-[9px] font-bold leading-none text-white tabular-nums">
        {folderCount}
      </span>
    )}
  </button>
);

interface LongPressQuestionCardProps {
  onLongPress?: () => void;
  active?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const LongPressQuestionCard: React.FC<LongPressQuestionCardProps> = ({
  onLongPress,
  active = false,
  className = '',
  children,
}) => {
  const longPressHandlers = useLongPress({
    disabled: !onLongPress,
    onLongPress: () => onLongPress?.(),
  });

  return (
    <article
      {...longPressHandlers}
      className={`${className} ${
        active
          ? 'ring-2 ring-[#4F46E5] border-[#4F46E5] bg-[#EEF2FF]/20 transition-shadow'
          : ''
      }`}
    >
      {children}
    </article>
  );
};
