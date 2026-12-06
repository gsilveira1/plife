import * as c from '@personallife/contracts';
import type { z } from 'zod';
import type { HttpClient, HttpMethod } from './http.js';

/** Where the route comes from: section 7.4 of the architecture, or a schema in the contracts package. */
export type EndpointSource = 'section-7.4' | 'contracts';

export interface EndpointDef {
  method: HttpMethod;
  /** Express style template, for example `/v1/clients/:id/pin`. */
  path: string;
  group: string;
  source: EndpointSource;
}

const catalogue: EndpointDef[] = [];

/** Every route the client knows. The OpenAPI report compares it with the API document. */
export const ENDPOINT_CATALOGUE: readonly EndpointDef[] = catalogue;

function route(
  group: string,
  method: HttpMethod,
  path: string,
  source: EndpointSource = 'section-7.4',
) {
  catalogue.push({ method, path, group, source });
  const fill = (params: Record<string, string> = {}): string =>
    path.replace(/:(\w+)/g, (_match, name: string) => {
      const value = params[name];
      if (value === undefined) {
        throw new TypeError(`missing path parameter "${name}" for ${method} ${path}`);
      }
      return encodeURIComponent(value);
    });
  return { method, fill };
}

/** Query parameters: every field optional. The API applies the defaults. */
type Q<T> = Partial<T>;
/** Request body: the input shape of the schema. The API applies the defaults. */
type In<S extends z.ZodType> = z.input<S>;

// auth
const login = route('auth', 'POST', '/v1/auth/login');
const refresh = route('auth', 'POST', '/v1/auth/refresh');
const logout = route('auth', 'POST', '/v1/auth/logout');
const mfaVerify = route('auth', 'POST', '/v1/auth/mfa/verify');
const register = route('auth', 'POST', '/v1/auth/register', 'contracts');
const me = route('auth', 'GET', '/v1/auth/me', 'contracts');
const mfaSetup = route('auth', 'POST', '/v1/auth/mfa/setup', 'contracts');
const mfaEnable = route('auth', 'POST', '/v1/auth/mfa/enable', 'contracts');
const passwordResetRequest = route('auth', 'POST', '/v1/auth/password-reset', 'contracts');
const passwordResetConfirm = route('auth', 'POST', '/v1/auth/password-reset/confirm', 'contracts');
const changePassword = route('auth', 'PUT', '/v1/auth/password', 'contracts');
// Patch 2 (review S8, section 16.4): the account exists after the e-mail confirmation.
const registerConfirm = route('auth', 'POST', '/v1/auth/register/confirm', 'contracts');
// Patch 2, wave C (P2-S4, additive): the e-mail of an open sign-up, for the confirmation page.
const registerPreview = route('auth', 'POST', '/v1/auth/register/preview', 'contracts');

// Patch 2 (section 1.3): the read-only plan catalog of the platform, for a trainer.
const platformPlans = route('platform', 'GET', '/v1/platform/plans', 'contracts');

// Patch 2 (section 16.1): the service plans of the trainer and the plan of each client.
const listServicePlans = route('service-plans', 'GET', '/v1/service-plans', 'contracts');
const createServicePlan = route('service-plans', 'POST', '/v1/service-plans', 'contracts');
const getServicePlan = route('service-plans', 'GET', '/v1/service-plans/:id', 'contracts');
const updateServicePlan = route('service-plans', 'PATCH', '/v1/service-plans/:id', 'contracts');
const deleteServicePlan = route('service-plans', 'DELETE', '/v1/service-plans/:id', 'contracts');
const clientServicePlan = route(
  'service-plans',
  'GET',
  '/v1/clients/:id/service-plan',
  'contracts',
);
const assignClientServicePlan = route(
  'service-plans',
  'PUT',
  '/v1/clients/:id/service-plan',
  'contracts',
);
const endClientServicePlan = route(
  'service-plans',
  'DELETE',
  '/v1/clients/:id/service-plan',
  'contracts',
);

