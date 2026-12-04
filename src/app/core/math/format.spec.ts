import { describe, expect, it } from 'vitest';
import { DEFAULT_FORMAT } from '../models/calc.model';
import {
  clampDecimals,
  formatDelta,
  formatNumber,
  parseNumberInput,
  roundTo,
} from './format';

describe('parseNumberInput', () => {
  it('accepts Spanish and English decimal separators', () => {
    expect(parseNumberInput('12,5')).toBe(12.5);
    expect(parseNumberInput('12.5')).toBe(12.5);
    expect(parseNumberInput('1.234,56')).toBe(1234.56);
    expect(parseNumberInput('1,234.56')).toBe(1234.56);
    expect(parseNumberInput(' 1 200 ')).toBe(1200);
    expect(parseNumberInput('1.200 €')).toBe(1200);
  });

  it('rejects empty and invalid input', () => {
    expect(parseNumberInput('')).toBeNull();
    expect(parseNumberInput('abc')).toBeNull();
  });
});

describe('formatNumber', () => {
  it('formats numbers, currency and percent', () => {
    expect(formatNumber(12345.5, { ...DEFAULT_FORMAT, decimals: 2 })).toContain('12.345,5');
    expect(
      formatNumber(1234.5, { style: 'currency', currency: 'EUR', decimals: 2 }),
    ).toContain('€');
    expect(formatNumber(21, { style: 'percent', currency: 'EUR', decimals: 0 })).toBe('21 %');
    expect(formatNumber(null, DEFAULT_FORMAT)).toBe('—');
  });

  it('clamps decimals between 0 and 6', () => {
    expect(clampDecimals(-2)).toBe(0);
    expect(clampDecimals(12)).toBe(6);
    expect(clampDecimals(Number.NaN)).toBe(2);
  });
});

describe('roundTo', () => {
  it('removes binary floating point noise', () => {
    expect(roundTo(0.1 + 0.2)).toBe(0.3);
    expect(roundTo(1 / 3)).toBeCloseTo(0.3333333333, 9);
  });
});

describe('formatDelta', () => {
  it('shows the difference with sign', () => {
    expect(formatDelta(1200, 1452, { ...DEFAULT_FORMAT, decimals: 0 })).toBe('+252');
    expect(formatDelta(100, 85, { ...DEFAULT_FORMAT, decimals: 0 })).toBe('−15');
    expect(formatDelta(10, 10, DEFAULT_FORMAT)).toBeNull();
  });
});
