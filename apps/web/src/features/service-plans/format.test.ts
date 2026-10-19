import { describe, expect, it } from 'vitest';
import { formatPlanDate, periodLabel, priceLabel, todayInPlanZone } from './format.ts';

const NBSP = ' ';

describe('service plan labels and dates', () => {
  it('labels the periods in pt-BR', () => {
    expect(periodLabel('MONTHLY')).toBe('Mensal');
    expect(periodLabel('YEARLY')).toBe('Anual');
    expect(priceLabel(30_000, 'QUARTERLY')).toBe(`R$${NBSP}300,00 · Trimestral`);
  });

  it('gives today in America/Sao_Paulo', () => {
    expect(todayInPlanZone(new Date('2026-10-18T01:30:00.000Z'))).toBe('2026-10-17');
    expect(todayInPlanZone(new Date('2026-10-18T12:00:00.000Z'))).toBe('2026-10-18');
  });

  it('formats a plan date without a time zone shift', () => {
    expect(formatPlanDate('2026-01-01')).toBe('01/01/2026');
  });
});
