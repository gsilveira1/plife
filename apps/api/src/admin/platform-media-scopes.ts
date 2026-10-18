import { Injectable } from '@nestjs/common';
import type { UserPrincipal } from '../authz/principal';
import type { MediaOwnerScope } from '../exercise-media/media-owner-scope';
import type { TenantTx } from '../tenancy/prisma.service';
import { PlatformPrisma } from './platform-prisma';

/**
 * The PLATFORM owner strategy of the exercise media service (RN37): the rows have `tenantId = null` and
 * the queries use the admin connection (BYPASSRLS). It lives in the admin module, the only module that
 * can reach that connection (section 5.1).
 */
@Injectable()
export class PlatformMediaScopes {
  constructor(private readonly platform: PlatformPrisma) {}

  forAdmin(admin: UserPrincipal): MediaOwnerScope {
    return {
      owner: 'PLATFORM',
      tenantId: null,
      actorId: admin.userId,
      transaction: (fn) => this.platform.db.$transaction((tx) => fn(tx as unknown as TenantTx)),
    };
  }
}
