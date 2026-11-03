/**
 * Client-side validation of the client forms with the contracts schemas, mapped to pt-BR field messages.
 * The inputs are uncontrolled; the form reads them on submit and normalizes empty strings.
 */
import {
  CreateClientRequest,
  Pin,
  SetPinRequest,
  UpdateClientRequest,
} from '@personallife/contracts';
import type { ZodError, ZodType } from 'zod';
import { t, type TranslationKey } from '../../i18n/index.ts';
import { formValues } from '../auth/validation.ts';

export type FieldErrors = Record<string, string>;

const FIELD_MESSAGES: Record<string, TranslationKey> = {
  name: 'clients.form.nameMin',
  phone: 'clients.form.phoneInvalid',
  birthDate: 'clients.form.birthDateInvalid',
  goal: 'clients.form.goalMax',
  modality: 'clients.form.modalityRequired',
  pin: 'clients.form.pinInvalid',
};

export function issuesToFieldErrors(error: ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? '');
    if (out[field]) continue;
    if (field === 'name' && issue.code === 'too_big') out[field] = t('clients.form.nameMax');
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

/** Form values of the create form: empty strings become "absent" so the optional fields validate. */
export function createInput(form: HTMLFormElement): unknown {
  const values = formValues(form);
  const text = (key: string): string | undefined => {
    const value = values[key];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
  };
  return {
    name: text('name') ?? '',
    phone: text('phone'),
    birthDate: text('birthDate'),
    sex: text('sex'),
    goal: text('goal'),
    modality: text('modality'),
    pin: text('pin'),
  };
}

/** Form values of the edit form: empty strings become `null`, so the API clears the field. */
export function updateInput(form: HTMLFormElement, version: number): unknown {
  const values = formValues(form);
  const text = (key: string): string | null => {
    const value = values[key];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
  };
  const paymentStatus = values['paymentStatus'];
  return {
    name: text('name') ?? '',
    phone: text('phone'),
    birthDate: text('birthDate'),
    sex: text('sex'),
    goal: text('goal'),
    paymentStatus:
      typeof paymentStatus === 'string' && paymentStatus.trim() !== ''
        ? paymentStatus.trim()
        : undefined,
    version,
  };
}

export const CreateClientForm = CreateClientRequest;
export const UpdateClientForm = UpdateClientRequest;
export const SetPinForm = SetPinRequest;
export const PinSchema = Pin;
