import { vi } from 'vitest';
import type { TenantPrisma, TenantTx } from '../tenancy/prisma.service';

/**
 * Test double of a tenant client that refuses each model call outside `$transaction` (review finding A4:
 * each call outside a transaction is one more interactive transaction and one more connection checkout).
 * `transactions` counts the calls of `$transaction`.
 */
export function strictTenantDb(tenantId: string, tx: Record<string, unknown>) {
  const transactions = vi.fn();
  const db = new Proxy(
    {},
    {
      get(_target, property) {
        if (property === 'tenantId') return tenantId;
        if (property === '$transaction')
          return async (fn: (inner: TenantTx) => Promise<unknown>) => {
            transactions();
            return fn(tx as unknown as TenantTx);
          };
        if (property === 'then') return undefined;
        throw new Error(`query outside the transaction: ${String(property)}`);
      },
    },
  ) as unknown as TenantPrisma;
  return { db, transactions };
}
