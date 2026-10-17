import { Injectable } from '@nestjs/common';
import type { TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { CryptoService, decryptWithKey, encryptWithKey, toBytes } from './crypto.service';

/** The dev seed stores a placeholder row with this version. It is replaced by a real key on first use. */
const PLACEHOLDER_KEY_VERSION = 0;

/**
 * Envelope encryption for each tenant (section 9 and 12.3). The data key is created with the tenant and
 * unwrapped on demand. Wave 2 uses `encrypt`/`decrypt` for the anamnesis answers.
 */
@Injectable()
export class TenantKeyService {
  private readonly cache = new Map<string, { key: Buffer; version: number }>();
  private readonly logger = getLogger('tenant-keys');

  constructor(private readonly crypto: CryptoService) {}

  async createForTenant(tx: TenantTx, tenantId: string): Promise<void> {
    const dataKey = this.crypto.newDataKey();
    await tx.tenantDataKey.create({
      data: {
        tenantId,
        wrappedKey: toBytes(this.crypto.wrapDataKey(dataKey, tenantId)),
        keyVersion: 1,
      },
    });
    this.cache.set(tenantId, { key: dataKey, version: 1 });
  }

  async getKey(tx: TenantTx, tenantId: string): Promise<{ key: Buffer; version: number }> {
    const cached = this.cache.get(tenantId);
    if (cached) return cached;
    const row = await tx.tenantDataKey.findUnique({ where: { tenantId } });
    if (!row) throw new Error(`Tenant ${tenantId} has no data key`);
    if (row.keyVersion === PLACEHOLDER_KEY_VERSION) return this.replacePlaceholder(tx, tenantId);
    const entry = {
      key: this.crypto.unwrapDataKey(Buffer.from(row.wrappedKey), tenantId),
      version: row.keyVersion,
    };
    this.cache.set(tenantId, entry);
    return entry;
  }

  /** Wave 2 (anamnesis): wraps a real key over the dev placeholder. Nothing was encrypted with version 0. */
  private async replacePlaceholder(
    tx: TenantTx,
    tenantId: string,
  ): Promise<{ key: Buffer; version: number }> {
    const dataKey = this.crypto.newDataKey();
    await tx.tenantDataKey.update({
      where: { tenantId },
      data: { wrappedKey: toBytes(this.crypto.wrapDataKey(dataKey, tenantId)), keyVersion: 1 },
    });
    this.logger.info({ tenantId }, 'tenant data key placeholder replaced by a wrapped key');
    const entry = { key: dataKey, version: 1 };
    this.cache.set(tenantId, entry);
    return entry;
  }

  /** Drops the cached key of a tenant, so the next use reads the row again (key rotation, tests). */
  forget(tenantId: string): void {
    this.cache.delete(tenantId);
  }

  async encrypt(
    tx: TenantTx,
    tenantId: string,
    plaintext: Buffer,
    aad: string,
  ): Promise<{ ciphertext: Buffer; keyVersion: number }> {
    const { key, version } = await this.getKey(tx, tenantId);
    return { ciphertext: encryptWithKey(key, plaintext, aad), keyVersion: version };
  }

  async decrypt(tx: TenantTx, tenantId: string, ciphertext: Buffer, aad: string): Promise<Buffer> {
    const { key } = await this.getKey(tx, tenantId);
    return decryptWithKey(key, ciphertext, aad);
  }
}
