import { Inject, Injectable } from '@nestjs/common';
import type { CreateUploadRequest, UploadTarget } from '@personallife/contracts';
import type { UserPrincipal } from '../authz/principal';
import { ForbiddenError, ValidationError } from '../common/errors/domain-error';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { getLogger } from '../telemetry/logger';
import { buildObjectKey, uploadRefusal } from './media-keys';
import { ObjectStoragePort } from './object-storage.port';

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

  /** Best-effort delete of stored objects. A failure is logged and does not fail the caller. */
  async deleteObjects(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      try {
        await this.storage.deleteObject(key);
      } catch (error) {
        this.logger.error({ err: error }, 'media object could not be deleted');
      }
    }
  }
}
