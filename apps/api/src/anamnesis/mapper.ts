import { TemplateSchema } from '@personallife/contracts';
import type {
  Anamnesis as AnamnesisDto,
  AnamnesisTemplate as AnamnesisTemplateDto,
} from '@personallife/contracts';
import type { Anamnesis, AnamnesisTemplate } from '../generated/prisma/client';

/** Parses the stored JSON. A row that does not match the contract is a data error, not a user error. */
export function parseTemplateSchema(row: { id: string; schema: unknown }): TemplateSchema {
  const parsed = TemplateSchema.safeParse(row.schema);
  if (!parsed.success)
    throw new Error(`Anamnesis template ${row.id} has an invalid schema: ${parsed.error.message}`);
  return parsed.data;
}

export function toTemplateDto(row: AnamnesisTemplate): AnamnesisTemplateDto {
  return {
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    version: row.version,
    schema: parseTemplateSchema(row),
    createdAt: row.createdAt.toISOString(),
  };
}

export function toAnamnesisDto(row: Anamnesis): AnamnesisDto {
  return {
    id: row.id,
    clientId: row.clientId,
    templateId: row.templateId,
    templateVersion: row.templateVersion,
    status: row.status,
    modalityAtRequest: row.modalityAtRequest,
    requestedAt: row.requestedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    submittedAt: row.submittedAt?.toISOString() ?? null,
    medicalClearanceAlert: row.medicalClearanceAlert,
    linkId: row.linkId,
  };
}

/** Opaque cursor of the anamnesis list: the id of the last row, base64url. */
export function encodeCursor(id: string): string {
  return Buffer.from(id, 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string): string {
  return Buffer.from(cursor, 'base64url').toString('utf8');
}
