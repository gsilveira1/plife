import { SkinfoldInput as SkinfoldInputSchema } from '@personallife/contracts';
import type { Sex, SkinfoldInput, SkinfoldResult } from '@personallife/contracts';

export { SKINFOLD_PROTOCOL } from '@personallife/contracts';

/** Increase this number when a formula changes. Stored assessments keep the version they used. */
export const SKINFOLD_FORMULA_VERSION = 1;

/** Default target fat percentage for the ideal weight (section 8.1). */
export const DEFAULT_TARGET_FAT_PCT: Record<Sex, number> = { MALE: 15, FEMALE: 25 };

/** Coefficients of the Jackson & Pollock 7-fold body density equation, by sex. */
const BODY_DENSITY: Record<Sex, { a: number; b: number; c: number; d: number }> = {
  MALE: { a: 1.112, b: 0.00043499, c: 0.00000055, d: 0.00028826 },
  FEMALE: { a: 1.097, b: 0.00046971, c: 0.00000056, d: 0.00012828 },
};

/** Jackson & Pollock, 7 folds: body density from the sum of folds (mm) and the age (years). */
export function bodyDensityJP7(sex: Sex, sumFoldsMm: number, ageYears: number): number {
  const k = BODY_DENSITY[sex];
  return k.a - k.b * sumFoldsMm + k.c * sumFoldsMm * sumFoldsMm - k.d * ageYears;
}

/** Siri: fat percentage from the body density. */
export function fatPctSiri(bodyDensity: number): number {
  return 495 / bodyDensity - 450;
}

/**
 * Skinfold assessment of section 8.1: JP7 body density, Siri fat percentage,
 * fat mass, lean mass, and ideal weight. The result keeps the full precision.
 * Round only for display with `roundForDisplay`.
 * The function validates the input with the contract schema and throws a `ZodError` on invalid data.
 */
export function calculateSkinfold(rawInput: SkinfoldInput): SkinfoldResult {
  const input = SkinfoldInputSchema.parse(rawInput);
  const f = input.folds;
  const sumFoldsMm =
    f.chest + f.midaxillary + f.triceps + f.subscapular + f.abdominal + f.suprailiac + f.thigh;
  const bodyDensity = bodyDensityJP7(input.sex, sumFoldsMm, input.ageYears);
  const fatPct = fatPctSiri(bodyDensity);
  const fatMassKg = (input.weightKg * fatPct) / 100;
  const leanMassKg = input.weightKg - fatMassKg;
  const targetFatPct = input.targetFatPct ?? DEFAULT_TARGET_FAT_PCT[input.sex];
  const idealWeightKg = leanMassKg / (1 - targetFatPct / 100);
  return {
    protocol: 'JP7_SIRI',
    formulaVersion: SKINFOLD_FORMULA_VERSION,
    targetFatPct,
    sumFoldsMm,
    bodyDensity,
    fatPct,
    fatMassKg,
    leanMassKg,
    idealWeightKg,
  };
}
