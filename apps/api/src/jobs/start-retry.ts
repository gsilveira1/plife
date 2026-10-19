import { metrics } from '@opentelemetry/api';
import type { AppConfig } from '../config/app-config';
import { classifyError } from './job-errors';

/** The start policy of a pg-boss runner (`JOBS_START_RETRY_*` of the app config). */
export interface StartRetryPolicy {
  /** The number of new starts after the first start. 0: no new start. */
  retryLimit: number;
  /** The delay before the first new start. The delay doubles for each new start. */
  retryDelaySeconds: number;
  /**
   * True: after the retry limit, a transient error still gives a new start, at the longest delay, until
   * `stop()`. The failure at the limit has `exhausted: true` (one alert). The API runner uses it, because
   * the API serves traffic without its jobs (graceful degradation). False: the starts stop at the limit.
   */
  untilStopped?: boolean;
}

/** The start policy of the app config. */
export function startRetryPolicy(
  config: Pick<AppConfig, 'JOBS_START_RETRY_LIMIT' | 'JOBS_START_RETRY_DELAY_SECONDS'>,
  options: { untilStopped?: boolean } = {},
): StartRetryPolicy {
  return {
    retryLimit: config.JOBS_START_RETRY_LIMIT,
    retryDelaySeconds: config.JOBS_START_RETRY_DELAY_SECONDS,
    untilStopped: options.untilStopped ?? false,
  };
}

/** The longest delay between two starts. */
const MAX_DELAY_MS = 5 * 60 * 1000;

/** The delay before the new start number `retry` (1 is the first new start): exponential backoff. */
export function startRetryDelayMs(policy: StartRetryPolicy, retry: number): number {
  return Math.min(MAX_DELAY_MS, policy.retryDelaySeconds * 1000 * 2 ** (retry - 1));
}

export type StartOutcome = 'running' | 'retrying' | 'failed';

/** The runner state of an outcome: a runner that waits for a new start is `starting`. */
export function stateOf(outcome: StartOutcome): 'running' | 'starting' | 'failed' {
  return outcome === 'retrying' ? 'starting' : outcome;
}

/** The facts of one failed start. */
export interface StartFailure {
  /** 1 for the first start. */
  attempt: number;
  /** True when a new start follows after `delayMs`. */
  retry: boolean;
  delayMs: number;
  /**
   * True when the error is transient and this start is the last one in the retry limit. With
   * `untilStopped`, it is true one time only, and the new starts continue (`retry` stays true).
   */
  exhausted: boolean;
}

export interface StartHooks {
  /** One start. It must clean up its own resources when it fails. */
  start(): Promise<void>;
  /** Each failed start: the log and the metric of the runner. */
  onFailure(error: unknown, failure: StartFailure): void;
  /** Each outcome: `running`, `retrying` (a new start is due), or `failed` (no new start). */
  onOutcome(outcome: StartOutcome): void;
}

/**
 * The start of a pg-boss runner with new starts (finding P2-A3, CLAUDE.md 1.D). Only a transient error
 * (a lost connection, a timeout, see `classifyError`) gives a new start, after an exponential backoff and
 * until the retry limit. A permanent error (for example, the pg-boss schema is not installed) and the end
 * of the limit give the outcome `failed`. `stop()` cancels the next start and waits for a start that runs.
 */
export class StartRetrier {
  private attempts = 0;
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<StartOutcome> | undefined;
  private stopped = false;
  private limitReported = false;
  private resolveSettled: (outcome: 'running' | 'failed') => void = () => undefined;
  /** The end of the start sequence: `running`, or `failed` (no new start, or a stop). */
  readonly settled: Promise<'running' | 'failed'>;

  constructor(
    private readonly policy: StartRetryPolicy,
    private readonly hooks: StartHooks,
  ) {
    this.settled = new Promise((resolve) => {
      this.resolveSettled = resolve;
    });
  }

  /** Runs the first start. The new starts run later, on a timer. */
  begin(): Promise<StartOutcome> {
    return this.attempt();
  }

  /** True after `stop()`. A start that ends after the stop must release its client. */
  get isStopped(): boolean {
    return this.stopped;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    await this.running;
    this.resolveSettled('failed');
  }

  private attempt(): Promise<StartOutcome> {
    const run = this.run();
    this.running = run;
    return run;
  }

  private async run(): Promise<StartOutcome> {
    this.attempts += 1;
    try {
      await this.hooks.start();
      return this.settle('running');
    } catch (error) {
      const transient = classifyError(error) === 'transient';
      const pastLimit = transient && this.attempts > this.policy.retryLimit;
      const exhausted = pastLimit && !this.limitReported;
      if (exhausted) this.limitReported = true;
      const retry = transient && !this.stopped && (!pastLimit || this.policy.untilStopped === true);
      const delayMs = retry ? startRetryDelayMs(this.policy, this.attempts) : 0;
      this.hooks.onFailure(error, { attempt: this.attempts, retry, delayMs, exhausted });
      if (!retry) return this.settle('failed');
      this.timer = setTimeout(() => {
        this.timer = undefined;
        void this.attempt();
      }, delayMs);
      return this.settle('retrying');
    }
  }

  private settle(outcome: StartOutcome): StartOutcome {
    if (!this.stopped) this.hooks.onOutcome(outcome);
    if (outcome !== 'retrying') this.resolveSettled(outcome);
    return outcome;
  }
}

const startExhausted = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.jobs.start_exhausted', {
    description: 'Runners that stopped their new starts (retry limit or permanent error): alert',
  });

/** Counts a runner that gave up its start. The alert rule of the monitoring fires on each increase. */
export function countStartGiveUp(runner: 'jobs' | 'media', reason: 'limit' | 'permanent'): void {
  startExhausted.add(1, { 'jobs.runner': runner, 'jobs.reason': reason });
}

/** The fields of the log of a failed start. */
export function startFailureLog(failure: StartFailure): Record<string, unknown> {
  return {
    attempt: failure.attempt,
    retry: failure.retry,
    ...(failure.retry ? { retryInMs: failure.delayMs } : {}),
    exhausted: failure.exhausted,
  };
}
