import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../utils/contrast.ts';
import { tokenHsl, tokensFor, type Area, type Theme } from '../utils/tokens.ts';

const css = readFileSync(resolve(import.meta.dirname, 'tokens.css'), 'utf8');

/** Text/background pairs that the components use. Each pair must reach WCAG AA for normal text. */
const PAIRS: Array<[text: string, background: string]> = [
  ['--text', '--surface'],
  ['--text', '--surface-raised'],
  ['--text', '--surface-sunken'],
  ['--text-muted', '--surface'],
  ['--text-muted', '--surface-raised'],
  ['--primary-fg', '--primary'],
  ['--primary-fg', '--primary-hover'],
  ['--primary-soft-fg', '--primary-soft'],
  ['--primary', '--surface'],
  ['--danger-fg', '--danger'],
  ['--danger-soft-fg', '--danger-soft'],
  ['--danger', '--surface'],
  ['--success-fg', '--success'],
  ['--success-soft-fg', '--success-soft'],
  ['--warning-fg', '--warning'],
];

const AREAS: Area[] = ['trainer', 'admin', 'client'];
const THEMES: Theme[] = ['light', 'dark'];

describe('design tokens', () => {
  for (const theme of THEMES) {
    for (const area of AREAS) {
      describe(`${theme} theme, ${area} area`, () => {
        const decls = tokensFor(css, area, theme);
        for (const [text, background] of PAIRS) {
          it(`${text} on ${background} has a contrast ratio >= 4.5`, () => {
            const ratio = contrastRatio(tokenHsl(decls, text), tokenHsl(decls, background));
            expect(ratio, `${text}/${background} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(
              4.5,
            );
          });
        }
      });
    }
  }

  it('areas differ only by the primary hue', () => {
    const base = tokensFor(css, 'trainer', 'light');
    for (const area of ['admin', 'client'] as const) {
      const other = tokensFor(css, area, 'light');
      const changed = Object.keys(other).filter((k) => other[k] !== base[k]);
      expect(changed).toEqual(['--hue-primary']);
    }
  });

  it('uses only HSL for color tokens', () => {
    const decls = tokensFor(css, 'trainer', 'light');
    const colorNames = Object.keys(decls).filter(
      (k) => !k.startsWith('--hue') && !['--radius', '--shadow'].includes(k),
    );
    for (const name of colorNames) {
      expect(decls[name], name).toMatch(/^hsl\(/);
    }
  });
});
