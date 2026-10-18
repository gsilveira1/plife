/**
 * Money in the PWA (patch 2, section 8.1): the API sends an integer of centavos (BRL). The PWA shows it
 * with `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })` and reads the pt-BR text
 * of a price field ("49,90", "1.234,56"). An empty field means `null` (not decided yet).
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

/** Reads a pt-BR amount of reais. The optional "R$" prefix is accepted. The result is in centavos. */
export function parsePriceInput(raw: string): PriceParseResult {
  const text = raw.trim().replace(/^R\$\s*/, '');
  if (raw.trim() === '') return { ok: true, cents: null };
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

/** The text of a price field: "49,90" for 4990, "" for null. `parsePriceInput` reads it back. */
export function formatPriceInput(cents: number | null): string {
  return cents === null ? '' : plain.format(cents / 100);
}

/** The text of a price: "R$ 49,90" for 4990, "a definir" for null. */
export function formatPrice(cents: number | null): string {
  return cents === null ? t('platformPlans.priceUndefined') : currency.format(cents / 100);
}
