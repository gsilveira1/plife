import { describe, expect, it } from 'vitest';
import {
  CreateClientRequest,
  LoginResponse,
  Pin,
  SkinfoldInput,
  UnlockRequest,
  POSTURE_CHECKLIST,
} from './index.js';

describe('contracts', () => {
  it('accepts a valid client', () => {
    const parsed = CreateClientRequest.safeParse({ name: 'Ana Souza', modality: 'HIBRIDO' });
    expect(parsed.success).toBe(true);
  });

  it('rejects a PIN that is not 6 digits', () => {
    expect(Pin.safeParse('12345').success).toBe(false);
    expect(Pin.safeParse('abcdef').success).toBe(false);
    expect(Pin.safeParse('123456').success).toBe(true);
  });

  it('requires a long token on unlock', () => {
    expect(UnlockRequest.safeParse({ token: 'short', pin: '123456' }).success).toBe(false);
  });

  it('discriminates the login response on mfaRequired', () => {
    expect(LoginResponse.safeParse({ mfaRequired: true, mfaToken: 'x' }).success).toBe(true);
    expect(LoginResponse.safeParse({ mfaRequired: false }).success).toBe(false);
  });

  it('validates the skinfold input with the seven protocol folds', () => {
    const input = {
      sex: 'MALE',
      ageYears: 34,
      heightCm: 170,
      weightKg: 52,
      folds: {
        chest: 5,
        triceps: 7,
        midaxillary: 3,
        subscapular: 5,
        thigh: 10,
        suprailiac: 3,
        abdominal: 11,
      },
    };
    expect(SkinfoldInput.safeParse(input).success).toBe(true);
  });

  it('lists deviations for every posture view', () => {
    expect(Object.keys(POSTURE_CHECKLIST)).toEqual([
      'ANTERIOR',
      'POSTERIOR',
      'LATERAL_R',
      'LATERAL_L',
    ]);
  });
});
