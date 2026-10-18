import { createHmac } from 'node:crypto';
import { Module } from '@nestjs/common';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { getLogger } from '../telemetry/logger';
import { LocalMediaController } from './local-media.controller';
import { LocalObjectStorage } from './local-object-storage';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';
import { ObjectStoragePort } from './object-storage.port';
import { S3ObjectStorage } from './s3-object-storage';

/** Builds the storage adapter from the configuration. Exported for the tests. */
export function createObjectStorage(config: AppConfig): ObjectStoragePort {
  const logger = getLogger('media');
  if (config.MEDIA_STORAGE === 's3') {
    logger.info(
      {
        bucket: config.S3_BUCKET,
        rawBucket: config.MEDIA_RAW_BUCKET,
        publicBucket: config.MEDIA_PUBLIC_BUCKET,
        endpoint: config.S3_ENDPOINT,
      },
      'media storage: s3',
    );
    return new S3ObjectStorage({
      buckets: {
        private: config.S3_BUCKET!,
        raw: config.MEDIA_RAW_BUCKET,
        public: config.MEDIA_PUBLIC_BUCKET,
      },
      region: config.S3_REGION!,
      endpoint: config.S3_ENDPOINT,
      accessKeyId: config.S3_ACCESS_KEY_ID!,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY!,
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
    });
  }
  logger.info({ directory: config.MEDIA_LOCAL_DIR }, 'media storage: local (not for production)');
  return new LocalObjectStorage({
    directory: config.MEDIA_LOCAL_DIR,
    publicApiUrl: config.publicApiUrl,
    signingKey: createHmac('sha256', config.ENCRYPTION_MASTER_KEY)
      .update('media-local-urls')
      .digest(),
  });
}

@Module({
  controllers: [MediaController, LocalMediaController],
  providers: [
    MediaService,
    { provide: ObjectStoragePort, inject: [APP_CONFIG], useFactory: createObjectStorage },
  ],
  exports: [MediaService, ObjectStoragePort],
})
export class MediaModule {}
