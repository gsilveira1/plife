import { describe, expect, it, vi } from 'vitest';
import type { Clock } from '../common/clock';
import type { AppConfig } from '../config/app-config';
import { sha256Hex } from '../crypto/crypto.service';
import { EventJobs } from '../jobs/event-jobs';
import { TransientJobError, classifyError } from '../jobs/job-errors';
import type { PrismaService } from '../tenancy/prisma.service';
import {
  AUTH_MAIL_EXPIRE_SECONDS,
  AuthMailJobs,
  InvalidAuthMailPayloadError,
} from './auth-mail.jobs';
import type { AuthMailLimits } from './auth-mail-limits';
import type { MailMessage, MailPort } from './mail.port';
import type { PendingRegistrationsRepository } from './pending-registrations.repository';

const NOW = new Date('2026-10-18T10:00:00.000Z');
const PENDING_ID = '0f5d2a4e-1c3b-4d5e-8f60-718293a4b5c6';
const USER_ID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

function setup(
  options: {
    pending?: { email: string } | null;
    user?: { id: string; email: string } | null;
    mailError?: Error;
    runsScheduledJobs?: boolean;
    /** P2-S3: false = the hourly limit of the platform is reached. */
    globalAllowed?: boolean;
  } = {},
) {
  const sent: MailMessage[] = [];
  const mail: MailPort = {
    send: vi.fn(async (message: MailMessage) => {
      if (options.mailError) throw options.mailError;
      sent.push(message);
    }),
  };
  const rotateToken = vi.fn().mockResolvedValue(options.pending ?? null);
  const restoreToken = vi.fn().mockResolvedValue(undefined);
  const pending = { rotateToken, restoreToken } as unknown as PendingRegistrationsRepository;
  const allowGlobal = vi.fn().mockResolvedValue(options.globalAllowed ?? true);
  const limits = { allowGlobal } as unknown as AuthMailLimits;
  const createToken = vi.fn().mockResolvedValue({ id: 'reset-1' });
  const deleteTokens = vi.fn().mockResolvedValue({ count: 1 });
  const prisma = {
    base: {
      user: { findUnique: vi.fn().mockResolvedValue(options.user ?? null) },
      passwordResetToken: { create: createToken, deleteMany: deleteTokens },
    },
  } as unknown as PrismaService;
  const config = {
    PUBLIC_WEB_URL: 'http://localhost:4321/',
    PASSWORD_RESET_TTL_MINUTES: 60,
    REGISTRATION_TTL_HOURS: 24,
    runsScheduledJobs: options.runsScheduledJobs ?? true,
  } as AppConfig;
  const clock = { now: () => NOW } as Clock;
  const eventJobs = new EventJobs();
  const jobs = new AuthMailJobs(eventJobs, prisma, pending, limits, clock, mail, config);
  return {
    jobs,
    eventJobs,
    sent,
    rotateToken,
    restoreToken,
    allowGlobal,
    createToken,
    deleteTokens,
  };
}

/** P2-S2: the token is in the fragment of the link. */
function tokenOf(message: MailMessage): string {
  return new URLSearchParams(new URL(message.data.url).hash.slice(1)).get('token')!;
}

