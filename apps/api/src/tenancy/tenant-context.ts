import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable } from '@nestjs/common';

export interface TenantContextStore {
  tenantId: string | null;
  userId: string | null;
}

/**
 * Request-scoped tenant context on `AsyncLocalStorage` (section 5.1).
 * The middleware opens a store for each request; the guards fill it after authentication.
 */
@Injectable()
export class TenantContext {
  private readonly storage = new AsyncLocalStorage<TenantContextStore>();

  run<T>(store: TenantContextStore, fn: () => T): T {
    return this.storage.run(store, fn);
  }

  get(): TenantContextStore | undefined {
    return this.storage.getStore();
  }

  /** Current tenant id. Throws when no tenant is active: a tenant query outside a tenant context is a programming error. */
  requireTenantId(): string {
    const tenantId = this.storage.getStore()?.tenantId;
    if (!tenantId) throw new Error('No tenant in the current context');
    return tenantId;
  }

  set(update: Partial<TenantContextStore>): void {
    const store = this.storage.getStore();
    if (!store) throw new Error('TenantContext.set called outside a request context');
    Object.assign(store, update);
  }
}
