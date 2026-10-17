import type { MagicLink } from '@personallife/contracts';
import type { TenantTx } from '../tenancy/prisma.service';
import { linkUrl, newLinkToken } from './link-token';
import { toMagicLinkDto } from './magic-link.mapper';

export interface CreateAnamnesisLinkInput {
  tenantId: string;
  clientId: string;
  anamnesisId: string;
  expiresAt: Date;
  createdById: string;
  publicWebUrl: string;
}

export interface CreatedLink {
  link: MagicLink;
  url: string;
}

/**
 * Factory of the ANAMNESIS link (RN19), for the `anamnesis` module of wave 2. Runs inside the caller
 * transaction so that the request and the link are created together. The plain token is returned once.
 */
export async function createAnamnesisLink(
  tx: TenantTx,
  input: CreateAnamnesisLinkInput,
): Promise<CreatedLink> {
  const { token, tokenHash } = newLinkToken();
  const row = await tx.magicLink.create({
    data: {
      tenantId: input.tenantId,
      clientId: input.clientId,
      type: 'ANAMNESIS',
      anamnesisId: input.anamnesisId,
      tokenHash,
      expiresAt: input.expiresAt,
      createdById: input.createdById,
    },
  });
  return { link: toMagicLinkDto(row), url: linkUrl(input.publicWebUrl, token) };
}
