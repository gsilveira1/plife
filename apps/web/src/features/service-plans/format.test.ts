import { describe, expect, it } from 'vitest';
import {
  centsToInput,
  formatBRL,
  formatPlanDate,
  parseBRL,
  periodLabel,
  priceLabel,
  todayInPlanZone,
} from './format.ts';

const NBSP = ' ';

describe('service plan money (centavos, pt-BR)', () => {
  it('formats centavos as BRL', () => {
    expect(formatBRL(30_000)).toBe(`R$${NBSP}300,00`);
    expect(formatBRL(123_456)).toBe(`R$${NBSP}1.234,56`);
    expect(formatBRL(0)).toBe(`R$${NBSP}0,00`);
  });

  it('gives the value of the price input', () => {
    expect(centsToInput(30_000)).toBe('300,00');
    expect(centsToInput(5)).toBe('0,05');
    expect(centsToInput(123_450)).toBe('1234,50');
  });

  it.each([
    ['300', 30_000],
    ['300,5', 30_050],
    ['300,00', 30_000],
    ['1.234,56', 123_456],
    ['1234,56', 123_456],
    ['R$ 300,00', 30_000],
    [`R$${NBSP}1.000,00`, 100_000],
    ['0', 0],
    ['100.000,00', 10_000_000],
  ])('reads "%s" as %i centavos', (text, cents) => {
    expect(parseBRL(text)).toBe(cents);
  });

  it.each(['', 'abc', '300.00', '300,001', '1.23,00', '-5', '100.000,01', '12,3,4'])(
    'refuses "%s"',
    (text) => {
      expect(parseBRL(text)).toBeNull();
    },
  );

  it('round-trips the input value', () => {
    for (const cents of [0, 1, 99, 30_000, 123_456, 10_000_000]) {
      expect(parseBRL(centsToInput(cents))).toBe(cents);
    }
  });
});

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
