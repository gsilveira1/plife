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

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  /** Connection of the API: a LOGIN role that is a member of `personallife_app` (no BYPASSRLS). */
  DATABASE_URL: z.string().min(1),
  /** Connection of the admin console: a LOGIN role that is a member of `personallife_admin` (BYPASSRLS). */
  DATABASE_URL_ADMIN: z.string().min(1).optional(),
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
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  MAIL_TRANSPORT: z.enum(['log']).default('log'),
  /** Requests for each IP and minute on the sensitive public routes (login, refresh, unlock, forgot). */
  THROTTLE_AUTH_LIMIT: z.coerce.number().int().min(1).default(10),
  THROTTLE_DEFAULT_LIMIT: z.coerce.number().int().min(1).default(300),
  MFA_ISSUER: z.string().default('PersonalLife'),
  /** Admin console (wave 2): local file of the exercise base for the import; without it the API downloads `EXERCISES_IMPORT_URL`. */
  SEED_EXERCISES_FILE: z.string().min(1).optional(),
  EXERCISES_IMPORT_URL: z
    .url()
    .default(
      'https://raw.githubusercontent.com/gugeldev/exercicios-bd-ptbr/main/exercises/exercises-ptbr-full-translation.json',
    ),
});

export type AppConfig = z.infer<typeof EnvSchema> & {
  isProduction: boolean;
  corsOrigins: string[];
};

export const APP_CONFIG = Symbol('APP_CONFIG');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = EnvSchema.safeParse(env);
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
  return {
    ...config,
    isProduction: config.NODE_ENV === 'production',
    corsOrigins: [...corsOrigins],
  };
}
