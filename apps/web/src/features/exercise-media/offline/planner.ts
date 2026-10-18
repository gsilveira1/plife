/**
 * Pre-download planner (section 15.5). A pure function: from the active sheet, the workout of the day,
 * and the connection, it gives the ordered list of media files to put in the offline cache.
 *
 * Rules:
 * - The workout of the day first, then the other workouts in their order.
 * - Thumbnails, full images, and video posters: always.
 * - Videos of the workout of the day: always. Other videos: only on a fast connection that is not
 *   metered. Without the Network Information API (iPhone), all videos when the videos total below
 *   50 MB.
 *   "Baixar tudo agora" (`force`) takes all videos.
 * - YouTube items are not stored (the YouTube terms do not allow it).
 * - The total stays below the cache limit (300 MB); the files after the limit are skipped.
 */
import type { ExerciseMediaVariant, ResolvedExerciseMedia } from '@personallife/contracts';
import { inDisplayOrder } from '../media.ts';
import { MEDIA_CACHE_MAX_BYTES, SMALL_TOTAL_BYTES } from './config.ts';

/** The sheet fields that the planner reads (`SheetWithExercises` has them). */
export interface PlannerSheet {
  workouts: ReadonlyArray<{
    id: string;
    order: number;
    items: ReadonlyArray<{ exerciseId: string; order: number }>;
  }>;
  exercises: ReadonlyArray<{ id: string; media: readonly ResolvedExerciseMedia[] }>;
}

/** What the page knows about the connection (`navigator.connection`, where it exists). */
export interface ConnectionInfo {
  /** False when the browser has no Network Information API (Safari, Firefox). */
  supported: boolean;
  saveData?: boolean;
  /** `slow-2g`, `2g`, `3g`, or `4g`. */
  effectiveType?: string;
  /** `wifi`, `ethernet`, `cellular`, and so on (Chrome on Android). */
  type?: string;
  /** Older spelling of a metered connection. */
  metered?: boolean;
}

export type AssetRole = 'thumb' | 'full' | 'poster' | 'video';

export interface PlannedAsset {
  url: string;
  bytes: number;
  role: AssetRole;
  exerciseId: string;
  ofWorkoutOfDay: boolean;
}

export interface PlanOptions {
  workoutOfDayId: string | null;
  connection: ConnectionInfo;
  /** "Baixar tudo agora": take all videos, whatever the connection. */
  force?: boolean;
  budgetBytes?: number;
  smallTotalBytes?: number;
}

export interface PredownloadPlan {
  /** The files to download, in priority order. */
  assets: PlannedAsset[];
  /** The files of the sheet that the plan does not take now (optional videos, or over the budget). */
  skipped: PlannedAsset[];
  /** The part of `skipped` over the budget (300 MB). "Baixar tudo agora" cannot take these files. */
  overBudget: PlannedAsset[];
  /** Every media URL of the active sheet. The cache keeps these and removes the others. */
  sheetUrls: Set<string>;
  /** The bytes of all the files of the sheet. */
  totalBytes: number;
}

interface NavigatorWithConnection {
  connection?: {
    saveData?: boolean;
    effectiveType?: string;
    type?: string;
    metered?: boolean;
  };
}

/** Reads the Network Information API of the browser. */
export function readConnection(
  nav: NavigatorWithConnection | undefined = typeof navigator === 'undefined'
    ? undefined
    : (navigator as NavigatorWithConnection),
): ConnectionInfo {
  const connection = nav?.connection;
  if (!connection) return { supported: false };
  return {
    supported: true,
    saveData: connection.saveData,
    effectiveType: connection.effectiveType,
    type: connection.type,
    metered: connection.metered,
  };
}

/** True on a fast connection that is not metered (`4g` effective type, no data saver, not cellular). */
export function isFastUnmetered(connection: ConnectionInfo): boolean {
  if (!connection.supported) return false;
  const fast = connection.effectiveType === '4g';
  const unmetered =
    connection.saveData !== true && connection.metered !== true && connection.type !== 'cellular';
  return fast && unmetered;
}

