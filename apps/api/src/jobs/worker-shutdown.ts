import { errorSummary } from './job-errors';
import type { WorkerRuntimePhase } from './worker-runtime-errors';

export interface ShutdownDeps {
  /** Closes the Nest context: pg-boss drains the active jobs, then Prisma disconnects. */
  close: () => Promise<void>;
  /** Sends the last spans and metrics. */
  flushTelemetry: () => Promise<void>;
  exit: (code: number) => void;
  countError: (phase: WorkerRuntimePhase) => void;
  logger: {
    info: (details: Record<string, unknown>, message: string) => void;
    fatal: (details: Record<string, unknown>, message: string) => void;
  };
}

/**
 * The signal handler of the media worker (R-A17). It runs one time. A failure of the close is logged
 * (fatal) and counted, the telemetry is flushed in all cases, and the process exits with code 1.
 * The returned promise never rejects, so the caller can start it with `void`.
 */
export function createShutdown(deps: ShutdownDeps): (signal: string) => Promise<void> {
  let stopping = false;
  return async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    deps.logger.info({ signal }, 'media worker shutdown requested');
    let code = 0;
    try {
      await deps.close();
    } catch (error) {
      code = 1;
      // Count before the flush, so the exporter sends the metric.
      deps.countError('shutdown');
      deps.logger.fatal({ signal, ...errorSummary(error) }, 'media worker shutdown failed');
    }
    try {
      await deps.flushTelemetry();
    } catch (error) {
      code = 1;
      deps.logger.fatal(
        { signal, ...errorSummary(error) },
        'telemetry flush failed at the worker shutdown',
      );
    }
    deps.exit(code);
  };
}
