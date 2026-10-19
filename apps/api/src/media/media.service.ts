import { Inject, Injectable } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import type { CreateUploadRequest, UploadTarget } from '@personallife/contracts';
import type { UserPrincipal } from '../authz/principal';
import { ForbiddenError, ValidationError } from '../common/errors/domain-error';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { getLogger } from '../telemetry/logger';
import { buildObjectKey, uploadRefusal } from './media-keys';
import { ObjectStoragePort } from './object-storage.port';

export const mediaDeleteFailureCounter = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.media.delete_failures', {
    description: 'Stored objects (for example posture photos) that the storage could not delete',
  });

/** The signed read URLs of a list of keys, or none when the environment has no media storage. */
export interface ReadableObjects {
  urls: { key: string; url: string }[];
  /** True when there were keys, but `MEDIA_ENABLED=false` gives no URLs (P2-A8). */
  unavailable: boolean;
}

/** Pre-signed uploads (section 7.1, module `media`). Keys: `tenants/<tenantId>/<purpose>/<uuid>.<ext>`. */
@Injectable()
export class MediaService {
  private readonly logger = getLogger('media');

  constructor(
    private readonly storage: ObjectStoragePort,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  get signedUrlTtlSeconds(): number {
    return this.config.MEDIA_SIGNED_URL_TTL_SECONDS;
  }

  async createUpload(user: UserPrincipal, input: CreateUploadRequest): Promise<UploadTarget> {
    if (!user.tenantId) throw new ForbiddenError('No active tenant');
    const refusal = uploadRefusal(input.purpose, input.contentType);
    if (refusal) throw new ValidationError(refusal.message, [refusal]);
    const key = buildObjectKey(user.tenantId, input.purpose, input.contentType);
    const upload = await this.storage.presignUpload({
      key,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
      expiresInSeconds: this.signedUrlTtlSeconds,
    });
    this.logger.debug(
      { tenantId: user.tenantId, purpose: input.purpose, contentType: input.contentType },
      'upload target issued',
    );
    return {
      key,
      uploadUrl: upload.url,
      headers: upload.headers,
      expiresAt: upload.expiresAt.toISOString(),
    };
  }

  /** Signed read URLs of a list of keys, valid for `MEDIA_SIGNED_URL_TTL_SECONDS`. */
  signedReadUrls(keys: readonly string[]): Promise<{ key: string; url: string }[]> {
    return Promise.all(
      keys.map(async (key) => ({
        key,
        url: await this.storage.presignRead(key, this.signedUrlTtlSeconds),
      })),
    );
  }

  /**
   * P2-A8: the signed read URLs when the media is on. With `MEDIA_ENABLED=false` there is no storage, and
   * `presignRead` fails with 503. Thus the caller gets no URLs and `unavailable`, and its answer still works
   * (the GET of an assessment, the link assessments, and the LGPD export).
   */
  async readableUrls(keys: readonly string[]): Promise<ReadableObjects> {
    if (keys.length === 0) return { urls: [], unavailable: false };
    if (!this.config.MEDIA_ENABLED) return { urls: [], unavailable: true };
    return { urls: await this.signedReadUrls(keys), unavailable: false };
  }

  /**
   * Best-effort delete of stored objects. A failure does not fail the caller: the service writes an error
   * log and increments `personallife.media.delete_failures` (review finding A11), and the object stays.
   */
  async deleteObjects(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      try {
        await this.storage.deleteObject(key);
      } catch (error) {
        mediaDeleteFailureCounter.add(1);
        this.logger.error({ err: error }, 'media object could not be deleted');
      }
    }
  }
}
