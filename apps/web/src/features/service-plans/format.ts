/**
 * Period and date helpers of the service plans. The money helpers (centavos, pt-BR) are in
 * `utils/money.ts`, the one money module of the PWA.
 */
import { CLIENT_SERVICE_PLAN_TIME_ZONE, ServicePlanPeriod } from '@personallife/contracts';
import { t } from '../../i18n/index.ts';
import { formatPrice } from '../../utils/money.ts';

export const PERIODS: readonly ServicePlanPeriod[] = ServicePlanPeriod.options;

export function periodLabel(period: ServicePlanPeriod): string {
  return t(`servicePlans.period${period}`);
}

/** "R$ 300,00 · Mensal". */
export function priceLabel(cents: number, period: ServicePlanPeriod): string {
  return t('servicePlans.pricePerPeriod', {
    price: formatPrice(cents),
    period: periodLabel(period),
  });
}

/** "Nenhum cliente neste plano", "1 cliente neste plano", "2 clientes neste plano" (P2-W18). */
export function clientsCountLabel(count: number): string {
  if (count === 0) return t('servicePlans.clientsCountNone');
  if (count === 1) return t('servicePlans.clientsCountOne');
  return t('servicePlans.clientsCountMany', { count });
}

/** The text of the status region of the plan list: the number of plans that the list shows (P2-W13). */
export function resultsLabel(count: number, hasMore: boolean): string {
  if (hasMore) return t('servicePlans.resultsMore', { count });
  if (count === 0) return t('servicePlans.resultsNone');
  if (count === 1) return t('servicePlans.resultsOne');
  return t('servicePlans.resultsMany', { count });
}

/** The label class of a required field: the red "*" after the text, as `Input` does. */
export const REQUIRED_LABEL = "after:ml-0.5 after:text-danger after:content-['*']";

const DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: CLIENT_SERVICE_PLAN_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** RN47: today in `America/Sao_Paulo` as `YYYY-MM-DD` (the default start of a new client plan). */
export function todayInPlanZone(now: Date = new Date()): string {
  const parts = DAY.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** `YYYY-MM-DD` -> "18/10/2026". The date has no time, so no time zone shift applies. */
export function formatPlanDate(iso: string): string {
  const [year, month, day] = iso.split('-');
  return year && month && day ? `${day}/${month}/${year}` : iso;
}