describe('AuthMailJobs (auth.mail, section 16.4)', () => {
  it('registers the event job only in a process that runs the scheduled jobs', () => {
    const api = setup();
    api.jobs.onModuleInit();
    expect(api.eventJobs.definitions()).toEqual([
      expect.objectContaining({
        type: 'auth.mail',
        queues: { queue: 'auth.mail', deadLetter: 'auth.mail.dlq' },
        expireInSeconds: AUTH_MAIL_EXPIRE_SECONDS,
      }),
    ]);
    const worker = setup({ runsScheduledJobs: false });
    worker.jobs.onModuleInit();
    expect(worker.eventJobs.definitions()).toEqual([]);
  });

  it('REGISTER_CONFIRM: writes the SHA-256 of a 32-byte token and sends the confirmation link', async () => {
    const { jobs, sent, rotateToken, restoreToken } = setup({
      pending: { email: 'ana@example.com' },
    });
    const output = await jobs.handle({ kind: 'REGISTER_CONFIRM', subjectId: PENDING_ID });
    expect(output).toEqual({ kind: 'REGISTER_CONFIRM', subjectId: PENDING_ID, sent: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: 'ana@example.com', template: 'register-confirm' });
    // P2-S2: the token is in the fragment, never in the query.
    expect(sent[0]!.data.url).toMatch(/^http:\/\/localhost:4321\/confirm-registration#token=/);
    expect(new URL(sent[0]!.data.url).search).toBe('');
    expect(sent[0]!.data.validForMinutes).toBe(24 * 60);
    const token = tokenOf(sent[0]!);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(rotateToken).toHaveBeenCalledWith(PENDING_ID, sha256Hex(token), NOW);
    expect(restoreToken).not.toHaveBeenCalled();
    // The output that pg-boss keeps has no address and no token.
    expect(JSON.stringify(output)).not.toMatch(/ana@example\.com|token/);
  });

  it('REGISTER_CONFIRM: a failed delivery makes the earlier link current again (P2-A5)', async () => {
    const transient = new TransientJobError('Temporary SMTP failure');
    const { jobs, rotateToken, restoreToken } = setup({
      pending: { email: 'ana@example.com' },
      mailError: transient,
    });
    const error = await jobs
      .handle({ kind: 'REGISTER_CONFIRM', subjectId: PENDING_ID })
      .catch((caught: unknown) => caught);
    expect(error).toBe(transient);
    const [, tokenHash] = rotateToken.mock.calls[0] as [string, string, Date];
    expect(restoreToken).toHaveBeenCalledWith(PENDING_ID, tokenHash);
  });

  it('P2-S3: over the hourly limit of the platform, sends nothing and makes no token', async () => {
    const { jobs, sent, rotateToken, createToken } = setup({
      pending: { email: 'ana@example.com' },
      user: { id: USER_ID, email: 'bia@example.com' },
      globalAllowed: false,
    });
    for (const kind of ['REGISTER_CONFIRM', 'REGISTER_NOTICE', 'PASSWORD_RESET'] as const) {
      await expect(jobs.handle({ kind, subjectId: PENDING_ID })).resolves.toEqual({
        kind,
        subjectId: PENDING_ID,
        sent: false,
        limited: true,
      });
    }
    expect(sent).toEqual([]);
    expect(rotateToken).not.toHaveBeenCalled();
    expect(createToken).not.toHaveBeenCalled();
  });

  it('REGISTER_CONFIRM: ends with no e-mail when the pending row is gone or expired', async () => {
    const { jobs, sent } = setup({ pending: null });
    await expect(jobs.handle({ kind: 'REGISTER_CONFIRM', subjectId: PENDING_ID })).resolves.toEqual(
      { kind: 'REGISTER_CONFIRM', subjectId: PENDING_ID, sent: false },
    );
    expect(sent).toEqual([]);
  });

  it('REGISTER_NOTICE: sends the notice with the link of the forgot-password page and no token', async () => {
    const { jobs, sent, createToken } = setup({ user: { id: USER_ID, email: 'bia@example.com' } });
    await jobs.handle({ kind: 'REGISTER_NOTICE', subjectId: USER_ID });
    expect(createToken).not.toHaveBeenCalled();
    expect(sent).toEqual([
      {
        to: 'bia@example.com',
        template: 'register-notice',
        data: { url: 'http://localhost:4321/reset-password' },
      },
    ]);
  });

  it('PASSWORD_RESET: creates the reset token, sends the reset link, then removes the older tokens', async () => {
    const { jobs, sent, createToken, deleteTokens } = setup({
      user: { id: USER_ID, email: 'bia@example.com' },
    });
    await jobs.handle({ kind: 'PASSWORD_RESET', subjectId: USER_ID });
    const token = tokenOf(sent[0]!);
    expect(sent[0]!.data.url).toMatch(/^http:\/\/localhost:4321\/reset-password#token=/);
    expect(sent[0]!.data.validForMinutes).toBe(60);
    expect(deleteTokens).toHaveBeenCalledWith({
      where: { userId: USER_ID, usedAt: null, id: { not: 'reset-1' } },
    });
    expect(createToken).toHaveBeenCalledWith({
      data: {
        userId: USER_ID,
        tokenHash: sha256Hex(token),
        expiresAt: new Date(NOW.getTime() + 60 * 60_000),
      },
      select: { id: true },
    });
  });

  it('PASSWORD_RESET: removes the token when the delivery fails, and keeps the error class', async () => {
    const transient = new TransientJobError('Temporary SMTP failure');
    const { jobs, deleteTokens } = setup({
      user: { id: USER_ID, email: 'bia@example.com' },
      mailError: transient,
    });
    const error = await jobs
      .handle({ kind: 'PASSWORD_RESET', subjectId: USER_ID })
      .catch((caught: unknown) => caught);
    expect(error).toBe(transient);
    expect(classifyError(error)).toBe('transient');
    // Only the new token goes away: the older links stay valid after a failed delivery.
    expect(deleteTokens).toHaveBeenCalledTimes(1);
    expect(deleteTokens).toHaveBeenCalledWith({ where: { id: 'reset-1' } });
  });

  it('ends with no e-mail when the user is gone', async () => {
    const { jobs, sent } = setup({ user: null });
    await expect(
      jobs.handle({ kind: 'PASSWORD_RESET', subjectId: USER_ID }),
    ).resolves.toMatchObject({ sent: false });
    expect(sent).toEqual([]);
  });

  it('refuses a bad payload with a permanent error (no retry)', async () => {
    const { jobs } = setup();
    for (const data of [
      null,
      {},
      { kind: 'PASSWORD_RESET', subjectId: 'not-a-uuid' },
      { kind: 'OTHER', subjectId: USER_ID },
      { kind: 'PASSWORD_RESET', subjectId: USER_ID.toUpperCase().replace('A', 'Z') },
    ]) {
      const error = await jobs.handle(data).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(InvalidAuthMailPayloadError);
      expect(classifyError(error)).toBe('permanent');
    }
  });
});
