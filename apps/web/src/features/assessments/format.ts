import { roundForDisplay } from '@personallife/assessments';

const number2 = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const number4 = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' });

/** Two decimals for display only; the domain keeps the full precision (section 8.1). */
export function formatNumber(value: number, decimals: 2 | 4 = 2): string {
  const rounded = roundForDisplay(value, decimals);
  return decimals === 4 ? number4.format(rounded) : number2.format(rounded);
}

export function formatDate(iso: string): string {
  return date.format(new Date(iso));
}

/** `YYYY-MM-DD` of today in the local time zone, for the default of a date input. */
export function todayInputValue(now: Date = new Date()): string {
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

/** A date input value (`YYYY-MM-DD`) to the ISO instant at noon UTC, stable across time zones. */
export function dateInputToIso(value: string): string {
  return `${value}T12:00:00.000Z`;
}

/** Parses a decimal typed by the user (comma or dot). Empty or invalid gives `undefined`. */
export function parseDecimal(raw: string): number | undefined {
  const text = raw.trim().replace(',', '.');
  if (text === '') return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}
