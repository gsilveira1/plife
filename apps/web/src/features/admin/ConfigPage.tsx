import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import type {
  PlatformConfig,
  WhatsappByPlan,
  WhatsappPlatformConfig,
} from '@personallife/contracts';
import {
  DEFAULT_WHATSAPP_BY_PLAN,
  Plan,
  UpdatePlatformConfigRequest,
} from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, type TranslationKey } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { formatPriceInput, parsePriceInput, type PriceParseError } from '../../utils/money.ts';
import { useSubmit } from '../auth/useSubmit.ts';
import type { FieldErrors } from '../auth/validation.ts';
import { adminApi } from './api.ts';
import { Checkbox, FormError, LoadError } from './fields.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';

type Limits = Record<Plan, string>;
/** The text of each price field, in pt-BR reais ("49,90"). */
type Prices = Record<Plan, string>;

const PRICE_ERRORS: Record<PriceParseError, TranslationKey> = {
  invalid: 'adminConsole.configPriceInvalid',
  negative: 'adminConsole.configPriceNegative',
  tooLarge: 'adminConsole.configPriceTooLarge',
};

/** The field error key of the price of `plan`. */
export const priceField = (plan: Plan) => `price.${plan}`;

function toLimits(config: PlatformConfig): Limits {
  const out = {} as Limits;
  for (const plan of Plan.options) {
    const value = config.planLimits[plan];
    out[plan] = value === null ? '' : String(value);
  }
  return out;
}

function toPrices(config: PlatformConfig): Prices {
  const out = {} as Prices;
  for (const plan of Plan.options) out[plan] = formatPriceInput(config.planPrices[plan]);
  return out;
}

/** Parses the price fields (RN43); an empty price means `null` ("a definir"). */
function parsePrices(prices: Prices, errors: FieldErrors): PlatformConfig['planPrices'] {
  const planPrices = {} as PlatformConfig['planPrices'];
  for (const plan of Plan.options) {
    const result = parsePriceInput(prices[plan]);
    if (result.ok) planPrices[plan] = result.cents;
    else errors[priceField(plan)] = t(PRICE_ERRORS[result.reason]);
  }
  return planPrices;
}

/** Parses the form; an empty limit means `null` (no limit, RN37). */
export function parseConfigForm(
  limits: Limits,
  termsVersion: string,
  prices: Prices,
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
  const planPrices = parsePrices(prices, errors);
  if (termsVersion.trim() === '') errors['termsVersion'] = t('adminConsole.configTermsRequired');
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  // Patch 2: the page always sends the prices. Without `planPrices`, the API keeps the stored prices.
  const parsed = UpdatePlatformConfigRequest.safeParse({
    planLimits,
    termsVersion: termsVersion.trim(),
    planPrices,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[issue.path.length - 1] ?? 'termsVersion');
      if (issue.path[0] === 'planPrices') {
        errors[priceField(field as Plan)] = t('adminConsole.configPriceInvalid');
      } else {
        errors[field] = t('adminConsole.configLimitInvalid');
      }
    }
    return { ok: false, errors };
  }
  return { ok: true, data: parsed.data };
}

/**
 * The API names a refused field with its path ("planPrices.START"), and `useSubmit` keeps the first
 * segment. No input has that name, so the form shows the error as a form error and does not hide it.
 */
function serverFieldError(errors: FieldErrors): string | null {
  if (errors['planPrices']) return t('adminConsole.configPriceInvalid');
  if (errors['planLimits']) return t('adminConsole.configLimitInvalid');
  return null;
}

