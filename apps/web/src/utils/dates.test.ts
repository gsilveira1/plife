import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime } from './dates.ts';

describe('formatDateTime and formatDate (pt-BR, local time zone)', () => {
  it('formats a date-time with the short pt-BR date and time', () => {
    const iso = '2026-10-18T09:15:00';
    expect(formatDateTime(iso)).toBe(
      new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }),
    );
    expect(formatDateTime(iso)).toMatch(/^18\/10\/2026.*09:15$/);
  });

  it('formats a date without a time zone shift, and a date-time as its local date', () => {
    expect(formatDate('2026-01-01')).toBe('01/01/2026');
    expect(formatDate('2026-10-18T09:15:00')).toBe('18/10/2026');
  });

  it('keeps a text that is not a date', () => {
    expect(formatDateTime('not-a-date')).toBe('not-a-date');
    expect(formatDate('not-a-date')).toBe('not-a-date');
  });
});
