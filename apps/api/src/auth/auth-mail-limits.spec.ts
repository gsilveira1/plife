import { ThrottlerStorageService } from '@nestjs/throttler';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/app-config';
import * as loggerModule from '../telemetry/logger';
import {
  AUTH_MAIL_LIMIT_ALERT,
  AuthMailLimits,
  authMailLimitedCounter,
  ipHashOf,
} from './auth-mail-limits';

const DATA = {
  kind: 'REGISTER_CONFIRM' as const,
  subjectId: '0f5d2a4e-1c3b-4d5e-8f60-718293a4b5c6',
};

function setup(ipDaily: number, globalHourly: number) {
  const warn = vi.fn();
  const error = vi.fn();
  vi.spyOn(loggerModule, 'getLogger').mockReturnValue({
    info: vi.fn(),
    warn,
    error,
    debug: vi.fn(),
  } as unknown as ReturnType<typeof loggerModule.getLogger>);
  const counter = vi.spyOn(authMailLimitedCounter, 'add');
  const config = {
    authMailIpDailyLimit: ipDaily,
    authMailGlobalHourlyLimit: globalHourly,
  } as AppConfig;
  const limits = new AuthMailLimits(new ThrottlerStorageService(), config);
  return { limits, warn, error, counter };
}

afterEach(() => vi.restoreAllMocks());

describe('AuthMailLimits (P2-S3)', () => {
  it('allows the daily limit of one IP address, then refuses, logs the alert, and counts', async () => {
    const { limits, warn, counter } = setup(2, 100);
    expect(await limits.allowIp('203.0.113.7', 'register')).toBe(true);
    expect(await limits.allowIp('203.0.113.7', 'forgot-password')).toBe(true);
    expect(await limits.allowIp('203.0.113.7', 'register')).toBe(false);
    // Another address has its own counter.
    expect(await limits.allowIp('198.51.100.9', 'register')).toBe(true);
    expect(counter).toHaveBeenCalledWith(1, { 'limit.kind': 'ip_daily', 'auth.route': 'register' });
    expect(warn).toHaveBeenCalledWith(
      {
        alert: AUTH_MAIL_LIMIT_ALERT,
        limit: 'ip_daily',
        max: 2,
        route: 'register',
        ipHash: ipHashOf('203.0.113.7'),
      },
      expect.any(String),
    );
    // The log holds a hash, never the address.
    expect(JSON.stringify(warn.mock.calls)).not.toContain('203.0.113.7');
  });

  it('allows the hourly limit of the platform, then refuses with an error log', async () => {
    const { limits, error, counter } = setup(100, 2);
    expect(await limits.allowGlobal(DATA)).toBe(true);
    expect(await limits.allowGlobal(DATA)).toBe(true);
    expect(await limits.allowGlobal(DATA)).toBe(false);
    expect(counter).toHaveBeenCalledWith(1, {
      'limit.kind': 'global_hourly',
      'mail.kind': 'REGISTER_CONFIRM',
    });
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ alert: AUTH_MAIL_LIMIT_ALERT, limit: 'global_hourly', max: 2 }),
      expect.any(String),
    );
  });

  it('counts the requests with no address in one bucket', async () => {
    const { limits } = setup(1, 100);
    expect(await limits.allowIp(undefined, 'register')).toBe(true);
    expect(await limits.allowIp(undefined, 'register')).toBe(false);
    expect(ipHashOf(undefined)).toBe('unknown');
  });
});
