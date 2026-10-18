import { describe, expect, it } from 'vitest';
import type { UserPrincipal } from '../authz/principal';
import { ForbiddenError } from '../common/errors/domain-error';
import { ServicePlanPolicy } from './service-plan.policy';

function user(permissions: string[], userId = 'u1'): UserPrincipal {
  return {
    kind: 'user',
    userId,
    tenantId: 't1',
    roleIds: [],
    roleKeys: [],
    permissions: new Set(permissions),
    isPlatform: false,
  };
}

const OWNER = ['client:read:tenant', 'client:write', 'service-plan:read', 'service-plan:write'];
const TRAINER = ['client:read:own', 'client:write', 'service-plan:read', 'service-plan:write'];

describe('ServicePlanPolicy (section 16.1, client rule of section 5.3)', () => {
  it('lets the owner of the tenant read and write the plan of every client', () => {
    const owner = user(OWNER);
    expect(ServicePlanPolicy.canReadClientPlan(owner, { trainerId: 'other' })).toBe(true);
    expect(ServicePlanPolicy.canWriteClientPlan(owner, { trainerId: 'other' })).toBe(true);
  });

  it('lets a trainer read and write the plan of the own clients only', () => {
    const trainer = user(TRAINER);
    expect(ServicePlanPolicy.canReadClientPlan(trainer, { trainerId: 'u1' })).toBe(true);
    expect(ServicePlanPolicy.canWriteClientPlan(trainer, { trainerId: 'u1' })).toBe(true);
    expect(ServicePlanPolicy.canReadClientPlan(trainer, { trainerId: 'other' })).toBe(false);
    expect(ServicePlanPolicy.canWriteClientPlan(trainer, { trainerId: 'other' })).toBe(false);
  });

  it('needs the service plan permission in addition to the client rule', () => {
    const readOnly = user(['client:read:tenant', 'service-plan:read']);
    expect(ServicePlanPolicy.canReadClientPlan(readOnly, { trainerId: 'other' })).toBe(true);
    expect(ServicePlanPolicy.canWriteClientPlan(readOnly, { trainerId: 'other' })).toBe(false);
    const noPlans = user(['client:read:tenant', 'client:write']);
    expect(ServicePlanPolicy.canReadClientPlan(noPlans, { trainerId: 'u1' })).toBe(false);
  });

  it('needs a client read permission: the plan permission alone reaches no client', () => {
    const plansOnly = user(['service-plan:read', 'service-plan:write']);
    expect(ServicePlanPolicy.canReadClientPlan(plansOnly, { trainerId: 'u1' })).toBe(false);
    expect(ServicePlanPolicy.canWriteClientPlan(plansOnly, { trainerId: 'u1' })).toBe(false);
  });

  it('needs `client:write` to write the plan of a client (P2-S7)', () => {
    const noClientWrite = user(['client:read:tenant', 'service-plan:read', 'service-plan:write']);
    expect(ServicePlanPolicy.canReadClientPlan(noClientWrite, { trainerId: 'other' })).toBe(true);
    expect(ServicePlanPolicy.canWriteClientPlan(noClientWrite, { trainerId: 'other' })).toBe(false);
    expect(ServicePlanPolicy.canWriteClientPlan(noClientWrite, { trainerId: 'u1' })).toBe(false);
    expect(() =>
      new ServicePlanPolicy().requireClientPlanWrite(noClientWrite, { trainerId: 'u1' }),
    ).toThrow(ForbiddenError);
  });

  it('throws 403 FORBIDDEN through the require methods', () => {
    const policy = new ServicePlanPolicy();
    const trainer = user(TRAINER);
    expect(() => policy.requireClientPlanRead(trainer, { trainerId: 'other' })).toThrow(
      ForbiddenError,
    );
    expect(() => policy.requireClientPlanWrite(trainer, { trainerId: 'other' })).toThrow(
      ForbiddenError,
    );
    expect(() => policy.requireClientPlanWrite(trainer, { trainerId: 'u1' })).not.toThrow();
  });
});
