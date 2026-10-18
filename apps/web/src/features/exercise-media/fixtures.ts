/**
 * Test fixtures of the exercise media. The URLs have the shape of the public bucket keys
 * (`ex/{sha256}/{variant}.{ext}`, section 15.3), so the offline cache pattern matches them.
 */
import {
  REPDB_ATTRIBUTION,
  type ExerciseMedia,
  type ResolvedExerciseMedia,
} from '@personallife/contracts';

export const CDN = 'https://media.personallife.test';

export function sha(seed: string): string {
  return seed.repeat(64).slice(0, 64);
}

export function variantUrl(seed: string, variant: 'thumb' | 'full' | 'poster' | 'video'): string {
  return `${CDN}/ex/${sha(seed)}/${variant}.${variant === 'video' ? 'mp4' : 'webp'}`;
}

let counter = 0;
function nextId(): string {
  counter += 1;
  return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`;
}

export function imageMedia(
  seed: string,
  overrides: Partial<ResolvedExerciseMedia> = {},
  bytes = { thumb: 10_000, full: 60_000 },
): ResolvedExerciseMedia {
  return {
    id: nextId(),
    kind: 'IMAGE',
    position: 0,
    variants: {
      thumb: { url: variantUrl(seed, 'thumb'), width: 320, height: 320, bytes: bytes.thumb },
      full: { url: variantUrl(seed, 'full'), width: 960, height: 960, bytes: bytes.full },
    },
    durationSec: null,
    youtubeId: null,
    caption: null,
    attribution: null,
    ...overrides,
  };
}

export function videoMedia(
  seed: string,
  overrides: Partial<ResolvedExerciseMedia> = {},
  videoBytes = 4_000_000,
): ResolvedExerciseMedia {
  return {
    id: nextId(),
    kind: 'VIDEO',
    position: 0,
    variants: {
      poster: { url: variantUrl(seed, 'poster'), width: 720, height: 1280, bytes: 30_000 },
      video: { url: variantUrl(seed, 'video'), width: 720, height: 1280, bytes: videoBytes },
    },
    durationSec: 20,
    youtubeId: null,
    caption: null,
    attribution: null,
    ...overrides,
  };
}

export function youtubeMedia(
  youtubeId = 'dQw4w9WgXcQ',
  overrides: Partial<ResolvedExerciseMedia> = {},
): ResolvedExerciseMedia {
  return {
    id: nextId(),
    kind: 'YOUTUBE',
    position: 0,
    variants: null,
    durationSec: null,
    youtubeId,
    caption: null,
    attribution: null,
    ...overrides,
  };
}

/** The two RepDB poses of one exercise (section 15.2.1). */
export function repdbPair(seed: string): ResolvedExerciseMedia[] {
  return [
    imageMedia(`${seed}1`, {
      position: 0,
      caption: 'Posição inicial',
      attribution: REPDB_ATTRIBUTION,
    }),
    imageMedia(`${seed}2`, {
      position: 1,
      caption: 'Posição final',
      attribution: REPDB_ATTRIBUTION,
    }),
  ];
}

export const EXERCISE_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f72';
export const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';

/** A trainer DTO from a client page item. */
export function trainerMedia(
  item: ResolvedExerciseMedia,
  overrides: Partial<ExerciseMedia> = {},
): ExerciseMedia {
  return {
    ...item,
    exerciseId: EXERCISE_ID,
    owner: 'TENANT',
    tenantId: TENANT,
    status: 'READY',
    source: null,
    license: null,
    failReason: null,
    createdAt: '2026-10-18T12:00:00.000Z',
    ...overrides,
  };
}
