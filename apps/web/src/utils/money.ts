/**
 * Money in the PWA (patch 2, section 8.1): the API sends an integer of centavos (BRL). The PWA shows it
 * with `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })` and reads the pt-BR text
 * of a price field ("49,90", "1.234,56"). The platform plan prices (admin config) and the service plans of
 * the trainer use this one module (finding R-A12).
 */
import { PriceCents } from '@personallife/contracts';
import { t } from '../i18n/index.ts';

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const plain = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Groups of three digits with ".", or digits with no group. Then an optional "," and 1 or 2 digits. */
const PT_BR_AMOUNT = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/;

export type PriceParseError = 'invalid' | 'negative' | 'tooLarge';
export type PriceParseResult =
  { ok: true; cents: number | null } | { ok: false; reason: PriceParseError };

/** Reads the centavos of a pt-BR amount of reais, without the "R$" prefix. */
function centsOf(text: string): PriceParseResult {
  if (text.startsWith('-')) {
    return PT_BR_AMOUNT.test(text.slice(1).trim())
      ? { ok: false, reason: 'negative' }
      : { ok: false, reason: 'invalid' };
  }
  const match = PT_BR_AMOUNT.exec(text);
  if (!match) return { ok: false, reason: 'invalid' };
  const reais = BigInt(match[1]!.replace(/\./g, ''));
  const centavos = BigInt((match[2] ?? '').padEnd(2, '0'));
  const total = reais * 100n + centavos;
  // The contract gives the maximum (R$ 100.000,00); BigInt keeps a very long text exact.
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) return { ok: false, reason: 'tooLarge' };
  const cents = Number(total);
  if (!PriceCents.safeParse(cents).success) return { ok: false, reason: 'tooLarge' };
  return { ok: true, cents };
}

/**
 * Reads a pt-BR price field that can stay empty (the platform plan prices). The optional "R$" prefix is
 * accepted. The result is in centavos. An empty field means `null` (not decided yet).
 */
export function parsePriceInput(raw: string): PriceParseResult {
  if (raw.trim() === '') return { ok: true, cents: null };
  return centsOf(raw.trim().replace(/^R\$\s*/, ''));
}

/**
 * Reads a required pt-BR price (the service plans) with the same rules as `parsePriceInput`: "300",
 * "300,5", "1.234,56", "R$ 300,00". A space inside the digits ("4 9") is invalid. Returns null for an
 * empty text, an invalid text, and a value outside `PriceCents`.
 */
export function parsePrice(text: string): number | null {
  const result = parsePriceInput(text);
  return result.ok ? result.cents : null;
}

/** The text of a price field: "1.234,56" for 123456, "" for null. `parsePriceInput` reads it back. */
export function formatPriceInput(cents: number | null): string {
  return cents === null ? '' : plain.format(cents / 100);
}

/**
 * The text of a price field without the thousands dot: "1234,50" for 123450 (the edit form of a service
 * plan). `parsePrice` reads it back.
 */
export function formatPlainPriceInput(cents: number): string {
  const reais = Math.trunc(cents / 100);
  const rest = String(cents % 100).padStart(2, '0');
  return `${String(reais)},${rest}`;
}

/** The text of a price: "R$ 49,90" for 4990, "a definir" for null. */
export function formatPrice(cents: number | null): string {
  return cents === null ? t('platformPlans.priceUndefined') : currency.format(cents / 100);
}
