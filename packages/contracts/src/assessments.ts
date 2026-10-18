import { z } from 'zod';
import { CursorQuery, isoDateTime, page, uuid } from './common.js';
import { AssessmentType, PostureDeviation, PostureSeverity, PostureView, Sex } from './enums.js';

const mm = z.number().min(0).max(100);
const cm = z.number().min(0).max(300);

/** Ten folds in millimetres (RN31). Only seven enter the JP7 protocol (section 8.1). */
export const SkinfoldFolds = z.object({
  chest: mm,
  triceps: mm,
  midaxillary: mm,
  subscapular: mm,
  thigh: mm,
  suprailiac: mm,
  abdominal: mm,
  biceps: mm.optional(),
  supraspinale: mm.optional(),
  calf: mm.optional(),
});
export type SkinfoldFolds = z.infer<typeof SkinfoldFolds>;

/** Eight girths in centimetres (RN31). */
export const Girths = z.object({
  armRelaxed: cm.optional(),
  armFlexed: cm.optional(),
  forearm: cm.optional(),
  chest: cm.optional(),
  waist: cm.optional(),
  hip: cm.optional(),
  thigh: cm.optional(),
  calf: cm.optional(),
});
export type Girths = z.infer<typeof Girths>;

export const SKINFOLD_PROTOCOL = 'JP7_SIRI' as const;

/** Input of the calculation in `@personallife/assessments` and of the preview endpoint. */
export const SkinfoldInput = z.object({
  sex: Sex,
  ageYears: z.number().int().min(10).max(120),
  heightCm: z.number().min(100).max(250),
  weightKg: z.number().min(20).max(400),
  /** Target fat percentage for the ideal weight. Default 15 (MALE) or 25 (FEMALE). */
  targetFatPct: z.number().min(3).max(60).optional(),
  folds: SkinfoldFolds,
});
export type SkinfoldInput = z.infer<typeof SkinfoldInput>;

export const SkinfoldResult = z.object({
  protocol: z.literal(SKINFOLD_PROTOCOL),
  formulaVersion: z.number().int(),
  targetFatPct: z.number(),
  sumFoldsMm: z.number(),
  bodyDensity: z.number(),
  fatPct: z.number(),
  fatMassKg: z.number(),
  leanMassKg: z.number(),
  idealWeightKg: z.number(),
});
export type SkinfoldResult = z.infer<typeof SkinfoldResult>;

export const CreateSkinfoldAssessmentRequest = z.object({
  performedAt: isoDateTime,
  /** Default: computed from `Client.birthDate` at `performedAt`. Required when the client has no birth date. */
  ageYears: z.number().int().min(10).max(120).optional(),
  heightCm: z.number().min(100).max(250),
  weightKg: z.number().min(20).max(400),
  targetFatPct: z.number().min(3).max(60).optional(),
  folds: SkinfoldFolds,
  girths: Girths.default({}),
  notes: z.string().max(2000).optional(),
});
export type CreateSkinfoldAssessmentRequest = z.infer<typeof CreateSkinfoldAssessmentRequest>;

export const PostureFinding = z.object({
  view: PostureView,
  deviation: PostureDeviation,
  severity: PostureSeverity,
  note: z.string().max(500).optional(),
});
export type PostureFinding = z.infer<typeof PostureFinding>;

export const CreatePostureAssessmentRequest = z.object({
  performedAt: isoDateTime,
  findings: z.array(PostureFinding).max(100),
  /** Object keys returned by the media upload endpoint. */
  photoKeys: z.array(z.string().max(512)).max(8).default([]),
  notes: z.string().max(2000).optional(),
});
export type CreatePostureAssessmentRequest = z.infer<typeof CreatePostureAssessmentRequest>;

const AssessmentBase = z.object({
  id: uuid,
  clientId: uuid,
  trainerId: uuid,
  type: AssessmentType,
  performedAt: isoDateTime,
  notes: z.string().nullable(),
  createdAt: isoDateTime,
});

export const SkinfoldAssessment = AssessmentBase.extend({
  type: z.literal('SKINFOLD'),
  sex: Sex,
  ageYears: z.number().int(),
  heightCm: z.number(),
  weightKg: z.number(),
  folds: SkinfoldFolds,
  girths: Girths,
  result: SkinfoldResult,
});
export type SkinfoldAssessment = z.infer<typeof SkinfoldAssessment>;

export const PostureAssessment = AssessmentBase.extend({
  type: z.literal('POSTURE'),
  checklistVersion: z.number().int(),
  findings: z.array(PostureFinding),
  /** Signed read URLs, valid for a short time. */
  photos: z.array(z.object({ key: z.string(), url: z.string() })),
  /**
   * Additive (patch 2, P2-A8). True when the row has photos but the environment has no media storage
   * (`MEDIA_ENABLED=false`). `photos` is then empty. Absent when the photos are available or there are none.
   */
  photosUnavailable: z.boolean().optional(),
});
export type PostureAssessment = z.infer<typeof PostureAssessment>;

export const Assessment = z.discriminatedUnion('type', [SkinfoldAssessment, PostureAssessment]);
export type Assessment = z.infer<typeof Assessment>;

export const ListAssessmentsQuery = CursorQuery.extend({ type: AssessmentType.optional() });
export type ListAssessmentsQuery = z.infer<typeof ListAssessmentsQuery>;
export const AssessmentPage = page(Assessment);
export type AssessmentPage = z.infer<typeof AssessmentPage>;

/** Evolution of fat percentage and weight (RN35). */
export const SkinfoldEvolutionPoint = z.object({
  assessmentId: uuid,
  performedAt: isoDateTime,
  weightKg: z.number(),
  fatPct: z.number(),
  leanMassKg: z.number(),
  girths: Girths,
});
export type SkinfoldEvolutionPoint = z.infer<typeof SkinfoldEvolutionPoint>;

export const SkinfoldEvolution = z.object({ points: z.array(SkinfoldEvolutionPoint) });
export type SkinfoldEvolution = z.infer<typeof SkinfoldEvolution>;

/** Media upload through a pre-signed URL (module `media`). */
export const CreateUploadRequest = z.object({
  purpose: z.enum(['POSTURE_PHOTO', 'EXERCISE_MEDIA']),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'video/mp4']),
  sizeBytes: z
    .number()
    .int()
    .min(1)
    .max(25 * 1024 * 1024),
});
export type CreateUploadRequest = z.infer<typeof CreateUploadRequest>;

export const UploadTarget = z.object({
  key: z.string(),
  uploadUrl: z.string(),
  /** Headers the browser must send with the PUT. */
  headers: z.record(z.string(), z.string()),
  expiresAt: isoDateTime,
});
export type UploadTarget = z.infer<typeof UploadTarget>;
