/** Typed calls of the trainer training area. One place for the paths and the response schemas. */
import {
  ProgressResponse,
  SessionPage,
  SheetPage,
  SheetWithExercises,
  TrainerDashboard,
  TrainingSession,
  type StartSessionRequest,
} from '@personallife/contracts';
import { rereadById, type HttpClient } from '../../services/http.ts';

export const dashboardQueryKey = ['dashboard'] as const;

export interface SessionFilters {
  sheetId?: string | undefined;
  /** ISO date-time, inclusive. */
  from?: string | undefined;
  /** ISO date-time, inclusive. */
  to?: string | undefined;
}

export const clientSessionsQueryKey = (clientId: string, filters: SessionFilters = {}) =>
  ['clients', clientId, 'sessions', filters] as const;
export const activeSheetQueryKey = (clientId: string) =>
  ['clients', clientId, 'sheets', 'active', 'full'] as const;
export const progressQueryKey = (clientId: string, exerciseId: string) =>
  ['clients', clientId, 'progress', exerciseId] as const;

export const SESSIONS_PAGE_SIZE = 20;

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export function fetchDashboard(http: HttpClient): Promise<TrainerDashboard> {
  return http.get('/v1/dashboard', { schema: TrainerDashboard });
}

export function fetchClientSessions(
  http: HttpClient,
  clientId: string,
  filters: SessionFilters,
  cursor?: string,
): Promise<SessionPage> {
  const qs = query({
    limit: SESSIONS_PAGE_SIZE,
    cursor,
    sheetId: filters.sheetId,
    from: filters.from,
    to: filters.to,
  });
  return http.get(`/v1/clients/${clientId}/sessions${qs}`, { schema: SessionPage });
}

/**
 * The active sheet of a client with its exercises, or null when the client has no active sheet.
 * Uses the routes of the sheets slice: the list filtered by status, then the full sheet.
 */
export async function fetchActiveSheet(
  http: HttpClient,
  clientId: string,
): Promise<SheetWithExercises | null> {
  const page = await http.get(
    `/v1/clients/${clientId}/sheets${query({ status: 'ACTIVE', limit: 1 })}`,
    {
      schema: SheetPage,
    },
  );
  const active = page.items.find((sheet) => sheet.status === 'ACTIVE');
  if (!active) return null;
  return http.get(`/v1/sheets/${active.id}/full`, { schema: SheetWithExercises });
}

/**
 * `POST /v1/clients/:id/sessions` (RN25). The session id is generated once for each form, and it is
 * also the `Idempotency-Key`. A retry of the same form does not record a second session.
 */
export function recordSession(
  http: HttpClient,
  clientId: string,
  body: StartSessionRequest,
): Promise<TrainingSession> {
  return http.post(`/v1/clients/${clientId}/sessions`, body, {
    schema: TrainingSession,
    idempotencyKey: body.id,
    // A replay has only the ids. There is no GET by session id: read the list at the start time.
    reread: rereadById(async (id) => {
      const at = body.startedAt;
      const page = await http.get(
        `/v1/clients/${clientId}/sessions${query({ sheetId: body.sheetId, from: at, to: at })}`,
        { schema: SessionPage },
      );
      const session = page.items.find((item) => item.id === id);
      if (!session) throw new Error('The replayed session is not in the session list');
      return session;
    }),
  });
}

export function fetchProgress(
  http: HttpClient,
  clientId: string,
  exerciseId: string,
): Promise<ProgressResponse> {
  return http.get(`/v1/clients/${clientId}/progress${query({ exerciseId })}`, {
    schema: ProgressResponse,
  });
}
