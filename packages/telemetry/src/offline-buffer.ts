import { ExportResultCode } from '@opentelemetry/core';
import type { ExportResult } from '@opentelemetry/core';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';

export interface OfflineBufferingOptions {
  /** `() => navigator.onLine` in the browser. */
  isOnline: () => boolean;
  /** Subscribe to the `online` event. Returns the unsubscribe function. */
  onOnline: (callback: () => void) => () => void;
  /** Upper limit of spans kept in memory. The oldest spans are dropped first. Default 500. */
  maxBufferedSpans?: number;
  /** Receives one warning for each drop and for each failed flush. Never silent. */
  warn: (message: string, fields: Record<string, unknown>) => void;
}

/**
 * Span exporter for the browser that keeps spans in memory while the device is offline
 * and sends them through the inner exporter when the `online` event fires.
 *
 * Simplification of section 10 (v1): the buffer lives in memory, not in IndexedDB.
 * A page reload while offline loses the buffered spans. Training data is not affected:
 * it travels through the outbox of the PWA, not through telemetry.
 */
export class OfflineBufferingExporter implements SpanExporter {
  private buffer: ReadableSpan[] = [];
  private readonly max: number;
  private readonly unsubscribe: () => void;
  /** Spans dropped because the buffer was full. */
  droppedCount = 0;

  constructor(
    private readonly inner: SpanExporter,
    private readonly options: OfflineBufferingOptions,
  ) {
    this.max = options.maxBufferedSpans ?? 500;
    this.unsubscribe = options.onOnline(() => this.flushBuffer());
  }

  get bufferedCount(): number {
    return this.buffer.length;
  }

  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    if (!this.options.isOnline()) {
      this.push(spans);
      resultCallback({ code: ExportResultCode.SUCCESS });
      return;
    }
    this.inner.export(spans, (result) => {
      if (result.code !== ExportResultCode.SUCCESS) {
        this.options.warn('telemetry export failed', {
          spans: spans.length,
          error: result.error?.message,
        });
      }
      resultCallback(result);
    });
  }

  /** Send the buffered spans when online. Resolves when the inner exporter answers. */
  flushBuffer(): Promise<void> {
    if (this.buffer.length === 0 || !this.options.isOnline()) {
      return Promise.resolve();
    }
    const spans = this.buffer;
    this.buffer = [];
    return new Promise((resolve) => {
      this.inner.export(spans, (result) => {
        if (result.code !== ExportResultCode.SUCCESS) {
          this.options.warn('telemetry flush after reconnection failed', {
            spans: spans.length,
            error: result.error?.message,
          });
        }
        resolve();
      });
    });
  }

  async forceFlush(): Promise<void> {
    await this.flushBuffer();
    await this.inner.forceFlush?.();
  }

  async shutdown(): Promise<void> {
    this.unsubscribe();
    if (this.buffer.length > 0) {
      this.options.warn('telemetry shutdown with buffered spans', { spans: this.buffer.length });
      this.buffer = [];
    }
    await this.inner.shutdown();
  }

  private push(spans: ReadableSpan[]): void {
    this.buffer.push(...spans);
    const overflow = this.buffer.length - this.max;
    if (overflow > 0) {
      this.buffer.splice(0, overflow);
      this.droppedCount += overflow;
      this.options.warn('telemetry buffer full, oldest spans dropped', {
        dropped: overflow,
        max: this.max,
      });
    }
  }
}
