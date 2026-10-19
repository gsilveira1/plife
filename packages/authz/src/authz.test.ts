import { describe, expect, it } from 'vitest';
import {
  hasPermission,
  isPermission,
  PERMISSIONS,
  permissionsOf,
  SYSTEM_ROLES,
  LINK_SCOPES,
} from './index.js';

describe('authz catalogue', () => {
  it('has unique permissions in the expected format', () => {
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length);
    for (const p of PERMISSIONS) expect(p).toMatch(/^[a-z-]+:[a-z-]+(:[a-z-]+)*$/);
  });

  it('gives TENANT_OWNER every tenant permission and no platform permission', () => {
    const owner = new Set(SYSTEM_ROLES.TENANT_OWNER.permissions);
    expect(owner.has('client:read:tenant')).toBe(true);
    expect(owner.has('tenant:manage')).toBe(true);
    expect([...owner].some((p) => p.startsWith('platform:'))).toBe(false);
  });

  it('gives TRAINER only the own scope on clients', () => {
    const trainer = new Set(SYSTEM_ROLES.TRAINER.permissions);
    expect(trainer.has('client:read:own')).toBe(true);
    expect(trainer.has('client:read:tenant')).toBe(false);
    expect(trainer.has('tenant:manage')).toBe(false);
  });

  it('RN39: gives exercise-media:write to TENANT_OWNER and TRAINER, and not to the platform roles', () => {
    expect(isPermission('exercise-media:write')).toBe(true);
    expect(SYSTEM_ROLES.TENANT_OWNER.permissions).toContain('exercise-media:write');
    expect(SYSTEM_ROLES.TRAINER.permissions).toContain('exercise-media:write');
    expect(SYSTEM_ROLES.PLATFORM_ADMIN.permissions).not.toContain('exercise-media:write');
    expect(SYSTEM_ROLES.PLATFORM_SUPPORT.permissions).not.toContain('exercise-media:write');
    // The platform library uses its own permission (RN39).
    expect(SYSTEM_ROLES.PLATFORM_ADMIN.permissions).toContain('platform:exercise-library:manage');
  });

  it('patch 2: gives the service plan permissions to TENANT_OWNER and TRAINER only', () => {
    for (const permission of ['service-plan:read', 'service-plan:write'] as const) {
      expect(isPermission(permission)).toBe(true);
      expect(SYSTEM_ROLES.TENANT_OWNER.permissions).toContain(permission);
      expect(SYSTEM_ROLES.TRAINER.permissions).toContain(permission);
      expect(SYSTEM_ROLES.PLATFORM_ADMIN.permissions).not.toContain(permission);
    }
  });

  it('patch 2: gives the pg-boss panel to PLATFORM_ADMIN only', () => {
    for (const permission of ['platform:jobs:read', 'platform:jobs:manage'] as const) {
      expect(SYSTEM_ROLES.PLATFORM_ADMIN.permissions).toContain(permission);
      expect(SYSTEM_ROLES.PLATFORM_SUPPORT.permissions).not.toContain(permission);
      expect(SYSTEM_ROLES.TENANT_OWNER.permissions).not.toContain(permission);
      expect(SYSTEM_ROLES.TRAINER.permissions).not.toContain(permission);
    }
  });

  it('treats tenant scope as a superset of own scope', () => {
    expect(hasPermission(['client:read:tenant'], 'client:read:own')).toBe(true);
    expect(hasPermission(['client:read:own'], 'client:read:tenant')).toBe(false);
  });

  it('flattens the MVP trainer roles', () => {
    const perms = permissionsOf(['TENANT_OWNER', 'TRAINER']);
    expect(perms).toContain('sheet:activate');
    expect(isPermission('nope:x')).toBe(false);
  });

  it('keeps link scopes separated by type', () => {
    expect(LINK_SCOPES.CLIENT).not.toContain('anamnesis:submit');
    expect(LINK_SCOPES.ANAMNESIS).not.toContain('session:log');
  });
});
