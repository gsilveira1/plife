import { UnsupportedMediaTypeException } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const METHODS_WITH_BODY = new Set(['POST', 'PUT', 'PATCH']);

/** Bodies are JSON only. A different content type gets 415 before the parser runs. */
export function jsonOnlyMiddleware(
  request: Request,
  _response: Response,
  next: NextFunction,
): void {
  if (!METHODS_WITH_BODY.has(request.method)) return next();
  const length = Number(request.header('content-length') ?? '0');
  const contentType = request.header('content-type');
  if (length === 0 && !contentType) return next();
  if (!request.is('application/json'))
    return next(new UnsupportedMediaTypeException('Only application/json bodies are accepted'));
  next();
}
