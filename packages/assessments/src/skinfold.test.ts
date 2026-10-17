import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { SkinfoldInput } from '@personallife/contracts';
import { SkinfoldResult } from '@personallife/contracts';
import { calculateSkinfold, SKINFOLD_FORMULA_VERSION, SKINFOLD_PROTOCOL } from './skinfold.js';
import { roundForDisplay } from './round.js';

/** Reference case of section 8.1 of the architecture (values of the spreadsheet, no personal data). */
const referenceFolds = {
  chest: 5,
  triceps: 7,
  midaxillary: 3,
  subscapular: 5,
  thigh: 10,
  suprailiac: 3,
  abdominal: 11,
};

const reference = (sex: 'MALE' | 'FEMALE'): SkinfoldInput => ({
  sex,
  ageYears: 34,
  heightCm: 165,
  weightKg: 52,
  folds: referenceFolds,
});

describe('calculateSkinfold: reference case of section 8.1', () => {
  it('MALE matches the spreadsheet', () => {
    const result = calculateSkinfold(reference('MALE'));
    expect(result.sumFoldsMm).toBe(44);
    expect(roundForDisplay(result.bodyDensity, 4)).toBe(1.0841);
    expect(roundForDisplay(result.fatPct)).toBe(6.59);
    expect(roundForDisplay(result.fatMassKg)).toBe(3.43);
    expect(roundForDisplay(result.leanMassKg)).toBe(48.57);
    expect(roundForDisplay(result.idealWeightKg)).toBe(57.15);
    expect(result.targetFatPct).toBe(15);
  });

  it('FEMALE matches the spreadsheet', () => {
    const result = calculateSkinfold(reference('FEMALE'));
    expect(result.sumFoldsMm).toBe(44);
    expect(roundForDisplay(result.bodyDensity, 4)).toBe(1.0731);
    expect(roundForDisplay(result.fatPct)).toBe(11.3);
    expect(roundForDisplay(result.fatMassKg)).toBe(5.88);
    expect(roundForDisplay(result.leanMassKg)).toBe(46.12);
    expect(roundForDisplay(result.idealWeightKg)).toBe(61.5);
    expect(result.targetFatPct).toBe(25);
  });

  it('keeps the full precision in the result', () => {
    const result = calculateSkinfold(reference('MALE'));
    // DC = 1.112 - 0.00043499*44 + 0.00000055*44^2 - 0.00028826*34
    expect(result.bodyDensity).toBeCloseTo(1.0841244, 10);
    expect(result.fatPct).not.toBe(roundForDisplay(result.fatPct));
  });

  it('stamps the protocol and the formula version', () => {
    const result = calculateSkinfold(reference('MALE'));
    expect(result.protocol).toBe('JP7_SIRI');
    expect(result.formulaVersion).toBe(1);
    expect(SKINFOLD_PROTOCOL).toBe('JP7_SIRI');
    expect(SKINFOLD_FORMULA_VERSION).toBe(1);
    expect(() => SkinfoldResult.parse(result)).not.toThrow();
  });

  it('uses the given target fat percentage for the ideal weight', () => {
    const result = calculateSkinfold({ ...reference('MALE'), targetFatPct: 10 });
    expect(result.targetFatPct).toBe(10);
    expect(result.idealWeightKg).toBeCloseTo(result.leanMassKg / 0.9, 10);
  });

  it('ignores the folds that are not part of the JP7 protocol', () => {
    const withExtra = calculateSkinfold({
      ...reference('MALE'),
      folds: { ...referenceFolds, biceps: 20, supraspinale: 20, calf: 20 },
    });
    expect(withExtra).toEqual(calculateSkinfold(reference('MALE')));
  });

  it('rejects an invalid input instead of a silent NaN', () => {
    expect(() => calculateSkinfold({ ...reference('MALE'), weightKg: -1 })).toThrow();
    expect(() => calculateSkinfold({ ...reference('MALE'), ageYears: 3 })).toThrow();
    expect(() =>
      calculateSkinfold({ ...reference('MALE'), folds: { ...referenceFolds, chest: 500 } }),
    ).toThrow();
  });
});

describe('calculateSkinfold: properties', () => {
  const fold = fc.double({ min: 0, max: 50, noNaN: true });
  const folds = fc.record({
    chest: fold,
    triceps: fold,
    midaxillary: fold,
    subscapular: fold,
    thigh: fold,
    suprailiac: fold,
    abdominal: fold,
  });
  const input = fc.record({
    sex: fc.constantFrom('MALE', 'FEMALE') as fc.Arbitrary<'MALE' | 'FEMALE'>,
    ageYears: fc.integer({ min: 10, max: 120 }),
    heightCm: fc.double({ min: 100, max: 250, noNaN: true }),
    weightKg: fc.double({ min: 20, max: 400, noNaN: true }),
    folds,
  });

  it('lean mass + fat mass = weight', () => {
    fc.assert(
      fc.property(input, (i) => {
        const r = calculateSkinfold(i);
        expect(r.leanMassKg + r.fatMassKg).toBeCloseTo(i.weightKg, 9);
      }),
    );
  });

  it('fat percentage decreases when the sum of folds decreases', () => {
    fc.assert(
      fc.property(input, fc.double({ min: 0.01, max: 1, noNaN: true }), (i, factor) => {
        const smaller = {
          ...i,
          folds: Object.fromEntries(
            Object.entries(i.folds).map(([k, v]) => [k, v * factor]),
          ) as typeof i.folds,
        };
        const big = calculateSkinfold(i);
        const small = calculateSkinfold(smaller);
        expect(small.sumFoldsMm).toBeLessThanOrEqual(big.sumFoldsMm);
        expect(small.fatPct).toBeLessThanOrEqual(big.fatPct + 1e-9);
      }),
    );
  });

  it('is deterministic', () => {
    fc.assert(
      fc.property(input, (i) => {
        expect(calculateSkinfold(i)).toEqual(calculateSkinfold(i));
      }),
    );
  });
});
