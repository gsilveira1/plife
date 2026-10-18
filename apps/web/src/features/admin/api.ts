/**
 * Typed calls of the admin console. Every response is validated against the contract.
 */
import type { UpdatePlatformConfigRequest } from '@personallife/contracts';
import {
  AdminTenantDetail,
  AdminUserDetail,
  AdminUserPage,
  AnamnesisTemplate,
  AuditPage,
  Exercise,
  ExerciseImportResult,
  ExercisePage,
  PlatformConfig,
  PlatformStats,
  TenantAccessResponse,
  TenantPage,
  type CreatePlatformUserRequest,
  type SaveExerciseRequest,
  type SavePlatformTemplateRequest,
  type TenantAccessRequest,
  type UpdateTenantPlanRequest,
} from '@personallife/contracts';
import type { HttpClient } from '../../services/http.ts';

export function query(params: Record<string, string | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, value);
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export function adminApi(http: HttpClient) {
  return {
    stats: () => http.get('/v1/admin/stats', { schema: PlatformStats }),
    tenants: (params: { q?: string; plan?: string; cursor?: string | null }) =>
      http.get(`/v1/admin/tenants${query(params)}`, { schema: TenantPage }),
    tenant: (id: string) => http.get(`/v1/admin/tenants/${id}`, { schema: AdminTenantDetail }),
    updatePlan: (id: string, body: UpdateTenantPlanRequest) =>
      http.put(`/v1/admin/tenants/${id}/plan`, body, { schema: AdminTenantDetail }),
    access: (id: string, body: TenantAccessRequest) =>
      http.post(`/v1/admin/tenants/${id}/access`, body, { schema: TenantAccessResponse }),
    users: (params: { q?: string; tenantId?: string; cursor?: string | null }) =>
      http.get(`/v1/admin/users${query(params)}`, { schema: AdminUserPage }),
    createUser: (body: CreatePlatformUserRequest) =>
      http.post('/v1/admin/users', body, { schema: AdminUserDetail }),
    removeMembership: (userId: string, membershipId: string) =>
      http.delete<void>(`/v1/admin/users/${userId}/memberships/${membershipId}`),
    config: () => http.get('/v1/admin/config', { schema: PlatformConfig }),
    saveConfig: (body: UpdatePlatformConfigRequest) =>
      http.put('/v1/admin/config', body, { schema: PlatformConfig }),
    library: (params: {
      q?: string;
      includeInactive?: string;
      bodyPart?: string;
      cursor?: string | null;
    }) => http.get(`/v1/admin/exercise-library${query(params)}`, { schema: ExercisePage }),
    createExercise: (body: SaveExerciseRequest) =>
      http.post('/v1/admin/exercise-library', body, { schema: Exercise }),
    updateExercise: (id: string, body: SaveExerciseRequest) =>
      http.put(`/v1/admin/exercise-library/${id}`, body, { schema: Exercise }),
    importLibrary: () =>
      http.post('/v1/admin/exercise-library/import', undefined, { schema: ExerciseImportResult }),
    template: () => http.get('/v1/admin/anamnesis-template', { schema: AnamnesisTemplate }),
    saveTemplate: (body: SavePlatformTemplateRequest) =>
      http.put('/v1/admin/anamnesis-template', body, { schema: AnamnesisTemplate }),
    audit: (params: {
      tenantId?: string;
      action?: string;
      from?: string;
      to?: string;
      cursor?: string | null;
    }) => http.get(`/v1/admin/audit${query(params)}`, { schema: AuditPage }),
  };
}

export type AdminApi = ReturnType<typeof adminApi>;

/** Formats an ISO date for the tables (pt-BR, local time zone). */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}
