import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';

/**
 * argon2id hashing for passwords and PINs (section 7.5).
 * `DUMMY_HASH` keeps the response time of a failed lookup equal to the time of a failed verification.
 */
@Injectable()
export class PasswordService {
  private dummyHash: Promise<string> | undefined;

  hash(plain: string): Promise<string> {
    return argon2.hash(plain, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
  }

  async verify(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      // A malformed hash is a data error, not a user error. Treat it as a mismatch.
      return false;
    }
  }

  /** Spends the time of one verification without a real hash (constant-time behaviour of login and unlock). */
  async burn(plain: string): Promise<void> {
    this.dummyHash ??= this.hash('personallife-dummy-password');
    await argon2.verify(await this.dummyHash, plain);
  }
}
