import { z } from 'zod';
import { CursorQuery, isoDate, isoDateTime, page, uuid, Versioned } from './common.js';
import { ClientModality, ClientPaymentStatus, ClientStatus, Entitlement, Sex } from './enums.js';
import { ClientServicePlan } from './service-plans.js';

/** Six-digit PIN of the client (RN14). */
export const Pin = z.string().regex(/^\d{6}$/, 'O PIN deve ter 6 dígitos');

export const Phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9() -]{8,20}$/, 'Telefone inválido');

export const CreateClientRequest = z.object({
  name: z.string().trim().min(2).max(120),
  phone: Phone.optional(),
  birthDate: isoDate.optional(),
  sex: Sex.optional(),
  goal: z.string().trim().max(500).optional(),
  modality: ClientModality,
  /** Default: the authenticated trainer. A TENANT_OWNER can assign another trainer. */
  trainerId: uuid.optional(),
  /** Optional initial PIN. The trainer can set it later with `PUT /clients/:id/pin`. */
  pin: Pin.optional(),
});
export type CreateClientRequest = z.infer<typeof CreateClientRequest>;

export const UpdateClientRequest = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    phone: Phone.nullable().optional(),
    birthDate: isoDate.nullable().optional(),
    sex: Sex.nullable().optional(),
    goal: z.string().trim().max(500).nullable().optional(),
    status: ClientStatus.optional(),
    paymentStatus: ClientPaymentStatus.optional(),
    trainerId: uuid.optional(),
  })
  .extend(Versioned.shape);
export type UpdateClientRequest = z.infer<typeof UpdateClientRequest>;

export const ClientEntitlements = z.object({
  POSTURE_ASSESSMENT: z.boolean(),
  SKINFOLD_ASSESSMENT: z.boolean(),
});
export type ClientEntitlements = z.infer<typeof ClientEntitlements>;

export const Client = z.object({
  id: uuid,
  tenantId: uuid,
  trainerId: uuid,
  name: z.string(),
  phone: z.string().nullable(),
  birthDate: isoDate.nullable(),
  sex: Sex.nullable(),
  goal: z.string().nullable(),
  status: ClientStatus,
  paymentStatus: ClientPaymentStatus,
  modality: ClientModality,
  hasPin: z.boolean(),
  pinLockedUntil: isoDateTime.nullable(),
  consentAt: isoDateTime.nullable(),
  entitlements: ClientEntitlements,
  /** Id of the valid CLIENT link, if one exists (RN18). */
  activeLinkId: uuid.nullable(),
  /** Id of the ACTIVE sheet, if one exists (RN08). */
  activeSheetId: uuid.nullable(),
  /** RN38: a "yes" in the PAR-Q+ of the last submitted anamnesis. */
  medicalClearanceAlert: z.boolean(),
  version: z.number().int(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});
export type Client = z.infer<typeof Client>;

export const ClientSummary = Client.pick({
  id: true,
  name: true,
  status: true,
  paymentStatus: true,
  modality: true,
  trainerId: true,
  hasPin: true,
  activeSheetId: true,
  medicalClearanceAlert: true,
  updatedAt: true,
});
export type ClientSummary = z.infer<typeof ClientSummary>;

export const ListClientsQuery = CursorQuery.extend({
  q: z.string().trim().max(120).optional(),
  status: ClientStatus.optional(),
  modality: ClientModality.optional(),
  trainerId: uuid.optional(),
});
export type ListClientsQuery = z.infer<typeof ListClientsQuery>;

export const ClientPage = page(ClientSummary);
export type ClientPage = z.infer<typeof ClientPage>;

export const SetPinRequest = z.object({ pin: Pin });
export type SetPinRequest = z.infer<typeof SetPinRequest>;

export const ChangeModalityRequest = z.object({ modality: ClientModality });
export type ChangeModalityRequest = z.infer<typeof ChangeModalityRequest>;

export const ModalityChange = z.object({
  id: uuid,
  from: ClientModality.nullable(),
  to: ClientModality,
  changedBy: uuid,
  changedAt: isoDateTime,
});
export type ModalityChange = z.infer<typeof ModalityChange>;

export const UpdateEntitlementsRequest = z.object({
  entitlements: ClientEntitlements.partial(),
});
export type UpdateEntitlementsRequest = z.infer<typeof UpdateEntitlementsRequest>;

export const EntitlementChange = z.object({
  feature: Entitlement,
  enabled: z.boolean(),
  changedBy: uuid,
  changedAt: isoDateTime,
});
export type EntitlementChange = z.infer<typeof EntitlementChange>;

/** Consent record of a client (RN20), as exported. Additive (wave 2, clients). */
export const ConsentRecord = z.object({
  id: uuid,
  linkId: uuid.nullable(),
  termsVersion: z.string(),
  healthDataConsent: z.boolean(),
  acceptedAt: isoDateTime,
});
export type ConsentRecord = z.infer<typeof ConsentRecord>;

/** LGPD: export of all data of one client, as JSON (section 9). */
export const ClientExport = z.object({
  exportedAt: isoDateTime,
  client: Client,
  modalityHistory: z.array(ModalityChange),
  /** Additive (wave 2, clients): the consent rows of the client. */
  consents: z.array(ConsentRecord),
  anamneses: z.array(z.unknown()),
  assessments: z.array(z.unknown()),
  sheets: z.array(z.unknown()),
  sessions: z.array(z.unknown()),
  /**
   * Additive (patch 2, section 16.1): every plan period of the client, oldest first. The default keeps an
   * export of an older API valid.
   */
  servicePlans: z.array(ClientServicePlan).default([]),
});
export type ClientExport = z.infer<typeof ClientExport>;
