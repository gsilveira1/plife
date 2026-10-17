import { describe, expect, it } from 'vitest';
import { parsePrimaryData, parseTenantData, queueNames, windowOf } from './job-definitions';

const T1 = '11111111-1111-4111-8111-111111111111';

describe('windowOf', () => {
  it('gives the UTC hour and the UTC day', () => {
    const now = new Date('2026-10-17T03:59:59.999Z');
    expect(windowOf('hour', now)).toBe('20261017T03');
    expect(windowOf('day', now)).toBe('20261017');
    expect(windowOf('hour', new Date('2026-10-17T04:00:00.000Z'))).toBe('20261017T04');
  });
});

describe('queueNames', () => {
  it('gives the primary, tenant, and dead-letter queues', () => {
    expect(queueNames('clients.anonymize')).toEqual({
      primary: 'clients.anonymize',
      tenant: 'clients.anonymize.tenant',
      deadLetter: 'clients.anonymize.dlq',
    });
  });
});

describe('payload parsers', () => {
  it('accepts the cron payload and a window given by hand', () => {
    expect(parsePrimaryData({})).toEqual({});
    expect(parsePrimaryData(null)).toEqual({});
    expect(parsePrimaryData({ window: 'manual-1' })).toEqual({ window: 'manual-1' });
  });

  it('refuses a window with other characters', () => {
    expect(parsePrimaryData({ window: 'a:b' })).toBeNull();
    expect(parsePrimaryData({ window: 3 })).toBeNull();
    expect(parsePrimaryData('x')).toBeNull();
  });

  it('accepts a tenant id or null, and refuses other values', () => {
    expect(parseTenantData({ tenantId: T1, window: 'w' })).toEqual({ tenantId: T1, window: 'w' });
    expect(parseTenantData({ tenantId: null, window: 'w' })).toEqual({
      tenantId: null,
      window: 'w',
    });
    expect(parseTenantData({ tenantId: 'not-a-uuid', window: 'w' })).toBeNull();
    expect(parseTenantData({ tenantId: T1 })).toBeNull();
    expect(parseTenantData(null)).toBeNull();
  });
});
