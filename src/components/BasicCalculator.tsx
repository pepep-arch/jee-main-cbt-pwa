import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Delete,
  GripHorizontal,
  Minimize2,
  Maximize2,
  X,
} from 'lucide-react';
import {
  type CalcOperator,
  type CalculatorState,
  applyCalculatorOperator,
  applyCalculatorPercent,
  backspaceCalculator,
  clearCalculator,
  createInitialCalculatorState,
  evaluateCalculatorEquals,
  formatCalculatorInsertValue,
  inputCalculatorDecimal,
  inputCalculatorDigit,
  isValidNumericInsertValue,
  toggleCalculatorSign,
} from '../utils/calculatorEngine';

interface BasicCalculatorProps {
  isOpen: boolean;
  minimized: boolean;
  canInsertNumerical: boolean;
  onMinimizeToggle: () => void;
  onClose: () => void;
  onInsertValue: (value: string) => void;
  onEvaluation: () => void;
}

const CALC_WIDTH = 276;
const CALC_MIN_TOP = 56;
// Keep in sync with src/index.css and ExamInterface.tsx DOCKED_PALETTE_MEDIA_QUERY
const DOCKED_PALETTE_QUERY =
  '(min-width: 960px), (min-width: 768px) and (orientation: landscape)';
const FLOATING_CALC_QUERY = '(min-width: 768px)';

function getDockedPaletteOffset(): number {
  if (typeof window === 'undefined') return 24;
  if (!window.matchMedia(DOCKED_PALETTE_QUERY).matches) return 24;
  const sidebarWidth =
    window.innerWidth >= 1280 ? 296 : window.innerWidth >= 1024 ? 272 : 256;
  return sidebarWidth + 16;
}

