import { getLogger } from './logger';

/**
 * OpenTelemetry bootstrap through `@personallife/telemetry/node` (section 10): HTTP, Express, NestJS, pg, and
 * Prisma instrumentation, OTLP HTTP exporters, and the attribute scrubber (RC05).
 * It must run before the application modules are loaded, so `main.ts` imports the app dynamically.
 * Starts only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set and `OTEL_SDK_DISABLED` is not `true`; otherwise the API
 * runs with the no-op tracer of `@opentelemetry/api`.
 */
export interface TelemetryHandle {
  shutdown(): Promise<void>;
}

export async function startTelemetry(
  env: NodeJS.ProcessEnv = process.env,
): Promise<TelemetryHandle | null> {
  const endpoint = env['OTEL_EXPORTER_OTLP_ENDPOINT'];
  if (env['OTEL_SDK_DISABLED'] === 'true' || !endpoint) return null;
  const logger = getLogger('otel');
  const { startNodeTelemetry } = await import('@personallife/telemetry/node');
  const telemetry = startNodeTelemetry({
    serviceName: env['OTEL_SERVICE_NAME'] ?? 'personallife-api',
    serviceVersion: env['APP_VERSION'] ?? env['npm_package_version'] ?? '0.0.0',
    environment: env['NODE_ENV'] ?? 'development',
    otlpEndpoint: endpoint,
    logger,
  });
  return {
    async shutdown() {
      await telemetry.shutdown();
      logger.info('OpenTelemetry stopped');
    },
  };
}
