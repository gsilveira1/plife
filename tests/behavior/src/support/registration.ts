/**
 * Patch 2 (review S8, section 16.4): the sign-up answers 202 and the account exists only after the e-mail
 * confirmation. The suite does not read the e-mails. It plants a known token hash on the pending row
 * (`BDD_DATABASE_URL`) and then calls the confirm route (implementation plan, section 8.3).
 */
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { RegisterTrainerRequest, TokenResponse } from '@personallife/contracts';
import { query } from './db.js';
import type { ApiWorld } from './world.js';

/** The open states of a pg-boss job. */
const OPEN_JOB_STATES = ['created', 'retry', 'active'];

/** The id of the pending registration of `email`. */
export async function pendingRegistrationId(email: string): Promise<string> {
  const rows = await query<{ id: string }>(
    `SELECT "id" FROM "pending_registrations" WHERE "email" = $1`,
    [email],
  );
  const row = rows[0];
  if (!row) throw new Error(`no pending registration for ${email}`);
  return row.id;
}

/**
 * Plants a known confirmation token on the pending registration of `email` and returns the token. The CI
 * API runs the job runner, so the `auth.mail` job writes its own token first; the helper waits until that
 * job settles, so that the job does not replace the planted hash.
 */
export async function plantRegistrationToken(email: string): Promise<string> {
  const id = await pendingRegistrationId(email);
  const deadline = Date.now() + 20_000;
  for (;;) {
    const rows = await query<{ open: number }>(
      `SELECT count(*)::int AS open FROM pgboss.job
        WHERE name = 'auth.mail' AND data->>'subjectId' = $1 AND state::text = ANY($2)`,
      [id, OPEN_JOB_STATES],
    );
    if ((rows[0]?.open ?? 0) === 0) break;
    if (Date.now() > deadline) throw new Error('the auth.mail job did not settle');
    await sleep(100);
  }
  const token = randomBytes(32).toString('base64url');
  await query(`UPDATE "pending_registrations" SET "tokenHash" = $1 WHERE "id" = $2`, [
    createHash('sha256').update(token).digest('hex'),
    id,
  ]);
  return token;
}

/** Sends the sign-up and checks the 202 answer of patch 2. */
export async function requestRegistration(
  world: ApiWorld,
  input: RegisterTrainerRequest,
): Promise<void> {
  const response = await world.request('POST', '/v1/auth/register', input, { auth: false });
  if (response.status !== 202) {
    throw new Error(`register answered ${response.status}: ${JSON.stringify(response.body)}`);
  }
}

/**
 * Sign-up, planted token, and confirmation with `password`. Wave C: the person chooses the password on the
 * confirmation page, so the confirmation carries it. Returns the session of the confirmation.
 */
export async function registerAndConfirm(
  world: ApiWorld,
  input: RegisterTrainerRequest,
  password: string,
): Promise<TokenResponse> {
  await requestRegistration(world, input);
  const token = await plantRegistrationToken(input.email);
  const confirmed = await world.request(
    'POST',
    '/v1/auth/register/confirm',
    { token, password },
    { auth: false },
  );
  if (confirmed.status !== 200) {
    throw new Error(
      `register confirm answered ${confirmed.status}: ${JSON.stringify(confirmed.body)}`,
    );
  }
  return confirmed.body as TokenResponse;
}
