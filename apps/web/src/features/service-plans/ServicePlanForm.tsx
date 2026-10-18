import type {
  CreateServicePlanRequest,
  ServicePlan,
  UpdateServicePlanRequest,
} from '@personallife/contracts';
import type { FormEvent } from 'react';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';
import { t } from '../../i18n/index.ts';
import type { Telemetry } from '../../services/telemetry.ts';
import { useFormSubmit } from '../clients/useFormSubmit.ts';
import { useHydrated } from '../clients/useHydrated.ts';
import { formatPlainPriceInput } from '../../utils/money.ts';
import { PERIODS, periodLabel } from './format.ts';
import { readPlanForm, validateCreate, validateUpdate } from './validation.ts';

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
 * Create and edit form of a service plan (RN44). Uncontrolled inputs, validation with the contracts schemas
 * on submit, and the price in the pt-BR format ("300,00").
 */
export function ServicePlanForm(props: ServicePlanFormProps) {
  const hydrated = useHydrated();
  const submit = useFormSubmit(props.telemetry, `ServicePlanForm:${props.mode}`);
  const formRef = useFocusFirstInvalid(submit.fieldErrors);
  const plan = props.mode === 'edit' ? props.plan : null;
  const errors = submit.fieldErrors;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = readPlanForm(event.currentTarget);
    if (props.mode === 'create') {
      const parsed = validateCreate(values);
      if (!parsed.ok) {
        await submit.run(async () => undefined, parsed.errors);
        return;
      }
      const data = parsed.data;
      await submit.run(() => props.onSubmit(data));
      return;
    }
    const parsed = validateUpdate(values, props.plan);
    if (!parsed.ok) {
      await submit.run(async () => undefined, parsed.errors);
      return;
    }
    const data = parsed.data;
    await submit.run(() => props.onSubmit(data));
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
      <div className="flex flex-col gap-1">
        <label htmlFor="service-plan-description" className="text-sm font-medium text-text">
          {t('servicePlans.form.description')}
        </label>
        <textarea
          id="service-plan-description"
          name="description"
          rows={3}
          maxLength={500}
          defaultValue={plan?.description ?? ''}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={
            errors.description ? 'service-plan-description-error' : 'service-plan-description-hint'
          }
          className={`${FIELD_CLASS} py-2 ${errors.description ? 'border-danger' : 'border-border-strong'}`}
        />
        {errors.description ? (
          <p id="service-plan-description-error" className="text-sm text-danger">
            {errors.description}
          </p>
        ) : (
          <p id="service-plan-description-hint" className="text-sm text-text-muted">
            {t('servicePlans.form.descriptionHint')}
          </p>
        )}
      </div>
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
      <div className="flex flex-col gap-1">
        <label htmlFor="service-plan-period" className="text-sm font-medium text-text">
          {t('servicePlans.form.period')}
        </label>
        <select
          id="service-plan-period"
          name="period"
          required
          defaultValue={plan?.period ?? ''}
          aria-invalid={errors.period ? true : undefined}
          aria-describedby={errors.period ? 'service-plan-period-error' : undefined}
          className={`${FIELD_CLASS} ${errors.period ? 'border-danger' : 'border-border-strong'}`}
        >
          <option value="">{t('servicePlans.form.periodRequired')}</option>
          {PERIODS.map((period) => (
            <option key={period} value={period}>
              {periodLabel(period)}
            </option>
          ))}
        </select>
        {errors.period && (
          <p id="service-plan-period-error" className="text-sm text-danger">
            {errors.period}
          </p>
        )}
      </div>
      {submit.formError && (
        <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
          {submit.formError}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          type="submit"
          disabled={!hydrated}
          loading={submit.busy}
          loadingLabel={t('servicePlans.form.saving')}
        >
          {props.mode === 'create'
            ? t('servicePlans.form.submitCreate')
            : t('servicePlans.form.submitEdit')}
        </Button>
        <Button type="button" variant="ghost" onClick={props.onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
