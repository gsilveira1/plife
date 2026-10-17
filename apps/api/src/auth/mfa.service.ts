import { Inject, Injectable } from '@nestjs/common';
import { generateSecret, generateURI, verify } from 'otplib';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { CryptoService } from '../crypto/crypto.service';

const TOTP_CODE = /^\d{6}$/;

/** Result of a TOTP check. `timeStep` is the step that the code matched. */
export type MfaCheck = { valid: true; timeStep: number } | { valid: false };

/** TOTP (RFC 6238) with `otplib`. The secret is stored encrypted with the master key. */
@Injectable()
export class MfaService {
  constructor(
    private readonly crypto: CryptoService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  newSecret(): string {
    return generateSecret();
  }

  otpauthUrl(email: string, secret: string): string {
    return generateURI({ issuer: this.config.MFA_ISSUER, label: email, secret });
  }

  /**
   * Verifies a code for the 30 s step of `now` (no tolerance). A step that is equal to or earlier than
   * `afterTimeStep` is refused, so that an accepted code cannot be used again (RFC 6238, section 5.2).
   * A malformed code is a wrong code, not an error.
   */
  async verifyCode(
    secret: string,
    code: string,
    now: Date,
    afterTimeStep?: number | null,
  ): Promise<MfaCheck> {
    if (!TOTP_CODE.test(code)) return { valid: false };
    const result = await verify({
      secret,
      token: code,
      epoch: Math.floor(now.getTime() / 1000),
      ...(afterTimeStep === null || afterTimeStep === undefined ? {} : { afterTimeStep }),
    });
    if (!result.valid) return { valid: false };
    // The TOTP strategy always returns the matched step. Without it, replay protection is not possible.
    if (!('timeStep' in result) || typeof result.timeStep !== 'number')
      throw new Error('TOTP verification returned no time step');
    return { valid: true, timeStep: result.timeStep };
  }

  encryptSecret(userId: string, secret: string): Buffer {
    return this.crypto.encryptWithMasterKey(Buffer.from(secret, 'utf8'), `mfa:${userId}`);
  }

  decryptSecret(userId: string, ciphertext: Uint8Array): string {
    return this.crypto
      .decryptWithMasterKey(Buffer.from(ciphertext), `mfa:${userId}`)
      .toString('utf8');
  }
}
