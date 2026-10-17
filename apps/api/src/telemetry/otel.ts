import { getLogger } from './logger';

/**
 * Local OpenTelemetry bootstrap. The orchestrator will swap this file for `@personallife/telemetry`.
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
  const [{ NodeSDK }, { getNodeAutoInstrumentations }, { OTLPTraceExporter }] = await Promise.all([
    import('@opentelemetry/sdk-node'),
    import('@opentelemetry/auto-instrumentations-node'),
    import('@opentelemetry/exporter-trace-otlp-http'),
  ]);
  const sdk = new NodeSDK({
    serviceName: env['OTEL_SERVICE_NAME'] ?? 'personallife-api',
    traceExporter: new OTLPTraceExporter({ url: `${endpoint.replace(/\/$/, '')}/v1/traces` }),
    instrumentations: [
      getNodeAutoInstrumentations({
        // The fs instrumentation is noisy and gives no value for an HTTP API.
        '@opentelemetry/instrumentation-fs': { enabled: false },
        '@opentelemetry/instrumentation-http': {
          // RC05: never record headers or bodies.
          headersToSpanAttributes: {
            client: { requestHeaders: [], responseHeaders: [] },
            server: { requestHeaders: [], responseHeaders: [] },
          },
        },
      }),
    ],
  });
  sdk.start();
  logger.info('OpenTelemetry started');
  return {
    async shutdown() {
      await sdk.shutdown();
      logger.info('OpenTelemetry stopped');
    },
  };
}
