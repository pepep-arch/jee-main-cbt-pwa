export type CalcOperator = '+' | '-' | '×' | '÷';

export interface CalculatorState {
  display: string;
  accumulator: number | null;
  pendingOperator: CalcOperator | null;
  waitingForOperand: boolean;
  lastOperand: number | null;
  lastOperator: CalcOperator | null;
  expressionHint: string;
  hasError: boolean;
}

export function createInitialCalculatorState(): CalculatorState {
  return {
    display: '0',
    accumulator: null,
    pendingOperator: null,
    waitingForOperand: false,
    lastOperand: null,
    lastOperator: null,
    expressionHint: '',
    hasError: false,
  };
}

export function cleanFloatPrecision(value: number): string {
  if (!Number.isFinite(value)) return 'Error';
  if (Object.is(value, -0) || Math.abs(value) < 1e-15) return '0';
  const rounded = Number(value.toPrecision(12));
  if (!Number.isFinite(rounded)) return 'Error';
  if (Object.is(rounded, -0) || rounded === 0) return '0';
  return String(rounded);
}

export function computeBinaryOperation(
  left: number,
  operator: CalcOperator,
  right: number
): number | null {
  switch (operator) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '×':
      return left * right;
    case '÷':
      if (right === 0) return null;
      return left / right;
  }
}

export function inputCalculatorDigit(
  state: CalculatorState,
  digit: string
): CalculatorState {
  if (!/^[0-9]$/.test(digit)) return state;

  if (state.hasError) {
    return {
      ...createInitialCalculatorState(),
      display: digit,
      waitingForOperand: false,
    };
  }

  if (state.waitingForOperand) {
    return {
      ...state,
      display: digit,
      waitingForOperand: false,
    };
  }

  if (state.display === '0') {
    return { ...state, display: digit };
  }
  if (state.display === '-0') {
    return { ...state, display: `-${digit}` };
  }
  if (state.display.replace(/[^0-9]/g, '').length >= 15) {
    return state;
  }

  return {
    ...state,
    display: `${state.display}${digit}`,
  };
}

export function inputCalculatorDecimal(state: CalculatorState): CalculatorState {
  if (state.hasError) {
    return {
      ...createInitialCalculatorState(),
      display: '0.',
      waitingForOperand: false,
    };
  }

  if (state.waitingForOperand) {
    return {
      ...state,
      display: '0.',
      waitingForOperand: false,
    };
  }

  if (state.display.includes('.')) return state;

  return {
    ...state,
    display: `${state.display}.`,
  };
}

export function toggleCalculatorSign(state: CalculatorState): CalculatorState {
  if (state.hasError) return state;
  if (state.display === '0' || state.display === '0.') return state;
  if (state.display.startsWith('-')) {
    return { ...state, display: state.display.slice(1) };
  }
  return { ...state, display: `-${state.display}` };
}

export function applyCalculatorPercent(state: CalculatorState): CalculatorState {
  if (state.hasError) return state;
  const current = Number(state.display);
  if (!Number.isFinite(current)) return { ...state, display: 'Error', hasError: true };

  // Standard basic calculator behavior:
  // If an accumulator and + or - are pending, % computes (accumulator * current / 100); otherwise current / 100.
  const nextVal =
    state.accumulator !== null &&
    (state.pendingOperator === '+' || state.pendingOperator === '-')
      ? (state.accumulator * current) / 100
      : current / 100;

  return {
    ...state,
    display: cleanFloatPrecision(nextVal),
    waitingForOperand: false,
  };
}

export function backspaceCalculator(state: CalculatorState): CalculatorState {
  if (state.hasError) return createInitialCalculatorState();
  if (state.waitingForOperand && state.pendingOperator !== null) return state;

  const trimmed = state.display.slice(0, -1);
  if (!trimmed || trimmed === '-') {
    return { ...state, display: '0', waitingForOperand: false };
  }
  return { ...state, display: trimmed, waitingForOperand: false };
}

export function clearCalculator(): CalculatorState {
  return createInitialCalculatorState();
}

