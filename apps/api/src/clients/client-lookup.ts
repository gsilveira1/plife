import { NotFoundError } from '../common/errors/domain-error';
import type { Client } from '../generated/prisma/client';
import type { TenantTx } from '../tenancy/prisma.service';

/** The fields of a client that the ownership policy needs. */
export interface ClientRef {
  id: string;
  trainerId: string;
}

/**
 * The client lookups of the routes of all the modules (finding A10: one copy, not a `requireClient` helper in
 * each service). The caller gives its tenant-scoped client (or transaction), so RLS hides the clients of
 * other tenants. A soft-deleted client is not visible: the lookup answers 404 `Client not found`.
 */

/** The full row of a visible client, for the rules that read more than the owner (sex, modality, status). */
export async function findClientOrThrow(db: TenantTx, id: string): Promise<Client> {
  const client = await db.client.findUnique({ where: { id } });
  if (!client || client.deletedAt) throw new NotFoundError('Client not found');
  return client;
}

/** The id and the owner of a visible client, for the client policy only (no relations, no personal data). */
export async function findClientRefOrThrow(db: TenantTx, id: string): Promise<ClientRef> {
  const row = await db.client.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, trainerId: true },
  });
  if (!row) throw new NotFoundError('Client not found');
  return row;
}
