/* Test support of the service plans slice: sample contract objects and a fake navigation port. */
import type { ClientServicePlan, ServicePlan } from '@personallife/contracts';
import { vi } from 'vitest';
import { CLIENT_ID, fakeContainer } from '../clients/testing.tsx';
import type { ServicePlansNav } from './nav.ts';

export const PLAN_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70';
export const OTHER_PLAN_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71';

export const PLAN_PERMISSIONS = [
  'client:read:own',
  'client:write',
  'service-plan:read',
  'service-plan:write',
];

export function planContainer(permissions: string[] = PLAN_PERMISSIONS) {
  return fakeContainer(permissions);
}

export function samplePlan(overrides: Partial<ServicePlan> = {}): ServicePlan {
  return {
    id: PLAN_ID,
    tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
    name: 'Consultoria mensal',
    description: null,
    priceCents: 30_000,
    period: 'MONTHLY',
    active: true,
    activeClients: 2,
    version: 1,
    createdAt: '2026-10-17T10:00:00.000Z',
    updatedAt: '2026-10-17T10:00:00.000Z',
    ...overrides,
  };
}

export function samplePeriod(overrides: Partial<ClientServicePlan> = {}): ClientServicePlan {
  return {
    id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f80',
    clientId: CLIENT_ID,
    planId: PLAN_ID,
    planName: 'Consultoria mensal',
    priceCents: 30_000,
    period: 'MONTHLY',
    startsOn: '2026-09-01',
    endsOn: null,
    assignedById: null,
    createdAt: '2026-09-01T10:00:00.000Z',
    ...overrides,
  };
}

export function fakePlansNav(): ServicePlansNav {
  return {
    listHref: '/app/service-plans',
    newHref: '/app/service-plans/new',
    editHref: (id) => `/app/service-plans/${id}/edit`,
    toList: vi.fn(),
    toNew: vi.fn(),
    toEdit: vi.fn(),
  };
}

/** jsdom has no `close()` on <dialog>; the Modal falls back to the attribute for `showModal` only. */
export function installDialogClose(): void {
  if (typeof HTMLDialogElement.prototype.close !== 'function') {
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  }
}
