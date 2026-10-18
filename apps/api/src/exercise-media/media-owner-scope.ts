import { Injectable } from '@nestjs/common';
import type { MediaOwner } from '@personallife/contracts';
import type { UserPrincipal } from '../authz/principal';
import { ForbiddenError } from '../common/errors/domain-error';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';

/**
 * The owner strategy of the exercise media service (RN37). One service holds the rules for the two
 * owners; the scope gives the owner and the database connection:
 * - TENANT: the tenant connection (RLS, `app.tenant_id`). Built by `TenantMediaScopes`.
 * - PLATFORM: the admin connection (BYPASSRLS), `tenantId = null`. Built in the admin module, because only
 *   the admin module can reach that connection (`no-platform-leak.spec.ts`).
 */
export interface MediaOwnerScope {
  readonly owner: MediaOwner;
  /** The owner of the rows. Null = platform media. */
  readonly tenantId: string | null;
  /** The user that does the action (`createdById`, audit). */
  readonly actorId: string;
  /** Runs `fn` in one transaction of the connection of the owner. */
  transaction<T>(fn: (db: TenantTx) => Promise<T>): Promise<T>;
}

/** Builds the TENANT scope of a trainer. */
@Injectable()
export class TenantMediaScopes {
  constructor(private readonly prisma: PrismaService) {}

  forUser(user: UserPrincipal): MediaOwnerScope {
    const tenantId = user.tenantId;
    if (!tenantId) throw new ForbiddenError('No active tenant');
    const db = this.prisma.forTenant(tenantId);
    return {
      owner: 'TENANT',
      tenantId,
      actorId: user.userId,
      transaction: (fn) => db.$transaction(fn),
    };
  }
}
