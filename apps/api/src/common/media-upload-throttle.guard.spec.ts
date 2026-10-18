import type { ExecutionContext } from '@nestjs/common';
import { ThrottlerException, ThrottlerStorageService } from '@nestjs/throttler';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestWithPrincipal } from '../authz/principal';
import type { AppConfig } from '../config/app-config';
import {
  MediaUploadTenantThrottleGuard,
  mediaUploadTrackerOf,
} from './media-upload-throttle.guard';

const TENANT_A = '00000000-0000-4000-8000-00000000000a';
const TENANT_B = '00000000-0000-4000-8000-00000000000b';

function contextOf(request: Partial<RequestWithPrincipal>) {
  const response = { setHeader: vi.fn() };
  const context = {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  } as unknown as ExecutionContext;
  return { context, response };
}

function userRequest(tenantId: string | null, userId = 'user-1'): Partial<RequestWithPrincipal> {
  return { principal: { kind: 'user', userId, tenantId } as RequestWithPrincipal['principal'] };
}

describe('MediaUploadTenantThrottleGuard (R-S3)', () => {
  const storage = new ThrottlerStorageService();
  afterEach(() => storage.onApplicationShutdown());

  const guard = new MediaUploadTenantThrottleGuard(storage, {
    THROTTLE_MEDIA_UPLOAD_LIMIT: 2,
  } as AppConfig);

  it('counts the requests of one tenant together and refuses above the limit with Retry-After', async () => {
    await expect(guard.canActivate(contextOf(userRequest(TENANT_A, 'u1')).context)).resolves.toBe(
      true,
    );
    // A different user of the same tenant shares the counter.
    await expect(guard.canActivate(contextOf(userRequest(TENANT_A, 'u2')).context)).resolves.toBe(
      true,
    );
    const third = contextOf(userRequest(TENANT_A, 'u1'));
    await expect(guard.canActivate(third.context)).rejects.toBeInstanceOf(ThrottlerException);
    expect(third.response.setHeader).toHaveBeenCalledWith('Retry-After', expect.any(String));
    // A different tenant has its own counter.
    await expect(guard.canActivate(contextOf(userRequest(TENANT_B)).context)).resolves.toBe(true);
  });

  it('keys a platform admin (no tenant) by the user, and lets a request without a user pass', () => {
    expect(mediaUploadTrackerOf(userRequest(TENANT_A) as RequestWithPrincipal)).toBe(
      `tenant:${TENANT_A}`,
    );
    expect(mediaUploadTrackerOf(userRequest(null, 'admin-1') as RequestWithPrincipal)).toBe(
      'user:admin-1',
    );
    expect(mediaUploadTrackerOf({} as RequestWithPrincipal)).toBeNull();
  });
});
