import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { API_ENV_FILE, loadLocalEnv } from './env';

function envFile(content: string): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'api-env-')), '.env');
  writeFileSync(file, content);
  return file;
}

describe('loadLocalEnv', () => {
  it('reads the .env file next to the package by default', () => {
    expect(API_ENV_FILE).toMatch(/apps[\\/]api[\\/]\.env$/);
  });

  it('adds the values of the file that the shell does not set', () => {
    const env: NodeJS.ProcessEnv = {};
    const file = envFile(
      'SEED_ADMIN_EMAIL=admin@local.test\nSEED_ADMIN_PASSWORD="Local-pass-123"\n',
    );
    expect(loadLocalEnv(file, env)).toBe(true);
    expect(env['SEED_ADMIN_EMAIL']).toBe('admin@local.test');
    expect(env['SEED_ADMIN_PASSWORD']).toBe('Local-pass-123');
  });

  it('keeps the values that the shell exports', () => {
    const env: NodeJS.ProcessEnv = { SEED_ADMIN_EMAIL: 'shell@local.test' };
    loadLocalEnv(envFile('SEED_ADMIN_EMAIL=file@local.test\n'), env);
    expect(env['SEED_ADMIN_EMAIL']).toBe('shell@local.test');
  });

  it('does nothing when the file does not exist', () => {
    const env: NodeJS.ProcessEnv = {};
    expect(loadLocalEnv(path.join(tmpdir(), 'no-such-dir', '.env'), env)).toBe(false);
    expect(env).toEqual({});
  });

  it('does nothing in production', () => {
    const env: NodeJS.ProcessEnv = { NODE_ENV: 'production' };
    expect(loadLocalEnv(envFile('SEED_ADMIN_EMAIL=file@local.test\n'), env)).toBe(false);
    expect(env['SEED_ADMIN_EMAIL']).toBeUndefined();
  });
});
