/**
 * Patch 2, wave C: the secrets and the mail settings of the pull request preview.
 * - Item 16: the API needs an RS256 key pair (`JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY`) and a master key of 32
 *   bytes in base64. The script made `JWT_ACCESS_SECRET`, `JWT_LINK_SECRET`, and a hex master key, so the
 *   API of a preview could not start.
 * - P2-A2: a preview writes its e-mails to the log (`MAIL_TRANSPORT=log`). It sets `MAIL_LOG_LINKS=true`
 *   and `deployment.environment=preview`, so that the operator reads the links in the log.
 * The test runs `preview.sh up` with a fake `flyctl` that writes its arguments to a file. It deploys nothing.
 */
import { spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const SCRIPT = join(ROOT, 'infra', 'scripts', 'preview.sh');

/** One call of the fake `flyctl`: its arguments. */
type Call = string[];

const FAKE_FLYCTL = `#!/usr/bin/env bash
# Writes each call as NUL-separated arguments and a record separator, then succeeds.
{ printf '%s\\0' "$@"; printf '\\036'; } >> "$FLYCTL_LOG"
exit 0
`;

function runUp(pr: string): Call[] {
  const dir = mkdtempSync(join(tmpdir(), 'preview-test-'));
  try {
    const bin = join(dir, 'bin');
    spawnSync('mkdir', ['-p', bin]);
    writeFileSync(join(bin, 'flyctl'), FAKE_FLYCTL);
    chmodSync(join(bin, 'flyctl'), 0o755);
    const log = join(dir, 'flyctl.log');
    writeFileSync(log, '');
    const result = spawnSync('bash', [SCRIPT, 'up', pr], {
      env: {
        PATH: `${bin}:${process.env['PATH'] ?? ''}`,
        HOME: dir,
        FLY_API_TOKEN: 'test-token',
        FLYCTL_LOG: log,
      },
      encoding: 'utf8',
    });
    if (result.status !== 0) throw new Error(`preview.sh up failed: ${result.stderr}`);
    return readFileSync(log, 'utf8')
      .split('\u001e')
      .filter((record) => record.length > 0)
      .map((record) => record.split('\u0000').slice(0, -1));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The `KEY=value` pairs of `flyctl secrets set --app <app>`. */
function secretsOf(calls: Call[], app: string): Record<string, string> {
  const call = calls.find(
    (args) => args[0] === 'secrets' && args[1] === 'set' && args.includes(app),
  );
  if (!call) throw new Error(`no secrets set for ${app}`);
  const out: Record<string, string> = {};
  for (const arg of call) {
    const match = /^([A-Z][A-Z0-9_]*)=([\s\S]*)$/.exec(arg);
    if (match) out[match[1]!] = match[2]!;
  }
  return out;
}

/** The `--env KEY=value` values of the `flyctl deploy` of an app. */
function deployEnvOf(calls: Call[], app: string): Record<string, string> {
  const call = calls.find((args) => args[0] === 'deploy' && args.includes(app));
  if (!call) throw new Error(`no deploy of ${app}`);
  const out: Record<string, string> = {};
  call.forEach((arg, index) => {
    if (arg !== '--env') return;
    const [key, ...rest] = (call[index + 1] ?? '').split('=');
    out[key!] = rest.join('=');
  });
  return out;
}

/** The API reads a PEM on one line with `\n` (`apps/api/src/config/app-config.ts`). */
const pem = (value: string): string => value.replace(/\\n/g, '\n');

describe('preview.sh up: secrets and mail settings of the API (wave C)', () => {
  let calls: Call[];
  let second: Call[];

  beforeAll(() => {
    calls = runUp('7');
    second = runUp('7');
  });

  it('item 16: gives the API an RS256 key pair that the API can read', () => {
    const secrets = secretsOf(calls, 'personallife-pr-7-api');
    expect(secrets).not.toHaveProperty('JWT_ACCESS_SECRET');
    expect(secrets).not.toHaveProperty('JWT_LINK_SECRET');
    expect(secrets['JWT_PRIVATE_KEY']).toMatch(/^-----BEGIN PRIVATE KEY-----\\n/);
    expect(secrets['JWT_PRIVATE_KEY']).not.toContain('\n');
    expect(secrets['JWT_PUBLIC_KEY']).toMatch(/^-----BEGIN PUBLIC KEY-----\\n/);
    const privateKey = createPrivateKey(pem(secrets['JWT_PRIVATE_KEY']!));
    const publicKey = createPublicKey(pem(secrets['JWT_PUBLIC_KEY']!));
    expect(privateKey.asymmetricKeyType).toBe('rsa');
    expect(privateKey.asymmetricKeyDetails?.modulusLength).toBeGreaterThanOrEqual(2048);
    // The public key belongs to the private key.
    const data = Buffer.from('personallife-preview');
    expect(verify('sha256', data, publicKey, sign('sha256', data, privateKey))).toBe(true);
  });

  it('item 16: each run makes a new key pair', () => {
    expect(secretsOf(second, 'personallife-pr-7-api')['JWT_PRIVATE_KEY']).not.toBe(
      secretsOf(calls, 'personallife-pr-7-api')['JWT_PRIVATE_KEY'],
    );
  });

  it('item 16: the master key is the base64 of 32 bytes', () => {
    const key = secretsOf(calls, 'personallife-pr-7-api')['ENCRYPTION_MASTER_KEY'] ?? '';
    expect(key).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(Buffer.from(key, 'base64')).toHaveLength(32);
  });

  it('P2-A2: the API writes the e-mail links to the log as a preview', () => {
    const env = deployEnvOf(calls, 'personallife-pr-7-api');
    expect(env['MAIL_TRANSPORT']).toBe('log');
    expect(env['MAIL_SMTP_URL']).toBe('');
    expect(env['MAIL_LOG_LINKS']).toBe('true');
    expect(env['OTEL_RESOURCE_ATTRIBUTES']).toBe('deployment.environment=preview');
  });
});
