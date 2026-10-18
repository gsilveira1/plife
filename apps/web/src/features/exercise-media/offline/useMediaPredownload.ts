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

/**
 * R-W6: why a run is partial. `optional`: the videos of the other workouts wait for a fast connection
 * that is not metered. `failed`: some downloads failed. `quota`: the device refused to store more.
 * `budget`: the sheet media is larger than the 300 MB limit of the cache.
 */
export type PartialReason = 'optional' | 'failed' | 'quota' | 'budget';

export interface PredownloadState {
  status: PredownloadStatus;
  done: number;
  total: number;
  /** Empty unless the status is `partial`. */
  reasons: PartialReason[];
}

export interface UseMediaPredownloadOptions {
  /**
   * The active sheet, null when the server says that there is none, or undefined while the sheet is not
   * known (loading or error). Keep the reference stable between equal reads.
   */
  sheet: PlannerSheet | null | undefined;
  workoutOfDayId: string | null;
  online: boolean;
  telemetry: Telemetry;
  deps?: CacheDeps & { connection?: () => ConnectionInfo };
}

const IDLE: PredownloadState = { status: 'idle', done: 0, total: 0, reasons: [] };

function partialReasons(
  plan: PredownloadPlan,
  result: Awaited<ReturnType<typeof predownloadAssets>>,
): PartialReason[] {
  const reasons: PartialReason[] = [];
  if (plan.skipped.length > plan.overBudget.length) reasons.push('optional');
  if (result.failed > 0) reasons.push('failed');
  if (result.quotaExceeded) reasons.push('quota');
  if (plan.overBudget.length > 0) reasons.push('budget');
  return reasons;
}

/** "Baixar tudo agora": the sheet of the request, and a counter so that each press starts a new run. */
interface ForceRequest {
  sheet: PlannerSheet;
  count: number;
}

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
  /** The last "Baixar tudo agora" request. A new sheet starts without it. */
  const [forceRequest, setForceRequest] = useState<ForceRequest | null>(null);
  const force = !!sheet && forceRequest?.sheet === sheet;
  const forceCount = force ? forceRequest.count : 0;

  // R-A16: no active sheet (the trainer archived it): the media of the old sheet leaves the cache.
  useEffect(() => {
    if (sheet !== null || !online || !hasCacheApi(deps)) return;
    pruneMediaCache(new Set(), deps).catch((error: unknown) => {
      telemetry.trackError(error, { component: 'media.prune' });
    });
  }, [sheet, online, telemetry, deps]);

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
      setState({ status: 'running', done: 0, total: plan.assets.length, reasons: [] });
      const result = await predownloadAssets(plan.assets, {
        ...deps,
        signal: controller.signal,
        onProgress: ({ done, total }) => setState({ status: 'running', done, total, reasons: [] }),
      });
      if (result.aborted) return;
      report(telemetry, plan, removed, result);
      const reasons = partialReasons(plan, result);
      setState({
        status: reasons.length === 0 ? 'ready' : 'partial',
        done: result.hits + result.downloaded,
        total: plan.assets.length,
        reasons,
      });
    }

    run().catch((error: unknown) => {
      // The page works without the cache (fallback icon and text); the failure must be visible.
      telemetry.trackError(error, { component: 'media.predownload' });
    });
    return () => controller.abort();
    // `forceCount` is a dependency only: each press of "Baixar tudo agora" starts a new run.
  }, [sheet, workoutOfDayId, online, force, forceCount, telemetry, deps]);

  const downloadAll = useCallback(() => {
    if (!sheet) return;
    setForceRequest((current) => ({
      sheet,
      count: current?.sheet === sheet ? current.count + 1 : 1,
    }));
  }, [sheet]);
  return { state, downloadAll };
}