export function applyCalculatorOperator(
  state: CalculatorState,
  nextOp: CalcOperator
): CalculatorState {
  if (state.hasError) return state;

  const currentVal = Number(state.display);
  if (!Number.isFinite(currentVal)) {
    return {
      ...createInitialCalculatorState(),
      display: 'Error',
      hasError: true,
    };
  }

  // Allow switching pending operator before entering next operand
  if (state.pendingOperator && state.waitingForOperand && state.accumulator !== null) {
    return {
      ...state,
      pendingOperator: nextOp,
      expressionHint: `${cleanFloatPrecision(state.accumulator)} ${nextOp}`,
    };
  }

  if (state.accumulator === null) {
    return {
      ...state,
      accumulator: currentVal,
      pendingOperator: nextOp,
      waitingForOperand: true,
      lastOperand: null,
      lastOperator: null,
      expressionHint: `${cleanFloatPrecision(currentVal)} ${nextOp}`,
    };
  }

  if (state.pendingOperator) {
    const result = computeBinaryOperation(state.accumulator, state.pendingOperator, currentVal);
    if (result === null || !Number.isFinite(result)) {
      return {
        ...createInitialCalculatorState(),
        display: 'Error',
        hasError: true,
      };
    }
    const formatted = cleanFloatPrecision(result);
    return {
      ...state,
      display: formatted,
      accumulator: Number(formatted),
      pendingOperator: nextOp,
      waitingForOperand: true,
      lastOperand: null,
      lastOperator: null,
      expressionHint: `${formatted} ${nextOp}`,
    };
  }

  return {
    ...state,
    accumulator: currentVal,
    pendingOperator: nextOp,
    waitingForOperand: true,
    expressionHint: `${cleanFloatPrecision(currentVal)} ${nextOp}`,
  };
}

export function evaluateCalculatorEquals(
  state: CalculatorState
): { nextState: CalculatorState; didEvaluate: boolean } {
  if (state.hasError) {
    return { nextState: state, didEvaluate: false };
  }

  const currentVal = Number(state.display);
  if (!Number.isFinite(currentVal)) {
    return {
      nextState: {
        ...createInitialCalculatorState(),
        display: 'Error',
        hasError: true,
      },
      didEvaluate: true,
    };
  }

  if (state.accumulator !== null && state.pendingOperator) {
    const op = state.pendingOperator;
    const rhs = currentVal;
    const result = computeBinaryOperation(state.accumulator, op, rhs);
    if (result === null || !Number.isFinite(result)) {
      return {
        nextState: {
          ...createInitialCalculatorState(),
          display: 'Error',
          hasError: true,
        },
        didEvaluate: true,
      };
    }
    const formatted = cleanFloatPrecision(result);
    return {
      nextState: {
        display: formatted,
        accumulator: null,
        pendingOperator: null,
        waitingForOperand: true,
        lastOperand: rhs,
        lastOperator: op,
        expressionHint: `${cleanFloatPrecision(state.accumulator)} ${op} ${cleanFloatPrecision(rhs)} =`,
        hasError: false,
      },
      didEvaluate: true,
    };
  }

  if (state.lastOperator && state.lastOperand !== null) {
    const result = computeBinaryOperation(currentVal, state.lastOperator, state.lastOperand);
    if (result === null || !Number.isFinite(result)) {
      return {
        nextState: {
          ...createInitialCalculatorState(),
          display: 'Error',
          hasError: true,
        },
        didEvaluate: true,
      };
    }
    const formatted = cleanFloatPrecision(result);
    return {
      nextState: {
        ...state,
        display: formatted,
        waitingForOperand: true,
        expressionHint: `${cleanFloatPrecision(currentVal)} ${state.lastOperator} ${cleanFloatPrecision(state.lastOperand)} =`,
        hasError: false,
      },
      didEvaluate: true,
    };
  }

  return { nextState: state, didEvaluate: false };
}

export function isValidNumericInsertValue(display: string): boolean {
  if (!display || display === 'Error') return false;
  const num = Number(display);
  return Number.isFinite(num);
}

/**
 * Expands small scientific-notation calculator results (e.g. "1e-7") into plain
 * decimal strings when representable within NumericKeypad's 14-char decimal input.
 */
export function formatCalculatorInsertValue(display: string): string {
  if (!isValidNumericInsertValue(display)) return '';
  if (!/[eE]/.test(display)) return display;

  const num = Number(display);
  if (num === 0) return '0';
  const abs = Math.abs(num);
  if (abs >= 1e-12 && abs < 1e14) {
    const plain = num.toFixed(12).replace(/\.?0+$/, '');
    if (plain.length <= 14) return plain;
  }
  return display;
}