// clients
const createClient = route('clients', 'POST', '/v1/clients');
const listClients = route('clients', 'GET', '/v1/clients');
const getClient = route('clients', 'GET', '/v1/clients/:id', 'contracts');
const updateClient = route('clients', 'PUT', '/v1/clients/:id', 'contracts');
const setPin = route('clients', 'PUT', '/v1/clients/:id/pin');
const changeModality = route('clients', 'PUT', '/v1/clients/:id/modality');
const modalityHistory = route('clients', 'GET', '/v1/clients/:id/modality-history', 'contracts');
const updateEntitlements = route('clients', 'PUT', '/v1/clients/:id/entitlements');
const exportClient = route('clients', 'GET', '/v1/clients/:id/export', 'contracts');
const deleteClient = route('clients', 'DELETE', '/v1/clients/:id', 'contracts');

// anamnesis
const listTemplates = route('anamnesis', 'GET', '/v1/anamnesis-templates');
const saveTemplate = route('anamnesis', 'POST', '/v1/anamnesis-templates', 'contracts');
const requestAnamnesis = route('anamnesis', 'POST', '/v1/clients/:id/anamneses');
const listAnamneses = route('anamnesis', 'GET', '/v1/clients/:id/anamneses');
const getAnamnesis = route('anamnesis', 'GET', '/v1/anamneses/:id', 'contracts');

// assessments
const createSkinfold = route('assessments', 'POST', '/v1/clients/:id/assessments/skinfold');
const createPosture = route('assessments', 'POST', '/v1/clients/:id/assessments/posture');
const listAssessments = route('assessments', 'GET', '/v1/clients/:id/assessments');
const previewSkinfold = route('assessments', 'POST', '/v1/assessments/skinfold/preview');
const evolution = route('assessments', 'GET', '/v1/clients/:id/assessments/evolution', 'contracts');
const createUpload = route('assessments', 'POST', '/v1/media/uploads', 'contracts');

// exercises
const listExercises = route('exercises', 'GET', '/v1/exercises', 'contracts');
const getExercise = route('exercises', 'GET', '/v1/exercises/:id', 'contracts');
const createExercise = route('exercises', 'POST', '/v1/exercises', 'contracts');
const updateExercise = route('exercises', 'PUT', '/v1/exercises/:id', 'contracts');

// exercise media (patch 1, section 15.6)
const createMediaUpload = route(
  'exerciseMedia',
  'POST',
  '/v1/exercises/:id/media/uploads',
  'contracts',
);
const completeMediaUpload = route(
  'exerciseMedia',
  'POST',
  '/v1/exercises/:id/media/:mediaId/complete',
  'contracts',
);
const addYoutubeMedia = route(
  'exerciseMedia',
  'POST',
  '/v1/exercises/:id/media/youtube',
  'contracts',
);
const listMedia = route('exerciseMedia', 'GET', '/v1/exercises/:id/media', 'contracts');
const reorderMedia = route('exerciseMedia', 'PUT', '/v1/exercises/:id/media/order', 'contracts');
const removeMedia = route(
  'exerciseMedia',
  'DELETE',
  '/v1/exercises/:id/media/:mediaId',
  'contracts',
);
const tenantStorage = route('exerciseMedia', 'GET', '/v1/tenant/storage', 'contracts');

// sheets
const createSheet = route('sheets', 'POST', '/v1/clients/:id/sheets');
const listSheets = route('sheets', 'GET', '/v1/clients/:id/sheets');
const getSheet = route('sheets', 'GET', '/v1/sheets/:id', 'contracts');
const updateSheet = route('sheets', 'PUT', '/v1/sheets/:id');
const activateSheet = route('sheets', 'POST', '/v1/sheets/:id/activate');
const duplicateSheet = route('sheets', 'POST', '/v1/sheets/:id/duplicate');

// links (trainer side)
const createLink = route('links', 'POST', '/v1/clients/:id/link');
const revokeLink = route('links', 'DELETE', '/v1/links/:id');

