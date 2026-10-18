/**
 * Client-side validation with the contracts schemas. Maps Zod issues to pt-BR field messages.
 */
import {
  ConfirmRegistrationRequest,
  LoginRequest,
  PasswordResetConfirm,
  PasswordResetRequest,
  RegisterTrainerRequest,
} from '@personallife/contracts';
import type { ZodError, ZodType } from 'zod';
import { t, type TranslationKey } from '../../i18n/index.ts';

export type FieldErrors = Record<string, string>;

const FIELD_MESSAGES: Record<string, TranslationKey> = {
  email: 'form.emailInvalid',
  password: 'form.passwordMin',
  newPassword: 'form.passwordMin',
  name: 'form.nameMin',
  tenantName: 'form.nameMin',
  acceptedTermsVersion: 'form.acceptTermsRequired',
};

export function issuesToFieldErrors(error: ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? '');
    if (out[field]) continue;
    if (field === 'password' && issue.code === 'too_big') out[field] = t('form.passwordMax');
    else out[field] = FIELD_MESSAGES[field] ? t(FIELD_MESSAGES[field]) : t('form.requiredField');
  }
  return out;
}

export function validate<T>(
  schema: ZodType<T>,
  input: unknown,
): { ok: true; data: T } | { ok: false; errors: FieldErrors } {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  return { ok: false, errors: issuesToFieldErrors(parsed.error) };
}

export const LoginForm = LoginRequest;
export const RegisterForm = RegisterTrainerRequest;
export const ResetRequestForm = PasswordResetRequest;
export const ResetConfirmForm = PasswordResetConfirm;
/** Wave C: the confirmation page sends the token of the link and the password that the person chooses. */
export const ConfirmPasswordForm = ConfirmRegistrationRequest;

/**
 * Version of the terms the sign-up form accepts. Keep in sync with the API seed. P2-S6: the API answers
 * 409 `TERMS_VERSION_MISMATCH` when the platform has a newer version; the form asks for a reload.
 */
export const TERMS_VERSION = '2026-10';

/** Reads the fields of a form element into a plain object. */
export function formValues(form: HTMLFormElement): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const [key, value] of new FormData(form).entries()) {
    if (typeof value === 'string') out[key] = value;
  }
  for (const el of Array.from(form.elements)) {
    if (el instanceof HTMLInputElement && el.type === 'checkbox') out[el.name] = el.checked;
  }
  return out;
}
