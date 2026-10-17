import { Controller, Get, Header, Param, Put, Query, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { ForbiddenError, NotFoundError, ValidationError } from '../common/errors/domain-error';
import { getLogger } from '../telemetry/logger';
import { LocalObjectStorage } from './local-object-storage';
import type { LocalMethod } from './local-object-storage';
import { parseObjectKey } from './media-keys';
import { ObjectStoragePort } from './object-storage.port';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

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
 * Target of the signed URLs of `LocalObjectStorage` (development and tests only). The routes answer 404 when
 * another storage is configured; the configuration refuses the local storage in production.
 */
@ApiExcludeController()
@Controller('v1/media/local')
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
    const { storage, key } = this.authorize('PUT', rawKey, exp, sig);
    const expectedType = parseObjectKey(key)!.contentType;
    if (!request.is(expectedType))
      throw new ValidationError(`Content-Type must be ${expectedType}`, [
        { path: 'content-type', message: `Expected ${expectedType}` },
      ]);
    const bytes = await readBody(request, MAX_UPLOAD_BYTES);
    if (bytes.length === 0) throw new ValidationError('File is empty');
    await storage.write(key, bytes);
    this.logger.debug({ sizeBytes: bytes.length }, 'local media object stored');
    response.status(200).end();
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
    const { storage, key } = this.authorize('GET', rawKey, exp, sig);
    const bytes = await storage.read(key);
    if (!bytes) throw new NotFoundError('Object not found');
    response.type(parseObjectKey(key)!.contentType).send(bytes);
  }

  private authorize(
    method: LocalMethod,
    rawKey: unknown,
    exp: string | undefined,
    sig: string | undefined,
  ): { storage: LocalObjectStorage; key: string } {
    if (!(this.storage instanceof LocalObjectStorage)) throw new NotFoundError();
    const key = keyOf(rawKey);
    if (!parseObjectKey(key)) throw new NotFoundError('Object not found');
    if (!this.storage.verify(method, key, exp, sig))
      throw new ForbiddenError('Signed URL is invalid or expired');
    return { storage: this.storage, key };
  }
}
