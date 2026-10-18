import { Injectable } from '@nestjs/common';
import type { ClientModality, ClientStatus } from '@personallife/contracts';
import { NotFoundError } from '../common/errors/domain-error';
import type { Prisma } from '../generated/prisma/client';
import type { TenantTx } from '../tenancy/prisma.service';
import { CLIENT_INCLUDE } from './clients.mapper';
import type { ClientRow } from './clients.mapper';
import type { ClientCursor } from './cursor';

/** The fields of a client that the ownership policy needs. */
export interface ClientRef {
  id: string;
  trainerId: string;
}

export interface ListClientsFilter {
  q?: string | undefined;
  status?: ClientStatus | undefined;
  modality?: ClientModality | undefined;
  trainerId?: string | undefined;
  after?: ClientCursor | undefined;
  limit: number;
}

/**
 * Data access of the clients module. Every method takes the tenant-scoped client (or transaction) of the
 * caller, so the RLS context is always set and a soft-deleted client is invisible everywhere.
 */
@Injectable()
export class ClientsRepository {
  /** Returns the client with its relations, or null when it does not exist or is soft deleted. */
  findById(db: TenantTx, id: string): Promise<ClientRow | null> {
    return db.client.findFirst({ where: { id, deletedAt: null }, include: CLIENT_INCLUDE });
  }

  async findByIdOrThrow(db: TenantTx, id: string): Promise<ClientRow> {
    const row = await this.findById(db, id);
    if (!row) throw new NotFoundError('Client not found');
    return row;
  }

  /**
   * The id and the owner of a visible client. The routes of other modules use it with the client policy, so
   * they do not load the relations of `findById` (and do not copy a `requireClient` helper, finding A10).
   */
  async findRefOrThrow(db: TenantTx, id: string): Promise<ClientRef> {
    const row = await db.client.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, trainerId: true },
    });
    if (!row) throw new NotFoundError('Client not found');
    return row;
  }

  /** Page ordered by `name, id`. Returns `limit + 1` rows so the caller knows whether a next page exists. */
  list(db: TenantTx, filter: ListClientsFilter): Promise<ClientRow[]> {
    const where: Prisma.ClientWhereInput = { deletedAt: null };
    if (filter.status) where.status = filter.status;
    if (filter.modality) where.modality = filter.modality;
    if (filter.trainerId) where.trainerId = filter.trainerId;
    if (filter.q) where.name = { contains: filter.q, mode: 'insensitive' };
    if (filter.after) {
      where.OR = [
        { name: { gt: filter.after.name } },
        { name: filter.after.name, id: { gt: filter.after.id } },
      ];
    }
    return db.client.findMany({
      where,
      include: CLIENT_INCLUDE,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: filter.limit + 1,
    });
  }

  /** RN36: only ACTIVE clients that are not soft deleted count against the plan. */
  countActive(db: TenantTx): Promise<number> {
    return db.client.count({ where: { status: 'ACTIVE', deletedAt: null } });
  }
}
