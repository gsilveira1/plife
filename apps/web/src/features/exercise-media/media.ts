/**
 * Pure display rules of the exercise media (section 15.4). The components of the client page, of the
 * trainer area, and of the admin console share them.
 */
import { youtubeThumbnailUrl, type ResolvedExerciseMedia } from '@personallife/contracts';

/** The fields that the display reads. `ExerciseMedia` (trainer DTO) and `ResolvedExerciseMedia` have them. */
export type DisplayMedia = Pick<
  ResolvedExerciseMedia,
  'id' | 'kind' | 'position' | 'variants' | 'youtubeId' | 'caption'
> & { attribution?: string | null; durationSec?: number | null };

/** The media in display order: by position, then by id (the same tie rule as RN38). */
export function inDisplayOrder<T extends { id: string; position: number }>(
  items: readonly T[],
): T[] {
  return [...items].sort(
    (a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

export interface ThumbSource {
  url: string;
  /** True for a video or a YouTube item: the thumbnail shows a play icon. */
  playable: boolean;
}

/** The square image of one item: the WebP thumbnail, the video poster, or the YouTube thumbnail. */
export function thumbSourceOf(item: DisplayMedia): ThumbSource | null {
  const variants = item.variants;
  switch (item.kind) {
    case 'IMAGE': {
      const url = variants?.thumb?.url ?? variants?.full?.url;
      return url ? { url, playable: false } : null;
    }
    case 'VIDEO': {
      const url = variants?.poster?.url ?? variants?.thumb?.url;
      return url ? { url, playable: true } : null;
    }
    case 'YOUTUBE':
      return item.youtubeId ? { url: youtubeThumbnailUrl(item.youtubeId), playable: true } : null;
    default:
      return null;
  }
}

/** The large image of an IMAGE item (the 960 px variant, else the thumbnail). */
export function fullImageUrlOf(item: DisplayMedia): string | null {
  return item.variants?.full?.url ?? item.variants?.thumb?.url ?? null;
}

/** Section 15.4: the `alt` text is the exercise name plus the caption. */
export function mediaAlt(exerciseName: string, caption: string | null | undefined): string {
  const text = caption?.trim();
  return text ? `${exerciseName}, ${text}` : exerciseName;
}

/**
 * Section 15.4: exactly two images, each with a caption (start and end positions, for example the RepDB
 * poses), alternate every second like a GIF.
 */
export function isStartEndPair(items: readonly DisplayMedia[]): boolean {
  return (
    items.length === 2 &&
    items.every(
      (item) =>
        item.kind === 'IMAGE' && Boolean(item.caption?.trim()) && fullImageUrlOf(item) !== null,
    )
  );
}

/** The distinct credits of the items, in display order (section 15.2.1, license term 2). */
export function attributionsOf(items: readonly DisplayMedia[]): string[] {
  const out: string[] = [];
  for (const item of items) {
    const text = item.attribution?.trim();
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

/** The region of the body that the fallback icon highlights. */
export type BodyRegion = 'upper' | 'core' | 'lower' | 'full';

const REGION_OF_MUSCLE: Record<string, BodyRegion> = {
  CHEST: 'upper',
  SHOULDERS: 'upper',
  BICEPS: 'upper',
  TRICEPS: 'upper',
  FOREARMS: 'upper',
  LATS: 'upper',
  MIDDLE_BACK: 'upper',
  TRAPS: 'upper',
  NECK: 'upper',
  ABDOMINALS: 'core',
  LOWER_BACK: 'core',
  QUADRICEPS: 'lower',
  HAMSTRINGS: 'lower',
  GLUTES: 'lower',
  CALVES: 'lower',
  ABDUCTORS: 'lower',
  ADDUCTORS: 'lower',
};

/** The region of the first primary muscle. No muscle, or an unknown one, gives the full body. */
export function bodyRegionOf(muscles: readonly string[] | null | undefined): BodyRegion {
  const first = muscles?.[0];
  return (first && REGION_OF_MUSCLE[first]) || 'full';
}
