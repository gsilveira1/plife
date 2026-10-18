/**
 * Calls of the jobs panel (section 16.3), as thin typed functions over `container.http`. The paths are the
 * routes of `api.admin.jobsOverview`, `jobs`, `job`, `retryJob`, `cancelJob`, and `runPrimaryJob` of
 * `@personallife/api-client`. Every response is validated against the contract.
 */
import {
  AdminJobActionResponse,
  AdminJobDetail,
  AdminJobPage,
  AdminJobsOverview,
  RunPrimaryJobResponse,
  type AdminJobActionRequest,
  type AdminJobState,
  type RunPrimaryJobRequest,
} from '@personallife/contracts';
import type { HttpClient } from '../../../services/http.ts';
import { queryString } from '../../../services/query-string.ts';

export interface JobFilters {
  queue?: string | undefined;
  state?: AdminJobState | undefined;
  tenantId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

const path = (queue: string, id: string, rest = '') =>
  `/v1/admin/jobs/${encodeURIComponent(queue)}/${encodeURIComponent(id)}${rest}`;

export function jobsApi(http: HttpClient) {
  return {
    overview: () => http.get('/v1/admin/jobs/overview', { schema: AdminJobsOverview }),
    list: (filters: JobFilters & { cursor?: string | null }) =>
      http.get(`/v1/admin/jobs${queryString({ ...filters })}`, { schema: AdminJobPage }),
    detail: (queue: string, id: string) => http.get(path(queue, id), { schema: AdminJobDetail }),
    retry: (queue: string, id: string, body: AdminJobActionRequest) =>
      http.post(path(queue, id, '/retry'), body, { schema: AdminJobActionResponse }),
    cancel: (queue: string, id: string, body: AdminJobActionRequest) =>
      http.post(path(queue, id, '/cancel'), body, { schema: AdminJobActionResponse }),
    run: (body: RunPrimaryJobRequest) =>
      http.post('/v1/admin/jobs/run', body, { schema: RunPrimaryJobResponse }),
  };
}

export type JobsApi = ReturnType<typeof jobsApi>;

/** The query keys of the panel. An action invalidates `JOBS_KEY`, so every view reads the new state. */
export const JOBS_KEY = ['admin', 'jobs'] as const;
