import { describe, expect, it } from 'vitest';
import { maskPhone, normalizeBrazilPhone } from './phone';

describe('phone helpers', () => {
  it('normalizes Brazilian numbers and strips formatting', () => {
    expect(normalizeBrazilPhone('(11) 98765-4321')).toBe('5511987654321');
    expect(normalizeBrazilPhone('+55 21 99888-7766')).toBe('5521998887766');
    expect(normalizeBrazilPhone('5511987654321')).toBe('5511987654321');
    // Area code 55 (Rio Grande do Sul), without the country code.
    expect(normalizeBrazilPhone('(55) 99988-7766')).toBe('5555999887766');
    expect(normalizeBrazilPhone('abc')).toBeNull();
    expect(normalizeBrazilPhone(undefined)).toBeNull();
  });

  it('masks every digit but the country/area prefix and the last two', () => {
    expect(maskPhone('5511987654321')).toBe('5511*******21');
    expect(maskPhone('(11) 98765-4321')).toBe('5511*******21');
  });

  it('never reveals short or missing numbers', () => {
    expect(maskPhone('123')).toBe('***');
    expect(maskPhone(null)).toBe('***');
    expect(maskPhone(undefined)).toBe('***');
  });
});
