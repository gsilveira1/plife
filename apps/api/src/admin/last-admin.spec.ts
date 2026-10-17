import { describe, expect, it } from 'vitest';
import { canRemovePlatformMembership } from './platform-users.service';

describe('last PLATFORM_ADMIN rule', () => {
  it('keeps the last PLATFORM_ADMIN', () => {
    expect(canRemovePlatformMembership({ roleKey: 'PLATFORM_ADMIN', platformAdminCount: 1 })).toBe(
      false,
    );
    expect(canRemovePlatformMembership({ roleKey: 'PLATFORM_ADMIN', platformAdminCount: 0 })).toBe(
      false,
    );
  });

  it('removes a PLATFORM_ADMIN when another one remains', () => {
    expect(canRemovePlatformMembership({ roleKey: 'PLATFORM_ADMIN', platformAdminCount: 2 })).toBe(
      true,
    );
  });

  it('removes a PLATFORM_SUPPORT membership in every case', () => {
    expect(
      canRemovePlatformMembership({ roleKey: 'PLATFORM_SUPPORT', platformAdminCount: 1 }),
    ).toBe(true);
  });
});
