import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** Encrypts with AES-256-GCM. Output layout: iv (12) + tag (16) + ciphertext. */
export function encryptWithKey(key: Buffer, plaintext: Buffer, aad?: string): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  if (aad) cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

export function decryptWithKey(key: Buffer, payload: Buffer, aad?: string): Buffer {
  if (payload.length < IV_BYTES + TAG_BYTES) throw new Error('Ciphertext is too short');
  const iv = payload.subarray(0, IV_BYTES);
  const tag = payload.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const ciphertext = payload.subarray(IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  if (aad) decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/** Copies a Buffer into a plain `Uint8Array<ArrayBuffer>`, the type of the Prisma `Bytes` fields. */
export function toBytes(buffer: Buffer): Uint8Array<ArrayBuffer> {
  return new Uint8Array(buffer);
}

export function sha256Hex(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

/** 32 random bytes as base64url (at least 128 bits, section 7.5). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}

/** Master-key operations (section 12.3). The master key comes from `ENCRYPTION_MASTER_KEY`. */
@Injectable()
export class CryptoService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  /** Encrypts a platform secret (for example the MFA secret of a user) directly with the master key. */
  encryptWithMasterKey(plaintext: Buffer, aad: string): Buffer {
    return encryptWithKey(this.config.ENCRYPTION_MASTER_KEY, plaintext, aad);
  }

  decryptWithMasterKey(payload: Buffer, aad: string): Buffer {
    return decryptWithKey(this.config.ENCRYPTION_MASTER_KEY, payload, aad);
  }

  /** Wraps a tenant data key with the master key. */
  wrapDataKey(dataKey: Buffer, tenantId: string): Buffer {
    return encryptWithKey(
      this.config.ENCRYPTION_MASTER_KEY,
      dataKey,
      `tenant-data-key:${tenantId}`,
    );
  }

  unwrapDataKey(wrapped: Buffer, tenantId: string): Buffer {
    return decryptWithKey(
      this.config.ENCRYPTION_MASTER_KEY,
      wrapped,
      `tenant-data-key:${tenantId}`,
    );
  }

  newDataKey(): Buffer {
    return randomBytes(32);
  }
}
