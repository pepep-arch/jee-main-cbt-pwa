import React from 'react';

interface JeeLogoMarkProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Dark navy rounded-square JEE brand icon (#0F1E3D) with white bold text and emerald underline bar.
 */
export const JeeLogoMark: React.FC<JeeLogoMarkProps> = ({ size = 'sm', className = '' }) => {
  const dims =
    size === 'lg'
      ? 'h-24 w-24 rounded-[26px] shadow-[0_16px_38px_-10px_rgba(15,30,61,0.45)]'
      : size === 'md'
        ? 'h-12 w-12 rounded-2xl shadow-[0_8px_20px_-6px_rgba(15,30,61,0.35)]'
        : 'h-9 w-9 rounded-xl shadow-xs';
  const textCls =
    size === 'lg' ? 'text-[30px] tracking-tight' : size === 'md' ? 'text-[16px]' : 'text-[12px]';
  const barCls =
    size === 'lg'
      ? 'h-[5px] w-12 mt-1 rounded-full'
      : size === 'md'
        ? 'h-[3px] w-6 mt-0.5 rounded-full'
        : 'h-[2.5px] w-5 mt-[1.5px] rounded-full';

  return (
    <div
      className={`inline-flex shrink-0 flex-col items-center justify-center bg-[#0F1E3D] select-none ${dims} ${className}`}
      aria-hidden="true"
    >
      <span className={`font-display font-bold leading-none text-white ${textCls}`}>JEE</span>
      <span className={`bg-[#10B981] ${barCls}`} />
    </div>
  );
};

/**
 * Subtle flowing translucent pastel blue SVG wave curves behind cards on #F4F7FC background.
 */
export const WaveBackdrop: React.FC = () => (
  <div
    className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#F4F7FC]"
    aria-hidden="true"
  >
    <svg
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMid slice"
      className="wave-backdrop-svg h-full w-full transition-opacity dark:opacity-[0.06]"
      fill="none"
    >
      <defs>
        <linearGradient id="jeeWaveTop" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#DCEAFF" stopOpacity="0.85" />
          <stop offset="55%" stopColor="#E9F2FF" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#F4F7FC" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="jeeWaveBot" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#D7E6FF" stopOpacity="0.65" />
          <stop offset="60%" stopColor="#EAF2FF" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#F4F7FC" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d="M-80 180C180 60 440 270 760 150C1040 45 1260 -20 1520 80V-40H-80V180Z"
        fill="url(#jeeWaveTop)"
      />
      <path
        d="M-120 70C140 210 420 20 690 120C990 230 1220 90 1560 190"
        stroke="#C7DCFF"
        strokeOpacity="0.55"
        strokeWidth="2.5"
      />
      <path
        d="M-80 720C220 610 470 840 780 740C1090 640 1270 790 1520 670V940H-80V720Z"
        fill="url(#jeeWaveBot)"
      />
      <circle cx="1280" cy="140" r="240" fill="#DDEBFF" fillOpacity="0.38" />
      <circle cx="140" cy="760" r="220" fill="#E0EEFF" fillOpacity="0.4" />
    </svg>
  </div>
);
