import { SpanStatusCode, trace } from '@opentelemetry/api';
import { ExportResultCode } from '@opentelemetry/core';
import type { ExportResult } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';
import { WebTracerProvider } from '@opentelemetry/sdk-trace-web';
import {
  ATTR_DEPLOYMENT_ENVIRONMENT_NAME,
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
} from '@opentelemetry/semantic-conventions';
import { onCLS, onFCP, onINP, onLCP, onTTFB } from 'web-vitals';
import { OfflineBufferingExporter } from './offline-buffer.js';
import { ScrubbingSpanProcessor } from './scrub.js';
import { RESOURCE_KEYS } from './types.js';
import type { TelemetryLogger } from './types.js';
import { recordWebVital } from './web-vitals-span.js';

export * from './index.js';
export { OfflineBufferingExporter } from './offline-buffer.js';
export type { OfflineBufferingOptions } from './offline-buffer.js';
export { recordWebVital } from './web-vitals-span.js';

export interface BrowserTelemetryOptions {
  serviceName: string;
  appVersion: string;
  /** `app`, `admin`, or `link` (section 4 of the architecture). */
  surface: string;
  /** Base URL of the OTLP HTTP receiver. Null or empty: spans stay in the page. */
  otlpEndpoint?: string | null;
  /** Origin of the API. `traceparent` goes only to this origin. Default: the page origin. */
  apiOrigin?: string;
  environment?: string;
  /** Upper limit of spans kept in memory while offline. Default 500. */
  maxBufferedSpans?: number;
  /** Custom transport. When given, it replaces the OTLP exporter (tests, custom back ends). */
  exporter?: SpanExporter;
  /** Logger for the start line and the warnings. Default: the console. */
  logger?: TelemetryLogger;
}

export interface BrowserTelemetry {
  /** True when spans leave the page. */
  exporting: boolean;
  /** Spans kept in memory while offline. */
  readonly bufferedSpanCount: number;
  /** JS errors recorded since the start. */
  readonly errorCount: number;
  /** Record an error that the app caught itself. */
  recordError: (error: unknown, source?: string) => void;
  /** Flush the pending spans (and the offline buffer when online). */
  flush: () => Promise<void>;
  /** Stop the instrumentations, remove the listeners, and shut the provider down. */
  shutdown: () => Promise<void>;
}

const consoleLogger: TelemetryLogger = {
  // eslint-disable-next-line no-console -- the browser has no pino; one info line at start is intended.
  info: (fields, message) => console.info(message, fields),
  warn: (fields, message) => console.warn(message, fields),
  error: (fields, message) => console.error(message, fields),
};

class InMemoryOnlyExporter implements SpanExporter {
  export(_spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    resultCallback({ code: ExportResultCode.SUCCESS });
  }

  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toError(value: unknown): Error {
  if (value instanceof Error) {
    return value;
  }
  return new Error(typeof value === 'string' ? value : JSON.stringify(value));
}

/**
 * Start OpenTelemetry in the PWA (section 10): fetch spans with `traceparent` to the API origin only,
 * Web Vitals as spans, JS errors as error spans, and the attribute scrubber.
 *
 * Offline: the exporter keeps spans in memory and flushes them on the `online` event.
 * The buffer is not persisted; see `OfflineBufferingExporter`.
 */
export function startBrowserTelemetry(options: BrowserTelemetryOptions): BrowserTelemetry {
  const logger = options.logger ?? consoleLogger;
  const otlpEndpoint = (options.otlpEndpoint ?? '').trim().replace(/\/+$/, '');
  const exporting = options.exporter !== undefined || otlpEndpoint.length > 0;
  const apiOrigin = options.apiOrigin ?? window.location.origin;
  const warn = (message: string, fields: Record<string, unknown>) => logger.warn(fields, message);

  const resource = resourceFromAttributes({
    [ATTR_SERVICE_NAME]: options.serviceName,
    [ATTR_SERVICE_VERSION]: options.appVersion,
    [ATTR_DEPLOYMENT_ENVIRONMENT_NAME]: options.environment ?? 'production',
    [RESOURCE_KEYS.deploymentEnvironment]: options.environment ?? 'production',
    [RESOURCE_KEYS.appVersion]: options.appVersion,
    [RESOURCE_KEYS.appSurface]: options.surface,
  });

  const innerExporter: SpanExporter =
    options.exporter ??
    (otlpEndpoint.length > 0
      ? new OTLPTraceExporter({ url: `${otlpEndpoint}/v1/traces` })
      : new InMemoryOnlyExporter());
  const exporter = new OfflineBufferingExporter(innerExporter, {
    isOnline: () => window.navigator.onLine,
    onOnline: (callback) => {
      window.addEventListener('online', callback);
      return () => window.removeEventListener('online', callback);
    },
    maxBufferedSpans: options.maxBufferedSpans,
    warn,
  });

  const provider = new WebTracerProvider({
    resource,
    spanProcessors: [new ScrubbingSpanProcessor(), new BatchSpanProcessor({ exporter })],
  });
  provider.register();

  const fetchInstrumentation = new FetchInstrumentation({
    propagateTraceHeaderCorsUrls: [new RegExp(`^${escapeRegExp(apiOrigin)}(/|$)`)],
    ignoreUrls: otlpEndpoint.length > 0 ? [new RegExp(`^${escapeRegExp(otlpEndpoint)}`)] : [],
    clearTimingResources: true,
  });
  const unregister = registerInstrumentations({
    tracerProvider: provider,
    instrumentations: [fetchInstrumentation],
  });

  const tracer = provider.getTracer('@personallife/telemetry', options.appVersion);
  let errorCount = 0;
  const recordError = (error: unknown, source = 'app'): void => {
    errorCount += 1;
    const err = toError(error);
    const span = tracer.startSpan('js.error', {
      attributes: { 'error.source': source, 'app.surface': options.surface },
    });
    span.recordException(err);
    span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
    span.end();
  };
  const onWindowError = (event: ErrorEvent) =>
    recordError(event.error ?? event.message, 'window.error');
  const onRejection = (event: PromiseRejectionEvent) =>
    recordError(event.reason, 'unhandledrejection');
  window.addEventListener('error', onWindowError);
  window.addEventListener('unhandledrejection', onRejection);

  const vitalContext = { surface: options.surface };
  const report = (metric: Parameters<typeof recordWebVital>[1]) =>
    recordWebVital(tracer, metric, vitalContext);
  onCLS(report);
  onFCP(report);
  onINP(report);
  onLCP(report);
  onTTFB(report);

  logger.info(
    { service: options.serviceName, surface: options.surface, exporting, apiOrigin },
    exporting
      ? 'telemetry started with an OTLP HTTP exporter'
      : 'telemetry started without an OTLP endpoint: spans stay in the page',
  );

  return {
    exporting,
    get bufferedSpanCount() {
      return exporter.bufferedCount;
    },
    get errorCount() {
      return errorCount;
    },
    recordError,
    flush: () => provider.forceFlush(),
    shutdown: async () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onRejection);
      unregister();
      await provider.shutdown();
      trace.disable();
    },
  };
}
