import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Section 5.1: only the `admin` module uses the BYPASSRLS connection. The definition lives in
 * `tenancy/prisma.service.ts`; every other call site of `forPlatform(` is a leak.
 */
const SRC = path.resolve(__dirname, '..');
const ALLOWED = new Set(['admin', path.join('tenancy', 'prisma.service.ts')]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== 'generated') walk(full, out);
    } else if (/\.ts$/.test(name) && !/\.spec\.ts$/.test(name)) out.push(full);
  }
  return out;
}

describe('forPlatform() stays inside src/admin', () => {
  it('finds no call outside the admin module', () => {
    const offenders = walk(SRC)
      .filter((file) => readFileSync(file, 'utf8').includes('forPlatform('))
      .map((file) => path.relative(SRC, file))
      .filter((relative) => !ALLOWED.has(relative.split(path.sep)[0]!) && !ALLOWED.has(relative));
    expect(offenders).toEqual([]);
  });

  it('the admin module itself uses it in one file only', () => {
    const users = walk(path.join(SRC, 'admin'))
      .filter((file) => readFileSync(file, 'utf8').includes('forPlatform('))
      .map((file) => path.basename(file));
    expect(users).toEqual(['platform-prisma.ts']);
  });
});
