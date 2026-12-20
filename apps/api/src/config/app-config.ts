import { REPDB_EXERCISES_URL } from '@personallife/contracts';
import { z } from 'zod';

/**
 * Environment configuration (12-factor). `loadConfig()` validates `process.env` once at start.
 * A missing or invalid variable stops the process with a clear message.
 */
const pem = z
  .string()
  .min(1)
  .transform((value) => value.replace(/\\n/g, '\n'));

const bool = z.enum(['true', 'false']).transform((value) => value === 'true');

/** A cron expression with five fields (minute precision) or six fields (with seconds), in UTC. */
const cron = z
  .string()
  .trim()
  .regex(/^\S+(\s+\S+){4,5}$/, 'must be a cron expression with five or six fields');

/** Patch 1: the job groups. `scheduled`: the tenant jobs of finding A6. `media`: the media worker jobs. */
export const JOB_GROUPS = ['scheduled', 'media'] as const;
export type JobGroup = (typeof JOB_GROUPS)[number];

/**
 * R-A3: a PENDING item with no raw object this many minutes after the end of its signed URL has no
 * upload. `media.sweep-pending` marks it FAILED (`UPLOAD_MISSING`). It is also the minimum margin between
 * the signed URL time and `MEDIA_PENDING_SWEEP_AFTER_MINUTES`.
 */
export const MEDIA_UPLOAD_GRACE_MINUTES = 5;

/** The shortest `MEDIA_PENDING_SWEEP_AFTER_MINUTES` for a signed URL time: the TTL plus the grace. */
export function minPendingSweepMinutes(signedUrlTtlSeconds: number): number {
  return Math.ceil(signedUrlTtlSeconds / 60) + MEDIA_UPLOAD_GRACE_MINUTES;
}

export const JOBS_ROLES = ['api', 'worker', 'all'] as const;
export type JobsRole = (typeof JOBS_ROLES)[number];

/** The job groups that a process of this role runs. */
export function jobGroupsOfRole(role: JobsRole): JobGroup[] {
  switch (role) {
    case 'api':
      return ['scheduled'];
    case 'worker':
      return ['media'];
    case 'all':
      return ['scheduled', 'media'];
  }
}

/**
 * The value of `deployment.environment` in `OTEL_RESOURCE_ATTRIBUTES` (`key=value` pairs, comma-separated),
 * or null. `fly.api.toml` sets `production`, `deploy.yml` sets `staging`, and `preview.sh` sets `preview`.
 */
export function deploymentEnvironmentOf(attributes: string | undefined): string | null {
  for (const pair of (attributes ?? '').split(',')) {
    const [key, ...rest] = pair.split('=');
    if (key?.trim() === 'deployment.environment') return rest.join('=').trim() || null;
  }
  return null;
}

