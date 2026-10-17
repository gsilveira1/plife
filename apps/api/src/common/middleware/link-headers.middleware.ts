import type { NextFunction, Request, Response } from 'express';

/** `/v1/link/*` responses must not be cached and must not leak the token through the referrer (section 7.5). */
export function linkHeadersMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  if (request.path.startsWith('/v1/link')) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
  }
  next();
}
