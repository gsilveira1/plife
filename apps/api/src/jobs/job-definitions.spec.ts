import { describe, expect, it } from 'vitest';
import {
  AUTH_MAIL_JOB,
  AUTH_MAIL_QUEUES,
  AUTH_MAIL_WINDOW,
  authMailJobKeys,
  parseAuthMailData,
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

  it('gives the UTC 15-minute window as YYYYMMDDTHHMM, with the start minute of the window (patch 2)', () => {
    expect(windowOf('quarter-hour', new Date('2026-10-18T09:00:00.000Z'))).toBe('20261018T0900');
    expect(windowOf('quarter-hour', new Date('2026-10-18T09:14:59.999Z'))).toBe('20261018T0900');
    expect(windowOf('quarter-hour', new Date('2026-10-18T09:15:00.000Z'))).toBe('20261018T0915');
    expect(windowOf('quarter-hour', new Date('2026-10-18T09:44:00.000Z'))).toBe('20261018T0930');
    expect(windowOf('quarter-hour', new Date('2026-10-18T23:59:59.999Z'))).toBe('20261018T2345');
    expect(windowOf('quarter-hour', new Date('2026-12-31T23:45:00.000Z'))).toBe('20261231T2345');
  });

  it('gives four distinct 15-minute windows in one hour, each a valid window label', () => {
    const labels = [0, 15, 30, 45].map((minute) =>
      windowOf('quarter-hour', new Date(Date.UTC(2026, 9, 18, 9, minute, 30))),
    );
    expect(new Set(labels).size).toBe(4);
    expect(labels.every((label) => parsePrimaryData({ window: label }) !== null)).toBe(true);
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
    // Patch 2 (section 16.5): the sweep runs every 15 minutes, with 15-minute windows.
    expect(JOB_WINDOW['media.sweep-pending']).toBe('quarter-hour');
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

describe('auth.mail (patch 2, review S8)', () => {
  const subjectId = '11111111-1111-4111-8111-111111111111';

  it('has its own queue and dead-letter queue, outside the scheduled types', () => {
    expect(AUTH_MAIL_QUEUES).toEqual({ queue: 'auth.mail', deadLetter: 'auth.mail.dlq' });
    expect(isJobType(AUTH_MAIL_JOB)).toBe(false);
  });

  it('uses 15-minute UTC windows', () => {
    const label = (iso: string) => windowOf(AUTH_MAIL_WINDOW, new Date(iso));
    expect(label('2026-10-18T09:00:00Z')).toBe('20261018T0900');
    expect(label('2026-10-18T09:14:59Z')).toBe('20261018T0900');
    expect(label('2026-10-18T09:15:00Z')).toBe('20261018T0915');
    expect(label('2026-10-18T23:59:59Z')).toBe('20261018T2345');
  });

  it('keeps the singleton keys of the old `authMailWindowOf` for every minute of a day', () => {
    // The removed copy of the 15-minute window (finding A10). The keys of the jobs in the queue must not change.
    const pad = (value: number) => String(value).padStart(2, '0');
    const legacyWindowOf = (now: Date) =>
      `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
      `T${pad(now.getUTCHours())}${pad(Math.floor(now.getUTCMinutes() / 15) * 15)}`;
    const data = { kind: 'REGISTER_CONFIRM' as const, subjectId };
    for (let minute = 0; minute < 24 * 60; minute += 1) {
      for (const offsetMs of [0, 59_999]) {
        const now = new Date(Date.UTC(2026, 9, 18, 0, minute) + offsetMs);
        expect(authMailJobKeys(data, now).singletonKey).toBe(
          `auth.mail:REGISTER_CONFIRM:${subjectId}:${legacyWindowOf(now)}`,
        );
      }
    }
  });

  it('gives the same keys to the same kind and subject in one window, and new keys in the next window', () => {
    const data = { kind: 'PASSWORD_RESET' as const, subjectId };
    const first = authMailJobKeys(data, new Date('2026-10-18T09:01:00Z'));
    expect(first.singletonKey).toBe(`auth.mail:PASSWORD_RESET:${subjectId}:20261018T0900`);
    expect(authMailJobKeys(data, new Date('2026-10-18T09:14:00Z'))).toEqual(first);
    expect(authMailJobKeys(data, new Date('2026-10-18T09:16:00Z')).id).not.toBe(first.id);
    expect(
      authMailJobKeys({ kind: 'REGISTER_NOTICE', subjectId }, new Date('2026-10-18T09:01:00Z')).id,
    ).not.toBe(first.id);
  });

  it('parses a valid payload and refuses the other payloads', () => {
    expect(parseAuthMailData({ kind: 'REGISTER_CONFIRM', subjectId })).toEqual({
      kind: 'REGISTER_CONFIRM',
      subjectId,
    });
    expect(parseAuthMailData({ kind: 'OTHER', subjectId })).toBeNull();
    expect(parseAuthMailData({ kind: 'PASSWORD_RESET', subjectId: 'x' })).toBeNull();
    expect(parseAuthMailData({ kind: 'PASSWORD_RESET' })).toBeNull();
    expect(parseAuthMailData(null)).toBeNull();
    expect(parseAuthMailData('PASSWORD_RESET')).toBeNull();
  });
});

describe('notices.purge (notices plan, step 3)', () => {
  it('is a daily scheduled job of the API process', () => {
    expect(SCHEDULED_JOB_TYPES).toContain('notices.purge');
    expect(isMediaJobType('notices.purge')).toBe(false);
    expect(JOB_WINDOW['notices.purge']).toBe('day');
  });
});
