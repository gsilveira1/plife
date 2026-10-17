import { describe, expect, it } from 'vitest';
import * as api from './index.js';

describe('package entry', () => {
  it('exports the public functions and constants', () => {
    expect(typeof api.calculateSkinfold).toBe('function');
    expect(typeof api.ageAt).toBe('function');
    expect(typeof api.roundForDisplay).toBe('function');
    expect(typeof api.nextWorkout).toBe('function');
    expect(typeof api.registerPinFailure).toBe('function');
    expect(typeof api.isPinLocked).toBe('function');
    expect(typeof api.resetPinFailures).toBe('function');
    expect(typeof api.canRecordSession).toBe('function');
    expect(typeof api.sheetActivationPlan).toBe('function');
    expect(api.SKINFOLD_FORMULA_VERSION).toBe(1);
    expect(api.SKINFOLD_PROTOCOL).toBe('JP7_SIRI');
    expect(api.PIN_MAX_ATTEMPTS).toBe(5);
    expect(api.PIN_LOCK_MINUTES).toBe(15);
  });
});
