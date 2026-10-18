import { Inject, Injectable } from '@nestjs/common';
import type { ExerciseMedia, ResolvedExerciseMedia } from '@personallife/contracts';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import type { ExerciseMedia as ExerciseMediaRow } from '../generated/prisma/client';
import { publicMediaUrl } from '../media/media-keys';
import type { TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { exerciseMediaMetrics } from './exercise-media.metrics';
import {
  hasBrokenVariants,
  resolveForClient,
  splitByOwner,
  toExerciseMediaDto,
} from './exercise-media.mapper';
import type { PublicUrlOf } from './exercise-media.mapper';
import { ExerciseMediaRepository } from './exercise-media.repository';

/**
 * Read side of the exercise media for the other modules: the RN38 list of each exercise of a sheet
 * (`GET /v1/link/sheet` and the trainer sheet routes), and the DTO conversion with the public URLs.
 */
@Injectable()
export class ExerciseMediaReader {
  private readonly logger = getLogger('exercise-media');
  readonly urlOf: PublicUrlOf;
  /** Patch 2: `MEDIA_ENABLED`. When it is false, the sheets show no media (there is no CDN). */
  private readonly mediaEnabled: boolean;

  constructor(
    private readonly repository: ExerciseMediaRepository,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.mediaEnabled = config.MEDIA_ENABLED;
    const base = config.mediaPublicBaseUrl;
    this.urlOf = (key) => publicMediaUrl(base, key);
  }

  /** The DTOs of the rows. A READY item with broken variants gets an error log and a metric. */
  toDtos(rows: readonly ExerciseMediaRow[]): ExerciseMedia[] {
    const dtos = rows.map((row) => toExerciseMediaDto(row, this.urlOf));
    const broken = dtos.filter(hasBrokenVariants);
    if (broken.length > 0) {
      exerciseMediaMetrics.brokenVariants(broken.length);
      this.logger.error(
        { mediaIds: broken.map((item) => item.id) },
        'READY exercise media with invalid variants: not shown to the client',
      );
    }
    return dtos;
  }

  /**
   * RN38 and RN41 for each exercise id: the tenant READY list, else the platform READY list, never mixed;
   * sorted; a maximum of 6; public URLs. One query for all the exercises. `db` must be a tenant
   * transaction (the link session or the trainer), so RLS gives only the tenant rows and the platform rows.
   * An exercise without media gets no entry.
   * Patch 2: with `MEDIA_ENABLED=false` the map is empty and there is no query, so each exercise of the
   * sheet gets `media: []` and the client page works without the CDN.
   */
  async resolvedByExercise(
    db: TenantTx,
    exerciseIds: readonly string[],
  ): Promise<Map<string, ResolvedExerciseMedia[]>> {
    if (!this.mediaEnabled) return new Map();
    const unique = [...new Set(exerciseIds)];
    const rows = await this.repository.readyOfExercises(db, unique);
    const byExercise = new Map<string, ExerciseMedia[]>();
    for (const dto of this.toDtos(rows)) {
      const list = byExercise.get(dto.exerciseId);
      if (list) list.push(dto);
      else byExercise.set(dto.exerciseId, [dto]);
    }
    const out = new Map<string, ResolvedExerciseMedia[]>();
    for (const [exerciseId, items] of byExercise) {
      const resolved = resolveForClient(splitByOwner(items));
      if (resolved.length > 0) out.set(exerciseId, resolved);
    }
    return out;
  }
}
