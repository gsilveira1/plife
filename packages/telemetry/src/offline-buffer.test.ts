import { describe, expect, it, vi } from 'vitest';
import { ExportResultCode } from '@opentelemetry/core';
import type { ExportResult } from '@opentelemetry/core';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';
import { OfflineBufferingExporter } from './offline-buffer.js';

function fakeSpan(name: string): ReadableSpan {
  return { name } as unknown as ReadableSpan;
}

function fakeExporter(code: ExportResultCode = ExportResultCode.SUCCESS) {
  const exported: ReadableSpan[][] = [];
  const inner: SpanExporter = {
    export: (spans, cb) => {
      exported.push(spans);
      cb({ code });
    },
    shutdown: vi.fn(async () => undefined),
    forceFlush: vi.fn(async () => undefined),
  };
  return { inner, exported };
}

function harness(opts: { online: boolean; code?: ExportResultCode; max?: number }) {
  const { inner, exported } = fakeExporter(opts.code);
  let online = opts.online;
  const listeners: Array<() => void> = [];
  const warn = vi.fn();
  const exporter = new OfflineBufferingExporter(inner, {
    isOnline: () => online,
    onOnline: (cb) => {
      listeners.push(cb);
      return () => listeners.splice(listeners.indexOf(cb), 1);
    },
    maxBufferedSpans: opts.max ?? 500,
    warn,
  });
  const goOnline = () => {
    online = true;
    listeners.forEach((l) => l());
  };
  const exportSpans = (spans: ReadableSpan[]) =>
    new Promise<ExportResult>((resolve) => exporter.export(spans, resolve));
  return {
    exporter,
    exported,
    warn,
    goOnline,
    exportSpans,
    setOnline: (v: boolean) => (online = v),
    listeners,
  };
}

describe('OfflineBufferingExporter', () => {
  it('passes spans through when online', async () => {
    const h = harness({ online: true });
    const result = await h.exportSpans([fakeSpan('a')]);
    expect(result.code).toBe(ExportResultCode.SUCCESS);
    expect(h.exported).toEqual([[fakeSpan('a')]]);
    expect(h.exporter.bufferedCount).toBe(0);
  });

  it('buffers spans in memory when offline and reports success to the processor', async () => {
    const h = harness({ online: false });
    const result = await h.exportSpans([fakeSpan('a'), fakeSpan('b')]);
    expect(result.code).toBe(ExportResultCode.SUCCESS);
    expect(h.exported).toEqual([]);
    expect(h.exporter.bufferedCount).toBe(2);
  });

  it('flushes the buffer when the browser is online again', async () => {
    const h = harness({ online: false });
    await h.exportSpans([fakeSpan('a')]);
    await h.exportSpans([fakeSpan('b')]);
    h.goOnline();
    expect(h.exported).toEqual([[fakeSpan('a'), fakeSpan('b')]]);
    expect(h.exporter.bufferedCount).toBe(0);
  });

  it('drops the oldest spans when the buffer is full and warns once per drop', async () => {
    const h = harness({ online: false, max: 2 });
    await h.exportSpans([fakeSpan('a'), fakeSpan('b'), fakeSpan('c')]);
    expect(h.exporter.bufferedCount).toBe(2);
    expect(h.exporter.droppedCount).toBe(1);
    expect(h.warn).toHaveBeenCalledTimes(1);
    h.goOnline();
    expect(h.exported).toEqual([[fakeSpan('b'), fakeSpan('c')]]);
  });

  it('warns when the flush after reconnection fails and keeps nothing silent', async () => {
    const h = harness({ online: false, code: ExportResultCode.FAILED });
    await h.exportSpans([fakeSpan('a')]);
    h.goOnline();
    expect(h.warn).toHaveBeenCalledWith(expect.stringContaining('flush'), expect.anything());
    expect(h.exporter.bufferedCount).toBe(0);
  });

  it('buffers again when a live export fails because the network dropped', async () => {
    const h = harness({ online: true, code: ExportResultCode.FAILED });
    const result = await h.exportSpans([fakeSpan('a')]);
    expect(result.code).toBe(ExportResultCode.FAILED);
    expect(h.warn).toHaveBeenCalled();
  });

  it('flushes the buffer on forceFlush when online and reports when offline', async () => {
    const h = harness({ online: false });
    await h.exportSpans([fakeSpan('a')]);
    await h.exporter.forceFlush();
    expect(h.exported).toEqual([]);
    h.setOnline(true);
    await h.exporter.forceFlush();
    expect(h.exported).toEqual([[fakeSpan('a')]]);
  });

  it('unsubscribes and shuts down the inner exporter on shutdown', async () => {
    const h = harness({ online: false });
    await h.exportSpans([fakeSpan('a')]);
    expect(h.listeners).toHaveLength(1);
    await h.exporter.shutdown();
    expect(h.listeners).toHaveLength(0);
    expect(h.exporter.bufferedCount).toBe(0);
    expect(h.warn).toHaveBeenCalledWith(expect.stringContaining('shutdown'), expect.anything());
  });
});
