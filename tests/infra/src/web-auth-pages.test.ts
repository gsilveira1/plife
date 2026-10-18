/**
 * P2-S2 (patch 2, wave C): the pages of the e-mail links (`/confirm-registration` and `/reset-password`).
 * The token is in the fragment of the link, so the browser does not send it to nginx. As a second
 * protection, nginx sends `Referrer-Policy: no-referrer` and `Cache-Control: no-store` for the two pages and
 * writes no access log line for them (an old link with `?token=` must not reach the log).
 * The test reads `nginx.conf.template`. It starts no container.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const TEMPLATE = readFileSync(join(ROOT, 'infra', 'docker', 'nginx.conf.template'), 'utf8');

interface Location {
  modifier: string;
  pattern: string;
  body: string;
}

/** The `location` blocks of the server (no nested blocks in this template). */
function locations(): Location[] {
  const out: Location[] = [];
  for (const match of TEMPLATE.matchAll(/^\s*location\s+(=|~\*?|\^~)?\s*(\S+)\s*\{([^}]*)\}/gm)) {
    out.push({ modifier: match[1] ?? '', pattern: match[2]!, body: match[3]! });
  }
  return out;
}

/** The location that nginx picks for `path`: an exact match, then the first regex, then the prefix. */
function locationFor(path: string): Location | undefined {
  const all = locations();
  const exact = all.find((l) => l.modifier === '=' && l.pattern === path);
  if (exact) return exact;
  const regex = all.find((l) => l.modifier.startsWith('~') && new RegExp(l.pattern).test(path));
  if (regex) return regex;
  return all
    .filter((l) => l.modifier === '' && path.startsWith(l.pattern))
    .sort((a, b) => b.pattern.length - a.pattern.length)[0];
}

const PAGES = [
  '/confirm-registration',
  '/confirm-registration/',
  '/confirm-registration/index.html',
  '/reset-password',
  '/reset-password/',
  '/reset-password/index.html',
];

describe('nginx: the pages of the e-mail links (P2-S2)', () => {
  it.each(PAGES)('%s: no referrer, no store, no access log, and the security headers', (path) => {
    const location = locationFor(path);
    expect(location, path).toBeDefined();
    const body = location!.body;
    expect(body).toContain('include /etc/nginx/conf.d/snippets/security-headers.conf;');
    expect(body).toMatch(/add_header Referrer-Policy "no-referrer" always;/);
    expect(body).toMatch(/add_header Cache-Control "no-store" always;/);
    expect(body).toMatch(/\baccess_log off;/);
    expect(body).not.toMatch(/strict-origin-when-cross-origin/);
  });

  it.each(['/reset-passwordx', '/confirm-registration-old', '/login', '/register'])(
    '%s keeps the default location',
    (path) => {
      expect(locationFor(path)?.pattern).toBe('/');
    },
  );
});
