/**
 * Typed calls of the admin console. Every response is validated against the contract.
 */
import type {
  UpdatePlatformConfigRequest,
  UpdateTenantWhatsappRequest,
  UpdateWhatsappPlatformConfigRequest,
} from '@personallife/contracts';
import {
  AdminTenantDetail,
  AdminTenantWhatsappConfig,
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
  WhatsappPlatformConfig,
  type CreatePlatformUserRequest,
  type SaveExerciseRequest,
  type SavePlatformTemplateRequest,
  type TenantAccessRequest,
  type UpdateTenantPlanRequest,
} from '@personallife/contracts';
import type { HttpClient } from '../../services/http.ts';
import { queryString } from '../../services/query-string.ts';

export function adminApi(http: HttpClient) {
  return {
    stats: () => http.get('/v1/admin/stats', { schema: PlatformStats }),
    tenants: (params: { q?: string; plan?: string; cursor?: string | null }) =>
      http.get(`/v1/admin/tenants${queryString(params)}`, { schema: TenantPage }),
    tenant: (id: string) => http.get(`/v1/admin/tenants/${id}`, { schema: AdminTenantDetail }),
    updatePlan: (id: string, body: UpdateTenantPlanRequest) =>
      http.put(`/v1/admin/tenants/${id}/plan`, body, { schema: AdminTenantDetail }),
    tenantWhatsapp: (id: string) =>
      http.get(`/v1/admin/tenants/${id}/whatsapp`, { schema: AdminTenantWhatsappConfig }),
    updateTenantWhatsapp: (id: string, body: UpdateTenantWhatsappRequest) =>
      http.put(`/v1/admin/tenants/${id}/whatsapp`, body, { schema: AdminTenantWhatsappConfig }),
    access: (id: string, body: TenantAccessRequest) =>
      http.post(`/v1/admin/tenants/${id}/access`, body, { schema: TenantAccessResponse }),
    users: (params: { q?: string; tenantId?: string; cursor?: string | null }) =>
      http.get(`/v1/admin/users${queryString(params)}`, { schema: AdminUserPage }),
    createUser: (body: CreatePlatformUserRequest) =>
      http.post('/v1/admin/users', body, { schema: AdminUserDetail }),
    removeMembership: (userId: string, membershipId: string) =>
      http.delete<void>(`/v1/admin/users/${userId}/memberships/${membershipId}`),
    config: () => http.get('/v1/admin/config', { schema: PlatformConfig }),
    saveConfig: (body: UpdatePlatformConfigRequest) =>
      http.put('/v1/admin/config', body, { schema: PlatformConfig }),
    whatsappConfig: () =>
      http.get('/v1/admin/whatsapp/config', { schema: WhatsappPlatformConfig }),
    saveWhatsappConfig: (body: UpdateWhatsappPlatformConfigRequest) =>
      http.put('/v1/admin/whatsapp/config', body, { schema: WhatsappPlatformConfig }),
    library: (params: {
      q?: string;
      includeInactive?: string;
      bodyPart?: string;
      cursor?: string | null;
    }) => http.get(`/v1/admin/exercise-library${queryString(params)}`, { schema: ExercisePage }),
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
    }) => http.get(`/v1/admin/audit${queryString(params)}`, { schema: AuditPage }),
  };
}

export type AdminApi = ReturnType<typeof adminApi>;
