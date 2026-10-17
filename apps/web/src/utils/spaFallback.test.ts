import { describe, expect, it } from 'vitest';
import { DYNAMIC_ROUTES, spaFallbackPath } from './spaFallback.ts';

describe('spaFallback', () => {
  it('lists the three island roots', () => {
    expect(DYNAMIC_ROUTES).toEqual(['/app/*', '/admin/*', '/l/*']);
  });

  it('maps sub-paths to the island page', () => {
    expect(spaFallbackPath('/app')).toBe('/app/');
    expect(spaFallbackPath('/app/clients/123')).toBe('/app/');
    expect(spaFallbackPath('/admin/tenants')).toBe('/admin/');
    expect(spaFallbackPath('/l/abc_DEF-123')).toBe('/l/');
  });

  it('leaves static pages and assets alone', () => {
    expect(spaFallbackPath('/')).toBeNull();
    expect(spaFallbackPath('/login')).toBeNull();
    expect(spaFallbackPath('/app/assets/x.js')).toBeNull();
    expect(spaFallbackPath('/application')).toBeNull();
  });
});
