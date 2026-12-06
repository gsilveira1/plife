import { isUrgentNoticeType } from '@personallife/contracts';
import type { NoticeDto } from '@personallife/contracts';
import type { Client, Notice } from '../generated/prisma/client';

/** The client fields that the notice list reads at read time. The notice row keeps no name (RC05). */
export type NoticeClient = Pick<Client, 'name' | 'deletedAt' | 'anonymizedAt'>;

/**
 * The display name of the client of a notice, or null when the client is missing, deleted, or anonymized.
 * The PWA shows "Aluno removido" for null.
 */
export function clientDisplayName(client: NoticeClient | undefined): string | null {
  if (!client || client.deletedAt !== null || client.anonymizedAt !== null) return null;
  return client.name;
}

export function toNoticeDto(row: Notice, clientName: string | null): NoticeDto {
  return {
    id: row.id,
    type: row.type,
    subjectKey: row.subjectKey,
    clientId: row.clientId,
    anamnesisId: row.anamnesisId,
    senderId: row.senderId,
    clientName,
    occurrences: row.occurrences,
    readAt: row.readAt?.toISOString() ?? null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    urgent: isUrgentNoticeType(row.type),
  };
}
