import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import type { PlatformConfig } from '@personallife/contracts';
import { Plan, UpdatePlatformConfigRequest } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { useSubmit } from '../auth/useSubmit.ts';
import type { FieldErrors } from '../auth/validation.ts';
import { adminApi } from './api.ts';
import { FormError, LoadError } from './fields.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';

type Limits = Record<Plan, string>;

function toLimits(config: PlatformConfig): Limits {
  const out = {} as Limits;
  for (const plan of Plan.options) {
    const value = config.planLimits[plan];
    out[plan] = value === null ? '' : String(value);
  }
  return out;
}

/** Parses the form; an empty limit means `null` (no limit, RN37). */
export function parseConfigForm(
  limits: Limits,
  termsVersion: string,
): { ok: true; data: UpdatePlatformConfigRequest } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const planLimits = {} as PlatformConfig['planLimits'];
  for (const plan of Plan.options) {
    const raw = limits[plan].trim();
    if (raw === '') {
      planLimits[plan] = null;
      continue;
    }
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 0) errors[plan] = t('adminConsole.configLimitInvalid');
    planLimits[plan] = value;
  }
  if (termsVersion.trim() === '') errors['termsVersion'] = t('adminConsole.configTermsRequired');
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  // Patch 2: without `planPrices`, the API keeps the stored prices.
  const parsed = UpdatePlatformConfigRequest.safeParse({
    planLimits,
    termsVersion: termsVersion.trim(),
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[issue.path.length - 1] ?? 'termsVersion');
      errors[field] = t('adminConsole.configLimitInvalid');
    }
    return { ok: false, errors };
  }
  return { ok: true, data: parsed.data };
}

function ConfigForm({ initial }: { initial: PlatformConfig }) {
  const container = getContainer();
  const api = adminApi(container.http);
  const [limits, setLimits] = useState<Limits>(() => toLimits(initial));
  const [termsVersion, setTermsVersion] = useState(initial.termsVersion);
  const submit = useSubmit(container.telemetry, 'admin.config');
  const formRef = useFocusFirstInvalid(submit.fieldErrors);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseConfigForm(limits, termsVersion);
    if (!parsed.ok) {
      await submit.run(async () => undefined, parsed.errors);
      return;
    }
    const ok = await submit.run(async () => {
      const saved = await api.saveConfig(parsed.data);
      container.queryClient.setQueryData(['admin', 'config'], saved);
      setLimits(toLimits(saved));
      setTermsVersion(saved.termsVersion);
    });
    if (ok) container.uiStore.getState().pushToast(t('adminConsole.configSaved'), 'success');
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex max-w-lg flex-col gap-4">
      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-semibold text-text">
          {t('adminConsole.configLimits')}
        </legend>
        {Plan.options.map((plan) => (
          <Input
            key={plan}
            name={plan}
            label={plan}
            inputMode="numeric"
            value={limits[plan]}
            onChange={(e) => setLimits({ ...limits, [plan]: e.target.value })}
            hint={t('adminConsole.configLimitHint')}
            error={submit.fieldErrors[plan]}
          />
        ))}
      </fieldset>
      <Input
        name="termsVersion"
        label={t('adminConsole.configTermsVersion')}
        value={termsVersion}
        onChange={(e) => setTermsVersion(e.target.value)}
        required
        error={submit.fieldErrors['termsVersion']}
      />
      <FormError message={submit.formError} />
      <Button type="submit" loading={submit.busy}>
        {t('common.save')}
      </Button>
    </form>
  );
}

/** RN37: plan limits and the terms version, editable without a deploy. */
export function ConfigPage() {
  const api = adminApi(getContainer().http);
  const config = useQuery({ queryKey: ['admin', 'config'], queryFn: api.config });
  return (
    <>
      <PageHeader
        title={t('adminConsole.configTitle')}
        subtitle={t('adminConsole.configSubtitle')}
      />
      {config.isPending && <Skeleton lines={5} />}
      {config.isError && (
        <LoadError
          message={t('adminConsole.loadError')}
          onRetry={() => void config.refetch()}
          retryLabel={t('common.retry')}
        />
      )}
      {config.data && <ConfigForm initial={config.data} />}
    </>
  );
}
