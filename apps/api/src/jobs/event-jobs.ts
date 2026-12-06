import { Injectable, Module } from '@nestjs/common';
import type { PgBoss, RetryPolicy } from './boss';
import type { EventJobQueues } from './job-definitions';
import type { RunnableJobType } from './job-runner';

/**
 * An event job that the API process runs (patch 2: `auth.mail`): one job for each item, no cron, and no
 * fan-out. The feature module gives the queues and the handler. `JobsService` creates the queues, runs the
 * handler through `runJob` (the retry classification, the logs, and the metrics), and owns the pg-boss
 * client. Thus, a feature module does not need a second pg-boss runtime.
 */
export interface EventJobDefinition {
  type: RunnableJobType;
  queues: EventJobQueues;
  /** The time that a job can stay active before pg-boss expires it (and retries it). */
  expireInSeconds: number;
  /** The retry limit and delay of the queue. Default: the retry policy of the job runner (`JOBS_RETRY_*`). */
  retry?: RetryPolicy;
  /** The work of one job. It returns the output that pg-boss keeps (counts and ids only, RC05). */
  handle(data: unknown): Promise<Record<string, unknown>>;
}

/** The job runner of this process is not running (`JOBS_ENABLED=false`, a start failure, or a shutdown). */
export class JobsUnavailableError extends Error {
  override readonly name = 'JobsUnavailableError';
  constructor() {
    super('The job runner is not running');
  }
}

/** The fields of one send. The job id and the singleton key come from the job definitions. */
export interface EventJobKeys {
  id: string;
  singletonKey: string;
  /** The delay before the job can start, in seconds (pg-boss `startAfter`). Default: no delay. */
  startAfter?: number;
}

/**
 * The registry of the event jobs, and the send port of the API process. It has no dependencies, so that a
 * feature module can import it without an import cycle with `JobsModule` (`JobsModule` imports
 * `ClientsModule`, which imports `AuthModule` through `MagicLinksModule`).
 * - A feature registers its definition in `onModuleInit`. `JobsService` reads the definitions in
 *   `onApplicationBootstrap`, after all the `onModuleInit` hooks.
 * - `JobsService` attaches its pg-boss client when it runs, and detaches it before it stops.
 */
@Injectable()
export class EventJobs {
  private readonly registered = new Map<string, EventJobDefinition>();
  private boss: Pick<PgBoss, 'send'> | undefined;

  register(definition: EventJobDefinition): void {
    if (this.registered.has(definition.queues.queue)) {
      throw new Error(`The event job ${definition.queues.queue} is already registered`);
    }
    this.registered.set(definition.queues.queue, definition);
  }

  definitions(): EventJobDefinition[] {
    return [...this.registered.values()];
  }

  attach(boss: Pick<PgBoss, 'send'>): void {
    this.boss = boss;
  }

  detach(): void {
    this.boss = undefined;
  }

  get available(): boolean {
    return this.boss !== undefined;
  }

  /**
   * Sends one event job. Returns true when the call inserted the job, and false when a job with the same id
   * exists (pg-boss inserts with ON CONFLICT DO NOTHING). Throws `JobsUnavailableError` when the job runner
   * of this process is not running: the caller decides how to degrade.
   */
  async send(queue: string, data: object, keys: EventJobKeys): Promise<boolean> {
    const boss = this.boss;
    if (!boss) throw new JobsUnavailableError();
    const options =
      keys.startAfter === undefined
        ? { id: keys.id, singletonKey: keys.singletonKey }
        : { id: keys.id, singletonKey: keys.singletonKey, startAfter: keys.startAfter };
    const id = await boss.send(queue, data, options);
    return id !== null;
  }
}

@Module({ providers: [EventJobs], exports: [EventJobs] })
export class EventJobsModule {}
