import { z } from 'zod';

/**
 * Enumerations shared by the database, the API, and the PWA.
 * Keep the values identical to the Prisma enums in `prisma/schema.prisma`.
 */

export const RoleScope = z.enum(['PLATFORM', 'TENANT']);
export type RoleScope = z.infer<typeof RoleScope>;

export const ClientStatus = z.enum(['ACTIVE', 'INACTIVE']);
export type ClientStatus = z.infer<typeof ClientStatus>;

/**
 * Payment standing of a client (set by the tenant). `OVERDUE` clients (inadimplentes) never receive
 * WhatsApp messages (tenant sends or BotCenter bot). Keep identical to the Prisma enum.
 */
export const ClientPaymentStatus = z.enum(['CURRENT', 'OVERDUE']);
export type ClientPaymentStatus = z.infer<typeof ClientPaymentStatus>;

export const SheetStatus = z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']);
export type SheetStatus = z.infer<typeof SheetStatus>;

/** CLIENT = the fixed link of the client (RN18). ANAMNESIS = one link per anamnesis request (RN19). */
export const LinkType = z.enum(['CLIENT', 'ANAMNESIS']);
export type LinkType = z.infer<typeof LinkType>;

export const Plan = z.enum(['FREE', 'START', 'PRO', 'STUDIO']);
export type Plan = z.infer<typeof Plan>;

export const AnamnesisStatus = z.enum(['PENDING', 'SUBMITTED', 'EXPIRED']);
export type AnamnesisStatus = z.infer<typeof AnamnesisStatus>;

export const ClientModality = z.enum(['PRESENCIAL', 'CONSULTORIA', 'HIBRIDO']);
export type ClientModality = z.infer<typeof ClientModality>;

export const SessionRecorder = z.enum(['CLIENT_LINK', 'TRAINER']);
export type SessionRecorder = z.infer<typeof SessionRecorder>;

export const SessionMode = z.enum(['IN_PERSON', 'SELF_GUIDED']);
export type SessionMode = z.infer<typeof SessionMode>;

export const Sex = z.enum(['MALE', 'FEMALE']);
export type Sex = z.infer<typeof Sex>;

export const Entitlement = z.enum(['POSTURE_ASSESSMENT', 'SKINFOLD_ASSESSMENT']);
export type Entitlement = z.infer<typeof Entitlement>;

export const AssessmentType = z.enum(['SKINFOLD', 'POSTURE']);
export type AssessmentType = z.infer<typeof AssessmentType>;

export const PostureView = z.enum(['ANTERIOR', 'POSTERIOR', 'LATERAL_R', 'LATERAL_L']);
export type PostureView = z.infer<typeof PostureView>;

export const PostureSeverity = z.enum(['MILD', 'MODERATE', 'SEVERE']);
export type PostureSeverity = z.infer<typeof PostureSeverity>;

/** Standard posture checklist (section 8.5), version 1. */
export const POSTURE_CHECKLIST_VERSION = 1;

export const PostureDeviation = z.enum([
  // anterior
  'HEAD_TILTED',
  'HEAD_ROTATED',
  'SHOULDER_ELEVATED',
  'KNEE_VALGUS',
  'KNEE_VARUS',
  'FLAT_FOOT',
  'CAVUS_FOOT',
  // posterior
  'WINGED_SCAPULA',
  'SCOLIOSIS',
  'PELVIC_OBLIQUITY',
  'CALCANEUS_VALGUS',
  'CALCANEUS_VARUS',
  // lateral
  'HEAD_FORWARD',
  'SHOULDERS_PROTRACTED',
  'THORACIC_HYPERKYPHOSIS',
  'LUMBAR_HYPERLORDOSIS',
  'LUMBAR_FLATTENING',
  'PELVIS_ANTERIOR_TILT',
  'PELVIS_POSTERIOR_TILT',
  'KNEE_HYPEREXTENSION',
]);
export type PostureDeviation = z.infer<typeof PostureDeviation>;

/** Which deviations the checklist offers for each view (section 8.5). */
export const POSTURE_CHECKLIST: Record<PostureView, readonly PostureDeviation[]> = {
  ANTERIOR: [
    'HEAD_TILTED',
    'HEAD_ROTATED',
    'SHOULDER_ELEVATED',
    'KNEE_VALGUS',
    'KNEE_VARUS',
    'FLAT_FOOT',
    'CAVUS_FOOT',
  ],
  POSTERIOR: [
    'SHOULDER_ELEVATED',
    'WINGED_SCAPULA',
    'SCOLIOSIS',
    'PELVIC_OBLIQUITY',
    'KNEE_VALGUS',
    'KNEE_VARUS',
    'CALCANEUS_VALGUS',
    'CALCANEUS_VARUS',
  ],
  LATERAL_R: [
    'HEAD_FORWARD',
    'SHOULDERS_PROTRACTED',
    'THORACIC_HYPERKYPHOSIS',
    'LUMBAR_HYPERLORDOSIS',
    'LUMBAR_FLATTENING',
    'PELVIS_ANTERIOR_TILT',
    'PELVIS_POSTERIOR_TILT',
    'KNEE_HYPEREXTENSION',
  ],
  LATERAL_L: [
    'HEAD_FORWARD',
    'SHOULDERS_PROTRACTED',
    'THORACIC_HYPERKYPHOSIS',
    'LUMBAR_HYPERLORDOSIS',
    'LUMBAR_FLATTENING',
    'PELVIS_ANTERIOR_TILT',
    'PELVIS_POSTERIOR_TILT',
    'KNEE_HYPEREXTENSION',
  ],
};

