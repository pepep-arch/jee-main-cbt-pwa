import React from 'react';
import { Delete } from 'lucide-react';

interface NumericKeypadProps {
  value: string;
  onChange: (next: string) => void;
}

export function sanitizeNumericInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Preserve valid (or partially typed) scientific notation from calculator inserts (e.g. "1e-13", "1.5e+15")
  const sciMatch = trimmed.match(/^([+-]?)(\d*(?:\.\d*)?)[eE]([+-]?\d{0,3})/);
  if (sciMatch && (sciMatch[2].replace('.', '').length > 0)) {
    const sign = sciMatch[1] === '-' ? '-' : '';
    const mantissa = sciMatch[2];
    const exponent = sciMatch[3];
    return `${sign}${mantissa}e${exponent}`.slice(0, 20);
  }

  // Standard decimal: allow optional leading minus, digits, and at most one decimal point
  let cleaned = trimmed.replace(/[^0-9.-]/g, '');
  const isNegative = cleaned.startsWith('-');
  cleaned = cleaned.replace(/-/g, '');
  const parts = cleaned.split('.');
  if (parts.length > 2) {
    cleaned = `${parts[0]}.${parts.slice(1).join('')}`;
  }
  const result = (isNegative ? '-' : '') + cleaned;
  return result.slice(0, 16);
}

export const NumericKeypad: React.FC<NumericKeypadProps> = ({ value, onChange }) => {
  const appendChar = (char: string) => {
    if (char === '-') {
      if (value.startsWith('-')) {
        onChange(value.slice(1));
      } else if (value.length < 14) {
        onChange(`-${value}`);
      }
      return;
    }
    if (char === '.') {
      if (value.includes('.') || /[eE]/.test(value) || value.length >= 14) return;
      onChange(value === '' || value === '-' ? (value.length <= 12 ? `${value}0.` : value) : `${value}.`);
      return;
    }
    if (value.length >= 14) return;
    onChange(`${value}${char}`);
  };

  const handleBackspace = () => {
    onChange(value.slice(0, -1));
  };

  const handleClear = () => {
    onChange('');
  };

  const keys = [
    ['7', '8', '9'],
    ['4', '5', '6'],
    ['1', '2', '3'],
    ['-', '0', '.'],
  ];

  return (
    <div className="mt-3.5 w-full max-w-xs space-y-2.5 sm:max-w-md sm:space-y-3">
      <div>
        <label
          htmlFor="numerical-answer-input"
          className="block text-xs font-semibold text-slate-600"
        >
          Numerical Value Answer
        </label>
        <input
          id="numerical-answer-input"
          type="text"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(sanitizeNumericInput(e.target.value))}
          placeholder="Enter numerical value"
          className="mt-1.5 w-full rounded-lg border-2 border-slate-300 bg-white px-3.5 py-2.5 font-mono text-base font-semibold text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none sm:px-4 sm:text-lg"
        />
      </div>

      {/* Official NTA Virtual Numeric Keypad */}
      <div
        className="rounded-xl border border-slate-200 bg-slate-100/90 p-2.5 sm:p-3"
        role="group"
        aria-label="NTA Virtual Numeric Keypad"
      >
        <div className="mb-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleBackspace}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 active:scale-[0.98] sm:h-10"
          >
            <Delete className="h-4 w-4" />
            Backspace
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex h-11 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-[#DC2626] shadow-2xs transition-colors hover:bg-red-50 active:scale-[0.98] sm:h-10"
          >
            Clear
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {keys.flat().map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => appendChar(key)}
              aria-label={key === '-' ? 'Negative sign' : key === '.' ? 'Decimal point' : `Digit ${key}`}
              className="flex h-12 items-center justify-center rounded-lg border border-slate-300 bg-white font-mono text-base font-bold text-slate-900 shadow-2xs transition-colors hover:bg-blue-50 hover:border-blue-300 active:scale-[0.97] sm:h-10 sm:text-[15px]"
            >
              {key}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
