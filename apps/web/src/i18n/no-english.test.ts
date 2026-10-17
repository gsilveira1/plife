import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guard against hardcoded English UI text. It scans the JSX text nodes and the common string props of
 * every component and island, and rejects a deny-list of common English UI words.
 */
const ROOTS = ['src/islands', 'src/components', 'src/features', 'src/routes'];
const DENY = [
  'loading',
  'submit',
  'cancel',
  'close',
  'save',
  'login',
  'log in',
  'sign in',
  'sign up',
  'password',
  'email',
  'welcome',
  'error',
  'retry',
  'continue',
  'back',
  'next',
  'please',
  'something went wrong',
  'not found',
  'offline',
  'update available',
];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(name) && !/\.test\.tsx$/.test(name)) out.push(full);
  }
  return out;
}

/** JSX text between tags, plus `label`, `placeholder`, `title`, `aria-label` literal props. */
function uiStrings(source: string): string[] {
  const out: string[] = [];
  const text = />([^<>{}]+)</g;
  let m: RegExpExecArray | null;
  while ((m = text.exec(source)) !== null) {
    const value = (m[1] ?? '').trim();
    // Real UI text has no code characters; `=> x` or `a(b)` fragments between `>` and `<` are code.
    if (value && !/[=;()[\]]/.test(value)) out.push(value);
  }
  const props = /\b(?:label|placeholder|title|aria-label|alt)=["']([^"']+)["']/g;
  while ((m = props.exec(source)) !== null) out.push(m[1] ?? '');
  return out;
}

describe('no English UI strings', () => {
  const base = resolve(import.meta.dirname, '../..');
  const files = ROOTS.flatMap((root) => walk(resolve(base, root)));

  it('scans at least one component', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`${file.replace(base + '/', '')} has no English words in JSX text`, () => {
      const strings = uiStrings(readFileSync(file, 'utf8'));
      const offenders = strings.filter((s) => {
        const lower = s.toLowerCase();
        return DENY.some((word) => new RegExp(`\\b${word}\\b`).test(lower));
      });
      expect(offenders, offenders.join(' | ')).toEqual([]);
    });
  }
});