/** Wave C (P2-S3): the limits of the auth e-mails when the variables are not set. */
const AUTH_MAIL_LIMIT_DEFAULTS = { globalHourly: 200, ipDaily: 20, test: 100_000 } as const;

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    /** Connection of the API: a LOGIN role that is a member of `personallife_app` (no BYPASSRLS). */
    DATABASE_URL: z.string().min(1),
    /** Connection of the admin console: a LOGIN role that is a member of `personallife_admin` (BYPASSRLS). */
    DATABASE_URL_ADMIN: z.string().min(1).optional(),
    /** Maximum connections of each pg pool of the API (the API pool and the admin pool). */
    DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(1000).default(10),
    JWT_PRIVATE_KEY: pem,
    JWT_PUBLIC_KEY: pem,
    JWT_ISSUER: z.string().min(1).default('personallife'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .default(15 * 60),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).default(30),
    LINK_SESSION_TTL_DAYS: z.coerce.number().int().min(1).default(30),
    MFA_TOKEN_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .default(5 * 60),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).default(60),
    /** Base URL of the PWA, used for magic link URLs (`/l/<token>`) and CORS. */
    PUBLIC_WEB_URL: z.url(),
    /** Comma-separated allow-list of origins. The PWA origin is always included. */
    CORS_ALLOWED_ORIGINS: z.string().default(''),
    COOKIE_SECURE: bool.default(true),
    /** Base64 of 32 random bytes. Wraps the tenant data keys and encrypts the MFA secrets. */
    ENCRYPTION_MASTER_KEY: z
      .string()
      .min(1)
      .transform((value, ctx) => {
        const buffer = Buffer.from(value, 'base64');
        if (buffer.length !== 32) {
          ctx.addIssue({
            code: 'custom',
            message: 'ENCRYPTION_MASTER_KEY must be the base64 of 32 bytes',
          });
          return z.NEVER;
        }
        return buffer;
      }),
    /** Standard OpenTelemetry switch. The SDK starts when an OTLP endpoint is set and this is not `true`. */
    OTEL_SDK_DISABLED: bool.default(false),
    OTEL_SERVICE_NAME: z.string().default('personallife-api'),
    OTEL_EXPORTER_OTLP_ENDPOINT: z.string().optional(),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    /**
     * Patch 2 (section 16.4): `smtp` sends through `MAIL_SMTP_URL` (Mailpit in local runs, tests, and
     * production until a real provider exists). `log` writes the e-mail to the log only.
     */
    MAIL_TRANSPORT: z.enum(['log', 'smtp']).default('log'),
    /** Patch 2: for example `smtp://personallife-mailpit.internal:1025`. Required when MAIL_TRANSPORT=smtp. */
    MAIL_SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),
    /** Patch 2: the sender of the auth e-mails. */
    MAIL_FROM: z.string().min(3).default('PersonalLife <nao-responda@personallife.com.br>'),
    /**
     * Wave C (P2-A2): the `log` transport also writes the link of each e-mail to the log in production mode.
     * Only a preview app can use it (`deployment.environment=preview` in `OTEL_RESOURCE_ATTRIBUTES`).
     * Outside production the `log` transport always writes the link.
     */
    MAIL_LOG_LINKS: bool.default(false),
    /** Standard OpenTelemetry resource attributes. The API reads `deployment.environment` from them. */
    OTEL_RESOURCE_ATTRIBUTES: z.string().optional(),
    /**
     * Wave C (P2-S3): the auth e-mails of all the people together in one hour (the `auth.mail` job). Over the
     * limit the job sends nothing, logs `alert=auth.mail_limit`, and increments
     * `personallife.auth.mail_limited`. Default: 200, or 100000 when `NODE_ENV=test`.
     */
    AUTH_MAIL_GLOBAL_HOURLY_LIMIT: z.coerce.number().int().min(1).max(1_000_000).optional(),
    /**
     * Wave C (P2-S3): the sign-ups and the password reset requests of one IP address in one day. Over the
     * limit the route still answers 202, but sends no e-mail. Default: 20, or 100000 when `NODE_ENV=test`.
     */
    AUTH_MAIL_IP_DAILY_LIMIT: z.coerce.number().int().min(1).max(1_000_000).optional(),
    /** Patch 2 (S8): hours that a sign-up waits for the e-mail confirmation. */
    REGISTRATION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    /** Requests for each IP and minute on the sensitive public routes (login, refresh, unlock, forgot). */
    THROTTLE_AUTH_LIMIT: z.coerce.number().int().min(1).default(10),
    THROTTLE_DEFAULT_LIMIT: z.coerce.number().int().min(1).default(300),
    /**
     * Patch 1 (section 15.7): requests for each IP and minute on the exercise media upload routes.
     * R-S3: the same limit also applies to each tenant (all IPs of the tenant together).
     */
    THROTTLE_MEDIA_UPLOAD_LIMIT: z.coerce.number().int().min(1).default(30),
    MFA_ISSUER: z.string().default('PersonalLife'),
    /** Serves the Swagger UI at `/docs`. Off by default, so a deploy without this variable exposes no API map. */
    API_DOCS_ENABLED: bool.default(false),
    /** Public base URL of this API. The local media storage builds its signed URLs from it. Default: `http://localhost:<PORT>`. */
    PUBLIC_API_URL: z.url().optional(),
    /**
     * Patch 2: `false` turns off the exercise media (preview apps without S3 and without the worker). The
     * media routes answer 503 `MEDIA_DISABLED`, and the S3 settings are not required.
     */
    MEDIA_ENABLED: bool.default(true),
    /** Object storage of the media module (section 12): `s3` (Tigris, MinIO, AWS) or `local` (development and tests only). */
    MEDIA_STORAGE: z.enum(['local', 's3']).default('local'),
    /** Directory of the local object storage. */
    MEDIA_LOCAL_DIR: z.string().min(1).default('.data/media'),
    /** Validity of the signed read and upload URLs, in seconds (default 15 minutes). */
    MEDIA_SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    S3_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().min(1).optional(),
    S3_BUCKET: z.string().min(1).optional(),
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    /** Path-style addressing (`<endpoint>/<bucket>/<key>`). MinIO needs `true`; Tigris and AWS accept both. */
    S3_FORCE_PATH_STYLE: bool.default(true),
    /** Patch 1 (section 15.3): private bucket of the raw exercise media originals (`media-raw`). Required when MEDIA_STORAGE=s3. */
    MEDIA_RAW_BUCKET: z.string().min(1).optional(),
    /** Patch 1: public-read bucket of the processed exercise media (`media-public`, behind the CDN). Required when MEDIA_STORAGE=s3. */
    MEDIA_PUBLIC_BUCKET: z.string().min(1).optional(),
    /**
     * Patch 1: base URL of the CDN in front of the public bucket, for example `https://media.personallife.com.br`.
     * Required when MEDIA_STORAGE=s3. Default in local mode: `<PUBLIC_API_URL>/v1/media/local/public`.
     */
    MEDIA_PUBLIC_BASE_URL: z.url({ protocol: /^https?$/ }).optional(),
    /** Patch 1: path of the `ffmpeg` binary of the media worker. Default: `ffmpeg` from the PATH. */
    FFMPEG_PATH: z.string().min(1).optional(),
    /** Patch 1: days that the raw original stays after the processing (section 15.3). */
    MEDIA_RAW_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
    /** Patch 1: days that the public objects of a deleted item stay, for offline devices (section 15.3). */
    MEDIA_DELETED_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
    /** Media worker: time-out of one ffmpeg or sharp step of `media.process` (section 15.7). */
    MEDIA_PROCESS_TIMEOUT_SECONDS: z.coerce.number().int().min(5).max(1800).default(120),
    /** Media worker: virtual memory limit of one ffmpeg process, in MiB (`ulimit -v`). 0 = no limit. */
    MEDIA_FFMPEG_MEMORY_MB: z.coerce.number().int().min(0).max(16_384).default(1024),
    /** Media worker: a PROCESSING item older than this is stale; a new job can claim it again. */
    MEDIA_PROCESSING_STALE_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    /**
     * Media worker: the sweep sends `media.process` for a PENDING item older than this (the upload had time
     * to end). Patch 2: the default is the signed URL time (15 min) plus the upload grace (5 min), so a
     * PENDING item leaves PENDING 20 to 35 minutes after its creation with the 15-minute sweep cron.
     * The value must be at least `MEDIA_SIGNED_URL_TTL_SECONDS` plus the grace (`minPendingSweepMinutes`).
     */
    MEDIA_PENDING_SWEEP_AFTER_MINUTES: z.coerce.number().int().min(1).max(10_080).default(20),
    /** Media worker: `media.process` jobs that one process runs at the same time. */
    MEDIA_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(1),
    /**
     * R-S3: the items of one tenant in PENDING or PROCESSING. A new upload above the limit gets
     * `409 MEDIA_LIMIT_REACHED` with `reason: IN_FLIGHT`, so one tenant cannot fill the shared queue.
     */
    MEDIA_MAX_IN_FLIGHT_PER_TENANT: z.coerce.number().int().min(1).max(1000).default(10),
    /** Admin console: local copy of the RepDB `exercises.json` for the import; without it the API downloads `EXERCISES_IMPORT_URL`. */
    SEED_EXERCISES_FILE: z.string().min(1).optional(),
    /** Patch 1 (section 8.3): the RepDB file of the pinned commit. */
    EXERCISES_IMPORT_URL: z.url().default(REPDB_EXERCISES_URL),
    /** Patch 1: the pt-BR overlay of the RepDB text. Default: `prisma/seeds/data/repdb-ptbr.json` of the repository. */
    EXERCISES_PTBR_FILE: z.string().min(1).optional(),
    /** Job runner (pg-boss, finding A6). Default: `true`, but `false` when `NODE_ENV=test`. */
    JOBS_ENABLED: bool.optional(),
    /**
     * Patch 1: the job groups of this process. `api`: the scheduled jobs. `worker`: the media jobs
     * (`media.process` and the media sweeps). `all`: both (local development). `dist/worker.js` always uses `worker`.
     */
    JOBS_ROLE: z.enum(JOBS_ROLES).default('all'),
    /** Retries of a job after a transient error. Then the job goes to the dead-letter queue. */
    JOBS_RETRY_LIMIT: z.coerce.number().int().min(0).max(10).default(3),
    /** First delay before a retry. pg-boss doubles it for each retry (backoff). */
    JOBS_RETRY_DELAY_SECONDS: z.coerce.number().int().min(1).max(3600).default(30),
    /** Time between two fetches of a worker. pg-boss accepts 0.5 or more. */
    JOBS_POLL_INTERVAL_SECONDS: z.coerce.number().min(0.5).max(60).default(2),
    /**
     * Finding P2-A3: new starts of a runner after a transient start error (a lost connection). Then the
     * runner stays `failed`, `/health/ready` answers 503, and the metric `personallife.jobs.start_exhausted`
     * gives the alert.
     */
    JOBS_START_RETRY_LIMIT: z.coerce.number().int().min(0).max(20).default(6),
    /** The delay before the first new start. It doubles for each new start (at most 5 minutes). */
    JOBS_START_RETRY_DELAY_SECONDS: z.coerce.number().int().min(1).max(300).default(5),
    /** Time that the shutdown waits for the active jobs (keep it below `kill_timeout` of Fly, 30 s). */
    JOBS_SHUTDOWN_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(120).default(20),
    /** Schedules (UTC). Each schedule sends the primary job of its type. */
    JOBS_CRON_ANAMNESIS_EXPIRE: cron.default('5 * * * *'),
    JOBS_CRON_CLIENTS_ANONYMIZE: cron.default('30 3 * * *'),
    JOBS_CRON_IDEMPOTENCY_PURGE: cron.default('15 4 * * *'),
    /** Patch 2 (S8): the daily purge of the expired pending registrations. */
    JOBS_CRON_REGISTRATIONS_PURGE: cron.default('20 4 * * *'),
    /** Notices plan, step 3: the daily purge of the notices with no event in 90 days. */
    JOBS_CRON_NOTICES_PURGE: cron.default('25 4 * * *'),
    /**
     * Media sweeps. Patch 2 (section 16.5): `media.sweep-pending` runs every 15 minutes and its window is
     * 15 minutes (`YYYYMMDDTHHMM`). The window of the purges is one day.
     */
    JOBS_CRON_MEDIA_SWEEP_PENDING: cron.default('*/15 * * * *'),
    JOBS_CRON_MEDIA_PURGE_RAW: cron.default('45 4 * * *'),
    JOBS_CRON_MEDIA_PURGE_DELETED: cron.default('0 5 * * *'),
    /** LGPD retention of a soft-deleted client before the anonymization (section 9). Default: 30 days. */
    CLIENT_RETENTION_DAYS: z.coerce.number().int().min(0).max(3650).optional(),
    /**
     * Evolution API (WhatsApp numbers of the tenants). Without `EVOLUTION_API_URL`, the connect and the send
     * routes answer 503 `WHATSAPP_UNAVAILABLE`. Production uses the private network address.
     */
    EVOLUTION_API_URL: z.url({ protocol: /^https?$/ }).optional(),
    /** `AUTHENTICATION_API_KEY` of the Evolution API. It creates and deletes the instances. */
    EVOLUTION_API_KEY: z.string().min(16).optional(),
    /** The Evolution API sends this value in the header `X-Webhook-Secret` of each webhook. */
    EVOLUTION_WEBHOOK_SECRET: z.string().min(32).optional(),
    /** The webhook address that the Evolution API can reach. Default: `PUBLIC_API_URL` + the route. */
    EVOLUTION_WEBHOOK_URL: z.url({ protocol: /^https?$/ }).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.EVOLUTION_API_URL) {
      for (const name of ['EVOLUTION_API_KEY', 'EVOLUTION_WEBHOOK_SECRET'] as const) {
        if (!env[name])
          ctx.addIssue({
            code: 'custom',
            path: [name],
            message: `${name} is required when EVOLUTION_API_URL is set`,
          });
      }
    }
    if (env.MAIL_TRANSPORT === 'smtp' && !env.MAIL_SMTP_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_SMTP_URL'],
        message: 'MAIL_SMTP_URL is required when MAIL_TRANSPORT=smtp',
      });
    }
    // P2-A2: a link in the log opens an account. Only a preview app can write the links in production mode.
    if (
      env.MAIL_LOG_LINKS &&
      env.NODE_ENV === 'production' &&
      deploymentEnvironmentOf(env.OTEL_RESOURCE_ATTRIBUTES) !== 'preview'
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_LOG_LINKS'],
        message:
          'MAIL_LOG_LINKS=true is allowed in production mode only for a preview app (OTEL_RESOURCE_ATTRIBUTES with deployment.environment=preview)',
      });
    }
    if (env.MEDIA_ENABLED && env.MEDIA_STORAGE === 's3') {
      for (const name of [
        'S3_REGION',
        'S3_BUCKET',
        'S3_ACCESS_KEY_ID',
        'S3_SECRET_ACCESS_KEY',
        'MEDIA_RAW_BUCKET',
        'MEDIA_PUBLIC_BUCKET',
        'MEDIA_PUBLIC_BASE_URL',
      ] as const) {
        if (!env[name])
          ctx.addIssue({
            code: 'custom',
            path: [name],
            message: `${name} is required when MEDIA_STORAGE=s3`,
          });
      }
    }
    // The public bucket must never be a private bucket: posture photos and raw originals are not public.
    if (
      env.MEDIA_PUBLIC_BUCKET &&
      (env.MEDIA_PUBLIC_BUCKET === env.S3_BUCKET ||
        env.MEDIA_PUBLIC_BUCKET === env.MEDIA_RAW_BUCKET)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['MEDIA_PUBLIC_BUCKET'],
        message: 'MEDIA_PUBLIC_BUCKET must differ from S3_BUCKET and MEDIA_RAW_BUCKET',
      });
    }
    // A claim becomes stale only after a full processing run can end (three ffmpeg steps and the uploads).
    if (env.MEDIA_PROCESSING_STALE_MINUTES * 60 <= env.MEDIA_PROCESS_TIMEOUT_SECONDS * 3) {
      ctx.addIssue({
        code: 'custom',
        path: ['MEDIA_PROCESSING_STALE_MINUTES'],
        message:
          'MEDIA_PROCESSING_STALE_MINUTES must be longer than 3 x MEDIA_PROCESS_TIMEOUT_SECONDS',
      });
    }
    // Patch 2: a sweep before the end of the signed URL can process (and fail) an item while its upload runs.
    const minPendingSweep = minPendingSweepMinutes(env.MEDIA_SIGNED_URL_TTL_SECONDS);
    if (env.MEDIA_PENDING_SWEEP_AFTER_MINUTES < minPendingSweep) {
      ctx.addIssue({
        code: 'custom',
        path: ['MEDIA_PENDING_SWEEP_AFTER_MINUTES'],
        message: `MEDIA_PENDING_SWEEP_AFTER_MINUTES must be at least ${minPendingSweep} (MEDIA_SIGNED_URL_TTL_SECONDS in minutes plus ${MEDIA_UPLOAD_GRACE_MINUTES})`,
      });
    }
    if (env.MEDIA_ENABLED && env.MEDIA_STORAGE === 'local' && env.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['MEDIA_STORAGE'],
        message: 'MEDIA_STORAGE=local is not allowed in production',
      });
    }
  });

