import { describe, expect, it } from 'vitest';
import { roundForDisplay } from './round.js';

describe('roundForDisplay', () => {
  it('rounds to two decimals by default', () => {
    expect(roundForDisplay(6.5898)).toBe(6.59);
    expect(roundForDisplay(1.0841244, 4)).toBe(1.0841);
    expect(roundForDisplay(57.15)).toBe(57.15);
  });

  it('handles the binary representation edge cases', () => {
    expect(roundForDisplay(1.005)).toBe(1.01);
    expect(roundForDisplay(2.675)).toBe(2.68);
    expect(roundForDisplay(-1.005)).toBe(-1.01);
    expect(roundForDisplay(0)).toBe(0);
  });

  it('rounds to zero decimals', () => {
    expect(roundForDisplay(2.5, 0)).toBe(3);
  });

  it('rejects a non-finite number or a negative decimals count', () => {
    expect(() => roundForDisplay(Number.NaN)).toThrow(RangeError);
    expect(() => roundForDisplay(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => roundForDisplay(1, -1)).toThrow(RangeError);
    expect(() => roundForDisplay(1, 1.5)).toThrow(RangeError);
  });
});
