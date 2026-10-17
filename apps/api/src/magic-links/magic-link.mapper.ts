import type { MagicLink as MagicLinkDto } from '@personallife/contracts';
import type { MagicLink } from '../generated/prisma/client';

export function toMagicLinkDto(row: MagicLink): MagicLinkDto {
  return {
    id: row.id,
    clientId: row.clientId,
    type: row.type,
    anamnesisId: row.anamnesisId,
    version: row.version,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
