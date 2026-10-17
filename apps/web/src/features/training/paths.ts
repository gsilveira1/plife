/** Paths of the training slice inside the trainer area (`/app`). */
export const TRAINING_ROUTE_PATHS = {
  dashboard: '/dashboard',
  sessions: '/clients/$clientId/sessions',
  record: '/clients/$clientId/sessions/new',
  progress: '/clients/$clientId/progress',
} as const;

export const dashboardPath = (): string => TRAINING_ROUTE_PATHS.dashboard;
export const sessionsPath = (clientId: string): string => `/clients/${clientId}/sessions`;
export const recordSessionPath = (clientId: string): string => `/clients/${clientId}/sessions/new`;
export const progressPath = (clientId: string): string => `/clients/${clientId}/progress`;
