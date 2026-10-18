import { describe, expect, it } from 'vitest';
import { loadConfig } from './app-config';

const BASE_ENV = {
  DATABASE_URL: 'postgresql://pl_api:x@localhost:5432/personallife',
  JWT_PRIVATE_KEY: 'private',
  JWT_PUBLIC_KEY: 'public',
  PUBLIC_WEB_URL: 'http://localhost:4321',
  ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
};

describe('loadConfig: the limits of the auth e-mails (P2-S3)', () => {
  it('has safe defaults outside the tests', () => {
    const config = loadConfig({ ...BASE_ENV, NODE_ENV: 'development' });
    expect(config.authMailGlobalHourlyLimit).toBe(200);
    expect(config.authMailIpDailyLimit).toBe(20);
  });

  it('has high defaults in the tests (one IP sends all the requests)', () => {
    const config = loadConfig({ ...BASE_ENV, NODE_ENV: 'test' });
    expect(config.authMailGlobalHourlyLimit).toBe(100_000);
    expect(config.authMailIpDailyLimit).toBe(100_000);
  });

  it('reads the limits from the environment', () => {
    const config = loadConfig({
      ...BASE_ENV,
      NODE_ENV: 'test',
      AUTH_MAIL_GLOBAL_HOURLY_LIMIT: '50',
      AUTH_MAIL_IP_DAILY_LIMIT: '5',
    });
    expect(config.authMailGlobalHourlyLimit).toBe(50);
    expect(config.authMailIpDailyLimit).toBe(5);
  });

  it.each(['0', '-1', 'many'])('refuses the limit %s', (value) => {
    expect(() => loadConfig({ ...BASE_ENV, AUTH_MAIL_IP_DAILY_LIMIT: value })).toThrow(
      /AUTH_MAIL_IP_DAILY_LIMIT/,
    );
  });
});
