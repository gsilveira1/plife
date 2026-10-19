import type {
  CreateServicePlanRequest,
  ServicePlan,
  UpdateServicePlanRequest,
} from '@personallife/contracts';
import { useMemo, type FormEvent } from 'react';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';
import { t } from '../../i18n/index.ts';
import type { Telemetry } from '../../services/telemetry.ts';
import { useFormSubmit } from '../clients/useFormSubmit.ts';
import { useHydrated } from '../clients/useHydrated.ts';
import { formatPlainPriceInput } from '../../utils/money.ts';
import type { FieldErrors } from '../clients/validation.ts';
import { PERIODS, REQUIRED_LABEL, periodLabel } from './format.ts';
import { readPlanForm, validateCreate, validateUpdate, type PlanFormValues } from './validation.ts';

export type ServicePlanFormProps =
  | {
      mode: 'create';
      telemetry: Telemetry;
      onSubmit: (data: CreateServicePlanRequest) => Promise<void>;
      onCancel: () => void;
    }
  | {
      mode: 'edit';
      telemetry: Telemetry;
      plan: ServicePlan;
      onSubmit: (data: UpdateServicePlanRequest) => Promise<void>;
      onCancel: () => void;
    };

const FIELD_CLASS = 'min-h-12 rounded-card border bg-surface-raised px-3 text-base text-text';

/**
 * Checks the values of the form with the contract of the mode. Returns the field errors, or the call
 * that sends the request.
 */
function planSubmission(
  props: ServicePlanFormProps,
  values: PlanFormValues,
): { ok: false; errors: FieldErrors } | { ok: true; send: () => Promise<void> } {
  if (props.mode === 'create') {
    const parsed = validateCreate(values);
    if (!parsed.ok) return parsed;
    const data = parsed.data;
    return { ok: true, send: () => props.onSubmit(data) };
  }
  const parsed = validateUpdate(values, props.plan);
  if (!parsed.ok) return parsed;
  const data = parsed.data;
  return { ok: true, send: () => props.onSubmit(data) };
}

/** The optional description, with its hint or its error. */
function DescriptionField({ defaultValue, error }: { defaultValue: string; error?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor="service-plan-description" className="text-sm font-medium text-text">
        {t('servicePlans.form.description')}
      </label>
      <textarea
        id="service-plan-description"
        name="description"
        rows={3}
        maxLength={500}
        defaultValue={defaultValue}
        aria-invalid={error ? true : undefined}
        aria-describedby={
          error ? 'service-plan-description-error' : 'service-plan-description-hint'
        }
        className={`${FIELD_CLASS} py-2 ${error ? 'border-danger' : 'border-border-strong'}`}
      />
      {error ? (
        <p id="service-plan-description-error" className="text-sm text-danger">
          {error}
        </p>
      ) : (
        <p id="service-plan-description-hint" className="text-sm text-text-muted">
          {t('servicePlans.form.descriptionHint')}
        </p>
      )}
    </div>
  );
}

/** The billing period (RN44). */
function PeriodField({ defaultValue, error }: { defaultValue: string; error?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label
        htmlFor="service-plan-period"
        className={`text-sm font-medium text-text ${REQUIRED_LABEL}`}
      >
        {t('servicePlans.form.period')}
      </label>
      <select
        id="service-plan-period"
        name="period"
        required
        defaultValue={defaultValue}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'service-plan-period-error' : undefined}
        className={`${FIELD_CLASS} ${error ? 'border-danger' : 'border-border-strong'}`}
      >
        <option value="">{t('servicePlans.form.periodPlaceholder')}</option>
        {PERIODS.map((period) => (
          <option key={period} value={period}>
            {periodLabel(period)}
          </option>
        ))}
      </select>
      {error && (
        <p id="service-plan-period-error" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

interface PlanFormFooterProps {
  mode: ServicePlanFormProps['mode'];
  hydrated: boolean;
  busy: boolean;
  formError: string | null;
  onCancel: () => void;
}

/** The form error, the submit button, and the cancel button. */
function PlanFormFooter({ mode, hydrated, busy, formError, onCancel }: PlanFormFooterProps) {
  return (
    <>
      {formError && (
        <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
          {formError}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          type="submit"
          disabled={!hydrated}
          loading={busy}
          loadingLabel={t('servicePlans.form.saving')}
        >
          {mode === 'create'
            ? t('servicePlans.form.submitCreate')
            : t('servicePlans.form.submitEdit')}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </>
  );
}

type FormSubmit = ReturnType<typeof useFormSubmit>;

/**
 * P2-W20: the 409 `CONFLICT` of a create or a rename is a taken name (unique in the tenant, RN44). Show it
 * on the name field, not as a general form error.
 */
function usePlanErrors(submit: FormSubmit): { fieldErrors: FieldErrors; formError: string | null } {
  const { fieldErrors, formError, problem } = submit;
  return useMemo(
    () =>
      problem?.code === 'CONFLICT'
        ? {
            fieldErrors: { ...fieldErrors, name: t('servicePlans.form.nameTaken') },
            formError: null,
          }
        : { fieldErrors, formError },
    [fieldErrors, formError, problem],
  );
}

/**
 * Create and edit form of a service plan (RN44). Uncontrolled inputs, validation with the contracts schemas
 * on submit, and the price in the pt-BR format ("300,00").
 */
export function ServicePlanForm(props: ServicePlanFormProps) {
  const hydrated = useHydrated();
  const submit = useFormSubmit(props.telemetry, `ServicePlanForm:${props.mode}`);
  const { fieldErrors: errors, formError } = usePlanErrors(submit);
  const formRef = useFocusFirstInvalid(errors);
  const plan = props.mode === 'edit' ? props.plan : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = planSubmission(props, readPlanForm(event.currentTarget));
    if (!result.ok) {
      await submit.run(async () => undefined, result.errors);
      return;
    }
    await submit.run(result.send);
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex max-w-xl flex-col gap-4">
      <Input
        name="name"
        label={t('servicePlans.form.name')}
        autoComplete="off"
        required
        maxLength={80}
        defaultValue={plan?.name ?? ''}
        error={errors.name}
      />
      <DescriptionField defaultValue={plan?.description ?? ''} error={errors.description} />
      <Input
        name="price"
        label={t('servicePlans.form.price')}
        inputMode="decimal"
        autoComplete="off"
        required
        hint={plan ? t('servicePlans.form.priceChangeNote') : t('servicePlans.form.priceHint')}
        defaultValue={plan ? formatPlainPriceInput(plan.priceCents) : ''}
        error={errors.priceCents}
      />
      <PeriodField defaultValue={plan?.period ?? ''} error={errors.period} />
      <PlanFormFooter
        mode={props.mode}
        hydrated={hydrated}
        busy={submit.busy}
        formError={formError}
        onCancel={props.onCancel}
      />
    </form>
  );
}
