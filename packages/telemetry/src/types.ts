/** Minimal logger contract shared by the node and the browser entries. */
export interface TelemetryLogger {
  info(fields: Record<string, unknown>, message: string): void;
  warn(fields: Record<string, unknown>, message: string): void;
  error(fields: Record<string, unknown>, message: string): void;
}

/** Common resource attributes (section 10). */
export const RESOURCE_KEYS = {
  /** Legacy key, kept for the collector pipeline. */
  deploymentEnvironment: 'deployment.environment',
  appVersion: 'app.version',
  appSurface: 'app.surface',
} as const;
