/**
 * Money, period, and date helpers of the service plans (section 8.1: money is an integer in centavos).
 * The PWA shows money with `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })` and reads
 * a price in the pt-BR format ("300,00", "1.234,56").
 */
import {
  CLIENT_SERVICE_PLAN_TIME_ZONE,
  PriceCents,
  ServicePlanPeriod,
} from '@personallife/contracts';
import { t } from '../../i18n/index.ts';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const PERIODS: readonly ServicePlanPeriod[] = ServicePlanPeriod.options;

/** 30000 -> "R$ 300,00" (with the non-breaking space of the pt-BR locale). */
export function formatBRL(cents: number): string {
  return BRL.format(cents / 100);
}

/** 30000 -> "300,00": the value of the price input of the edit form. */
export function centsToInput(cents: number): string {
  const reais = Math.trunc(cents / 100);
  const rest = String(cents % 100).padStart(2, '0');
  return `${String(reais)},${rest}`;
}

/** Digits with dots for the thousands, or digits only; then an optional comma and one or two digits. */
const PT_BR_PRICE = /^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/;

/**
 * Reads a pt-BR price ("300", "300,5", "300,00", "1.234,56", "R$ 300,00") as centavos. Returns null for
 * any other text and for a value outside `PriceCents` (0 to R$ 100.000,00).
 */
export function parseBRL(text: string): number | null {
  const compact = text.replace(/^\s*R\$\s*/, '').replace(/\s/g, '');
  const match = PT_BR_PRICE.exec(compact);
  if (!match) return null;
  const [whole = '0', fraction = ''] = compact.split(',');
  const cents = Number(whole.replace(/\./g, '')) * 100 + Number(fraction.padEnd(2, '0') || '0');
  return PriceCents.safeParse(cents).success ? cents : null;
}

export function periodLabel(period: ServicePlanPeriod): string {
  return t(`servicePlans.period${period}`);
}

/** "R$ 300,00 · Mensal". */
export function priceLabel(cents: number, period: ServicePlanPeriod): string {
  return t('servicePlans.pricePerPeriod', { price: formatBRL(cents), period: periodLabel(period) });
}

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
