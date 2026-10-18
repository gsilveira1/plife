import { SpanStatusCode, metrics, trace } from '@opentelemetry/api';
import type { Span } from '@opentelemetry/api';
import type { MediaFailReason } from '@personallife/contracts';

/** Section 15.7: the telemetry of the media worker. Attributes carry ids and codes, never names (RC05). */
export type MediaOwnerLabel = 'tenant' | 'platform';

export interface MediaMetrics {
  /** One item became READY. */
  processed(kind: string, owner: MediaOwnerLabel): void;
  /** One item became FAILED. */
  failed(reason: MediaFailReason, kind: string, owner: MediaOwnerLabel): void;
  /** The time from the creation of the row to READY. */
  timeToReady(ms: number, kind: string): void;
  /** The duration of one `media.process` run, by outcome. */
  processDuration(ms: number, kind: string, outcome: string): void;
  /** The bytes that a READY item adds to the public bucket, for each tenant (the id, no name). */
  storedBytes(bytes: number, owner: MediaOwnerLabel, tenantId: string | null): void;
  /** The items stuck for more than 15 minutes (gauge of the alert). */
  stuck(count: number): void;
  /** Objects that a purge could not delete. */
  purgeFailure(bucket: 'raw' | 'public'): void;
}

export const MEDIA_METRICS = Symbol('MEDIA_METRICS');

export class OtelMediaMetrics implements MediaMetrics {
  private readonly meter = metrics.getMeter('personallife-api');
  private readonly processedCounter = this.meter.createCounter('personallife.media.processed', {
    description: 'Exercise media items that became READY',
  });
  private readonly failedCounter = this.meter.createCounter('personallife.media.failed', {
    description: 'Exercise media items that became FAILED, by reason',
  });
  private readonly readyHistogram = this.meter.createHistogram('personallife.media.time_to_ready', {
    description: 'Time from the creation of an exercise media item to READY',
    unit: 's',
  });
  private readonly durationHistogram = this.meter.createHistogram(
    'personallife.media.process.duration',
    { description: 'Duration of one media.process run', unit: 'ms' },
  );
  private readonly bytesCounter = this.meter.createCounter('personallife.media.stored_bytes', {
    description: 'Bytes of processed exercise media written for each tenant',
    unit: 'By',
  });
  private readonly stuckGauge = this.meter.createGauge('personallife.media.stuck_items', {
    description: 'Exercise media items stuck in PENDING or PROCESSING for more than 15 minutes',
  });
  private readonly purgeFailures = this.meter.createCounter('personallife.media.purge_failures', {
    description: 'Objects that the media purge could not delete',
  });

  processed(kind: string, owner: MediaOwnerLabel): void {
    this.processedCounter.add(1, { 'media.kind': kind, 'media.owner': owner });
  }

  failed(reason: MediaFailReason, kind: string, owner: MediaOwnerLabel): void {
    this.failedCounter.add(1, {
      'media.fail_reason': reason,
      'media.kind': kind,
      'media.owner': owner,
    });
  }

  timeToReady(ms: number, kind: string): void {
    this.readyHistogram.record(ms / 1000, { 'media.kind': kind });
  }

  processDuration(ms: number, kind: string, outcome: string): void {
    this.durationHistogram.record(ms, { 'media.kind': kind, 'media.outcome': outcome });
  }

  storedBytes(bytes: number, owner: MediaOwnerLabel, tenantId: string | null): void {
    this.bytesCounter.add(bytes, { 'media.owner': owner, 'tenant.id': tenantId ?? 'platform' });
  }

  stuck(count: number): void {
    this.stuckGauge.record(count);
  }

  purgeFailure(bucket: 'raw' | 'public'): void {
    this.purgeFailures.add(1, { 'storage.bucket': bucket });
  }
}

const tracer = trace.getTracer('personallife-api');

/**
 * Runs `fn` in the span `media.process` (section 15.7). The span duration is the processing time. An error
 * sets the span status with the error name only: a message can contain data of the file.
 */
export async function withMediaSpan<T>(
  attributes: Record<string, string>,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  return tracer.startActiveSpan('media.process', { attributes }, async (span) => {
    try {
      return await fn(span);
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error';
      span.setStatus({ code: SpanStatusCode.ERROR, message: name });
      throw error;
    } finally {
      span.end();
    }
  });
}
