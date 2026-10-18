/**
 * P2-S5 (patch 2, wave C): the private Mailpit app of production (`infra/fly/fly.mailpit.toml`).
 * - The start fails when `MP_UI_AUTH` or `MP_SMTP_AUTH` is not set (Mailpit v1.31 has no option that
 *   requires them, so the image runs `require-auth.sh` before Mailpit).
 * - SMTP auth: the API sends the credentials in `MAIL_SMTP_URL`, a Fly secret, not in `fly.api.toml`.
 * - LGPD (HITL decision): `MP_MAX_AGE=1d`.
 * The test runs the start check with `sh` and a fake Mailpit binary. It starts no container.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const FLY = join(ROOT, 'infra', 'fly');
const MAILPIT_TOML = readFileSync(join(FLY, 'fly.mailpit.toml'), 'utf8');
const API_TOML = readFileSync(join(FLY, 'fly.api.toml'), 'utf8');
const README = readFileSync(join(FLY, 'README.md'), 'utf8');
const DEPLOY = readFileSync(join(ROOT, '.github', 'workflows', 'deploy.yml'), 'utf8');
const CHECK = join(FLY, 'mailpit', 'require-auth.sh');

/** The `[env]` values of a Fly config (the section line, not a comment that names it). */
function flyEnv(toml: string): Record<string, string> {
  const section = /^\[env\][ \t]*\n([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(toml)?.[1] ?? '';
  const out: Record<string, string> = {};
  for (const match of section.matchAll(/^\s*([A-Z0-9_]+)\s*=\s*"([^"]*)"/gm)) {
    out[match[1]!] = match[2]!;
  }
  return out;
}

const UI = 'operator:Ui-password-0123456789';
const SMTP = 'personallife-api:Smtp-password-0123456789';

describe('Mailpit: start check (P2-S5)', () => {
  let dir: string;
  let fake: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'mailpit-test-'));
    fake = join(dir, 'mailpit');
    writeFileSync(fake, '#!/bin/sh\necho "fake mailpit $*"\n');
    chmodSync(fake, 0o755);
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const run = (env: Record<string, string>) =>
    spawnSync('sh', [CHECK, '--version'], {
      env: { PATH: process.env['PATH'] ?? '', MAILPIT_BIN: fake, ...env },
      encoding: 'utf8',
    });

  it('starts Mailpit with its arguments when both credentials are set', () => {
    const result = run({ MP_UI_AUTH: UI, MP_SMTP_AUTH: SMTP });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('fake mailpit --version');
  });

  it.each([
    ['MP_UI_AUTH is not set', { MP_SMTP_AUTH: SMTP }, 'MP_UI_AUTH'],
    ['MP_UI_AUTH is empty', { MP_UI_AUTH: '', MP_SMTP_AUTH: SMTP }, 'MP_UI_AUTH'],
    ['MP_SMTP_AUTH is not set', { MP_UI_AUTH: UI }, 'MP_SMTP_AUTH'],
    ['MP_UI_AUTH has no password', { MP_UI_AUTH: 'operator', MP_SMTP_AUTH: SMTP }, 'MP_UI_AUTH'],
    [
      'MP_SMTP_AUTH has a short password',
      { MP_UI_AUTH: UI, MP_SMTP_AUTH: 'api:short' },
      'MP_SMTP_AUTH',
    ],
  ])('stops when %s', (_name, env, variable) => {
    const result = run(env);
    expect(result.status).toBe(1);
    expect(result.stdout).not.toContain('fake mailpit');
    expect(result.stderr).toContain(variable);
    // The message never shows a credential.
    expect(result.stderr).not.toContain('password-0123456789');
  });
});

describe('Mailpit: Fly config (P2-S5, HITL decision)', () => {
  const env = flyEnv(MAILPIT_TOML);

  it('keeps the messages for one day', () => {
    expect(env['MP_MAX_AGE']).toBe('1d');
  });

  it('builds the image with the start check', () => {
    expect(MAILPIT_TOML).toMatch(/\[build\]\s*\n\s*dockerfile = "infra\/fly\/mailpit\/Dockerfile"/);
    expect(MAILPIT_TOML).not.toMatch(/^\s*image\s*=/m);
    const dockerfile = readFileSync(join(FLY, 'mailpit', 'Dockerfile'), 'utf8');
    expect(dockerfile).toMatch(/^FROM axllent\/mailpit:v1\.31$/m);
    expect(dockerfile).toMatch(/ENTRYPOINT \["\/bin\/sh", "\/require-auth\.sh"\]/);
  });

  it('accepts the SMTP auth of the API on the private network (no TLS there)', () => {
    expect(env['MP_SMTP_AUTH_ALLOW_INSECURE']).toBe('true');
    expect(env).not.toHaveProperty('MP_SMTP_AUTH');
    expect(env).not.toHaveProperty('MP_UI_AUTH');
  });

  it('the API gets MAIL_SMTP_URL from a Fly secret, not from fly.api.toml or deploy.yml', () => {
    expect(flyEnv(API_TOML)).not.toHaveProperty('MAIL_SMTP_URL');
    expect(flyEnv(API_TOML)['MAIL_TRANSPORT']).toBe('smtp');
    expect(DEPLOY).not.toMatch(/--env "?MAIL_SMTP_URL=/);
  });

  it('the README warns about the previews in the organization of production', () => {
    expect(README).toMatch(/WARNING:[^\n]*preview[^\n]*organization/i);
    expect(README).toContain('MP_SMTP_AUTH');
    expect(README).toContain('MP_MAX_AGE=1d');
  });
});
