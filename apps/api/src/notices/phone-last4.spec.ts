import { describe, expect, it } from 'vitest';
import { lastFourDigits } from './phone-last4';

describe('lastFourDigits (notices plan, step 6: never the full number)', () => {
  it('keeps only the last 4 digits', () => {
    expect(lastFourDigits('+55 (51) 99876-4321')).toBe('4321');
    expect(lastFourDigits('5551998764321')).toBe('4321');
  });

  it('returns null when the value has fewer than 4 digits', () => {
    expect(lastFourDigits('12-3')).toBeNull();
    expect(lastFourDigits('')).toBeNull();
  });
});
