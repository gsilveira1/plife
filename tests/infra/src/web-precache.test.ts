/**
 * Precache of the service worker in the static web build.
 *
 * Workbox stops the install when one precache URL does not answer 200. nginx answers `/404` with the
 * status 404 (`infra/docker/nginx.conf.template`), so the 404 page must not be in the precache.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Turbo builds the web app before this test (`turbo.json`). */
const SW = join(resolve(import.meta.dirname, '..', '..', '..'), 'apps', 'web', 'dist', 'sw.js');

describe('service worker precache', () => {
  const urls = [...readFileSync(SW, 'utf8').matchAll(/url:\s*"([^"]+)"/g)].map((match) => match[1]);

  it('has the client page, which must open offline', () => {
    expect(urls).toContain('l');
  });

  it('does not have the 404 page', () => {
    expect(urls.filter((url) => /^\/?404(\.html)?$/.test(url ?? ''))).toEqual([]);
  });
});
