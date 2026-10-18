/**
 * P2-S3 (patch 2, wave C): the API limits the auth e-mails for each IP address. The API trusts one proxy
 * (`trust proxy` 1), so it takes the last value of `X-Forwarded-For`. On Fly.io the web container receives
 * each request from the Fly proxy. Without the realip module, nginx appends the address of the Fly proxy,
 * and all the clients share one counter. nginx takes the client address from `Fly-Client-IP` (the Fly proxy
 * sets it) and appends that address to `X-Forwarded-For`.
 * The test reads `nginx.conf.template`. It starts no container.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const TEMPLATE = readFileSync(join(ROOT, 'infra', 'docker', 'nginx.conf.template'), 'utf8');

/** The text of the server block before the first location. */
const serverHead = TEMPLATE.slice(TEMPLATE.indexOf('server {'), TEMPLATE.indexOf('location '));

describe('nginx: the client address for the API (P2-S3)', () => {
  it('takes the client address from Fly-Client-IP', () => {
    expect(serverHead).toMatch(/^\s*real_ip_header Fly-Client-IP;$/m);
    expect(serverHead).toMatch(/^\s*set_real_ip_from 0\.0\.0\.0\/0;$/m);
    expect(serverHead).toMatch(/^\s*set_real_ip_from ::\/0;$/m);
    expect(serverHead).not.toMatch(/real_ip_recursive on/);
  });

  it('appends the client address to X-Forwarded-For of the API requests', () => {
    const api = /location \/api\/ \{([^}]*)\}/.exec(TEMPLATE)?.[1] ?? '';
    expect(api).toContain('proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;');
    expect(api).toContain('proxy_set_header X-Real-IP $remote_addr;');
  });
});
