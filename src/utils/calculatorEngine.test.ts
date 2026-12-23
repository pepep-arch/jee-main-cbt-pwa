import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
} from './calculatorEngine';

function enterNumber(state: ReturnType<typeof createInitialCalculatorState>, raw: string) {
  let s = state;
  for (const ch of raw) {
    if (ch === '.') s = inputCalculatorDecimal(s);
    else s = inputCalculatorDigit(s, ch);
  }
  return s;
}

test('calculator supports basic arithmetic and cleans floating-point precision (0.1 + 0.2 = 0.3)', () => {
  let s = createInitialCalculatorState();
  s = enterNumber(s, '0.1');
  s = applyCalculatorOperator(s, '+');
  s = enterNumber(s, '0.2');
  const eq = evaluateCalculatorEquals(s);
  assert.equal(eq.didEvaluate, true);
  assert.equal(eq.nextState.display, '0.3');
  assert.equal(isValidNumericInsertValue(eq.nextState.display), true);
});

test('calculator handles divide by zero with Error state and clears cleanly', () => {
  let s = createInitialCalculatorState();
  s = enterNumber(s, '42');
  s = applyCalculatorOperator(s, '÷');
  s = enterNumber(s, '0');
  const eq = evaluateCalculatorEquals(s);
  assert.equal(eq.didEvaluate, true);
  assert.equal(eq.nextState.display, 'Error');
  assert.equal(eq.nextState.hasError, true);
  assert.equal(isValidNumericInsertValue(eq.nextState.display), false);

  s = clearCalculator();
  assert.equal(s.display, '0');
  assert.equal(s.hasError, false);
});

test('calculator supports chaining, sign toggle, backspace, and percent', () => {
  let s = createInitialCalculatorState();
  s = enterNumber(s, '200');
  s = applyCalculatorOperator(s, '+');
  s = enterNumber(s, '10');
  s = applyCalculatorPercent(s);
  assert.equal(s.display, '20');
  const res = evaluateCalculatorEquals(s);
  assert.equal(res.nextState.display, '220');

  let t = toggleCalculatorSign(res.nextState);
  assert.equal(t.display, '-220');
  t = backspaceCalculator(t);
  assert.equal(t.display, '-22');

  let pct = createInitialCalculatorState();
  pct = enterNumber(pct, '25');
  pct = applyCalculatorPercent(pct);
  assert.equal(pct.display, '0.25');
  // Typing a digit right after % should start a new number instead of producing "0.257"
  pct = inputCalculatorDigit(pct, '7');
  assert.equal(pct.display, '7');
});

test('formatCalculatorInsertValue expands small scientific-notation results to plain decimals', () => {
  let s = createInitialCalculatorState();
  s = enterNumber(s, '1');
  s = applyCalculatorOperator(s, '÷');
  s = enterNumber(s, '10000000');
  const eq = evaluateCalculatorEquals(s);
  assert.equal(eq.nextState.display, '1e-7');
  assert.equal(formatCalculatorInsertValue(eq.nextState.display), '0.0000001');
  assert.equal(formatCalculatorInsertValue('-2.5e-8'), '-0.000000025');
  assert.equal(formatCalculatorInsertValue('Error'), '');
});
