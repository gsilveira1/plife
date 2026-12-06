import { AdminQueueName } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config/app-config';
import {
  AUTH_MAIL_QUEUES,
  JOB_TYPES,
  MEDIA_PROCESS_QUEUES,
  NOTICES_MAIL_QUEUES,
  queueNames,
} from '../jobs/job-definitions';
import { cronConfigKey, cronOf, queueCatalog } from './admin-jobs-catalog';

const BASE = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://u:p@localhost:1/db',
  DATABASE_URL_ADMIN: 'postgresql://a:p@localhost:1/db',
  JWT_PRIVATE_KEY: 'private',
  JWT_PUBLIC_KEY: 'public',
  PUBLIC_WEB_URL: 'http://localhost:4321',
  ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
  LOG_LEVEL: 'silent',
};

describe('queue catalog of the jobs panel', () => {
  const config = loadConfig({ ...BASE, JOBS_CRON_ANAMNESIS_EXPIRE: '7 * * * *' });
  const catalog = queueCatalog(config);

  it('maps a type to its configuration key', () => {
    expect(cronConfigKey('anamnesis.expire')).toBe('JOBS_CRON_ANAMNESIS_EXPIRE');
    expect(cronConfigKey('media.sweep-pending')).toBe('JOBS_CRON_MEDIA_SWEEP_PENDING');
    expect(cronOf(config, 'unknown.type')).toBeNull();
  });

  it('has a primary, a tenant, and a dead-letter queue for each scheduled type', () => {
    for (const type of JOB_TYPES) {
      const names = queueNames(type);
      expect(catalog).toContainEqual({
        name: names.primary,
        kind: 'PRIMARY',
        jobType: type,
        cron: expect.any(String) as unknown as string,
      });
      expect(catalog).toContainEqual({
        name: names.tenant,
        kind: 'TENANT',
        jobType: type,
        cron: null,
      });
      expect(catalog).toContainEqual({
        name: names.deadLetter,
        kind: 'DEAD_LETTER',
        jobType: type,
        cron: null,
      });
    }
  });

  it('gives every scheduled type a cron from the configuration (no type without a JOBS_CRON_* key)', () => {
    for (const queue of catalog.filter((q) => q.kind === 'PRIMARY')) {
      expect(queue.cron, `${queue.name} needs ${cronConfigKey(queue.jobType)}`).not.toBeNull();
    }
    expect(catalog.find((q) => q.name === 'anamnesis.expire')?.cron).toBe('7 * * * *');
  });

  it('has the event queues and their dead-letter queues', () => {
    for (const queues of [MEDIA_PROCESS_QUEUES, AUTH_MAIL_QUEUES, NOTICES_MAIL_QUEUES]) {
      expect(catalog).toContainEqual({
        name: queues.queue,
        kind: 'EVENT',
        jobType: queues.queue,
        cron: null,
      });
      expect(catalog).toContainEqual({
        name: queues.deadLetter,
        kind: 'DEAD_LETTER',
        jobType: queues.queue,
        cron: null,
      });
    }
  });

  it('has unique names that obey the contract', () => {
    const names = catalog.map((q) => q.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(AdminQueueName.safeParse(name).success, name).toBe(true);
    expect(catalog.length).toBe(JOB_TYPES.length * 3 + 6);
  });
});