function ConfigForm({ initial }: { initial: PlatformConfig }) {
  const container = getContainer();
  const api = adminApi(container.http);
  const [limits, setLimits] = useState<Limits>(() => toLimits(initial));
  const [prices, setPrices] = useState<Prices>(() => toPrices(initial));
  const [termsVersion, setTermsVersion] = useState(initial.termsVersion);
  const submit = useSubmit(container.telemetry, 'admin.config');
  const formRef = useFocusFirstInvalid(submit.fieldErrors);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseConfigForm(limits, termsVersion, prices);
    if (!parsed.ok) {
      await submit.run(async () => undefined, parsed.errors);
      return;
    }
    const ok = await submit.run(async () => {
      const saved = await api.saveConfig(parsed.data);
      container.queryClient.setQueryData(['admin', 'config'], saved);
      setLimits(toLimits(saved));
      setPrices(toPrices(saved));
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
      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-semibold text-text">
          {t('adminConsole.configPrices')}
        </legend>
        {Plan.options.map((plan) => (
          <Input
            key={plan}
            name={priceField(plan)}
            label={t('adminConsole.configPriceLabel', { plan })}
            inputMode="decimal"
            autoComplete="off"
            value={prices[plan]}
            onChange={(e) => setPrices({ ...prices, [plan]: e.target.value })}
            hint={t('adminConsole.configPriceHint')}
            error={submit.fieldErrors[priceField(plan)]}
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
      <FormError message={submit.formError ?? serverFieldError(submit.fieldErrors)} />
      <Button type="submit" loading={submit.busy}>
        {t('common.save')}
      </Button>
    </form>
  );
}

function WhatsappConfigForm({ initial }: { initial: Partial<WhatsappPlatformConfig> }) {
  const container = getContainer();
  const api = adminApi(container.http);
  const [byPlan, setByPlan] = useState<WhatsappByPlan>(() => ({
    ...DEFAULT_WHATSAPP_BY_PLAN,
    ...(initial.whatsappByPlan ?? {}),
  }));
  const [price, setPrice] = useState<string>(() =>
    formatPriceInput(initial.whatsappPriceCents ?? null),
  );
  const submit = useSubmit(container.telemetry, 'admin.whatsapp.config');
  const formRef = useFocusFirstInvalid(submit.fieldErrors);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedPrice = parsePriceInput(price);
    if (!parsedPrice.ok) {
      await submit.run(async () => undefined, {
        whatsappPrice: t(PRICE_ERRORS[parsedPrice.reason]),
      });
      return;
    }
    const ok = await submit.run(async () => {
      const saved = await api.saveWhatsappConfig({
        whatsappByPlan: byPlan,
        whatsappPriceCents: parsedPrice.cents,
      });
      container.queryClient.setQueryData(['admin', 'whatsapp-config'], saved);
      setByPlan(saved.whatsappByPlan);
      setPrice(formatPriceInput(saved.whatsappPriceCents));
    });
    if (ok) {
      container.uiStore.getState().pushToast(t('adminConsole.whatsappConfigSaved'), 'success');
    }
  }

  return (
    <section aria-labelledby="whatsapp-config-title" className="mt-8 border-t border-border pt-6">
      <h2 id="whatsapp-config-title" className="text-lg font-semibold text-text">
        {t('adminConsole.whatsappConfigTitle')}
      </h2>
      <p className="mt-1 text-sm text-text-muted">{t('adminConsole.whatsappConfigSubtitle')}</p>
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        noValidate
        className="mt-4 flex max-w-lg flex-col gap-4"
      >
        <fieldset className="flex flex-col gap-3">
          <legend className="text-sm font-semibold text-text">
            {t('adminConsole.whatsappByPlanLegend')}
          </legend>
          {Plan.options.map((plan) => (
            <Checkbox
              key={plan}
              name={`whatsapp.${plan}`}
              label={t('adminConsole.whatsappPlanLabel', { plan })}
              checked={byPlan[plan]}
              onChange={(checked) => setByPlan({ ...byPlan, [plan]: checked })}
            />
          ))}
        </fieldset>
        <Input
          name="whatsappPrice"
          label={t('adminConsole.whatsappPriceLabel')}
          inputMode="decimal"
          autoComplete="off"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          hint={t('adminConsole.whatsappPriceHint')}
          error={submit.fieldErrors['whatsappPrice']}
        />
        <FormError message={submit.formError} />
        <Button type="submit" variant="secondary" loading={submit.busy}>
          {t('adminConsole.whatsappSaveAction')}
        </Button>
      </form>
    </section>
  );
}

function WhatsappConfigSection() {
  const api = adminApi(getContainer().http);
  const whatsappConfig = useQuery({
    queryKey: ['admin', 'whatsapp-config'],
    queryFn: async () => {
      try {
        return await api.whatsappConfig();
      } catch {
        return {
          whatsappByPlan: { ...DEFAULT_WHATSAPP_BY_PLAN },
          whatsappPriceCents: null,
        };
      }
    },
  });

  if (whatsappConfig.isPending) {
    return (
      <section aria-labelledby="whatsapp-config-title" className="mt-8 border-t border-border pt-6">
        <Skeleton lines={4} />
      </section>
    );
  }

  const initialData = whatsappConfig.data ?? {
    whatsappByPlan: { ...DEFAULT_WHATSAPP_BY_PLAN },
    whatsappPriceCents: null,
  };
  return <WhatsappConfigForm initial={initialData} />;
}

/** RN37 and RN43: the plan limits, the plan prices, and the terms version, editable without a deploy. */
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
      {config.data && (
        <>
          <ConfigForm initial={config.data} />
          <WhatsappConfigSection />
        </>
      )}
    </>
  );
}
