import { UnsupportedMediaTypeException } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const METHODS_WITH_BODY = new Set(['POST', 'PUT', 'PATCH']);

/** The local object storage (development and tests) receives the file bytes of an upload on this path. */
export const RAW_BODY_PATH_PREFIX = '/v1/media/local/';

/** Bodies are JSON only. A different content type gets 415 before the parser runs. */
export function jsonOnlyMiddleware(
  request: Request,
  _response: Response,
  next: NextFunction,
): void {
  if (!METHODS_WITH_BODY.has(request.method)) return next();
  if (request.path.startsWith(RAW_BODY_PATH_PREFIX)) return next();
  const length = Number(request.header('content-length') ?? '0');
  const contentType = request.header('content-type');
  if (length === 0 && !contentType) return next();
  if (!request.is('application/json'))
    return next(new UnsupportedMediaTypeException('Only application/json bodies are accepted'));
  next();
}
