import { describe, expect, it } from 'vitest';
import { ageAt } from './age.js';

describe('ageAt', () => {
  it('counts whole years', () => {
    expect(ageAt('1990-06-15', '2024-06-14')).toBe(33);
    expect(ageAt('1990-06-15', '2024-06-15')).toBe(34);
    expect(ageAt('1990-06-15', '2024-06-16')).toBe(34);
  });

  it('accepts Date objects and ISO date-times', () => {
    expect(ageAt(new Date('1990-06-15T00:00:00Z'), new Date('2024-06-15T23:59:59Z'))).toBe(34);
    expect(ageAt('1990-06-15', '2024-06-14T23:59:59Z')).toBe(33);
    // UTC rules: 23:59 at -03:00 on 14 June is already 15 June in UTC.
    expect(ageAt('1990-06-15', '2024-06-14T23:59:59-03:00')).toBe(34);
  });

  it('handles a birthday on 29 February', () => {
    expect(ageAt('2000-02-29', '2001-02-28')).toBe(0);
    expect(ageAt('2000-02-29', '2001-03-01')).toBe(1);
    expect(ageAt('2000-02-29', '2004-02-29')).toBe(4);
  });

  it('returns zero for a date before the birth date', () => {
    expect(ageAt('2000-01-01', '1999-12-31')).toBe(0);
  });

  it('rejects an invalid date', () => {
    expect(() => ageAt('not-a-date', '2024-01-01')).toThrow(RangeError);
    expect(() => ageAt('2000-01-01', new Date(Number.NaN))).toThrow(RangeError);
  });
});
