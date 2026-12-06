import { describe, expect, it } from 'vitest';
import { CLIENT_PURGE_SECTIONS, ClientPurgeRegistry } from './client-purge';
import type { ClientDataPurger, ClientPurgeSection } from './client-purge';

const purgerOf = (section: ClientPurgeSection): ClientDataPurger => ({
  section,
  purge: async () => ({}),
});

describe('ClientPurgeRegistry (LGPD anonymization, section 9)', () => {
  it('needs a purger for the notices (notices plan, step 3)', () => {
    expect(CLIENT_PURGE_SECTIONS).toContain('notices');
  });

  it('reports the notices section as missing when only the four data modules have a purger', () => {
    const registry = new ClientPurgeRegistry();
    for (const section of ['anamneses', 'assessments', 'sheets', 'sessions'] as const)
      registry.register(purgerOf(section));
    expect(registry.missingSections()).toEqual(['notices']);
  });

  it('reports no missing section when each section has a purger', () => {
    const registry = new ClientPurgeRegistry();
    for (const section of CLIENT_PURGE_SECTIONS) registry.register(purgerOf(section));
    expect(registry.missingSections()).toEqual([]);
  });
});
