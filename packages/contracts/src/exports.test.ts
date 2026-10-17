import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Subpath exports (finding A3): each schema module has its own entry, so a client imports only what it
 * needs. The root export stays the full barrel.
 */
const root = join(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  sideEffects: boolean;
  exports: Record<string, { types: string; import: string } | string>;
};
const modules = readdirSync(join(root, 'src'))
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'index.ts')
  .map((f) => f.replace(/\.ts$/, ''));

describe('package exports', () => {
  it('declares the package free of side effects', () => {
    expect(pkg.sideEffects).toBe(false);
  });

  it('keeps the root export', () => {
    expect(pkg.exports['.']).toMatchObject({
      import: './dist/index.js',
      types: './dist/index.d.ts',
    });
  });

  it.each(modules)('has a subpath export for %s', (name) => {
    expect(pkg.exports[`./${name}`]).toEqual({
      types: `./dist/${name}.d.ts`,
      import: `./dist/${name}.js`,
      default: `./dist/${name}.js`,
    });
  });

  it('re-exports every module from the root barrel', () => {
    const index = readFileSync(join(root, 'src', 'index.ts'), 'utf8');
    for (const name of modules) expect(index).toContain(`'./${name}.js'`);
  });

  it('points only to modules that exist', () => {
    for (const [key, value] of Object.entries(pkg.exports)) {
      if (key === '.' || key === './package.json' || typeof value === 'string') continue;
      expect(existsSync(join(root, 'src', `${key.slice(2)}.ts`))).toBe(true);
    }
  });
});
