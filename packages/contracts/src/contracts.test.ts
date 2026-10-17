import { describe, expect, it } from 'vitest';
import {
  CreateClientRequest,
  LoginResponse,
  Pin,
  SkinfoldInput,
  UnlockRequest,
  POSTURE_CHECKLIST,
  SaveExerciseRequest,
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

  it('S5: accepts only an http or https mediaUrl', () => {
    const exercise = (mediaUrl: unknown) =>
      SaveExerciseRequest.safeParse({ name: 'Supino reto', mediaUrl }).success;
    expect(exercise('https://cdn.example.com/supino.mp4')).toBe(true);
    expect(exercise('http://localhost:3000/media/supino.jpg')).toBe(true);
    expect(exercise(null)).toBe(true);
    expect(exercise(undefined)).toBe(true);
    expect(exercise('javascript:alert(1)')).toBe(false);
    expect(exercise('JAVASCRIPT:alert(1)')).toBe(false);
    expect(exercise('data:text/html;base64,PHNjcmlwdD4=')).toBe(false);
    expect(exercise('vbscript:msgbox(1)')).toBe(false);
    expect(exercise('file:///etc/passwd')).toBe(false);
    expect(exercise('ftp://example.com/a.mp4')).toBe(false);
  });
});
