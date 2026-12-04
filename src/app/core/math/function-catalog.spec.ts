import { describe, expect, it } from 'vitest';
import {
  MATH_CONSTANTS,
  MATH_FUNCTION_GROUPS,
  MATH_FUNCTIONS,
} from './function-catalog';
import { evaluateExpression, validateExpression } from './engine';

describe('function catalog', () => {
  it('has unique names and non-empty documentation', () => {
    const names = MATH_FUNCTIONS.map((fn) => fn.name);
    expect(new Set(names).size).toBe(names.length);

    for (const group of MATH_FUNCTION_GROUPS) {
      expect(group.functions.length).toBeGreaterThan(0);
    }

    for (const fn of MATH_FUNCTIONS) {
      expect(fn.signature).toContain(fn.name);
      expect(fn.description.length).toBeGreaterThan(10);
      expect(fn.example.length).toBeGreaterThan(5);
      expect(fn.insert.length).toBeGreaterThan(0);
      if (fn.select) {
        expect(fn.insert).toContain(fn.select);
      }
    }

    expect(MATH_CONSTANTS.map((constant) => constant.name)).toEqual(['x', 'PI', 'E']);
  });

  it('accepts every documented function template', () => {
    for (const fn of MATH_FUNCTIONS) {
      const validation = validateExpression(fn.insert);
      expect(validation.ok).toBe(true);
    }
  });

  it('evaluates the documented functions correctly', () => {
    expect(evaluateExpression('round(x)', 3.6)).toBe(4);
    expect(evaluateExpression('roundTo(x, 2)', 1.235)).toBe(1.24);
    expect(evaluateExpression('ceil(x)', 3.1)).toBe(4);
    expect(evaluateExpression('floor(x)', 3.9)).toBe(3);
    expect(evaluateExpression('trunc(x)', -3.9)).toBe(-3);
    expect(evaluateExpression('abs(x)', -8)).toBe(8);
    expect(evaluateExpression('sign(x)', -8)).toBe(-1);
    expect(evaluateExpression('sign(x)', 0)).toBe(0);
    expect(evaluateExpression('sqrt(x)', 81)).toBe(9);
    expect(evaluateExpression('pow(x, 3)', 2)).toBe(8);
    expect(evaluateExpression('min(x, 0)', 12)).toBe(0);
    expect(evaluateExpression('max(x, 0)', -12)).toBe(0);
    expect(evaluateExpression('exp(x)', 0)).toBe(1);
    expect(evaluateExpression('ln(x)', 1)).toBe(0);
    expect(evaluateExpression('log(x)', 1)).toBe(0);
    expect(evaluateExpression('log10(x)', 100)).toBe(2);
    expect(evaluateExpression('PI * 2', 0)).toBeCloseTo(Math.PI * 2, 10);
  });

  it('keeps rejecting undocumented functions', () => {
    expect(validateExpression('random()').ok).toBe(false);
    expect(validateExpression('gamma(x)').ok).toBe(false);
  });
});
