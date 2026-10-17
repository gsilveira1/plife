import { describe, expect, it } from 'vitest';
import { loadConfig } from './app-config';

const BASE_ENV = {
  DATABASE_URL: 'postgresql://pl_api:x@localhost:5432/personallife',
  JWT_PRIVATE_KEY: 'private',
  JWT_PUBLIC_KEY: 'public',
  PUBLIC_WEB_URL: 'http://localhost:4321',
  ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
};

describe('loadConfig: DATABASE_POOL_SIZE (review finding A4)', () => {
  it('uses 10 connections when the variable is not set', () => {
    expect(loadConfig({ ...BASE_ENV }).DATABASE_POOL_SIZE).toBe(10);
  });

  it('reads the pool size from the environment', () => {
    expect(loadConfig({ ...BASE_ENV, DATABASE_POOL_SIZE: '25' }).DATABASE_POOL_SIZE).toBe(25);
  });

  it.each(['0', '-1', '1.5', 'many', '1001'])('refuses the value %s', (value) => {
    expect(() => loadConfig({ ...BASE_ENV, DATABASE_POOL_SIZE: value })).toThrow(
      /DATABASE_POOL_SIZE/,
    );
  });
});
