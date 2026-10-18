/**
 * Runs the offline pre-download of the active sheet (section 15.5) in the background, after the sheet
 * loads online. It also removes from the cache the media that left the sheet, and reports the PWA
 * telemetry: cache hits, bytes in the cache, and failures (no personal data).
 */
import { useCallback, useEffect, useState } from 'react';
import type { Telemetry } from '../../../services/telemetry.ts';
import { hasCacheApi, predownloadAssets, pruneMediaCache, type CacheDeps } from './mediaCache.ts';
import {
  planPredownload,
  readConnection,
  type ConnectionInfo,
  type PlannerSheet,
  type PredownloadPlan,
} from './planner.ts';

export type PredownloadStatus = 'idle' | 'running' | 'ready' | 'partial';

export interface PredownloadState {
  status: PredownloadStatus;
  done: number;
  total: number;
}

export interface UseMediaPredownloadOptions {
  /** The active sheet, or null when there is none. Keep the reference stable between equal reads. */
  sheet: PlannerSheet | null;
  workoutOfDayId: string | null;
  online: boolean;
  telemetry: Telemetry;
  deps?: CacheDeps & { connection?: () => ConnectionInfo };
}

const IDLE: PredownloadState = { status: 'idle', done: 0, total: 0 };

function report(
  telemetry: Telemetry,
  plan: PredownloadPlan,
  removed: number,
  result: Awaited<ReturnType<typeof predownloadAssets>>,
): void {
  telemetry.trackEvent('media.predownload', {
    'media.cache.total': plan.assets.length,
    'media.cache.hits': result.hits,
    'media.cache.downloaded': result.downloaded,
    'media.cache.failed': result.failed,
    'media.cache.skipped': plan.skipped.length,
    'media.cache.removed': removed,
    'media.cache.bytes': result.cachedBytes,
    'media.cache.quota': result.quotaExceeded,
  });
}

export function useMediaPredownload({
  sheet,
  workoutOfDayId,
  online,
  telemetry,
  deps,
}: UseMediaPredownloadOptions): { state: PredownloadState; downloadAll: () => void } {
  const [state, setState] = useState<PredownloadState>(IDLE);
  /** The sheet for which the client asked "Baixar tudo agora". A new sheet starts without it. */
  const [forcedFor, setForcedFor] = useState<PlannerSheet | null>(null);
  const force = sheet !== null && forcedFor === sheet;

  useEffect(() => {
    if (!sheet || !online || !hasCacheApi(deps)) return;
    const controller = new AbortController();
    const connection = (deps?.connection ?? readConnection)();
    const plan = planPredownload(sheet, { workoutOfDayId, connection, force });

    async function run(): Promise<void> {
      const removed = await pruneMediaCache(plan.sheetUrls, deps);
      if (controller.signal.aborted) return;
      if (plan.assets.length === 0) {
        setState(IDLE);
        return;
      }
      setState({ status: 'running', done: 0, total: plan.assets.length });
      const result = await predownloadAssets(plan.assets, {
        ...deps,
        signal: controller.signal,
        onProgress: ({ done, total }) => setState({ status: 'running', done, total }),
      });
      if (result.aborted) return;
      report(telemetry, plan, removed, result);
      const complete = result.failed === 0 && !result.quotaExceeded && plan.skipped.length === 0;
      setState({
        status: complete ? 'ready' : 'partial',
        done: result.hits + result.downloaded,
        total: plan.assets.length,
      });
    }

    run().catch((error: unknown) => {
      // The page works without the cache (fallback icon and text); the failure must be visible.
      telemetry.trackError(error, { component: 'media.predownload' });
    });
    return () => controller.abort();
  }, [sheet, workoutOfDayId, online, force, telemetry, deps]);

  const downloadAll = useCallback(() => setForcedFor(sheet), [sheet]);
  return { state, downloadAll };
}
