import { createBoss } from '../../jobs/boss';
import { MEDIA_PROCESS_QUEUES, mediaProcessJobKeys } from '../../jobs/job-definitions';
import type { MediaProcessJobData } from '../../jobs/job-definitions';

/** Sends `media.process` for platform media from a short-lived process (the RepDB image import). */
export interface MediaJobSender {
  /** False when the media worker has not created the queue yet. */
  queueExists(): Promise<boolean>;
  /** True when a new job was inserted, false when the job of this item already exists (singleton). */
  send(mediaId: string): Promise<boolean>;
  close(): Promise<void>;
}

/**
 * pg-boss sender. It uses `DATABASE_URL` (the API role has the grants of the schema `pgboss`). It never
 * creates the queue: the media worker owns the queue options (retry, dead letter).
 */
export async function createPgBossMediaJobSender(
  connectionString: string,
): Promise<MediaJobSender> {
  const boss = createBoss({
    connectionString,
    applicationName: 'personallife-repdb-media-import',
    migrate: false,
    worker: false,
    max: 1,
  });
  await boss.start();
  return {
    async queueExists() {
      return Boolean(await boss.getQueue(MEDIA_PROCESS_QUEUES.queue));
    },
    async send(mediaId) {
      const data: MediaProcessJobData = { mediaId, tenantId: null };
      const keys = mediaProcessJobKeys(mediaId);
      const id = await boss.send(MEDIA_PROCESS_QUEUES.queue, data, {
        id: keys.id,
        singletonKey: keys.singletonKey,
      });
      return id !== null;
    },
    async close() {
      await boss.stop({ graceful: false });
    },
  };
}
