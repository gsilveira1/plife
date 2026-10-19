import { Injectable } from '@nestjs/common';

/** The states of a pg-boss runner of this process. */
export type RunnerState = 'disabled' | 'starting' | 'running' | 'failed' | 'stopped';

/** The readiness checks of the runners. `jobs`: the scheduled and event jobs; `mediaJobs`: the media jobs. */
export type RunnerCheck = 'jobs' | 'mediaJobs';

/**
 * The runner states for `/health/ready` (finding P2-A3). It has no dependencies, so a runner of a feature
 * module can report to it without an import cycle with `CommonModule`. A runner reports its state only
 * when this process must run it (for example, `JobsService` with `runsScheduledJobs`). A reported runner
 * that is not `running` makes the process `degraded`, not unready: the HTTP routes work without the jobs,
 * and the alert of `personallife.jobs.start_exhausted` tells the operator (CLAUDE.md 1.A).
 */
@Injectable()
export class RunnerHealth {
  private readonly states = new Map<RunnerCheck, RunnerState>();

  report(check: RunnerCheck, state: RunnerState): void {
    this.states.set(check, state);
  }

  /** Removes a check (the runner does not run in this process). */
  clear(check: RunnerCheck): void {
    this.states.delete(check);
  }

  /** The reported checks, in a fixed order. */
  checks(): { check: RunnerCheck; state: RunnerState; running: boolean }[] {
    return (['jobs', 'mediaJobs'] as const)
      .filter((check) => this.states.has(check))
      .map((check) => {
        const state = this.states.get(check) as RunnerState;
        return { check, state, running: state === 'running' };
      });
  }
}
