import { Injectable } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import argon2 from 'argon2';
import { getLogger } from '../telemetry/logger';

export const malformedHashCounter = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.crypto.malformed_hashes', {
    description: 'Stored password or PIN hashes that argon2 could not read',
  });

/**
 * argon2id hashing for passwords and PINs (section 7.5).
 * `DUMMY_HASH` keeps the response time of a failed lookup equal to the time of a failed verification.
 */
@Injectable()
export class PasswordService {
  private dummyHash: Promise<string> | undefined;
  private readonly logger = getLogger('crypto');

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
    } catch (error) {
      // A malformed hash is a data error, not a user error. Treat it as a mismatch, and tell the operators
      // (review finding A11). The log never contains the hash or the plain text.
      malformedHashCounter.add(1);
      this.logger.warn(
        { reason: error instanceof Error ? error.message : 'unknown' },
        'stored hash is malformed: the verification failed',
      );
      return false;
    }
  }

  /** Spends the time of one verification without a real hash (constant-time behaviour of login and unlock). */
  async burn(plain: string): Promise<void> {
    this.dummyHash ??= this.hash('personallife-dummy-password');
    await argon2.verify(await this.dummyHash, plain);
  }
}
