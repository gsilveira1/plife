import {
  Assessment,
  AssessmentPage,
  Client,
  LinkAssessmentsResponse,
  SkinfoldEvolution,
  UploadTarget,
  type AssessmentType,
  type CreatePostureAssessmentRequest,
  type CreateSkinfoldAssessmentRequest,
  type CreateUploadRequest,
} from '@personallife/contracts';
import { rereadById, type HttpClient } from '../../services/http.ts';

export const assessmentKeys = {
  client: (clientId: string) => ['clients', clientId] as const,
  list: (clientId: string, type?: AssessmentType) =>
    ['assessments', 'list', clientId, type ?? 'ALL'] as const,
  one: (assessmentId: string) => ['assessments', 'one', assessmentId] as const,
  evolution: (clientId: string) => ['assessments', 'evolution', clientId] as const,
  link: ['link', 'assessments'] as const,
  linkEvolution: ['link', 'assessments', 'evolution'] as const,
};

export function fetchClient(http: HttpClient, clientId: string) {
  return http.get(`/v1/clients/${clientId}`, { schema: Client });
}

export function fetchAssessments(
  http: HttpClient,
  clientId: string,
  options: { type?: AssessmentType; cursor?: string | null; limit?: number } = {},
) {
  const params = new URLSearchParams();
  if (options.type) params.set('type', options.type);
  if (options.cursor) params.set('cursor', options.cursor);
  params.set('limit', String(options.limit ?? 20));
  return http.get(`/v1/clients/${clientId}/assessments?${params.toString()}`, {
    schema: AssessmentPage,
  });
}

export function fetchAssessment(http: HttpClient, assessmentId: string) {
  return http.get(`/v1/assessments/${assessmentId}`, { schema: Assessment });
}

export function fetchEvolution(http: HttpClient, clientId: string) {
  return http.get(`/v1/clients/${clientId}/assessments/skinfold/evolution`, {
    schema: SkinfoldEvolution,
  });
}

export function createSkinfold(
  http: HttpClient,
  clientId: string,
  body: CreateSkinfoldAssessmentRequest,
  idempotencyKey: string,
) {
  return http.post(`/v1/clients/${clientId}/assessments/skinfold`, body, {
    schema: Assessment,
    idempotencyKey,
    reread: rereadById((id) => fetchAssessment(http, id)),
  });
}

export function createPosture(
  http: HttpClient,
  clientId: string,
  body: CreatePostureAssessmentRequest,
  idempotencyKey: string,
) {
  return http.post(`/v1/clients/${clientId}/assessments/posture`, body, {
    schema: Assessment,
    idempotencyKey,
    reread: rereadById((id) => fetchAssessment(http, id)),
  });
}

export function deleteAssessment(http: HttpClient, assessmentId: string) {
  return http.delete(`/v1/assessments/${assessmentId}`);
}

export function createUpload(http: HttpClient, body: CreateUploadRequest) {
  return http.post('/v1/media/uploads', body, { schema: UploadTarget });
}

export function fetchLinkAssessments(http: HttpClient) {
  return http.get('/v1/link/assessments', { schema: LinkAssessmentsResponse });
}

export function fetchLinkEvolution(http: HttpClient) {
  return http.get('/v1/link/assessments/skinfold/evolution', { schema: SkinfoldEvolution });
}