/** Normalized lists for the exercise library filters (section 8.3). */
export const MuscleGroup = z.enum([
  'ABDOMINALS',
  'ABDUCTORS',
  'ADDUCTORS',
  'BICEPS',
  'CALVES',
  'CHEST',
  'FOREARMS',
  'GLUTES',
  'HAMSTRINGS',
  'LATS',
  'LOWER_BACK',
  'MIDDLE_BACK',
  'NECK',
  'QUADRICEPS',
  'SHOULDERS',
  'TRAPS',
  'TRICEPS',
]);
export type MuscleGroup = z.infer<typeof MuscleGroup>;

export const Equipment = z.enum([
  'BODY_ONLY',
  'BANDS',
  'BARBELL',
  'CABLE',
  'DUMBBELL',
  'E_Z_CURL_BAR',
  'EXERCISE_BALL',
  'FOAM_ROLL',
  'KETTLEBELLS',
  'MACHINE',
  'MEDICINE_BALL',
  'OTHER',
]);
export type Equipment = z.infer<typeof Equipment>;

export const ExerciseCategory = z.enum([
  'STRENGTH',
  'STRETCHING',
  'CARDIO',
  'PLYOMETRICS',
  'POWERLIFTING',
  'OLYMPIC_WEIGHTLIFTING',
  'STRONGMAN',
]);
export type ExerciseCategory = z.infer<typeof ExerciseCategory>;

export const ExerciseLevel = z.enum(['BEGINNER', 'INTERMEDIATE', 'EXPERT']);
export type ExerciseLevel = z.infer<typeof ExerciseLevel>;

/** Additive (patch 1, architecture v1.3): `DYNAMIC` is the RepDB value `dynamic` (section 8.3). */
export const ExerciseForce = z.enum(['PUSH', 'PULL', 'STATIC', 'DYNAMIC']);
export type ExerciseForce = z.infer<typeof ExerciseForce>;

export const ExerciseMechanic = z.enum(['COMPOUND', 'ISOLATION']);
export type ExerciseMechanic = z.infer<typeof ExerciseMechanic>;

/** Additive (patch 2, architecture v1.4, section 8.3): the RepDB `body_part` of an exercise. */
export const BodyPart = z.enum([
  'CORE',
  'FULL_BODY',
  'BACK',
  'CHEST',
  'SHOULDERS',
  'UPPER_ARMS',
  'LOWER_ARMS',
  'UPPER_LEGS',
  'LOWER_LEGS',
]);
export type BodyPart = z.infer<typeof BodyPart>;

/** Additive (patch 2, section 16.1): the billing period of a service plan of the trainer. */
export const ServicePlanPeriod = z.enum(['MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'YEARLY']);
export type ServicePlanPeriod = z.infer<typeof ServicePlanPeriod>;

/** Patch 1 (section 15.1, RN36): the kind of one media item of an exercise. */
export const MediaKind = z.enum(['IMAGE', 'VIDEO', 'YOUTUBE']);
export type MediaKind = z.infer<typeof MediaKind>;

/** Patch 1 (section 15.3): PENDING -> PROCESSING -> READY or FAILED. The client page gets only READY items. */
export const MediaStatus = z.enum(['PENDING', 'PROCESSING', 'READY', 'FAILED']);
export type MediaStatus = z.infer<typeof MediaStatus>;

export const AuditActorType = z.enum(['USER', 'MAGIC_LINK', 'SYSTEM']);
export type AuditActorType = z.infer<typeof AuditActorType>;

/** Default limits of active clients for each plan (section 1.3). The admin can change them at runtime (RN37). */
export const DEFAULT_PLAN_LIMITS: Record<Plan, number | null> = {
  FREE: 5,
  START: 20,
  PRO: 60,
  STUDIO: null,
};

/**
 * Additive (patch 2, section 1.3): default monthly prices of the platform plans, in centavos (BRL).
 * `null` = the price is not decided yet. The admin can change them at runtime (`PlatformConfig.planPrices`).
 */
export const DEFAULT_PLAN_PRICES: Record<Plan, number | null> = {
  FREE: 0,
  START: null,
  PRO: null,
  STUDIO: null,
};

/**
 * Default WhatsApp (BotCenter) inclusion per platform plan.
 * Platform admins can change this at runtime (`whatsappByPlan`) or override per tenant.
 */
export const DEFAULT_WHATSAPP_BY_PLAN: Record<Plan, boolean> = {
  FREE: false,
  START: false,
  PRO: true,
  STUDIO: true,
};

/**
 * Notices plan, section 4: the type of an in-app notice (pt-BR "Aviso"). Keep identical to the Prisma enum.
 */
export const NoticeType = z.enum([
  'ANAMNESIS_SUBMITTED',
  'MEDICAL_CLEARANCE',
  'ANAMNESIS_EXPIRED',
  'MESSAGE_FAILED',
  'CLIENT_REPLIED',
  'CLIENT_OPTED_OUT',
  'OWN_NUMBER_DOWN',
  'QUOTA_80',
  'QUOTA_100',
]);
export type NoticeType = z.infer<typeof NoticeType>;
