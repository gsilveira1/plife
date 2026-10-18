import { Inject, Injectable, UseGuards, applyDecorators } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Throttle, ThrottlerException, ThrottlerStorage } from '@nestjs/throttler';
import type { Response } from 'express';
import type { RequestWithPrincipal } from '../authz/principal';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { MEDIA_UPLOAD_THROTTLE } from './throttle';

const WINDOW_MS = 60_000;
const THROTTLER_NAME = 'media-upload-tenant';

/**
 * The tracker of the media upload throttle for each account: the tenant of a trainer, or the user of a
 * platform admin (no tenant). Null when the request has no user principal.
 */
export function mediaUploadTrackerOf(request: RequestWithPrincipal): string | null {
  const principal = request.principal;
  if (principal?.kind !== 'user') return null;
  return principal.tenantId ? `tenant:${principal.tenantId}` : `user:${principal.userId}`;
}

/**
 * R-S3: the rate limit of the exercise media upload routes for each tenant, in addition to the global
 * limit for each IP (`MEDIA_UPLOAD_THROTTLE`). One tenant that sends requests from many IPs shares one
 * counter. The guard is a method guard, so it runs after the global `PermissionsGuard`: the tenant comes
 * from a verified token, and a forged token cannot use the counter of a different tenant.
 * The limit is `THROTTLE_MEDIA_UPLOAD_LIMIT` requests for each tenant and minute.
 */
@Injectable()
export class MediaUploadTenantThrottleGuard implements CanActivate {
  constructor(
    @Inject(ThrottlerStorage) private readonly storage: ThrottlerStorage,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const tracker = mediaUploadTrackerOf(http.getRequest<RequestWithPrincipal>());
    // The PermissionsGuard already refused a request without a user principal.
    if (!tracker) return true;
    const limit = this.config.THROTTLE_MEDIA_UPLOAD_LIMIT;
    const record = await this.storage.increment(
      `${THROTTLER_NAME}:${tracker}`,
      WINDOW_MS,
      limit,
      WINDOW_MS,
      THROTTLER_NAME,
    );
    if (record.isBlocked) {
      http.getResponse<Response>().setHeader('Retry-After', String(record.timeToBlockExpire));
      throw new ThrottlerException();
    }
    return true;
  }
}

/** The two limits of an exercise media upload route: for each IP (global guard) and for each tenant. */
export function MediaUploadThrottle(): MethodDecorator & ClassDecorator {
  return applyDecorators(
    Throttle({ default: MEDIA_UPLOAD_THROTTLE }),
    UseGuards(MediaUploadTenantThrottleGuard),
  );
}
