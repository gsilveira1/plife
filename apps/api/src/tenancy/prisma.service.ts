import { Inject, Injectable } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { PrismaClient } from '../generated/prisma/client';
import { getLogger } from '../telemetry/logger';
import { TENANT_DELEGATES, tenantArgsExtension } from './tenant-extension';
import { TenantContext } from './tenant-context';

/** Transaction client inside a tenant scope. The arguments are rewritten and `app.tenant_id` is set. */
export type TenantTx = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends' | '$use'
>;

/** Tenant-scoped client: every operation runs in a transaction that first sets `app.tenant_id`. */
export interface TenantPrisma extends TenantTx {
  readonly tenantId: string;
  $transaction<T>(fn: (tx: TenantTx) => Promise<T>): Promise<T>;
}

/** User-scoped client for the identity tables: sets `app.user_id` so the user reads the own memberships. */
export interface UserPrisma extends TenantTx {
  $transaction<T>(fn: (tx: TenantTx) => Promise<T>): Promise<T>;
}

const RAW_METHODS = new Set(['$queryRaw', '$queryRawUnsafe', '$executeRaw', '$executeRawUnsafe']);

type SetContext = (tx: TenantTx) => Promise<void>;

/**
 * Wraps a Prisma client so that each model operation and each raw query runs inside an interactive
 * transaction that first applies `setContext` (the `set_config` calls). `$transaction(fn)` sets the context
 * once and then runs `fn` on the transaction client.
 */
function scopedClient<T extends object>(
  client: PrismaClient,
  setContext: SetContext,
  extra: Record<string, unknown> = {},
): T {
  const runInTx = <R>(fn: (tx: TenantTx) => Promise<R>): Promise<R> =>
    client.$transaction(async (tx) => {
      await setContext(tx as unknown as TenantTx);
      return fn(tx as unknown as TenantTx);
    });

  const handler: ProxyHandler<PrismaClient> = {
    get(target, property, receiver) {
      if (typeof property === 'string' && property in extra) return extra[property];
      if (property === '$transaction') return runInTx;
      if (typeof property === 'string' && RAW_METHODS.has(property)) {
        return (...args: unknown[]) =>
          runInTx((tx) =>
            (tx as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[property]!(
              ...args,
            ),
          );
      }
      const value = Reflect.get(target, property, receiver) as unknown;
      if (
        typeof property === 'string' &&
        !property.startsWith('$') &&
        value &&
        typeof value === 'object'
      ) {
        // Model delegate: wrap each operation in a transaction that sets the context first.
        return new Proxy(value as Record<string, unknown>, {
          get(delegate, operation) {
            const method = Reflect.get(delegate, operation) as unknown;
            if (typeof method !== 'function' || typeof operation !== 'string') return method;
            return (args: unknown) =>
              runInTx((tx) => {
                const txDelegate = (
                  tx as unknown as Record<string, Record<string, (a: unknown) => Promise<unknown>>>
                )[property]!;
                return txDelegate[operation]!(args);
              });
          },
        });
      }
      return value;
    },
  };
  return new Proxy(client, handler) as unknown as T;
}

/**
 * Owns the Prisma clients (section 5.1):
 * - `base`: the API role without a tenant context. Only for the platform and identity tables.
 *   A tenant table queried through `base` returns zero rows (RLS) and is a programming error.
 * - `forTenant(id)`: tenant-scoped client with the argument rewrite and `set_config('app.tenant_id')`.
 * - `forUser(id)`: identity client with `set_config('app.user_id')` (memberships of the user).
 * - `forPlatform()`: the admin connection (BYPASSRLS). Only the `admin` module may inject it.
 */
@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly base: PrismaClient;
  private adminClient: PrismaClient | undefined;
  private readonly tenantClients = new Map<string, TenantPrisma>();
  private readonly logger = getLogger('prisma');

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly context: TenantContext,
  ) {
    this.base = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: config.DATABASE_URL,
        max: config.DATABASE_POOL_SIZE,
      }),
    });
  }

  /** Tenant-scoped client. The clients are cached by tenant id (an extension holds no connection). */
  forTenant(tenantId: string): TenantPrisma {
    const cached = this.tenantClients.get(tenantId);
    if (cached) return cached;
    if (this.tenantClients.size >= 1000) this.tenantClients.clear();
    const extended = this.base.$extends(tenantArgsExtension(tenantId)) as unknown as PrismaClient;
    const client = scopedClient<TenantPrisma>(
      extended,
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
      },
      { tenantId },
    );
    this.tenantClients.set(tenantId, client);
    return client;
  }

  /** Tenant-scoped client of the current request context. */
  current(): TenantPrisma {
    return this.forTenant(this.context.requireTenantId());
  }

  forUser(userId: string): UserPrisma {
    return scopedClient<UserPrisma>(this.base, async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id', ${userId}, true)`;
    });
  }

  /** Admin connection with BYPASSRLS. Throws when `DATABASE_URL_ADMIN` is not configured. */
  forPlatform(): PrismaClient {
    if (!this.adminClient) {
      if (!this.config.DATABASE_URL_ADMIN) throw new Error('DATABASE_URL_ADMIN is not configured');
      this.adminClient = new PrismaClient({
        adapter: new PrismaPg({
          connectionString: this.config.DATABASE_URL_ADMIN,
          max: this.config.DATABASE_POOL_SIZE,
        }),
      });
    }
    return this.adminClient;
  }

  /** True when `property` names a delegate of a tenant model. */
  static isTenantDelegate(property: string): boolean {
    return TENANT_DELEGATES.has(property);
  }

  async onModuleDestroy(): Promise<void> {
    await this.base.$disconnect();
    if (this.adminClient) await this.adminClient.$disconnect();
    this.logger.debug('prisma disconnected');
  }
}