export type AppConfig = z.infer<typeof EnvSchema> & {
  isProduction: boolean;
  /** `JOBS_ENABLED`, or `NODE_ENV !== 'test'` when it is not set. */
  jobsEnabled: boolean;
  /** `JOBS_ROLE` is `api` or `all`: this process runs the scheduled tenant jobs. */
  runsScheduledJobs: boolean;
  /** `JOBS_ROLE` is `worker` or `all`: this process runs `media.process` and the media sweeps. */
  runsMediaJobs: boolean;
  corsOrigins: string[];
  /** `PUBLIC_API_URL` or `http://localhost:<PORT>`, without a trailing slash. */
  publicApiUrl: string;
  /** `MEDIA_PUBLIC_BASE_URL`, or the local public route in local mode, without a trailing slash. */
  mediaPublicBaseUrl: string;
  /** `deployment.environment` of `OTEL_RESOURCE_ATTRIBUTES`, or null. */
  deploymentEnvironment: string | null;
  /** P2-A2: the `log` transport writes the link of each e-mail (always outside production). */
  mailLogLinks: boolean;
  /** P2-S3: `AUTH_MAIL_GLOBAL_HOURLY_LIMIT` or its default. */
  authMailGlobalHourlyLimit: number;
  /** P2-S3: `AUTH_MAIL_IP_DAILY_LIMIT` or its default. */
  authMailIpDailyLimit: number;
};

