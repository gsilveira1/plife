import { ClientServicePlan, ClientServicePlanHistory, ServicePlan } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import type { ServicePlan as ServicePlanRow } from '../generated/prisma/client';
import {
  toClientServicePlanDto,
  toClientServicePlanHistory,
  toServicePlanDto,
} from './service-plans.mapper';
import type { ClientPlanRow } from './service-plans.mapper';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
const CLIENT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f02';
const PLAN = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f10';
const NOW = new Date('2026-10-18T12:00:00.000Z');

function period(id: string, startsOn: string, endsOn: string | null): ClientPlanRow {
  return {
    id,
    tenantId: TENANT,
    clientId: CLIENT,
    planId: PLAN,
    priceCents: 30_000,
    period: 'MONTHLY',
    startsOn: new Date(`${startsOn}T00:00:00.000Z`),
    endsOn: endsOn ? new Date(`${endsOn}T00:00:00.000Z`) : null,
    assignedById: null,
    createdAt: NOW,
    plan: { name: 'Consultoria mensal' },
  };
}

describe('service plans mapper', () => {
  it('maps a plan row to the contract with the count of active clients', () => {
    const row: ServicePlanRow = {
      id: PLAN,
      tenantId: TENANT,
      name: 'Consultoria mensal',
      description: null,
      priceCents: 30_000,
      period: 'MONTHLY',
      active: true,
      version: 1,
      createdById: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const dto = toServicePlanDto(row, 3);
    expect(ServicePlan.parse(dto)).toEqual(dto);
    expect(dto).toMatchObject({ activeClients: 3, priceCents: 30_000 });
    expect(dto).not.toHaveProperty('createdById');
  });

  it('maps the `@db.Date` columns to `YYYY-MM-DD`', () => {
    const dto = toClientServicePlanDto(period(PLAN, '2026-09-01', '2026-10-18'));
    expect(ClientServicePlan.parse(dto)).toEqual(dto);
    expect(dto).toMatchObject({
      startsOn: '2026-09-01',
      endsOn: '2026-10-18',
      planName: 'Consultoria mensal',
    });
  });

  it('splits the current period from the ended periods and keeps the order', () => {
    const ids = [1, 2, 3].map((n) => `6f1c2e3a-5b7d-4c8e-9f0a-00000000000${n}`);
    const history = toClientServicePlanHistory([
      period(ids[0]!, '2026-10-18', null),
      period(ids[1]!, '2026-09-01', '2026-10-18'),
      period(ids[2]!, '2026-08-01', '2026-09-01'),
    ]);
    expect(ClientServicePlanHistory.parse(history)).toEqual(history);
    expect(history.current?.id).toBe(ids[0]);
    expect(history.history.map((p) => p.id)).toEqual([ids[1], ids[2]]);
  });

  it('gives a null current plan when every period ended', () => {
    const history = toClientServicePlanHistory([period(PLAN, '2026-09-01', '2026-10-18')]);
    expect(history.current).toBeNull();
    expect(history.history).toHaveLength(1);
  });
});
