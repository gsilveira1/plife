import { z } from 'zod';
import { Girths, PostureFinding, SKINFOLD_PROTOCOL, SkinfoldFolds } from '@personallife/contracts';
import type {
  Assessment as AssessmentDto,
  PostureAssessment as PostureAssessmentDto,
  SkinfoldAssessment as SkinfoldAssessmentDto,
  SkinfoldEvolutionPoint,
} from '@personallife/contracts';
import type { Assessment, PostureAssessment, SkinfoldAssessment } from '../generated/prisma/client';
import type { ReadableObjects } from '../media/media.service';

export type AssessmentRow = Assessment & {
  skinfold: SkinfoldAssessment | null;
  posture: PostureAssessment | null;
};

/** A posture row without photos. */
export const NO_PHOTOS: ReadableObjects = { urls: [], unavailable: false };

type DecimalLike = { toNumber(): number };

/** Prisma `Decimal` to a plain number for the wire. */
export function decimalToNumber(value: DecimalLike): number {
  return value.toNumber();
}

const FindingsSchema = z.array(PostureFinding);

export function toSkinfoldDto(row: AssessmentRow): SkinfoldAssessmentDto {
  const detail = row.skinfold;
  if (!detail) throw new Error(`Assessment ${row.id} has type SKINFOLD but no skinfold row`);
  if (detail.protocol !== SKINFOLD_PROTOCOL)
    throw new Error(`Assessment ${row.id} uses the unknown protocol ${detail.protocol}`);
  return {
    id: row.id,
    clientId: row.clientId,
    trainerId: row.trainerId,
    type: 'SKINFOLD',
    performedAt: row.performedAt.toISOString(),
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    sex: detail.sex,
    ageYears: detail.ageYears,
    heightCm: decimalToNumber(detail.heightCm),
    weightKg: decimalToNumber(detail.weightKg),
    folds: SkinfoldFolds.parse(detail.folds),
    girths: Girths.parse(detail.girths),
    result: {
      protocol: SKINFOLD_PROTOCOL,
      formulaVersion: detail.formulaVersion,
      targetFatPct: decimalToNumber(detail.targetFatPct),
      sumFoldsMm: decimalToNumber(detail.sumFoldsMm),
      bodyDensity: decimalToNumber(detail.bodyDensity),
      fatPct: decimalToNumber(detail.fatPct),
      fatMassKg: decimalToNumber(detail.fatMassKg),
      leanMassKg: decimalToNumber(detail.leanMassKg),
      idealWeightKg: decimalToNumber(detail.idealWeightKg),
    },
  };
}

/** `photos.unavailable` (P2-A8): the media is off, so the DTO has no URLs and `photosUnavailable`. */
export function toPostureDto(row: AssessmentRow, photos: ReadableObjects): PostureAssessmentDto {
  const detail = row.posture;
  if (!detail) throw new Error(`Assessment ${row.id} has type POSTURE but no posture row`);
  return {
    id: row.id,
    clientId: row.clientId,
    trainerId: row.trainerId,
    type: 'POSTURE',
    performedAt: row.performedAt.toISOString(),
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    checklistVersion: detail.checklistVersion,
    findings: FindingsSchema.parse(detail.findings),
    photos: photos.urls,
    ...(photos.unavailable ? { photosUnavailable: true } : {}),
  };
}

/** Maps a row with its detail to the `Assessment` discriminated union of the contracts. */
export function toAssessmentDto(
  row: AssessmentRow,
  photos: ReadableObjects = NO_PHOTOS,
): AssessmentDto {
  return row.type === 'SKINFOLD' ? toSkinfoldDto(row) : toPostureDto(row, photos);
}

export function toEvolutionPoint(row: AssessmentRow): SkinfoldEvolutionPoint {
  const dto = toSkinfoldDto(row);
  return {
    assessmentId: dto.id,
    performedAt: dto.performedAt,
    weightKg: dto.weightKg,
    fatPct: dto.result.fatPct,
    leanMassKg: dto.result.leanMassKg,
    girths: dto.girths,
  };
}