export const BasicCalculator: React.FC<BasicCalculatorProps> = ({
  isOpen,
  minimized,
  canInsertNumerical,
  onMinimizeToggle,
  onClose,
  onInsertValue,
  onEvaluation,
}) => {
  const [calcState, setCalcState] = useState<CalculatorState>(() =>
    createInitialCalculatorState()
  );
  const calcStateRef = useRef<CalculatorState>(calcState);
  calcStateRef.current = calcState;
  const [copied, setCopied] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 24, y: 68 };
    const paletteOffset = getDockedPaletteOffset();
    return {
      x: Math.max(12, window.innerWidth - CALC_WIDTH - paletteOffset),
      y: 68,
    };
  });

  const dragRef = useRef<{
    active: boolean;
    offsetX: number;
    offsetY: number;
  }>({ active: false, offsetX: 0, offsetY: 0 });
  const containerRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [isDesktop, setIsDesktop] = useState<boolean>(
    () =>
      typeof window !== 'undefined'
        ? window.matchMedia(FLOATING_CALC_QUERY).matches
        : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqFloating = window.matchMedia(FLOATING_CALC_QUERY);
    const mqDockedPalette = window.matchMedia(DOCKED_PALETTE_QUERY);
    const syncFloating = () => setIsDesktop(mqFloating.matches);
    const syncPaletteClearance = () => {
      const paletteOffset = getDockedPaletteOffset();
      const maxX = Math.max(12, window.innerWidth - CALC_WIDTH - paletteOffset);
      setPosition((prev) => ({
        x: Math.max(8, Math.min(prev.x, maxX)),
        y: Math.max(CALC_MIN_TOP, Math.min(prev.y, Math.max(CALC_MIN_TOP, window.innerHeight - 240))),
      }));
    };
    syncFloating();
    syncPaletteClearance();
    mqFloating.addEventListener('change', syncFloating);
    mqDockedPalette.addEventListener('change', syncPaletteClearance);
    return () => {
      mqFloating.removeEventListener('change', syncFloating);
      mqDockedPalette.removeEventListener('change', syncPaletteClearance);
    };
  }, []);

  useEffect(() => {
    if (isOpen && !minimized) {
      window.setTimeout(() => {
        containerRef.current?.focus({ preventScroll: true });
      }, 0);
    }
  }, [isOpen, minimized]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Clamp floating window inside viewport on resize
  useEffect(() => {
    const handleResize = () => {
      const paletteOffset = getDockedPaletteOffset();
      const maxRight = Math.max(8, window.innerWidth - CALC_WIDTH - Math.min(paletteOffset, Math.max(8, window.innerWidth - CALC_WIDTH - 8)));
      setPosition((prev) => ({
        x: Math.max(8, Math.min(prev.x, window.matchMedia(DOCKED_PALETTE_QUERY).matches ? maxRight : window.innerWidth - CALC_WIDTH - 8)),
        y: Math.max(CALC_MIN_TOP, Math.min(prev.y, Math.max(CALC_MIN_TOP, window.innerHeight - 240))),
      }));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Pointer drag handlers for desktop title bar
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!dragRef.current.active) return;
      const nextX = Math.max(
        8,
        Math.min(e.clientX - dragRef.current.offsetX, window.innerWidth - CALC_WIDTH - 8)
      );
      const nextY = Math.max(
        CALC_MIN_TOP,
        Math.min(e.clientY - dragRef.current.offsetY, window.innerHeight - 80)
      );
      setPosition({ x: nextX, y: nextY });
    };

    const handlePointerUp = () => {
      dragRef.current.active = false;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);

  const updateCalcState = useCallback((updater: (prev: CalculatorState) => CalculatorState) => {
    const next = updater(calcStateRef.current);
    calcStateRef.current = next;
    setCalcState(next);
    return next;
  }, []);

  const handleDigit = useCallback(
    (d: string) => {
      updateCalcState((prev) => inputCalculatorDigit(prev, d));
    },
    [updateCalcState]
  );

  const handleDecimal = useCallback(() => {
    updateCalcState((prev) => inputCalculatorDecimal(prev));
  }, [updateCalcState]);

  const handleOperator = useCallback(
    (op: CalcOperator) => {
      updateCalcState((prev) => applyCalculatorOperator(prev, op));
    },
    [updateCalcState]
  );

  const handleEquals = useCallback(() => {
    const prev = calcStateRef.current;
    const hadPendingOp = prev.accumulator !== null && prev.pendingOperator !== null;
    const res = evaluateCalculatorEquals(prev);
    calcStateRef.current = res.nextState;
    setCalcState(res.nextState);
    if (res.didEvaluate && hadPendingOp) {
      onEvaluation();
    }
  }, [onEvaluation]);

  const handleClear = useCallback(() => {
    const next = clearCalculator();
    calcStateRef.current = next;
    setCalcState(next);
  }, []);

  const handleBackspace = useCallback(() => {
    updateCalcState((prev) => backspaceCalculator(prev));
  }, [updateCalcState]);

  const handlePercent = useCallback(() => {
    updateCalcState((prev) => applyCalculatorPercent(prev));
  }, [updateCalcState]);

  const handleToggleSign = useCallback(() => {
    updateCalcState((prev) => toggleCalculatorSign(prev));
  }, [updateCalcState]);

  const handleCopy = async () => {
    if (!isValidNumericInsertValue(calcState.display)) return;
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(calcState.display);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  const handleInsert = () => {
    const insertVal = formatCalculatorInsertValue(calcState.display);
    if (!canInsertNumerical || !insertVal) return;
    onInsertValue(insertVal);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (minimized) return;
    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      handleDigit(e.key);
    } else if (e.key === '.') {
      e.preventDefault();
      e.stopPropagation();
      handleDecimal();
    } else if (e.key === '+') {
      e.preventDefault();
      e.stopPropagation();
      handleOperator('+');
    } else if (e.key === '-') {
      e.preventDefault();
      e.stopPropagation();
      handleOperator('-');
    } else if (e.key === '*') {
      e.preventDefault();
      e.stopPropagation();
      handleOperator('×');
    } else if (e.key === '/') {
      e.preventDefault();
      e.stopPropagation();
      handleOperator('÷');
    } else if (e.key === '%') {
      e.preventDefault();
      e.stopPropagation();
      handlePercent();
    } else if (e.key === 'Enter' || e.key === '=') {
      e.preventDefault();
      e.stopPropagation();
      handleEquals();
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      handleBackspace();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Delete' || e.key.toLowerCase() === 'c') {
      e.preventDefault();
      e.stopPropagation();
      handleClear();
    }
  };

  if (!isOpen) return null;

  const canUseDisplayValue = isValidNumericInsertValue(calcState.display);

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label="Basic On-Screen Calculator"
      aria-modal="false"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      style={
        isDesktop
          ? { left: `${position.x}px`, top: `${position.y}px`, width: `${CALC_WIDTH}px` }
          : undefined
      }
      className="fixed inset-x-3 bottom-16 z-40 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-xl border border-slate-300 bg-white shadow-2xl focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/40 md:inset-x-auto md:bottom-auto md:max-h-[calc(100dvh-5rem)] md:overflow-y-auto"
    >
      {/* Title Bar (Draggable on desktop) */}
      <div
        onPointerDown={(e) => {
          if (!isDesktop) return;
          if ((e.target as HTMLElement).closest('button')) return;
          dragRef.current = {
            active: true,
            offsetX: e.clientX - position.x,
            offsetY: e.clientY - position.y,
          };
        }}
        className="flex items-center justify-between gap-2 rounded-t-xl border-b border-slate-200 bg-[#1E3A8A] px-3 py-2 text-white md:cursor-move select-none"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <GripHorizontal className="hidden h-3.5 w-3.5 text-blue-200 md:inline" aria-hidden="true" />
          <span className="truncate text-xs font-bold tracking-wide">Calculator</span>
          {minimized && (
            <span className="ml-1 rounded bg-white/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums">
              {calcState.display}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onMinimizeToggle}
            aria-label={minimized ? 'Expand calculator' : 'Minimize calculator'}
            title={minimized ? 'Expand' : 'Minimize'}
            className="rounded p-1 text-blue-100 transition-colors hover:bg-white/15 hover:text-white"
          >
            {minimized ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calculator"
            title="Close"
            className="rounded p-1 text-blue-100 transition-colors hover:bg-white/15 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!minimized && (
        <div className="p-2.5 sm:p-3">
          {/* Display Readout */}
          <div className="mb-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-right sm:mb-2.5 sm:py-2">
            <div className="min-h-[14px] truncate font-mono text-[11px] text-slate-400 tabular-nums">
              {calcState.expressionHint || '\u00A0'}
            </div>
            <div
              data-testid="calculator-display"
              className={`mt-0.5 truncate font-mono text-lg font-bold tabular-nums sm:text-xl ${
                calcState.hasError ? 'text-[#DC2626]' : 'text-slate-900'
              }`}
            >
              {calcState.display}
            </div>
          </div>

          {/* Standard Keypad Grid */}
          <div className="grid grid-cols-4 gap-1.5 font-mono text-sm font-bold">
            <button
              type="button"
              onClick={handleClear}
              className="rounded-lg border border-red-200 bg-red-50 min-h-[42px] md:min-h-[44px] py-1.5 text-xs font-bold text-[#DC2626] transition-colors hover:bg-red-100 md:py-2"
            >
              C
            </button>
            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Backspace"
              className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-100 min-h-[42px] md:min-h-[44px] py-1.5 text-slate-700 transition-colors hover:bg-slate-200 md:py-2"
            >
              <Delete className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handlePercent}
              className="rounded-lg border border-slate-200 bg-slate-100 min-h-[42px] md:min-h-[44px] py-1.5 text-slate-700 transition-colors hover:bg-slate-200 md:py-2"
            >
              %
            </button>
            <button
              type="button"
              onClick={() => handleOperator('÷')}
              aria-label="Divide"
              className={`rounded-lg border min-h-[42px] md:min-h-[44px] py-1.5 transition-colors md:py-2 ${
                calcState.pendingOperator === '÷' && calcState.waitingForOperand
                  ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                  : 'border-blue-200 bg-blue-50 text-[#1E3A8A] hover:bg-blue-100'
              }`}
            >
              ÷
            </button>

            {['7', '8', '9'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleDigit(d)}
                className="rounded-lg border border-slate-200 bg-white min-h-[42px] md:min-h-[44px] py-1.5 text-slate-900 tabular-nums transition-colors hover:bg-slate-50 active:bg-slate-100 md:py-2"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleOperator('×')}
              aria-label="Multiply"
              className={`rounded-lg border min-h-[42px] md:min-h-[44px] py-1.5 transition-colors md:py-2 ${
                calcState.pendingOperator === '×' && calcState.waitingForOperand
                  ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                  : 'border-blue-200 bg-blue-50 text-[#1E3A8A] hover:bg-blue-100'
              }`}
            >
              ×
            </button>

            {['4', '5', '6'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleDigit(d)}
                className="rounded-lg border border-slate-200 bg-white min-h-[42px] md:min-h-[44px] py-1.5 text-slate-900 tabular-nums transition-colors hover:bg-slate-50 active:bg-slate-100 md:py-2"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleOperator('-')}
              aria-label="Subtract"
              className={`rounded-lg border min-h-[42px] md:min-h-[44px] py-1.5 transition-colors md:py-2 ${
                calcState.pendingOperator === '-' && calcState.waitingForOperand
                  ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                  : 'border-blue-200 bg-blue-50 text-[#1E3A8A] hover:bg-blue-100'
              }`}
            >
              -
            </button>

            {['1', '2', '3'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleDigit(d)}
                className="rounded-lg border border-slate-200 bg-white min-h-[42px] md:min-h-[44px] py-1.5 text-slate-900 tabular-nums transition-colors hover:bg-slate-50 active:bg-slate-100 md:py-2"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleOperator('+')}
              aria-label="Add"
              className={`rounded-lg border min-h-[42px] md:min-h-[44px] py-1.5 transition-colors md:py-2 ${
                calcState.pendingOperator === '+' && calcState.waitingForOperand
                  ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                  : 'border-blue-200 bg-blue-50 text-[#1E3A8A] hover:bg-blue-100'
              }`}
            >
              +
            </button>

            <button
              type="button"
              onClick={handleToggleSign}
              aria-label="Toggle positive or negative sign"
              className="rounded-lg border border-slate-200 bg-white min-h-[42px] md:min-h-[44px] py-1.5 text-slate-700 transition-colors hover:bg-slate-50 md:py-2"
            >
              ±
            </button>
            <button
              type="button"
              onClick={() => handleDigit('0')}
              className="rounded-lg border border-slate-200 bg-white min-h-[42px] md:min-h-[44px] py-1.5 text-slate-900 tabular-nums transition-colors hover:bg-slate-50 active:bg-slate-100 md:py-2"
            >
              0
            </button>
            <button
              type="button"
              onClick={handleDecimal}
              className="rounded-lg border border-slate-200 bg-white min-h-[42px] md:min-h-[44px] py-1.5 text-slate-900 transition-colors hover:bg-slate-50 active:bg-slate-100 md:py-2"
            >
              .
            </button>
            <button
              type="button"
              onClick={handleEquals}
              aria-label="Equals"
              className="rounded-lg bg-[#1E3A8A] min-h-[42px] md:min-h-[44px] py-1.5 text-white transition-colors hover:bg-[#172D6E] active:bg-[#13255B] md:py-2"
            >
              =
            </button>
          </div>

          {/* Copy & Numerical Insert Actions */}
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              disabled={!canUseDisplayValue}
              onClick={() => void handleCopy()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-40"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>

            {canInsertNumerical && (
              <button
                type="button"
                disabled={!canUseDisplayValue}
                onClick={handleInsert}
                className="inline-flex flex-1 items-center justify-center rounded-lg bg-[#16A34A] px-2.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#15803D] disabled:opacity-40"
              >
                Insert
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
