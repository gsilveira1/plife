/**
 * Dates in the PWA: pt-BR short dates in the local time zone of the device (finding R-A12: one copy for the
 * clients, the sheets, the anamneses, and the admin console). A text that is not a date stays as it is, so a
 * data error shows the raw value and does not break the page.
 */
const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const dateOnly = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' });

/** An ISO date-time as "18/10/2026, 09:15". */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateTime.format(date);
}

/**
 * An ISO date (`YYYY-MM-DD`) or date-time as "18/10/2026". A date without a time is a local date, so no time
 * zone shift applies.
 */
export function formatDate(iso: string): string {
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Number.isNaN(date.getTime()) ? iso : dateOnly.format(date);
}
