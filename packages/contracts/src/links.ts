import { z } from 'zod';
import { isoDateTime, uuid } from './common.js';
import { ClientModality, LinkType } from './enums.js';
import { Pin } from './clients.js';
import { Assessment } from './assessments.js';
import { SheetWithExercises } from './sheets.js';

export const MagicLink = z.object({
  id: uuid,
  clientId: uuid,
  type: LinkType,
  anamnesisId: uuid.nullable(),
  version: z.number().int(),
  expiresAt: isoDateTime.nullable(),
  revokedAt: isoDateTime.nullable(),
  lastUsedAt: isoDateTime.nullable(),
  createdAt: isoDateTime,
});
export type MagicLink = z.infer<typeof MagicLink>;

/** Response of `POST /clients/:id/link`. The plain `url` is returned only here (the database keeps the hash). */
export const LinkCreated = z.object({
  link: MagicLink,
  url: z.string(),
});
export type LinkCreated = z.infer<typeof LinkCreated>;

/** Scopes a link session carries (section 5.3). */
export const LinkScope = z.enum([
  'consent:accept',
  'sheet:view',
  'session:log',
  'history:view',
  'assessments:view',
  'anamnesis:view',
  'anamnesis:submit',
]);
export type LinkScope = z.infer<typeof LinkScope>;

export const UnlockRequest = z.object({
  token: z.string().min(32).max(128),
  pin: Pin,
});
export type UnlockRequest = z.infer<typeof UnlockRequest>;

export const UnlockResponse = z.object({
  /** JWT of the link session, 30 days (section 7.5). Sent as a bearer token. */
  sessionToken: z.string(),
  expiresAt: isoDateTime,
  linkType: LinkType,
  scopes: z.array(LinkScope),
  client: z.object({ firstName: z.string(), modality: ClientModality }),
  /** RN20: the client must accept the terms before any other call. */
  consentRequired: z.boolean(),
  /** Trainer name shown on the page. */
  trainerName: z.string(),
});
export type UnlockResponse = z.infer<typeof UnlockResponse>;

export const ConsentRequest = z.object({
  accepted: z.literal(true),
  termsVersion: z.string().min(1),
  healthDataConsent: z.literal(true),
});
export type ConsentRequest = z.infer<typeof ConsentRequest>;

/** Claims of the link session JWT. */
export const LinkSessionClaims = z.object({
  sub: uuid, // linkId
  linkVersion: z.number().int(),
  tenantId: uuid,
  clientId: uuid,
  linkType: LinkType,
  scopes: z.array(LinkScope),
  iat: z.number(),
  exp: z.number(),
  iss: z.string(),
  aud: z.string(),
});
export type LinkSessionClaims = z.infer<typeof LinkSessionClaims>;

export const RecentSession = z.object({
  id: uuid,
  workoutId: uuid,
  workoutName: z.string(),
  startedAt: isoDateTime,
  finishedAt: isoDateTime.nullable(),
  setCount: z.number().int(),
});
export type RecentSession = z.infer<typeof RecentSession>;

/** `GET /link/sheet`: the active sheet, or null with a message (RN18). */
export const LinkSheetResponse = z.object({
  sheet: SheetWithExercises.nullable(),
  /** RN21: next workout in circular order; null without a sheet. */
  nextWorkoutId: uuid.nullable(),
  /** Session started and not finished (RN22), to resume. */
  openSession: RecentSession.nullable(),
  recentSessions: z.array(RecentSession),
  entitlements: z.object({ POSTURE_ASSESSMENT: z.boolean(), SKINFOLD_ASSESSMENT: z.boolean() }),
});
export type LinkSheetResponse = z.infer<typeof LinkSheetResponse>;

export const LinkAssessmentsResponse = z.object({
  assessments: z.array(Assessment),
});
export type LinkAssessmentsResponse = z.infer<typeof LinkAssessmentsResponse>;

/** Manifest generated for each link (section 6.4). */
export const LinkManifest = z.object({
  name: z.string(),
  short_name: z.string(),
  start_url: z.string(),
  scope: z.string(),
  display: z.literal('standalone'),
  background_color: z.string(),
  theme_color: z.string(),
  icons: z.array(
    z.object({
      src: z.string(),
      sizes: z.string(),
      type: z.string(),
      purpose: z.string().optional(),
    }),
  ),
});
export type LinkManifest = z.infer<typeof LinkManifest>;
