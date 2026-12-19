import { describe, expect, it } from 'vitest';
import { loadConfig } from './app-config';

const BASE_ENV = {
  DATABASE_URL: 'postgresql://pl_api:x@localhost:5432/personallife',
  JWT_PRIVATE_KEY: 'private',
  JWT_PUBLIC_KEY: 'public',
  PUBLIC_WEB_URL: 'http://localhost:4321',
  ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
};
const EVOLUTION = {
  EVOLUTION_API_URL: 'http://localhost:8081',
  EVOLUTION_API_KEY: 'k'.repeat(16),
  EVOLUTION_WEBHOOK_SECRET: 's'.repeat(32),
};

describe('loadConfig: Evolution API', () => {
  it('is optional', () => {
    expect(loadConfig({ ...BASE_ENV, EVOLUTION_API_URL: '' }).EVOLUTION_API_URL).toBeUndefined();
    expect(loadConfig({ ...BASE_ENV, ...EVOLUTION })).toMatchObject(EVOLUTION);
  });

  it.each(['EVOLUTION_API_KEY', 'EVOLUTION_WEBHOOK_SECRET'])('needs %s with the URL', (name) => {
    expect(() => loadConfig({ ...BASE_ENV, ...EVOLUTION, [name]: '' })).toThrow(new RegExp(name));
  });

  it('refuses a short webhook secret', () => {
    expect(() =>
      loadConfig({ ...BASE_ENV, ...EVOLUTION, EVOLUTION_WEBHOOK_SECRET: 'short' }),
    ).toThrow(/EVOLUTION_WEBHOOK_SECRET/);
  });
});
