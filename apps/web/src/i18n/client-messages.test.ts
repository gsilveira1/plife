import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clientMessages } from './client.ts';
import { core } from './core.ts';
import { mergeMessages, type Messages } from './index.ts';
import { ptBR } from './pt-BR.ts';

/**
 * The client page (`/l/:token`) loads only `core` and `clientMessages` (finding A3). This test walks the
 * static imports of the client island and checks that each translation key in that code has a text in
 * the client dictionary. A text that a client component uses and that is only in a trainer part fails.
 */
const SRC = resolve(import.meta.dirname, '..');
const ENTRY = join(SRC, 'islands', 'ClientApp.tsx');
const NAMESPACES = Object.keys(ptBR);

function resolveImport(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`])
    if (existsSync(candidate)) return candidate;
  return null;
}

/** Source files of the client island (static and lazy imports, type imports excluded). */
function clientGraph(): string[] {
  const seen = new Set<string>();
  const queue = [ENTRY];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const code = readFileSync(file, 'utf8');
    // Static imports and the `import('./x')` of lazy views: both are code of the client page.
    for (const m of code.matchAll(
      /^import\s+(?!type\s)[^'"]*?from\s+'([^']+)'|^import\s+'([^']+)'|\bimport\(\s*'([^']+)'\s*\)/gm,
    )) {
      const next = resolveImport(file, m[1] ?? m[2] ?? m[3] ?? '');
      if (next) queue.push(next);
    }
  }
  return [...seen];
}

function lookup(dict: unknown, key: string): unknown {
  let node = dict;
  for (const part of key.split('.')) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

const clientDictionary = clientMessages.reduce<Messages>(mergeMessages, core);
const files = clientGraph().filter((f) => !f.includes(`${join('src', 'i18n')}`));
const keyPattern = new RegExp(
  `['\`]((?:${NAMESPACES.join('|')})\\.[A-Za-z0-9_.]+?)(\\.\\$\\{|['\`])`,
  'g',
);

describe('texts of the client page (A3)', () => {
  it('finds the client components in the import graph', () => {
    const names = files.map((f) => f.replace(SRC, ''));
    expect(names).toContain(join('/features', 'link', 'ClientShell.tsx'));
    expect(names).toContain(join('/features', 'anamnesis', 'client', 'AnamnesisForm.tsx'));
    // The client container has no auth store (finding A3).
    expect(names).not.toContain(join('/stores', 'authStore.ts'));
  });

  it('has a text in the client dictionary for each key that the client code uses', () => {
    const missing: string[] = [];
    let checked = 0;
    for (const file of files) {
      const code = readFileSync(file, 'utf8');
      for (const m of code.matchAll(keyPattern)) {
        const key = m[1] ?? '';
        const dynamic = m[2] === '.${';
        if (lookup(ptBR, key) === undefined) continue; // Not a translation key (for example an event name).
        checked += 1;
        const value = lookup(clientDictionary, key);
        // A dynamic key (`ns.group.${x}`) needs the full group.
        const ok = dynamic
          ? JSON.stringify(value) === JSON.stringify(lookup(ptBR, key))
          : typeof value === 'string';
        if (!ok) missing.push(`${key} (${file.replace(SRC, '')})`);
      }
    }
    expect(checked).toBeGreaterThan(100);
    expect(missing).toEqual([]);
  });

  it('does not contain the trainer and admin texts', () => {
    for (const ns of ['clients', 'adminConsole', 'sheets', 'auth', 'trainer', 'admin', 'landing'])
      expect(clientDictionary).not.toHaveProperty(ns);
    expect(lookup(clientDictionary, 'anamnesis.templatesTitle')).toBeUndefined();
    expect(lookup(clientDictionary, 'training.dashboardTitle')).toBeUndefined();
  });

  it('gives the same texts as the full dictionary', () => {
    const flat = (o: unknown, p = '', out: Record<string, string> = {}) => {
      for (const [k, v] of Object.entries(o as object))
        if (typeof v === 'string') out[p + k] = v;
        else flat(v, `${p}${k}.`, out);
      return out;
    };
    const full = flat(ptBR);
    for (const [key, text] of Object.entries(flat(clientDictionary))) expect(full[key]).toBe(text);
  });
});
