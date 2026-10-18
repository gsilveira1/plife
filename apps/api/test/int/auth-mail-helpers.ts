import type { MailMessage } from '../../src/auth/mail.port';

/** Test helpers of the sign-up and the auth e-mails (finding R-A12: one copy for the int specs). */
export const HOUR_MS = 3600 * 1000;

let counter = 0;

/** A new e-mail address for each call, so the tests of one database never collide. */
export function newEmail(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now()}-${counter}@test.local`;
}

/** The body of `POST /v1/auth/register`. Wave C: no password. */
export function signUp(email: string, name = 'Treinadora Nova') {
  return { name, email, acceptedTermsVersion: '2026-10' };
}

/** The password that the tests choose on the confirmation page. */
export const CONFIRM_PASSWORD = 'StrongPassword123!';

/** The token of the link of an auth e-mail: the fragment (`#token=`, P2-S2) or the old query. */
export function tokenOf(message: MailMessage | undefined): string {
  if (!message) throw new Error('no e-mail');
  const url = new URL(message.data.url);
  const token =
    new URLSearchParams(url.hash.replace(/^#/, '')).get('token') ?? url.searchParams.get('token');
  if (!token) throw new Error('the e-mail has no token');
  return token;
}
