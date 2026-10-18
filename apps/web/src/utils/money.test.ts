import { describe, expect, it } from 'vitest';
import {
  formatPlainPriceInput,
  formatPrice,
  formatPriceInput,
  parsePrice,
  parsePriceInput,
} from './money.ts';

const NBSP = '\u00a0';

describe('parsePriceInput (pt-BR, centavos)', () => {
  it.each([
    ['49,90', 4990],
    ['49,9', 4990],
    ['49', 4900],
    ['0', 0],
    ['0,05', 5],
    ['1.234,56', 123_456],
    ['1234,56', 123_456],
    ['12.345.678', 1_234_567_800],
    ['R$ 49,90', 4990],
    ['  49,90  ', 4990],
    ['100.000,00', 10_000_000],
  ])('parses "%s" as %d centavos', (raw, cents) => {
    const result = parsePriceInput(raw);
    if (cents > 10_000_000) {
      expect(result).toEqual({ ok: false, reason: 'tooLarge' });
    } else {
      expect(result).toEqual({ ok: true, cents });
    }
  });

  it('maps an empty value to null (not decided yet)', () => {
    expect(parsePriceInput('')).toEqual({ ok: true, cents: null });
    expect(parsePriceInput('   ')).toEqual({ ok: true, cents: null });
  });

  it('refuses a negative value', () => {
    expect(parsePriceInput('-1')).toEqual({ ok: false, reason: 'negative' });
    expect(parsePriceInput('-49,90')).toEqual({ ok: false, reason: 'negative' });
  });

  it('refuses a value above R$ 100.000,00', () => {
    expect(parsePriceInput('100.000,01')).toEqual({ ok: false, reason: 'tooLarge' });
    expect(parsePriceInput('999999999999999999')).toEqual({ ok: false, reason: 'tooLarge' });
  });

  it.each(['49.90', '49,999', 'abc', '1,2,3', '1.23,00', '12.34', ',50', '4 9', '1e3', 'R$'])(
    'refuses the invalid text "%s"',
    (raw) => {
      expect(parsePriceInput(raw)).toEqual({ ok: false, reason: 'invalid' });
    },
  );
});

describe('formatPriceInput and formatPrice', () => {
  it('formats centavos for the input field and parses the text back', () => {
    expect(formatPriceInput(null)).toBe('');
    expect(formatPriceInput(0)).toBe('0,00');
    expect(formatPriceInput(4990)).toBe('49,90');
    expect(formatPriceInput(123_456)).toBe('1.234,56');
    expect(formatPriceInput(10_000_000)).toBe('100.000,00');
    for (const cents of [0, 5, 4990, 123_456, 10_000_000]) {
      expect(parsePriceInput(formatPriceInput(cents))).toEqual({ ok: true, cents });
    }
  });

  it('formats centavos as BRL currency, and null as "a definir"', () => {
    // Intl puts a no-break space between the symbol and the number.
    expect(formatPrice(4990).replace(/\s/g, ' ')).toBe('R$ 49,90');
    expect(formatPrice(0).replace(/\s/g, ' ')).toBe('R$ 0,00');
    expect(formatPrice(123_456).replace(/\s/g, ' ')).toBe('R$ 1.234,56');
    expect(formatPrice(null)).toBe('a definir');
  });
});

describe('service plan prices: formatPrice, formatPlainPriceInput, and parsePrice', () => {
  it('formats centavos as BRL', () => {
    expect(formatPrice(30_000)).toBe(`R$${NBSP}300,00`);
    expect(formatPrice(123_456)).toBe(`R$${NBSP}1.234,56`);
    expect(formatPrice(0)).toBe(`R$${NBSP}0,00`);
  });

  it('gives the value of the price input', () => {
    expect(formatPlainPriceInput(30_000)).toBe('300,00');
    expect(formatPlainPriceInput(5)).toBe('0,05');
    expect(formatPlainPriceInput(123_450)).toBe('1234,50');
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
    expect(parsePrice(text)).toBe(cents);
  });

  it.each([
    '',
    'abc',
    '300.00',
    '300,001',
    '1.23,00',
    '-5',
    '100.000,01',
    '12,3,4',
    '4 9',
    '1 234,56',
    '49, 90',
  ])('refuses "%s"', (text) => {
    expect(parsePrice(text)).toBeNull();
  });

  it('round-trips the input value', () => {
    for (const cents of [0, 1, 99, 30_000, 123_456, 10_000_000]) {
      expect(parsePrice(formatPlainPriceInput(cents))).toBe(cents);
    }
  });
});

describe('one price parser for the admin config and the service plans', () => {
  it.each([
    '49',
    '49,9',
    '1.234,56',
    'R$ 49,90',
    ' 49,90 ',
    '4 9',
    '4 9,00',
    '1. 234,56',
    '-5',
    'abc',
  ])('parsePrice and parsePriceInput agree on "%s"', (text) => {
    const input = parsePriceInput(text);
    expect(parsePrice(text)).toBe(input.ok ? input.cents : null);
  });

  it('refuses spaces inside the digits in both parsers', () => {
    expect(parsePriceInput('4 9')).toEqual({ ok: false, reason: 'invalid' });
    expect(parsePrice('4 9')).toBeNull();
  });
});
