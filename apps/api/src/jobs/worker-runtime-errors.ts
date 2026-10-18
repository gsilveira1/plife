import { metrics } from '@opentelemetry/api';

/** The phases of the media worker runtime that can fail. */
export type WorkerRuntimePhase = 'start' | 'stop' | 'background' | 'shutdown' | 'release';

const runtimeErrors = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.media.worker.runtime_errors', {
    description: 'Errors of the media worker runtime (start, background, and shutdown failures)',
  });

/** Counts one error of the media worker runtime (section 15.7: no silent failure). */
export function countWorkerRuntimeError(phase: WorkerRuntimePhase): void {
  runtimeErrors.add(1, { 'jobs.phase': phase });
}
