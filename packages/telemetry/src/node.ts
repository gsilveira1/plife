import { ExportResultCode } from '@opentelemetry/core';
import type { ExportResult } from '@opentelemetry/core';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { NestInstrumentation } from '@opentelemetry/instrumentation-nestjs-core';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import type { IMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace';
import type { ReadableSpan, SpanExporter, SpanProcessor } from '@opentelemetry/sdk-trace';
import {
  ATTR_DEPLOYMENT_ENVIRONMENT_NAME,
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
} from '@opentelemetry/semantic-conventions';
import { PrismaInstrumentation } from '@prisma/instrumentation';
import { createLogger } from './logger.js';
import { ScrubbingSpanProcessor } from './scrub.js';
import { RESOURCE_KEYS } from './types.js';
import type { TelemetryLogger } from './types.js';

export { createLogger, REDACT_PATHS } from './logger.js';
export type { CreateLoggerOptions } from './logger.js';
export * from './index.js';

export interface NodeTelemetryOptions {
  serviceName: string;
  serviceVersion: string;
  /** `development`, `test`, `staging`, or `production`. */
  environment: string;
  /** Base URL of the OTLP HTTP receiver, for example `http://otel-collector:4318`. Default: `OTEL_EXPORTER_OTLP_ENDPOINT`. */
  otlpEndpoint?: string | null;
  /** Interval of the metric export. Default 30 s. */
  metricExportIntervalMs?: number;
  /** Logger for the start line. Default: a pino logger of this package. */
  logger?: TelemetryLogger;
}

export interface NodeTelemetry {
  /** True when spans and metrics leave the process. */
  exporting: boolean;
  /** Normalized endpoint, without a trailing slash. Null when no endpoint is configured. */
  otlpEndpoint: string | null;
  /** Flush and stop the SDK. Call it on SIGTERM. */
  shutdown: () => Promise<void>;
}

/** Exporter that discards spans. Used when no endpoint is configured, so the SDK stays active and harmless. */
class NoopSpanExporter implements SpanExporter {
  export(_spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    resultCallback({ code: ExportResultCode.SUCCESS });
  }

  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}

function normalizeEndpoint(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.replace(/\/+$/, '');
}

/**
 * Start OpenTelemetry for the API (section 10): HTTP, Express, NestJS, pg, and Prisma spans,
 * OTLP HTTP exporters for traces and metrics, and the attribute scrubber.
 * Without an endpoint the SDK uses a no-op exporter and writes one info line.
 * Call it before the NestJS application loads.
 */
export function startNodeTelemetry(options: NodeTelemetryOptions): NodeTelemetry {
  const logger = options.logger ?? createLogger({ service: options.serviceName });
  const otlpEndpoint = normalizeEndpoint(
    options.otlpEndpoint ?? process.env['OTEL_EXPORTER_OTLP_ENDPOINT'],
  );
  const resource = resourceFromAttributes({
    [ATTR_SERVICE_NAME]: options.serviceName,
    [ATTR_SERVICE_VERSION]: options.serviceVersion,
    [ATTR_DEPLOYMENT_ENVIRONMENT_NAME]: options.environment,
    [RESOURCE_KEYS.deploymentEnvironment]: options.environment,
  });

  const spanProcessors: SpanProcessor[] = [new ScrubbingSpanProcessor()];
  const metricReaders: IMetricReader[] = [];
  if (otlpEndpoint === null) {
    spanProcessors.push(new BatchSpanProcessor({ exporter: new NoopSpanExporter() }));
    logger.info(
      { service: options.serviceName, environment: options.environment },
      'telemetry started without an OTLP endpoint: spans and metrics stay in the process',
    );
  } else {
    spanProcessors.push(
      new BatchSpanProcessor({
        exporter: new OTLPTraceExporter({ url: `${otlpEndpoint}/v1/traces` }),
      }),
    );
    metricReaders.push(
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({ url: `${otlpEndpoint}/v1/metrics` }),
        exportIntervalMillis: options.metricExportIntervalMs ?? 30_000,
      }),
    );
    logger.info(
      { service: options.serviceName, environment: options.environment, otlpEndpoint },
      'telemetry started with OTLP HTTP exporters',
    );
  }

  const sdk = new NodeSDK({
    resource,
    spanProcessors,
    metricReaders,
    instrumentations: [
      new HttpInstrumentation(),
      new ExpressInstrumentation(),
      new NestInstrumentation(),
      new PgInstrumentation(),
      new PrismaInstrumentation(),
    ],
  });
  sdk.start();

  return {
    exporting: otlpEndpoint !== null,
    otlpEndpoint,
    shutdown: () => sdk.shutdown(),
  };
}
