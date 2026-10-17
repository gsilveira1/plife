/**
 * Browser environment. Astro exposes only variables with the `PUBLIC_` prefix.
 * Missing values fall back to safe defaults and log a warning once, so a bad build is visible.
 */
function read(name: keyof ImportMetaEnv, fallback: string): string {
  const value = import.meta.env[name];
  if (typeof value === 'string' && value.length > 0) return value.replace(/\/$/, '');
  if (import.meta.env.DEV) console.warn(`[env] ${name} is not set; using "${fallback}"`);
  return fallback;
}

export const env = {
  apiUrl: read('PUBLIC_API_URL', 'http://localhost:3000'),
  otlpUrl: read('PUBLIC_OTLP_URL', ''),
  appVersion: read('PUBLIC_APP_VERSION', '0.0.0'),
} as const;