export const APP_CONFIG = Symbol('APP_CONFIG');

/** The route of `LocalMediaController` that serves the public bucket in local mode. */
export const LOCAL_PUBLIC_MEDIA_PATH = '/v1/media/local/public';

/** `KEY=` in an env file gives an empty string. Remove it, so that the variable counts as not set. */
function withoutEmptyValues(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = EnvSchema.safeParse(withoutEmptyValues(env));
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${problems}`);
  }
  const config = result.data;
  const corsOrigins = new Set(
    config.CORS_ALLOWED_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  );
  corsOrigins.add(new URL(config.PUBLIC_WEB_URL).origin);
  const publicApiUrl = (config.PUBLIC_API_URL ?? `http://localhost:${config.PORT}`).replace(
    /\/$/,
    '',
  );
  const isTest = config.NODE_ENV === 'test';
  return {
    ...config,
    isProduction: config.NODE_ENV === 'production',
    deploymentEnvironment: deploymentEnvironmentOf(config.OTEL_RESOURCE_ATTRIBUTES),
    mailLogLinks: config.NODE_ENV !== 'production' || config.MAIL_LOG_LINKS,
    authMailGlobalHourlyLimit:
      config.AUTH_MAIL_GLOBAL_HOURLY_LIMIT ??
      (isTest ? AUTH_MAIL_LIMIT_DEFAULTS.test : AUTH_MAIL_LIMIT_DEFAULTS.globalHourly),
    authMailIpDailyLimit:
      config.AUTH_MAIL_IP_DAILY_LIMIT ??
      (isTest ? AUTH_MAIL_LIMIT_DEFAULTS.test : AUTH_MAIL_LIMIT_DEFAULTS.ipDaily),
    jobsEnabled: config.JOBS_ENABLED ?? config.NODE_ENV !== 'test',
    runsScheduledJobs: jobGroupsOfRole(config.JOBS_ROLE).includes('scheduled'),
    runsMediaJobs: jobGroupsOfRole(config.JOBS_ROLE).includes('media'),
    corsOrigins: [...corsOrigins],
    publicApiUrl,
    mediaPublicBaseUrl: (
      config.MEDIA_PUBLIC_BASE_URL ?? `${publicApiUrl}${LOCAL_PUBLIC_MEDIA_PATH}`
    ).replace(/\/$/, ''),
  };
}
