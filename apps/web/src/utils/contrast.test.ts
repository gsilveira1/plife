import { describe, expect, it } from 'vitest';
import { contrastRatio, hslToRgb, luminance, parseHsl } from './contrast.ts';

describe('contrast helpers', () => {
  it('converts pure colors from HSL to RGB', () => {
    expect(hslToRgb({ h: 0, s: 100, l: 50 })).toEqual({ r: 1, g: 0, b: 0 });
    expect(hslToRgb({ h: 120, s: 100, l: 50 })).toEqual({ r: 0, g: 1, b: 0 });
    expect(hslToRgb({ h: 0, s: 0, l: 100 })).toEqual({ r: 1, g: 1, b: 1 });
  });

  it('computes luminance of white and black', () => {
    expect(luminance({ r: 1, g: 1, b: 1 })).toBeCloseTo(1, 5);
    expect(luminance({ r: 0, g: 0, b: 0 })).toBeCloseTo(0, 5);
  });

  it('computes the 21:1 ratio between black and white', () => {
    expect(contrastRatio({ h: 0, s: 0, l: 0 }, { h: 0, s: 0, l: 100 })).toBeCloseTo(21, 3);
  });

  it('parses the modern hsl() syntax only', () => {
    expect(parseHsl('hsl(214 70% 36%)')).toEqual({ h: 214, s: 70, l: 36 });
    expect(parseHsl('hsl(214 70% 36% / 0.5)')).toEqual({ h: 214, s: 70, l: 36 });
    expect(parseHsl('#ffffff')).toBeNull();
    expect(parseHsl('rgb(1 2 3)')).toBeNull();
  });
});
