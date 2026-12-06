import { mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The specs share one seeded trainer, and the trainer (the tenant owner) gets the notices of all the
 * specs. A spec that submits an anamnesis or that counts notices holds this lock, so that the notice
 * count of the bell is exact. The Playwright workers of one run are processes on one machine, so a
 * directory in the temporary folder is the lock (`mkdir` is atomic).
 */
const LOCK_DIR = join(tmpdir(), 'personallife-e2e-trainer-notices.lock');
/** A lock that is older than this is from a stopped worker. */
const STALE_MS = 3 * 60_000;
const WAIT_MS = 250;

export async function lockTrainerNotices(timeoutMs = 150_000): Promise<() => void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      mkdirSync(LOCK_DIR);
      return () => rmSync(LOCK_DIR, { recursive: true, force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    try {
      if (Date.now() - statSync(LOCK_DIR).mtimeMs > STALE_MS) {
        rmSync(LOCK_DIR, { recursive: true, force: true });
        continue;
      }
    } catch {
      // The holder removed the lock between the two calls: try again.
      continue;
    }
    if (Date.now() > deadline) {
      throw new Error(`The notice lock ${LOCK_DIR} is held for more than ${timeoutMs} ms.`);
    }
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  }
}
