import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseHsl } from './contrast.ts';
import { themeColorFor, type ThemeArea } from './themeColor.ts';
import { tokenHsl, tokensFor } from './tokens.ts';

const css = readFileSync(resolve(import.meta.dirname, '../styles/tokens.css'), 'utf8');
const AREAS: ThemeArea[] = ['trainer', 'admin', 'client'];

describe('themeColorFor', () => {
  for (const area of AREAS) {
    it(`uses the primary color of the ${area} area in the light theme`, () => {
      expect(parseHsl(themeColorFor(area, 'light'))).toEqual(
        tokenHsl(tokensFor(css, area, 'light'), '--primary'),
      );
    });

    it(`uses the surface color in the dark theme of the ${area} area`, () => {
      expect(parseHsl(themeColorFor(area, 'dark'))).toEqual(
        tokenHsl(tokensFor(css, area, 'dark'), '--surface'),
      );
    });
  }

  it('gives each area a different light color', () => {
    expect(new Set(AREAS.map((area) => themeColorFor(area, 'light'))).size).toBe(3);
  });
});
