import { describe, expect, it } from 'vitest';
import {
  JOB_TYPES,
  JOB_WINDOW,
  MEDIA_JOB_TYPES,
  MEDIA_PROCESS_JOB,
  SCHEDULED_JOB_TYPES,
  isMediaJobType,
  mediaSweepJobKeys,
  MEDIA_PROCESS_QUEUES,
  isJobType,
  jobIdOf,
  mediaProcessJobKeys,
  parseMediaProcessData,
  parsePrimaryData,
  parseTenantData,
  queueNames,
  windowOf,
} from './job-definitions';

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

describe('media.process (patch 1)', () => {
  const MEDIA = '22222222-2222-4222-8222-222222222222';

  it('has its own queue and dead-letter queue, outside the scheduled job types', () => {
    expect(MEDIA_PROCESS_JOB).toBe('media.process');
    expect(MEDIA_PROCESS_QUEUES).toEqual({
      queue: 'media.process',
      deadLetter: 'media.process.dlq',
    });
    expect(isJobType(MEDIA_PROCESS_JOB)).toBe(false);
  });

  it('gives one deterministic job id and singleton key for each item', () => {
    const keys = mediaProcessJobKeys(MEDIA);
    expect(keys.singletonKey).toBe(`media.process:${MEDIA}`);
    expect(keys.id).toBe(jobIdOf(`media.process:${MEDIA}`));
    expect(mediaProcessJobKeys(MEDIA)).toEqual(keys);
    expect(mediaProcessJobKeys(T1).id).not.toBe(keys.id);
  });

  it('accepts a media id with a tenant id or null, and refuses other payloads', () => {
    expect(parseMediaProcessData({ mediaId: MEDIA, tenantId: T1 })).toEqual({
      mediaId: MEDIA,
      tenantId: T1,
    });
    expect(parseMediaProcessData({ mediaId: MEDIA, tenantId: null })).toEqual({
      mediaId: MEDIA,
      tenantId: null,
    });
    expect(parseMediaProcessData({ mediaId: MEDIA })).toBeNull();
    expect(parseMediaProcessData({ mediaId: 'x', tenantId: T1 })).toBeNull();
    expect(parseMediaProcessData({ mediaId: MEDIA, tenantId: 'x' })).toBeNull();
    expect(parseMediaProcessData(null)).toBeNull();
    expect(parseMediaProcessData('x')).toBeNull();
  });
});

describe('media sweeps (patch 1)', () => {
  const MEDIA = '22222222-2222-4222-8222-222222222222';

  it('adds the media sweeps to the scheduled job types, in their own group', () => {
    expect(MEDIA_JOB_TYPES).toEqual([
      'media.sweep-pending',
      'media.purge-raw',
      'media.purge-deleted',
    ]);
    expect(JOB_TYPES).toEqual([...SCHEDULED_JOB_TYPES, ...MEDIA_JOB_TYPES]);
    expect(SCHEDULED_JOB_TYPES.some((type) => isMediaJobType(type))).toBe(false);
    expect(MEDIA_JOB_TYPES.every((type) => isJobType(type) && isMediaJobType(type))).toBe(true);
    expect(JOB_WINDOW['media.sweep-pending']).toBe('hour');
    expect(JOB_WINDOW['media.purge-raw']).toBe('day');
    expect(JOB_WINDOW['media.purge-deleted']).toBe('day');
  });

  it('sends the sweep job with the item singleton key and a job id of the window', () => {
    const first = mediaSweepJobKeys(MEDIA, '20261018T10');
    expect(first.singletonKey).toBe(mediaProcessJobKeys(MEDIA).singletonKey);
    expect(first.id).not.toBe(mediaProcessJobKeys(MEDIA).id);
    expect(mediaSweepJobKeys(MEDIA, '20261018T10')).toEqual(first);
    expect(mediaSweepJobKeys(MEDIA, '20261018T11').id).not.toBe(first.id);
  });
});
