import { describe, expect, it } from 'vitest';
import type { TenantPrisma } from '../tenancy/prisma.service';
import { ClientExportRegistry } from './client-export';

const context = { tenantId: 't1', clientId: 'c1', db: {} as TenantPrisma };

describe('ClientExportRegistry (A1)', () => {
  it('reports every section without a contributor as failed, not as empty and complete', async () => {
    const registry = new ClientExportRegistry(undefined);
    const result = await registry.collect(context);
    expect(result.failedSections).toEqual([
      'anamneses',
      'assessments',
      'sheets',
      'sessions',
      'servicePlans',
    ]);
  });

  it('reports a failing contributor once and keeps the sections that worked', async () => {
    const registry = new ClientExportRegistry([
      { section: 'anamneses', collect: async () => [{ id: 'a1' }] },
      { section: 'assessments', collect: async () => [] },
      { section: 'sheets', collect: async () => [{ id: 's1' }] },
      { section: 'servicePlans', collect: async () => [{ id: 'p1' }] },
      {
        section: 'sessions',
        collect: async () => {
          throw new Error('down');
        },
      },
    ]);
    const result = await registry.collect(context);
    expect(result.failedSections).toEqual(['sessions']);
    expect(result.sections.anamneses).toEqual([{ id: 'a1' }]);
    expect(result.sections.assessments).toEqual([]);
    expect(result.sections.sheets).toEqual([{ id: 's1' }]);
    expect(result.sections.servicePlans).toEqual([{ id: 'p1' }]);
  });
});
