import { Controller, Get, Header, Param, Put, Query, Req, Res } from '@nestjs/common';
import { MEDIA_LIMITS } from '@personallife/contracts';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { ForbiddenError, NotFoundError, ValidationError } from '../common/errors/domain-error';
import { getLogger } from '../telemetry/logger';
import { LocalObjectStorage } from './local-object-storage';
import type { LocalMethod } from './local-object-storage';
import { MediaFeature } from './media-feature.guard';
import { bucketOfKey, contentTypeOfKey } from './media-keys';
import { ObjectStoragePort, PUBLIC_MEDIA_CACHE_CONTROL } from './object-storage.port';
import type { SignedBucket } from './object-storage.port';

/** The size limit of a local upload for each signed bucket. Raw exercise media: the RN40 video limit. */
const MAX_UPLOAD_BYTES: Record<SignedBucket, number> = {
  private: 25 * 1024 * 1024,
  raw: Math.max(MEDIA_LIMITS.image.maxBytes, MEDIA_LIMITS.video.maxBytes),
};

/** Express 5 gives a wildcard parameter as the list of path segments. */
function keyOf(param: unknown): string {
  return Array.isArray(param) ? param.join('/') : String(param ?? '');
}

async function readBody(request: Request, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    total += buffer.length;
    if (total > limit) throw new ValidationError('File is larger than the limit');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

/**
 * Target of the signed URLs of `LocalObjectStorage` (development and tests only), for the private and raw
 * buckets, and the stable URLs of the public bucket (`LOCAL_PUBLIC_MEDIA_PATH`). The routes answer 404 when
 * another storage is configured; the configuration refuses the local storage in production.
 */
@ApiExcludeController()
@Controller('v1/media/local')
@MediaFeature()
export class LocalMediaController {
  private readonly logger = getLogger('media');

  constructor(private readonly storage: ObjectStoragePort) {}

  @Public()
  @Put('*key')
  @Header('Cache-Control', 'no-store')
  async upload(
    @Req() request: Request,
    @Res() response: Response,
    @Param('key') rawKey: unknown,
    @Query('exp') exp: string | undefined,
    @Query('sig') sig: string | undefined,
  ): Promise<void> {
    const { storage, key, bucket } = this.authorize('PUT', rawKey, exp, sig);
    const expectedType = contentTypeOfKey(bucket, key)!;
    if (!request.is(expectedType))
      throw new ValidationError(`Content-Type must be ${expectedType}`, [
        { path: 'content-type', message: `Expected ${expectedType}` },
      ]);
    const bytes = await readBody(request, MAX_UPLOAD_BYTES[bucket]);
    if (bytes.length === 0) throw new ValidationError('File is empty');
    await storage.write(key, bytes);
    this.logger.debug({ sizeBytes: bytes.length }, 'local media object stored');
    response.status(200).end();
  }

  /**
   * The public bucket: no signature, immutable objects. Declared before `*key`, so it matches first.
   * Only a found object gets the long cache header; an error answer is never cached.
   */
  @Public()
  @Get('public/*key')
  @Header('Cache-Control', 'no-store')
  async downloadPublic(@Res() response: Response, @Param('key') rawKey: unknown): Promise<void> {
    if (!(this.storage instanceof LocalObjectStorage)) throw new NotFoundError();
    const key = keyOf(rawKey);
    const contentType = contentTypeOfKey('public', key);
    if (!contentType) throw new NotFoundError('Object not found');
    const bytes = await this.storage.getObject('public', key);
    if (!bytes) throw new NotFoundError('Object not found');
    response.set('Cache-Control', PUBLIC_MEDIA_CACHE_CONTROL).type(contentType).send(bytes);
  }

  @Public()
  @Get('*key')
  @Header('Cache-Control', 'private, max-age=60')
  async download(
    @Res() response: Response,
    @Param('key') rawKey: unknown,
    @Query('exp') exp: string | undefined,
    @Query('sig') sig: string | undefined,
  ): Promise<void> {
    const { storage, key, bucket } = this.authorize('GET', rawKey, exp, sig);
    const bytes = await storage.read(key);
    if (!bytes) throw new NotFoundError('Object not found');
    response.type(contentTypeOfKey(bucket, key)!).send(bytes);
  }

  private authorize(
    method: LocalMethod,
    rawKey: unknown,
    exp: string | undefined,
    sig: string | undefined,
  ): { storage: LocalObjectStorage; key: string; bucket: SignedBucket } {
    if (!(this.storage instanceof LocalObjectStorage)) throw new NotFoundError();
    const key = keyOf(rawKey);
    const bucket = bucketOfKey(key);
    // The public bucket takes no signed upload and has its own read route.
    if (bucket === null || bucket === 'public') throw new NotFoundError('Object not found');
    if (!this.storage.verify(method, key, exp, sig))
      throw new ForbiddenError('Signed URL is invalid or expired');
    return { storage: this.storage, key, bucket };
  }
}
