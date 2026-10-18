import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Clock } from '../common/clock';
import { EventJobs, JobsUnavailableError } from '../jobs/event-jobs';
import { authMailJobKeys } from '../jobs/job-definitions';
import type { AuthMailJobData } from '../jobs/job-definitions';
import { createRootLogger } from '../telemetry/logger';
import { AuthMailQueue, AuthMailSender, EventJobsAuthMailQueue } from './auth-mail.queue';

const NOW = new Date('2026-10-18T10:07:00.000Z');
const DATA: AuthMailJobData = {
  kind: 'REGISTER_CONFIRM',
  subjectId: '0f5d2a4e-1c3b-4d5e-8f60-718293a4b5c6',
};

const lines: Record<string, unknown>[] = [];

beforeAll(() => {
  createRootLogger(
    'info',
    new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(JSON.parse(chunk.toString('utf8')) as Record<string, unknown>);
        done();
      },
    }),
  );
});

afterAll(() => {
  createRootLogger('silent');
});

describe('EventJobsAuthMailQueue', () => {
  it('sends ids only, with the job id and the singleton key of the 15-minute window', async () => {
    const eventJobs = new EventJobs();
    const send = vi.fn().mockResolvedValue('job-1');
    eventJobs.attach({ send } as never);
    const queue = new EventJobsAuthMailQueue(eventJobs, { now: () => NOW } as Clock);
    await expect(
      queue.enqueue({ ...DATA, email: 'ana@example.com' } as AuthMailJobData),
    ).resolves.toBe(true);
    const keys = authMailJobKeys(DATA, NOW);
    expect(send).toHaveBeenCalledWith('auth.mail', DATA, {
      id: keys.id,
      singletonKey: keys.singletonKey,
    });
    expect(keys.singletonKey).toBe(`auth.mail:REGISTER_CONFIRM:${DATA.subjectId}:20261018T1000`);
  });

  it('returns false when the same e-mail is already in the window', async () => {
    const eventJobs = new EventJobs();
    eventJobs.attach({ send: vi.fn().mockResolvedValue(null) } as never);
    const queue = new EventJobsAuthMailQueue(eventJobs, { now: () => NOW } as Clock);
    await expect(queue.enqueue(DATA)).resolves.toBe(false);
  });

  it('throws JobsUnavailableError when the job runner is not running', async () => {
    const queue = new EventJobsAuthMailQueue(new EventJobs(), { now: () => NOW } as Clock);
    await expect(queue.enqueue(DATA)).rejects.toBeInstanceOf(JobsUnavailableError);
  });
});

describe('AuthMailSender (graceful degradation)', () => {
  class FailingQueue extends AuthMailQueue {
    constructor(private readonly error: Error) {
      super();
    }
    enqueue(): Promise<boolean> {
      return Promise.reject(this.error);
    }
  }

  it('does not throw when the job runner is off, and logs an error without an address', async () => {
    lines.length = 0;
    const sender = new AuthMailSender(new FailingQueue(new JobsUnavailableError()));
    await expect(sender.send(DATA)).resolves.toBeUndefined();
    const entry = lines.find((line) => line['msg'] === 'auth e-mail could not be queued');
    expect(entry).toMatchObject({
      level: 50,
      kind: 'REGISTER_CONFIRM',
      subjectId: DATA.subjectId,
      reason: 'jobs_unavailable',
      errorName: 'JobsUnavailableError',
    });
  });

  it('does not throw when the send fails, and keeps only the error name and codes', async () => {
    lines.length = 0;
    const failure = Object.assign(new Error('connect ECONNREFUSED for ana@example.com'), {
      code: 'ECONNREFUSED',
    });
    const sender = new AuthMailSender(new FailingQueue(failure));
    await expect(sender.send(DATA)).resolves.toBeUndefined();
    const entry = lines.find((line) => line['msg'] === 'auth e-mail could not be queued');
    expect(entry).toMatchObject({ reason: 'send_failed', errorCodes: ['ECONNREFUSED'] });
    expect(JSON.stringify(lines)).not.toContain('ana@example.com');
  });

  it('logs an info line when the window skips the e-mail', async () => {
    lines.length = 0;
    const queue = new (class extends AuthMailQueue {
      enqueue(): Promise<boolean> {
        return Promise.resolve(false);
      }
    })();
    await new AuthMailSender(queue).send(DATA);
    expect(lines).toEqual([
      expect.objectContaining({
        level: 30,
        msg: 'auth e-mail skipped: the same e-mail was sent in this window',
      }),
    ]);
  });
});
