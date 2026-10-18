/**
 * Client-side validation of the plan form with the contracts schemas, mapped to pt-BR field messages.
 * The price input is pt-BR text ("300,00"); `parsePrice` turns it into centavos before the schema runs.
 */
import {
  CreateServicePlanRequest,
  UpdateServicePlanRequest,
  type ClientServicePlan,
  type ServicePlan,
} from '@personallife/contracts';
import type { ZodError } from 'zod';
import { t, type TranslationKey } from '../../i18n/index.ts';
import type { FieldErrors } from '../clients/validation.ts';
import { parsePrice } from '../../utils/money.ts';
import { formatPlanDate } from './format.ts';

const FIELD_MESSAGES: Record<string, TranslationKey> = {
  name: 'servicePlans.form.nameMin',
  description: 'servicePlans.form.descriptionMax',
  priceCents: 'servicePlans.form.priceInvalid',
  period: 'servicePlans.form.periodRequired',
};

function fieldErrors(error: ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? '');
    if (out[field]) continue;
    out[field] = FIELD_MESSAGES[field] ? t(FIELD_MESSAGES[field]) : t('form.requiredField');
  }
  return out;
}

export interface PlanFormValues {
  name: string;
  description: string;
  price: string;
  period: string;
}

export function readPlanForm(form: HTMLFormElement): PlanFormValues {
  const data = new FormData(form);
  const text = (key: string) => {
    const value = data.get(key);
    return typeof value === 'string' ? value : '';
  };
  return {
    name: text('name'),
    description: text('description'),
    price: text('price'),
    period: text('period'),
  };
}

type Result<T> = { ok: true; data: T } | { ok: false; errors: FieldErrors };

function toRequestInput(values: PlanFormValues) {
  const description = values.description.trim();
  return {
    name: values.name,
    description: description === '' ? null : description,
    priceCents: parsePrice(values.price) ?? Number.NaN,
    period: values.period === '' ? undefined : values.period,
  };
}

export function validateCreate(values: PlanFormValues): Result<CreateServicePlanRequest> {
  const parsed = CreateServicePlanRequest.safeParse(toRequestInput(values));
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, errors: fieldErrors(parsed.error) };
}

/** The PATCH sends only the fields that changed, with the `version` of the plan. */
export function validateUpdate(
  values: PlanFormValues,
  plan: ServicePlan,
): Result<UpdateServicePlanRequest> {
  const input = toRequestInput(values);
  const parsed = UpdateServicePlanRequest.safeParse({ ...input, version: plan.version });
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const data = parsed.data;
  const changes: UpdateServicePlanRequest = { version: plan.version };
  if (data.name !== undefined && data.name !== plan.name) changes.name = data.name;
  if (data.description !== undefined && data.description !== plan.description)
    changes.description = data.description;
  if (data.priceCents !== undefined && data.priceCents !== plan.priceCents)
    changes.priceCents = data.priceCents;
  if (data.period !== undefined && data.period !== plan.period) changes.period = data.period;
  return { ok: true, data: changes };
}

export interface AssignmentValues {
  planId: string;
  /** `YYYY-MM-DD`. */
  startsOn: string;
}

/**
 * The local checks of a client plan change, with the rules of the API (RN45, P2-A1, P2-A6). `today` is
 * `todayInPlanZone()`. The dates are `YYYY-MM-DD`, so a string comparison is a date comparison.
 */
export function validateAssignment(
  values: AssignmentValues,
  current: ClientServicePlan | null,
  plans: readonly ServicePlan[],
  today: string,
): FieldErrors {
  const errors: FieldErrors = {};
  if (!values.planId) errors.planId = t('servicePlans.client.planRequired');
  const { startsOn } = values;
  if (!startsOn) {
    errors.startsOn = t('servicePlans.client.startRequired');
    return errors;
  }
  if (startsOn > today) {
    errors.startsOn = t('servicePlans.client.startFuture');
    return errors;
  }
  if (!current) return errors;
  const plan = plans.find((option) => option.id === values.planId);
  const samePlan =
    plan !== undefined &&
    plan.id === current.planId &&
    plan.priceCents === current.priceCents &&
    plan.period === current.period;
  if (samePlan && startsOn !== current.startsOn) {
    errors.startsOn = t('servicePlans.client.samePlan', { date: formatPlanDate(current.startsOn) });
  } else if (!samePlan && startsOn < current.startsOn) {
    errors.startsOn = t('servicePlans.client.startBeforeCurrent', {
      date: formatPlanDate(current.startsOn),
    });
  }
  return errors;
}
