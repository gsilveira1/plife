/** Typed calls of the anamnesis slice. One place for the paths and the response schemas. */
import {
  AnamnesisDetail,
  AnamnesisPage,
  AnamnesisRequestCreated,
  AnamnesisTemplate,
  AnamnesisTemplateList,
  LinkAnamnesisView,
  type AnamnesisAnswers,
  type AnamnesisStatus,
  type SaveTemplateRequest,
} from '@personallife/contracts';
import type { HttpClient } from '../../services/http.ts';

export const linkAnamnesisQueryKey = ['link', 'anamnesis'] as const;
export const templatesQueryKey = ['anamnesis-templates'] as const;
export const templateQueryKey = (id: string) => ['anamnesis-templates', id] as const;
export const anamnesesQueryKey = (clientId: string, status?: AnamnesisStatus) =>
  ['clients', clientId, 'anamneses', status ?? 'all'] as const;
export const anamnesisQueryKey = (id: string) => ['anamneses', id] as const;

export function fetchLinkAnamnesis(http: HttpClient): Promise<LinkAnamnesisView> {
  return http.get('/v1/link/anamnesis', { schema: LinkAnamnesisView });
}

export function submitLinkAnamnesis(
  http: HttpClient,
  answers: AnamnesisAnswers,
): Promise<LinkAnamnesisView> {
  return http.post('/v1/link/anamnesis', { answers }, { schema: LinkAnamnesisView });
}

export function fetchTemplates(http: HttpClient): Promise<AnamnesisTemplateList> {
  return http.get('/v1/anamnesis-templates', { schema: AnamnesisTemplateList });
}

export function fetchTemplate(http: HttpClient, id: string): Promise<AnamnesisTemplate> {
  return http.get(`/v1/anamnesis-templates/${id}`, { schema: AnamnesisTemplate });
}

export function saveTemplate(
  http: HttpClient,
  body: SaveTemplateRequest,
): Promise<AnamnesisTemplate> {
  return http.post('/v1/anamnesis-templates', body, { schema: AnamnesisTemplate });
}

export function fetchAnamneses(
  http: HttpClient,
  clientId: string,
  status?: AnamnesisStatus,
): Promise<AnamnesisPage> {
  const query = status ? `?status=${status}&limit=50` : '?limit=50';
  return http.get(`/v1/clients/${clientId}/anamneses${query}`, { schema: AnamnesisPage });
}

export function requestAnamnesis(
  http: HttpClient,
  clientId: string,
  templateId?: string,
): Promise<AnamnesisRequestCreated> {
  return http.post(`/v1/clients/${clientId}/anamneses`, templateId ? { templateId } : {}, {
    schema: AnamnesisRequestCreated,
  });
}

export function fetchAnamnesis(http: HttpClient, id: string): Promise<AnamnesisDetail> {
  return http.get(`/v1/anamneses/${id}`, { schema: AnamnesisDetail });
}

/** Path of the anamneses list of a client inside the trainer area (the client detail page links here). */
export function anamnesesPath(clientId: string): string {
  return `/clients/${clientId}/anamneses`;
}

export function anamnesisPath(anamnesisId: string): string {
  return `/anamneses/${anamnesisId}`;
}