// link (client page)
const unlock = route('link', 'POST', '/v1/link/unlock');
const consent = route('link', 'POST', '/v1/link/consent');
const linkSheet = route('link', 'GET', '/v1/link/sheet');
const startSession = route('link', 'POST', '/v1/link/sessions');
const appendSets = route('link', 'POST', '/v1/link/sessions/:id/sets');
const finishSession = route('link', 'PATCH', '/v1/link/sessions/:id');
const history = route('link', 'GET', '/v1/link/history');
const linkAssessments = route('link', 'GET', '/v1/link/assessments');
const linkAnamnesis = route('link', 'GET', '/v1/link/anamnesis');
const submitAnamnesis = route('link', 'POST', '/v1/link/anamnesis');
const manifest = route('link', 'GET', '/v1/link/manifest.webmanifest');

// training logs (trainer side)
const createSession = route('trainingLogs', 'POST', '/v1/clients/:id/sessions');
const listSessions = route('trainingLogs', 'GET', '/v1/clients/:id/sessions', 'contracts');
const progress = route('trainingLogs', 'GET', '/v1/clients/:id/progress');
const dashboard = route('trainingLogs', 'GET', '/v1/dashboard', 'contracts');

// admin
const listTenants = route('admin', 'GET', '/v1/admin/tenants');
const tenantAccess = route('admin', 'POST', '/v1/admin/tenants/:id/access');
const updateTenantPlan = route('admin', 'PUT', '/v1/admin/tenants/:id/plan', 'contracts');
const updateLibraryExercise = route('admin', 'PUT', '/v1/admin/exercise-library/:id');
const audit = route('admin', 'GET', '/v1/admin/audit');
const libraryMediaUpload = route(
  'admin',
  'POST',
  '/v1/admin/exercise-library/:id/media/uploads',
  'contracts',
);
const libraryMediaComplete = route(
  'admin',
  'POST',
  '/v1/admin/exercise-library/:id/media/:mediaId/complete',
  'contracts',
);
const libraryMediaYoutube = route(
  'admin',
  'POST',
  '/v1/admin/exercise-library/:id/media/youtube',
  'contracts',
);
const libraryMediaList = route('admin', 'GET', '/v1/admin/exercise-library/:id/media', 'contracts');
const libraryMediaOrder = route(
  'admin',
  'PUT',
  '/v1/admin/exercise-library/:id/media/order',
  'contracts',
);
const libraryMediaRemove = route(
  'admin',
  'DELETE',
  '/v1/admin/exercise-library/:id/media/:mediaId',
  'contracts',
);
const getConfig = route('admin', 'GET', '/v1/admin/config', 'contracts');
const updateConfig = route('admin', 'PUT', '/v1/admin/config', 'contracts');
const listUsers = route('admin', 'GET', '/v1/admin/users', 'contracts');
const createUser = route('admin', 'POST', '/v1/admin/users', 'contracts');
// Patch 2 (section 16.3): the pg-boss panel.
const jobsOverview = route('admin', 'GET', '/v1/admin/jobs/overview', 'contracts');
const listJobs = route('admin', 'GET', '/v1/admin/jobs', 'contracts');
const runPrimaryJob = route('admin', 'POST', '/v1/admin/jobs/run', 'contracts');
const getJob = route('admin', 'GET', '/v1/admin/jobs/:queue/:id', 'contracts');
const retryJob = route('admin', 'POST', '/v1/admin/jobs/:queue/:id/retry', 'contracts');
const cancelJob = route('admin', 'POST', '/v1/admin/jobs/:queue/:id/cancel', 'contracts');
// Additive (BotCenter WhatsApp): platform and per-tenant WhatsApp governance + tenant instance & messaging.
const adminWhatsappConfig = route('admin', 'GET', '/v1/admin/whatsapp/config', 'contracts');
const updateAdminWhatsappConfig = route('admin', 'PUT', '/v1/admin/whatsapp/config', 'contracts');
const adminTenantWhatsapp = route('admin', 'GET', '/v1/admin/tenants/:id/whatsapp', 'contracts');
const updateAdminTenantWhatsapp = route(
  'admin',
  'PUT',
  '/v1/admin/tenants/:id/whatsapp',
  'contracts',
);
const whatsappStatus = route('whatsapp', 'GET', '/v1/whatsapp/status', 'contracts');
const connectWhatsappInstance = route(
  'whatsapp',
  'POST',
  '/v1/whatsapp/instance/connect',
  'contracts',
);
const publishWhatsappBot = route('whatsapp', 'POST', '/v1/whatsapp/bot/publish', 'contracts');
const setWhatsappBot = route('whatsapp', 'PUT', '/v1/whatsapp/bot', 'contracts');
const sendClientWhatsappMessage = route(
  'whatsapp',
  'POST',
  '/v1/clients/:id/whatsapp/messages',
  'contracts',
);