/** The exercises in the pre-download order: the workout of the day first, then the other workouts. */
export function exerciseOrder(
  sheet: PlannerSheet,
  workoutOfDayId: string | null,
): Array<{ exerciseId: string; ofWorkoutOfDay: boolean }> {
  const workouts = [...sheet.workouts].sort((a, b) => a.order - b.order);
  const day = workouts.find((w) => w.id === workoutOfDayId);
  const ordered = day ? [day, ...workouts.filter((w) => w !== day)] : workouts;
  const seen = new Map<string, boolean>();
  for (const workout of ordered) {
    const items = [...workout.items].sort((a, b) => a.order - b.order);
    for (const item of items) {
      if (!seen.has(item.exerciseId)) seen.set(item.exerciseId, workout === day);
    }
  }
  return [...seen].map(([exerciseId, ofWorkoutOfDay]) => ({ exerciseId, ofWorkoutOfDay }));
}

const ROLE_RANK: Record<AssetRole, number> = { thumb: 0, full: 1, poster: 1, video: 2 };

function filesOf(item: ResolvedExerciseMedia): Array<[AssetRole, ExerciseMediaVariant]> {
  const v = item.variants;
  if (!v || item.kind === 'YOUTUBE') return [];
  const out: Array<[AssetRole, ExerciseMediaVariant | undefined]> = [
    ['thumb', v.thumb],
    ['full', v.full],
    ['poster', v.poster],
    ['video', v.video],
  ];
  return out.filter((entry): entry is [AssetRole, ExerciseMediaVariant] => entry[1] !== undefined);
}

/** Every distinct file of the sheet, in exercise order. A file of two exercises counts once. */
function candidates(sheet: PlannerSheet, workoutOfDayId: string | null): PlannedAsset[] {
  const mediaOf = new Map(sheet.exercises.map((e) => [e.id, e.media]));
  const byUrl = new Map<string, PlannedAsset>();
  for (const { exerciseId, ofWorkoutOfDay } of exerciseOrder(sheet, workoutOfDayId)) {
    for (const item of inDisplayOrder(mediaOf.get(exerciseId) ?? [])) {
      for (const [role, variant] of filesOf(item)) {
        if (byUrl.has(variant.url)) continue;
        byUrl.set(variant.url, {
          url: variant.url,
          bytes: variant.bytes,
          role,
          exerciseId,
          ofWorkoutOfDay,
        });
      }
    }
  }
  return [...byUrl.values()];
}

/**
 * R-W14 (section 15.5: "baixa todos [os vídeos] se somarem menos de 50 MB"): without the Network
 * Information API, the rule counts the bytes of the videos only, not the images and posters.
 */
function takesOptionalVideos(options: PlanOptions, videoBytes: number): boolean {
  if (options.force) return true;
  if (options.connection.supported) return isFastUnmetered(options.connection);
  return videoBytes < (options.smallTotalBytes ?? SMALL_TOTAL_BYTES);
}

/** Builds the pre-download plan of the active sheet. */
export function planPredownload(sheet: PlannerSheet, options: PlanOptions): PredownloadPlan {
  const all = candidates(sheet, options.workoutOfDayId);
  const totalBytes = all.reduce((sum, asset) => sum + asset.bytes, 0);
  const videoBytes = all
    .filter((asset) => asset.role === 'video')
    .reduce((sum, asset) => sum + asset.bytes, 0);
  const optionalVideos = takesOptionalVideos(options, videoBytes);
  const wanted: PlannedAsset[] = [];
  const skipped: PlannedAsset[] = [];
  for (const asset of all) {
    const optional = asset.role === 'video' && !asset.ofWorkoutOfDay;
    (optional && !optionalVideos ? skipped : wanted).push(asset);
  }
  const ranked = wanted
    .map((asset, index) => ({ asset, index }))
    .sort(
      (a, b) =>
        Number(b.asset.ofWorkoutOfDay) - Number(a.asset.ofWorkoutOfDay) ||
        ROLE_RANK[a.asset.role] - ROLE_RANK[b.asset.role] ||
        a.index - b.index,
    )
    .map(({ asset }) => asset);

  const budget = options.budgetBytes ?? MEDIA_CACHE_MAX_BYTES;
  const assets: PlannedAsset[] = [];
  const overBudget: PlannedAsset[] = [];
  let used = 0;
  for (const asset of ranked) {
    if (used + asset.bytes > budget) {
      skipped.push(asset);
      overBudget.push(asset);
      continue;
    }
    used += asset.bytes;
    assets.push(asset);
  }
  return { assets, skipped, overBudget, sheetUrls: new Set(all.map((a) => a.url)), totalBytes };
}
