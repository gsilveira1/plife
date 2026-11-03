import type { Client, CreateClientRequest, UpdateClientRequest } from '@personallife/contracts';
import type { FormEvent } from 'react';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';
import { t } from '../../i18n/index.ts';
import type { Telemetry } from '../../services/telemetry.ts';
import { isHttpError } from '../../services/http.ts';
import { MODALITIES, modalityLabel } from './labels.ts';
import { PlanLimitNotice } from './PlanLimitNotice.tsx';
import { useFormSubmit } from './useFormSubmit.ts';
import { useHydrated } from './useHydrated.ts';
import {
  CreateClientForm,
  UpdateClientForm,
  createInput,
  updateInput,
  validate,
} from './validation.ts';

export type ClientFormProps =
  | {
      mode: 'create';
      telemetry: Telemetry;
      onSubmit: (data: CreateClientRequest) => Promise<void>;
      onCancel: () => void;
    }
  | {
      mode: 'edit';
      telemetry: Telemetry;
      client: Client;
      onSubmit: (data: UpdateClientRequest) => Promise<void>;
      onCancel: () => void;
    };

function SelectField({
  name,
  label,
  hint,
  error,
  required,
  defaultValue,
  children,
}: {
  name: string;
  label: string;
  hint?: string;
  error?: string | undefined;
  required?: boolean;
  defaultValue?: string;
  children: React.ReactNode;
}) {
  const id = `client-${name}`;
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>
      <select
        id={id}
        name={name}
        required={required}
        defaultValue={defaultValue ?? ''}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`min-h-12 rounded-card border bg-surface-raised px-3 text-base text-text ${error ? 'border-danger' : 'border-border-strong'}`}
      >
        {children}
      </select>
      {hint && !error && (
        <p id={`${id}-hint`} className="text-sm text-text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Create and edit form of a client. Uncontrolled inputs, validation with the contracts schemas on submit,
 * submit disabled until hydration. `PLAN_LIMIT_REACHED` (RN36) shows the limit and a link to the plans.
 */
export function ClientForm(props: ClientFormProps) {
  const hydrated = useHydrated();
  const submit = useFormSubmit(props.telemetry, `ClientForm:${props.mode}`);
  const formRef = useFocusFirstInvalid(submit.fieldErrors);
  const client = props.mode === 'edit' ? props.client : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (props.mode === 'create') {
      const parsed = validate(CreateClientForm, createInput(form));
      if (!parsed.ok) {
        await submit.run(async () => undefined, parsed.errors);
        return;
      }
      const data = parsed.data;
      await submit.run(() => props.onSubmit(data));
      return;
    }
    const parsed = validate(UpdateClientForm, updateInput(form, props.client.version));
    if (!parsed.ok) {
      await submit.run(async () => undefined, parsed.errors);
      return;
    }
    const data = parsed.data;
    await submit.run(() => props.onSubmit(data));
  }

  const planLimit = isHttpError(submit.problem, 'PLAN_LIMIT_REACHED') ? submit.problem : null;

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex max-w-xl flex-col gap-4">
      <Input
        name="name"
        label={t('clients.form.name')}
        autoComplete="off"
        required
        maxLength={120}
        defaultValue={client?.name ?? ''}
        error={submit.fieldErrors.name}
      />
      <Input
        name="phone"
        label={t('clients.form.phone')}
        type="tel"
        inputMode="tel"
        autoComplete="off"
        hint={t('clients.form.phoneHint')}
        defaultValue={client?.phone ?? ''}
        error={submit.fieldErrors.phone}
      />
      <Input
        name="birthDate"
        label={t('clients.form.birthDate')}
        type="date"
        defaultValue={client?.birthDate ?? ''}
        error={submit.fieldErrors.birthDate}
      />
      <SelectField
        name="sex"
        label={t('clients.form.sex')}
        hint={t('clients.form.sexHint')}
        defaultValue={client?.sex ?? ''}
        error={submit.fieldErrors.sex}
      >
        <option value="">{t('clients.form.sexUnset')}</option>
        <option value="FEMALE">{t('clients.form.sexFEMALE')}</option>
        <option value="MALE">{t('clients.form.sexMALE')}</option>
      </SelectField>
      <Input
        name="goal"
        label={t('clients.form.goal')}
        maxLength={500}
        defaultValue={client?.goal ?? ''}
        error={submit.fieldErrors.goal}
      />
      {props.mode === 'edit' && (
        <SelectField
          name="paymentStatus"
          label={t('clients.form.paymentStatus')}
          hint={t('clients.form.paymentStatusHint')}
          defaultValue={client?.paymentStatus ?? 'CURRENT'}
          error={submit.fieldErrors.paymentStatus}
        >
          <option value="CURRENT">{t('clients.paymentStatus_CURRENT')}</option>
          <option value="OVERDUE">{t('clients.paymentStatus_OVERDUE')}</option>
        </SelectField>
      )}
      {props.mode === 'create' && (
        <>
          <SelectField
            name="modality"
            label={t('clients.form.modality')}
            hint={t('clients.form.modalityHint')}
            required
            error={submit.fieldErrors.modality}
          >
            <option value="">{t('clients.form.modalityRequired')}</option>
            {MODALITIES.map((m) => (
              <option key={m} value={m}>
                {modalityLabel(m)}
              </option>
            ))}
          </SelectField>
          <Input
            name="pin"
            label={t('clients.form.pin')}
            type="password"
            inputMode="numeric"
            autoComplete="off"
            pattern="[0-9]{6}"
            maxLength={6}
            revealable
            hint={t('clients.form.pinHint')}
            error={submit.fieldErrors.pin}
          />
        </>
      )}
      {planLimit && <PlanLimitNotice problem={planLimit} />}
      {!planLimit && submit.formError && (
        <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
          {submit.formError}
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          type="submit"
          size="lg"
          disabled={!hydrated}
          loading={submit.busy}
          loadingLabel={
            props.mode === 'create' ? t('clients.form.creating') : t('clients.form.saving')
          }
        >
          {props.mode === 'create' ? t('clients.form.createAction') : t('clients.form.saveAction')}
        </Button>
        <Button type="button" variant="ghost" size="lg" onClick={props.onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
