import { describe, expect, it } from 'vitest';
import {
  ConfirmRegistrationRequest,
  ErrorCode,
  RegisterTrainerRequest,
  RegistrationPreviewRequest,
} from './index.js';

const TOKEN = 'a'.repeat(43);

/** Patch 2, wave C: the sign-up asks for the password on the confirmation page (HITL decision). */
describe('sign-up contracts (wave C)', () => {
  it('the register body has no password and strips an unknown password field', () => {
    const parsed = RegisterTrainerRequest.parse({
      name: 'Ana Souza',
      email: 'ANA@Example.com',
      password: 'NotUsedAnyMore123',
      acceptedTermsVersion: '2026-10',
    });
    expect(parsed).toEqual({
      name: 'Ana Souza',
      email: 'ana@example.com',
      acceptedTermsVersion: '2026-10',
    });
  });

  it('P2-S6: the terms version has at most 32 characters', () => {
    const base = { name: 'Ana Souza', email: 'ana@example.com' };
    expect(
      RegisterTrainerRequest.safeParse({ ...base, acceptedTermsVersion: 'v'.repeat(32) }).success,
    ).toBe(true);
    expect(
      RegisterTrainerRequest.safeParse({ ...base, acceptedTermsVersion: 'v'.repeat(33) }).success,
    ).toBe(false);
    expect(RegisterTrainerRequest.safeParse({ ...base, acceptedTermsVersion: '' }).success).toBe(
      false,
    );
  });

  it('P2-S4: the confirmation needs the token and a password of 10 to 128 characters', () => {
    expect(ConfirmRegistrationRequest.safeParse({ token: TOKEN }).success).toBe(false);
    expect(ConfirmRegistrationRequest.safeParse({ token: TOKEN, password: 'short' }).success).toBe(
      false,
    );
    expect(
      ConfirmRegistrationRequest.safeParse({ token: TOKEN, password: 'x'.repeat(129) }).success,
    ).toBe(false);
    expect(
      ConfirmRegistrationRequest.safeParse({ token: TOKEN, password: 'x'.repeat(10) }).success,
    ).toBe(true);
  });

  it('the preview needs only the token', () => {
    expect(RegistrationPreviewRequest.safeParse({ token: TOKEN }).success).toBe(true);
    expect(RegistrationPreviewRequest.safeParse({ token: 'short' }).success).toBe(false);
  });

  it('has the error code of a wrong terms version', () => {
    expect(ErrorCode.options).toContain('TERMS_VERSION_MISMATCH');
  });
});
