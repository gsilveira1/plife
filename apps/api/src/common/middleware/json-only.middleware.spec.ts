import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { jsonOnlyMiddleware } from './json-only.middleware';

function requestOf(method: string, path: string, headers: Record<string, string>): Request {
  return {
    method,
    path,
    header: (name: string) => headers[name.toLowerCase()],
    is: (type: string) => (headers['content-type'] ?? '').includes(type),
  } as unknown as Request;
}

describe('jsonOnlyMiddleware', () => {
  it('rejects a non-JSON body on an API route', () => {
    const next = vi.fn() as unknown as NextFunction & ReturnType<typeof vi.fn>;
    jsonOnlyMiddleware(
      requestOf('POST', '/v1/clients', { 'content-type': 'text/plain', 'content-length': '3' }),
      {} as Response,
      next,
    );
    expect(next.mock.calls[0]?.[0]).toBeInstanceOf(Error);
  });

  it('lets the file bytes of a local media upload through', () => {
    const next = vi.fn() as unknown as NextFunction & ReturnType<typeof vi.fn>;
    jsonOnlyMiddleware(
      requestOf('PUT', '/v1/media/local/tenants/t/POSTURE_PHOTO/x.jpg', {
        'content-type': 'image/jpeg',
        'content-length': '3',
      }),
      {} as Response,
      next,
    );
    expect(next).toHaveBeenCalledWith();
  });
});
