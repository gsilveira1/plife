import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PLATFORM_OR_TENANT_MODELS,
  TENANT_DELEGATES,
  TENANT_MODELS,
  applyTenantArgs,
} from './tenant-extension';

const SCHEMA = path.resolve(__dirname, '..', '..', '..', '..', 'prisma', 'schema.prisma');
const T = '11111111-1111-4111-8111-111111111111';

function modelsFromSchema(): { withTenant: Set<string>; nullable: Set<string> } {
  const source = readFileSync(SCHEMA, 'utf8');
  const withTenant = new Set<string>();
  const nullable = new Set<string>();
  for (const match of source.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g)) {
    const field = match[2]!.match(/^\s*tenantId\s+String(\??)/m);
    if (!field) continue;
    withTenant.add(match[1]!);
    if (field[1] === '?') nullable.add(match[1]!);
  }
  return { withTenant, nullable };
}

describe('tenant extension', () => {
  it('derives the tenant models from the generated client and they match schema.prisma', () => {
    const { withTenant, nullable } = modelsFromSchema();
    expect([...TENANT_MODELS].sort()).toEqual([...withTenant].sort());
    expect([...PLATFORM_OR_TENANT_MODELS].sort()).toEqual([...nullable].sort());
    expect(TENANT_DELEGATES.has('client')).toBe(true);
    expect(TENANT_DELEGATES.has('user')).toBe(false);
  });

  it('fills tenantId on create and createMany, and overrides a wrong value', () => {
    expect(
      applyTenantArgs('Client', 'create', { data: { name: 'x', tenantId: 'other' } }, T),
    ).toEqual({ data: { name: 'x', tenantId: T } });
    expect(
      applyTenantArgs('Client', 'createMany', { data: [{ name: 'a' }, { name: 'b' }] }, T),
    ).toEqual({
      data: [
        { name: 'a', tenantId: T },
        { name: 'b', tenantId: T },
      ],
    });
  });

  it('adds where.tenantId on reads, updates, and deletes of a strict model', () => {
    expect(applyTenantArgs('Client', 'findMany', undefined, T)).toEqual({ where: { tenantId: T } });
    expect(applyTenantArgs('Client', 'findUnique', { where: { id: '1' } }, T)).toEqual({
      where: { id: '1', tenantId: T },
    });
    expect(
      applyTenantArgs('Client', 'updateMany', { where: { tenantId: 'other' }, data: {} }, T),
    ).toEqual({ where: { tenantId: T }, data: {} });
    expect(applyTenantArgs('Client', 'delete', { where: { id: '1' } }, T)).toEqual({
      where: { id: '1', tenantId: T },
    });
    expect(
      applyTenantArgs(
        'Client',
        'upsert',
        { where: { id: '1' }, create: { name: 'x' }, update: {} },
        T,
      ),
    ).toEqual({
      where: { id: '1', tenantId: T },
      create: { name: 'x', tenantId: T },
      update: {},
    });
  });

  it('lets a platform-or-tenant model read platform rows (tenantId null) and the own rows', () => {
    expect(applyTenantArgs('Role', 'findMany', { where: { key: 'TRAINER' } }, T)).toEqual({
      where: { key: 'TRAINER', AND: [{ OR: [{ tenantId: T }, { tenantId: null }] }] },
    });
    expect(
      applyTenantArgs(
        'IdempotencyKey',
        'findUnique',
        { where: { scope_key: { scope: 's', key: 'k' } } },
        T,
      ),
    ).toEqual({
      where: {
        scope_key: { scope: 's', key: 'k' },
        AND: [{ OR: [{ tenantId: T }, { tenantId: null }] }],
      },
    });
    expect(applyTenantArgs('Role', 'findMany', { where: { tenantId: null } }, T)).toEqual({
      where: { tenantId: null },
    });
    expect(applyTenantArgs('Exercise', 'findMany', { where: { tenantId: 'other' } }, T)).toEqual({
      where: { tenantId: T },
    });
    expect(applyTenantArgs('Exercise', 'create', { data: { name: 'x' } }, T)).toEqual({
      data: { name: 'x', tenantId: T },
    });
  });

  it('leaves the arguments of a non-tenant operation untouched', () => {
    expect(applyTenantArgs('Client', 'findRaw', { filter: {} }, T)).toEqual({ filter: {} });
  });
});
