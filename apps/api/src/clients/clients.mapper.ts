import type {
  Client as ClientDto,
  ClientSummary,
  ConsentRecord,
  ModalityChange,
} from '@personallife/contracts';
import type { Prisma } from '../generated/prisma/client';
import type { ClientModalityChange, Consent } from '../generated/prisma/client';

/** Relations the `Client` contract needs: entitlements, the valid CLIENT link, and the ACTIVE sheet. */
export const CLIENT_INCLUDE = {
  entitlements: { select: { feature: true, enabled: true } },
  magicLinks: { where: { type: 'CLIENT', revokedAt: null }, select: { id: true }, take: 1 },
  sheets: { where: { status: 'ACTIVE' }, select: { id: true }, take: 1 },
} satisfies Prisma.ClientInclude;

export type ClientRow = Prisma.ClientGetPayload<{ include: typeof CLIENT_INCLUDE }>;

/** `@db.Date` columns come back as a UTC midnight `Date`; the contract wants `YYYY-MM-DD`. */
export function toIsoDate(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

export function fromIsoDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return new Date(`${value}T00:00:00.000Z`);
}

export function toClientDto(row: ClientRow): ClientDto {
  const enabled = (feature: 'POSTURE_ASSESSMENT' | 'SKINFOLD_ASSESSMENT'): boolean =>
    row.entitlements.find((e) => e.feature === feature)?.enabled ?? false;
  return {
    id: row.id,
    tenantId: row.tenantId,
    trainerId: row.trainerId,
    name: row.name,
    phone: row.phone,
    birthDate: toIsoDate(row.birthDate),
    sex: row.sex,
    goal: row.goal,
    status: row.status,
    paymentStatus: row.paymentStatus,
    modality: row.modality,
    hasPin: row.pinHash !== null,
    pinLockedUntil: row.pinLockedUntil?.toISOString() ?? null,
    consentAt: row.consentAt?.toISOString() ?? null,
    entitlements: {
      POSTURE_ASSESSMENT: enabled('POSTURE_ASSESSMENT'),
      SKINFOLD_ASSESSMENT: enabled('SKINFOLD_ASSESSMENT'),
    },
    activeLinkId: row.magicLinks[0]?.id ?? null,
    activeSheetId: row.sheets[0]?.id ?? null,
    medicalClearanceAlert: row.medicalClearanceAlert,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toClientSummary(row: ClientRow): ClientSummary {
  const full = toClientDto(row);
  return {
    id: full.id,
    name: full.name,
    status: full.status,
    paymentStatus: full.paymentStatus,
    modality: full.modality,
    trainerId: full.trainerId,
    hasPin: full.hasPin,
    activeSheetId: full.activeSheetId,
    medicalClearanceAlert: full.medicalClearanceAlert,
    updatedAt: full.updatedAt,
  };
}

export function toModalityChangeDto(row: ClientModalityChange): ModalityChange {
  return {
    id: row.id,
    from: row.from,
    to: row.to,
    changedBy: row.changedBy,
    changedAt: row.changedAt.toISOString(),
  };
}

export function toConsentRecord(row: Consent): ConsentRecord {
  return {
    id: row.id,
    linkId: row.linkId,
    termsVersion: row.termsVersion,
    healthDataConsent: row.healthDataConsent,
    acceptedAt: row.acceptedAt.toISOString(),
  };
}
