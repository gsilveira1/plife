import { Inject, Injectable } from '@nestjs/common';
import { generateSecret, generateURI, verify } from 'otplib';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { CryptoService } from '../crypto/crypto.service';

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

  async verifyCode(secret: string, code: string): Promise<boolean> {
    const result = await verify({ secret, token: code });
    return result.valid;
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
