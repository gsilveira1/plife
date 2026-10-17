import { generate } from 'otplib';
import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../config/app-config';
import type { CryptoService } from '../crypto/crypto.service';
import { MfaService } from './mfa.service';

const mfa = new MfaService({} as CryptoService, { MFA_ISSUER: 'PersonalLife' } as AppConfig);
const now = new Date('2026-10-17T10:00:10.000Z');
const epoch = Math.floor(now.getTime() / 1000);
const step = Math.floor(epoch / 30);

describe('MfaService.verifyCode (S4)', () => {
  it('accepts the code of the step of the given time and returns the step', async () => {
    const secret = mfa.newSecret();
    const result = await mfa.verifyCode(secret, await generate({ secret, epoch }), now);
    expect(result).toEqual({ valid: true, timeStep: step });
  });

  it('refuses a code of a step that was already used (replay)', async () => {
    const secret = mfa.newSecret();
    const code = await generate({ secret, epoch });
    expect(await mfa.verifyCode(secret, code, now, step)).toEqual({ valid: false });
    expect(await mfa.verifyCode(secret, code, now, step - 1)).toEqual({
      valid: true,
      timeStep: step,
    });
  });

  it('uses the given time, not the system time', async () => {
    const secret = mfa.newSecret();
    const later = new Date(now.getTime() + 60_000);
    const code = await generate({ secret, epoch });
    expect(await mfa.verifyCode(secret, code, later)).toEqual({ valid: false });
  });

  it('refuses a malformed code without an exception', async () => {
    const secret = mfa.newSecret();
    expect(await mfa.verifyCode(secret, 'abc', now)).toEqual({ valid: false });
  });
});