// Notices plan, step 2: the in-app notices of the caller.
const noticeCount = route('notices', 'GET', '/v1/notices/count', 'contracts');
const listNotices = route('notices', 'GET', '/v1/notices', 'contracts');
const markNoticeRead = route('notices', 'POST', '/v1/notices/:id/read', 'contracts');
const markAllNoticesRead = route('notices', 'POST', '/v1/notices/read-all', 'contracts');

/**
 * Typed functions for every endpoint (section 7.4). Routes with `source: 'contracts'` exist
 * because the contracts package defines their schemas; the OpenAPI report confirms their paths.
 */
export function createApi(http: HttpClient) {
  return {
    auth: {
      login: (body: In<typeof c.LoginRequest>) =>
        http.request('POST', login.fill(), { body, schema: c.LoginResponse }),
      refresh: () => http.request('POST', refresh.fill(), { schema: c.TokenResponse }),
      logout: () => http.request('POST', logout.fill(), {}),
      mfaVerify: (body: In<typeof c.MfaVerifyRequest>) =>
        http.request('POST', mfaVerify.fill(), { body, schema: c.TokenResponse }),
      // Patch 2 (S8, HITL decision 2026-10-18, not additive): 202 `RegisterAccepted`. The session comes
      // from `registerConfirm`.
      register: (body: In<typeof c.RegisterTrainerRequest>) =>
        http.request('POST', register.fill(), { body, schema: c.RegisterAccepted }),
      me: () => http.request('GET', me.fill(), { schema: c.AuthUser }),
      mfaSetup: () => http.request('POST', mfaSetup.fill(), { schema: c.MfaSetupResponse }),
      mfaEnable: (body: In<typeof c.MfaEnableRequest>) =>
        http.request('POST', mfaEnable.fill(), { body }),
      passwordResetRequest: (body: In<typeof c.PasswordResetRequest>) =>
        http.request('POST', passwordResetRequest.fill(), { body }),
      passwordResetConfirm: (body: In<typeof c.PasswordResetConfirm>) =>
        http.request('POST', passwordResetConfirm.fill(), { body }),
      changePassword: (body: In<typeof c.ChangePasswordRequest>) =>
        http.request('PUT', changePassword.fill(), { body }),
      // Wave C (HITL decision, not additive): the body has the password that the person chooses.
      registerConfirm: (body: In<typeof c.ConfirmRegistrationRequest>) =>
        http.request('POST', registerConfirm.fill(), { body, schema: c.TokenResponse }),
      registerPreview: (body: In<typeof c.RegistrationPreviewRequest>) =>
        http.request('POST', registerPreview.fill(), { body, schema: c.RegistrationPreview }),
    },
    platform: {
      plans: () => http.request('GET', platformPlans.fill(), { schema: c.PlatformPlanCatalog }),
    },
    servicePlans: {
      list: (query: Q<c.ListServicePlansQuery> = {}) =>
        http.request('GET', listServicePlans.fill(), { query, schema: c.ServicePlanPage }),
      create: (body: In<typeof c.CreateServicePlanRequest>) =>
        http.request('POST', createServicePlan.fill(), { body, schema: c.ServicePlan }),
      get: (id: string) =>
        http.request('GET', getServicePlan.fill({ id }), { schema: c.ServicePlan }),
      update: (id: string, body: In<typeof c.UpdateServicePlanRequest>) =>
        http.request('PATCH', updateServicePlan.fill({ id }), { body, schema: c.ServicePlan }),
      delete: (id: string) => http.request('DELETE', deleteServicePlan.fill({ id }), {}),
      ofClient: (clientId: string) =>
        http.request('GET', clientServicePlan.fill({ id: clientId }), {
          schema: c.ClientServicePlanHistory,
        }),
      assign: (clientId: string, body: In<typeof c.AssignClientServicePlanRequest>) =>
        http.request('PUT', assignClientServicePlan.fill({ id: clientId }), {
          body,
          schema: c.ClientServicePlanHistory,
        }),
      end: (clientId: string) =>
        http.request('DELETE', endClientServicePlan.fill({ id: clientId }), {
          schema: c.ClientServicePlanHistory,
        }),
    },
    clients: {
      create: (body: In<typeof c.CreateClientRequest>) =>
        http.request('POST', createClient.fill(), { body, schema: c.Client }),
      list: (query: Q<c.ListClientsQuery> = {}) =>
        http.request('GET', listClients.fill(), { query, schema: c.ClientPage }),
      get: (id: string) => http.request('GET', getClient.fill({ id }), { schema: c.Client }),
      update: (id: string, body: In<typeof c.UpdateClientRequest>) =>
        http.request('PUT', updateClient.fill({ id }), { body, schema: c.Client }),
      setPin: (id: string, body: In<typeof c.SetPinRequest>) =>
        http.request('PUT', setPin.fill({ id }), { body }),
      changeModality: (id: string, body: In<typeof c.ChangeModalityRequest>) =>
        http.request('PUT', changeModality.fill({ id }), { body, schema: c.Client }),
      modalityHistory: (id: string) =>
        http.request('GET', modalityHistory.fill({ id }), { schema: c.ModalityChange.array() }),
      updateEntitlements: (id: string, body: In<typeof c.UpdateEntitlementsRequest>) =>
        http.request('PUT', updateEntitlements.fill({ id }), { body, schema: c.Client }),
      export: (id: string) =>
        http.request('GET', exportClient.fill({ id }), { schema: c.ClientExport }),
      delete: (id: string) => http.request('DELETE', deleteClient.fill({ id }), {}),
    },
    anamnesis: {
      templates: () =>
        http.request('GET', listTemplates.fill(), { schema: c.AnamnesisTemplate.array() }),
      saveTemplate: (body: In<typeof c.SaveTemplateRequest>) =>
        http.request('POST', saveTemplate.fill(), { body, schema: c.AnamnesisTemplate }),
      request: (clientId: string, body: In<typeof c.RequestAnamnesisRequest> = {}) =>
        http.request('POST', requestAnamnesis.fill({ id: clientId }), {
          body,
          schema: c.AnamnesisRequestCreated,
        }),
      list: (clientId: string, query: Q<c.ListAnamnesesQuery> = {}) =>
        http.request('GET', listAnamneses.fill({ id: clientId }), {
          query,
          schema: c.AnamnesisPage,
        }),
      get: (id: string) =>
        http.request('GET', getAnamnesis.fill({ id }), { schema: c.AnamnesisDetail }),
    },
    assessments: {
      createSkinfold: (clientId: string, body: In<typeof c.CreateSkinfoldAssessmentRequest>) =>
        http.request('POST', createSkinfold.fill({ id: clientId }), {
          body,
          schema: c.SkinfoldAssessment,
        }),
      createPosture: (clientId: string, body: In<typeof c.CreatePostureAssessmentRequest>) =>
        http.request('POST', createPosture.fill({ id: clientId }), {
          body,
          schema: c.PostureAssessment,
        }),
      list: (clientId: string, query: Q<c.ListAssessmentsQuery> = {}) =>
        http.request('GET', listAssessments.fill({ id: clientId }), {
          query,
          schema: c.AssessmentPage,
        }),
      previewSkinfold: (body: In<typeof c.SkinfoldInput>) =>
        http.request('POST', previewSkinfold.fill(), { body, schema: c.SkinfoldResult }),
      evolution: (clientId: string) =>
        http.request('GET', evolution.fill({ id: clientId }), { schema: c.SkinfoldEvolution }),
      createUpload: (body: In<typeof c.CreateUploadRequest>) =>
        http.request('POST', createUpload.fill(), { body, schema: c.UploadTarget }),
    },
    exercises: {
      list: (query: Q<c.ListExercisesQuery> = {}) =>
        http.request('GET', listExercises.fill(), { query, schema: c.ExercisePage }),
      get: (id: string) => http.request('GET', getExercise.fill({ id }), { schema: c.Exercise }),
      create: (body: In<typeof c.SaveExerciseRequest>) =>
        http.request('POST', createExercise.fill(), { body, schema: c.Exercise }),
      update: (id: string, body: In<typeof c.SaveExerciseRequest>) =>
        http.request('PUT', updateExercise.fill({ id }), { body, schema: c.Exercise }),
    },
    exerciseMedia: {
      createUpload: (exerciseId: string, body: In<typeof c.CreateExerciseMediaUploadRequest>) =>
        http.request('POST', createMediaUpload.fill({ id: exerciseId }), {
          body,
          schema: c.CreateExerciseMediaUploadResponse,
        }),
      complete: (exerciseId: string, mediaId: string) =>
        http.request('POST', completeMediaUpload.fill({ id: exerciseId, mediaId }), {
          schema: c.ExerciseMedia,
        }),
      addYoutube: (exerciseId: string, body: In<typeof c.AddYoutubeMediaRequest>) =>
        http.request('POST', addYoutubeMedia.fill({ id: exerciseId }), {
          body,
          schema: c.ExerciseMedia,
        }),
      list: (exerciseId: string) =>
        http.request('GET', listMedia.fill({ id: exerciseId }), {
          schema: c.ExerciseMediaListResponse,
        }),
      reorder: (exerciseId: string, body: In<typeof c.ReorderExerciseMediaRequest>) =>
        http.request('PUT', reorderMedia.fill({ id: exerciseId }), {
          body,
          schema: c.ExerciseMediaListResponse,
        }),
      remove: (exerciseId: string, mediaId: string) =>
        http.request('DELETE', removeMedia.fill({ id: exerciseId, mediaId }), {}),
      storage: () => http.request('GET', tenantStorage.fill(), { schema: c.TenantStorageUsage }),
    },
    sheets: {
      create: (clientId: string, body: In<typeof c.CreateSheetRequest>) =>
        http.request('POST', createSheet.fill({ id: clientId }), { body, schema: c.Sheet }),
      list: (clientId: string, query: Q<c.ListSheetsQuery> = {}) =>
        http.request('GET', listSheets.fill({ id: clientId }), { query, schema: c.SheetPage }),
      get: (id: string) => http.request('GET', getSheet.fill({ id }), { schema: c.Sheet }),
      update: (id: string, body: In<typeof c.UpdateSheetRequest>) =>
        http.request('PUT', updateSheet.fill({ id }), { body, schema: c.Sheet }),
      activate: (id: string) =>
        http.request('POST', activateSheet.fill({ id }), { schema: c.Sheet }),
      duplicate: (id: string, query: c.DuplicateSheetQuery = {}) =>
        http.request('POST', duplicateSheet.fill({ id }), { query, schema: c.Sheet }),
    },
    links: {
      create: (clientId: string) =>
        http.request('POST', createLink.fill({ id: clientId }), { schema: c.LinkCreated }),
      revoke: (id: string) => http.request('DELETE', revokeLink.fill({ id }), {}),
    },
    link: {
      unlock: (body: In<typeof c.UnlockRequest>) =>
        http.request('POST', unlock.fill(), { body, schema: c.UnlockResponse }),
      consent: (body: In<typeof c.ConsentRequest>) =>
        http.request('POST', consent.fill(), { body }),
      sheet: () => http.request('GET', linkSheet.fill(), { schema: c.LinkSheetResponse }),
      startSession: (body: In<typeof c.StartSessionRequest>, idempotencyKey: string) =>
        http.request('POST', startSession.fill(), {
          body,
          idempotencyKey,
          schema: c.TrainingSession,
        }),
      appendSets: (
        sessionId: string,
        body: In<typeof c.AppendSetsRequest>,
        idempotencyKey: string,
      ) =>
        http.request('POST', appendSets.fill({ id: sessionId }), {
          body,
          idempotencyKey,
          schema: c.TrainingSession,
        }),
      finishSession: (sessionId: string, body: In<typeof c.FinishSessionRequest>) =>
        http.request('PATCH', finishSession.fill({ id: sessionId }), {
          body,
          schema: c.TrainingSession,
        }),
      history: (query: Q<c.CursorQuery> = {}) =>
        http.request('GET', history.fill(), { query, schema: c.SessionPage }),
      assessments: () =>
        http.request('GET', linkAssessments.fill(), { schema: c.LinkAssessmentsResponse }),
      anamnesis: () => http.request('GET', linkAnamnesis.fill(), { schema: c.LinkAnamnesisView }),
      submitAnamnesis: (body: In<typeof c.SubmitAnamnesisRequest>) =>
        http.request('POST', submitAnamnesis.fill(), { body, schema: c.LinkAnamnesisView }),
      manifest: () => http.request('GET', manifest.fill(), { schema: c.LinkManifest }),
    },
    trainingLogs: {
      create: (clientId: string, body: In<typeof c.StartSessionRequest>, idempotencyKey: string) =>
        http.request('POST', createSession.fill({ id: clientId }), {
          body,
          idempotencyKey,
          schema: c.TrainingSession,
        }),
      list: (clientId: string, query: Q<c.ListSessionsQuery> = {}) =>
        http.request('GET', listSessions.fill({ id: clientId }), { query, schema: c.SessionPage }),
      progress: (clientId: string, query: c.ProgressQuery) =>
        http.request('GET', progress.fill({ id: clientId }), { query, schema: c.ProgressResponse }),
      dashboard: () => http.request('GET', dashboard.fill(), { schema: c.TrainerDashboard }),
    },
    admin: {
      tenants: (query: Q<c.ListTenantsQuery> = {}) =>
        http.request('GET', listTenants.fill(), { query, schema: c.TenantPage }),
      tenantAccess: (tenantId: string, body: In<typeof c.TenantAccessRequest>) =>
        http.request('POST', tenantAccess.fill({ id: tenantId }), {
          body,
          schema: c.TenantAccessResponse,
        }),
      updateTenantPlan: (tenantId: string, body: In<typeof c.UpdateTenantPlanRequest>) =>
        http.request('PUT', updateTenantPlan.fill({ id: tenantId }), {
          body,
          schema: c.AdminTenantDetail,
        }),
      updateLibraryExercise: (id: string, body: In<typeof c.SaveExerciseRequest>) =>
        http.request('PUT', updateLibraryExercise.fill({ id }), { body, schema: c.Exercise }),
      libraryMediaUpload: (
        exerciseId: string,
        body: In<typeof c.CreateExerciseMediaUploadRequest>,
      ) =>
        http.request('POST', libraryMediaUpload.fill({ id: exerciseId }), {
          body,
          schema: c.CreateExerciseMediaUploadResponse,
        }),
      libraryMediaComplete: (exerciseId: string, mediaId: string) =>
        http.request('POST', libraryMediaComplete.fill({ id: exerciseId, mediaId }), {
          schema: c.ExerciseMedia,
        }),
      libraryMediaYoutube: (exerciseId: string, body: In<typeof c.AddYoutubeMediaRequest>) =>
        http.request('POST', libraryMediaYoutube.fill({ id: exerciseId }), {
          body,
          schema: c.ExerciseMedia,
        }),
      libraryMediaList: (exerciseId: string) =>
        http.request('GET', libraryMediaList.fill({ id: exerciseId }), {
          schema: c.ExerciseMediaListResponse,
        }),
      libraryMediaOrder: (exerciseId: string, body: In<typeof c.ReorderExerciseMediaRequest>) =>
        http.request('PUT', libraryMediaOrder.fill({ id: exerciseId }), {
          body,
          schema: c.ExerciseMediaListResponse,
        }),
      libraryMediaRemove: (exerciseId: string, mediaId: string) =>
        http.request('DELETE', libraryMediaRemove.fill({ id: exerciseId, mediaId }), {}),
      audit: (query: Q<c.ListAuditQuery> = {}) =>
        http.request('GET', audit.fill(), { query, schema: c.AuditPage }),
      config: () => http.request('GET', getConfig.fill(), { schema: c.PlatformConfig }),
      updateConfig: (body: In<typeof c.UpdatePlatformConfigRequest>) =>
        http.request('PUT', updateConfig.fill(), { body, schema: c.PlatformConfig }),
      users: (query: Q<c.ListUsersQuery> = {}) =>
        http.request('GET', listUsers.fill(), { query, schema: c.AdminUserPage }),
      createUser: (body: In<typeof c.CreatePlatformUserRequest>) =>
        http.request('POST', createUser.fill(), { body, schema: c.AdminUserDetail }),
      jobsOverview: () => http.request('GET', jobsOverview.fill(), { schema: c.AdminJobsOverview }),
      jobs: (query: Q<c.ListAdminJobsQuery> = {}) =>
        http.request('GET', listJobs.fill(), { query, schema: c.AdminJobPage }),
      job: (queue: string, id: string) =>
        http.request('GET', getJob.fill({ queue, id }), { schema: c.AdminJobDetail }),
      retryJob: (queue: string, id: string, body: In<typeof c.AdminJobActionRequest>) =>
        http.request('POST', retryJob.fill({ queue, id }), {
          body,
          schema: c.AdminJobActionResponse,
        }),
      cancelJob: (queue: string, id: string, body: In<typeof c.AdminJobActionRequest>) =>
        http.request('POST', cancelJob.fill({ queue, id }), {
          body,
          schema: c.AdminJobActionResponse,
        }),
      runPrimaryJob: (body: In<typeof c.RunPrimaryJobRequest>) =>
        http.request('POST', runPrimaryJob.fill(), { body, schema: c.RunPrimaryJobResponse }),
      whatsappConfig: () =>
        http.request('GET', adminWhatsappConfig.fill(), { schema: c.WhatsappPlatformConfig }),
      updateWhatsappConfig: (body: In<typeof c.UpdateWhatsappPlatformConfigRequest>) =>
        http.request('PUT', updateAdminWhatsappConfig.fill(), {
          body,
          schema: c.WhatsappPlatformConfig,
        }),
      tenantWhatsapp: (tenantId: string) =>
        http.request('GET', adminTenantWhatsapp.fill({ id: tenantId }), {
          schema: c.AdminTenantWhatsappConfig,
        }),
      updateTenantWhatsapp: (tenantId: string, body: In<typeof c.UpdateTenantWhatsappRequest>) =>
        http.request('PUT', updateAdminTenantWhatsapp.fill({ id: tenantId }), {
          body,
          schema: c.AdminTenantWhatsappConfig,
        }),
    },
    whatsapp: {
      status: () => http.request('GET', whatsappStatus.fill(), { schema: c.TenantWhatsappStatus }),
      connectInstance: (body: In<typeof c.ConnectWhatsappInstanceRequest> = {}) =>
        http.request('POST', connectWhatsappInstance.fill(), {
          body,
          schema: c.ConnectWhatsappInstanceResponse,
        }),
      publishBot: () =>
        http.request('POST', publishWhatsappBot.fill(), { schema: c.PublishWhatsappBotResponse }),
      setBot: (body: In<typeof c.SetWhatsappBotRequest>) =>
        http.request('PUT', setWhatsappBot.fill(), { body, schema: c.SetWhatsappBotResponse }),
      sendClientMessage: (clientId: string, body: In<typeof c.SendClientWhatsappMessageRequest>) =>
        http.request('POST', sendClientWhatsappMessage.fill({ id: clientId }), {
          body,
          schema: c.SendClientWhatsappMessageResponse,
        }),
    },
    notices: {
      count: () => http.request('GET', noticeCount.fill(), { schema: c.NoticeCountDto }),
      list: (query: Q<c.NoticeListQuery> = {}) =>
        http.request('GET', listNotices.fill(), { query, schema: c.NoticeListDto }),
      markRead: (id: string) => http.request('POST', markNoticeRead.fill({ id }), {}),
      markAllRead: () => http.request('POST', markAllNoticesRead.fill(), {}),
    },
  };
}

export type Api = ReturnType<typeof createApi>;
