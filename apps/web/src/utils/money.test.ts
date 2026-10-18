import { describe, expect, it } from 'vitest';
import { formatPrice, formatPriceInput, parsePriceInput } from './money.ts';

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
