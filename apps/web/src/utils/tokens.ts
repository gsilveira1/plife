/**
 * Reads the custom properties of `tokens.css` and resolves them for one area and one theme.
 * This is test support code: the runtime uses the CSS directly.
 */
import { parseHsl, type Hsl } from './contrast.ts';

export type Area = 'trainer' | 'admin' | 'client';
export type Theme = 'light' | 'dark';

type Declarations = Record<string, string>;

function parseBlocks(css: string): Record<string, Declarations> {
  const blocks: Record<string, Declarations> = {};
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(withoutComments)) !== null) {
    const selector = (m[1] ?? '').trim();
    const decls: Declarations = {};
    for (const line of (m[2] ?? '').split(';')) {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      const name = line.slice(0, idx).trim();
      const value = line.slice(idx + 1).trim();
      if (name.startsWith('--')) decls[name] = value;
    }
    blocks[selector] = { ...(blocks[selector] ?? {}), ...decls };
  }
  return blocks;
}

/** Returns the merged declarations for an area and a theme, in the cascade order of the file. */
export function tokensFor(css: string, area: Area, theme: Theme): Declarations {
  const blocks = parseBlocks(css);
  let merged: Declarations = { ...(blocks[':root'] ?? {}) };
  if (area !== 'trainer') merged = { ...merged, ...(blocks[`[data-area='${area}']`] ?? {}) };
  if (theme === 'dark') merged = { ...merged, ...(blocks["[data-theme='dark']"] ?? {}) };
  return merged;
}

/** Replaces every `var(--x)` with its value until none remains. */
export function resolveVar(decls: Declarations, name: string): string {
  let value = decls[name];
  if (value === undefined) throw new Error(`Token ${name} is not defined`);
  for (let i = 0; i < 10 && value.includes('var('); i += 1) {
    value = value.replace(/var\((--[\w-]+)\)/g, (_all, ref: string) => resolveVar(decls, ref));
  }
  return value;
}

export function tokenHsl(decls: Declarations, name: string): Hsl {
  const resolved = resolveVar(decls, name);
  const hsl = parseHsl(resolved);
  if (!hsl) throw new Error(`Token ${name} is not an HSL color: ${resolved}`);
  return hsl;
}
