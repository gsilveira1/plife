import { describe, expect, it } from 'vitest';
import { imageMedia, variantUrl, videoMedia, youtubeMedia } from '../fixtures.ts';
import { MEDIA_URL_PATTERN, SMALL_TOTAL_BYTES } from './config.ts';
import {
  exerciseOrder,
  isFastUnmetered,
  planPredownload,
  readConnection,
  type ConnectionInfo,
  type PlannerSheet,
} from './planner.ts';

const MB = 1024 * 1024;
const W_A = 'workout-a';
const W_B = 'workout-b';

/** Workout A: squat (image a, video va). Workout B: bench (image b, video vb) and the squat again. */
function sheet(videoBytes = 4 * MB): PlannerSheet {
  return {
    workouts: [
      {
        id: W_B,
        order: 1,
        items: [
          { exerciseId: 'bench', order: 0 },
          { exerciseId: 'squat', order: 1 },
        ],
      },
      { id: W_A, order: 0, items: [{ exerciseId: 'squat', order: 0 }] },
    ],
    exercises: [
      {
        id: 'squat',
        media: [imageMedia('a', { position: 0 }), videoMedia('c', { position: 1 }, videoBytes)],
      },
      {
        id: 'bench',
        media: [
          imageMedia('b', { position: 0 }),
          videoMedia('d', { position: 1 }, videoBytes),
          youtubeMedia('dQw4w9WgXcQ', { position: 2 }),
        ],
      },
    ],
  };
}

const WIFI: ConnectionInfo = { supported: true, effectiveType: '4g', type: 'wifi' };
const CELLULAR: ConnectionInfo = { supported: true, effectiveType: '4g', type: 'cellular' };
const NO_API: ConnectionInfo = { supported: false };

const urls = (plan: { assets: Array<{ url: string }> }) => plan.assets.map((a) => a.url);

describe('readConnection and isFastUnmetered', () => {
  it('reads the Network Information API, or reports that it is missing', () => {
    expect(readConnection({})).toEqual({ supported: false });
    expect(readConnection(undefined)).toEqual({ supported: false });
    expect(readConnection({ connection: { effectiveType: '4g', saveData: false } })).toMatchObject({
      supported: true,
      effectiveType: '4g',
      saveData: false,
    });
  });

  it('accepts only a fast connection without data saver, metering, or cellular type', () => {
    expect(isFastUnmetered(WIFI)).toBe(true);
    expect(isFastUnmetered({ supported: true, effectiveType: '4g' })).toBe(true);
    expect(isFastUnmetered(CELLULAR)).toBe(false);
    expect(isFastUnmetered({ ...WIFI, saveData: true })).toBe(false);
    expect(isFastUnmetered({ ...WIFI, metered: true })).toBe(false);
    expect(isFastUnmetered({ ...WIFI, effectiveType: '3g' })).toBe(false);
    expect(isFastUnmetered(NO_API)).toBe(false);
  });
});

describe('exerciseOrder', () => {
  it('puts the workout of the day first and lists each exercise once', () => {
    expect(exerciseOrder(sheet(), W_B)).toEqual([
      { exerciseId: 'bench', ofWorkoutOfDay: true },
      { exerciseId: 'squat', ofWorkoutOfDay: true },
    ]);
    expect(exerciseOrder(sheet(), W_A)).toEqual([
      { exerciseId: 'squat', ofWorkoutOfDay: true },
      { exerciseId: 'bench', ofWorkoutOfDay: false },
    ]);
  });

  it('follows the workout order when there is no workout of the day', () => {
    expect(exerciseOrder(sheet(), null).map((e) => e.ofWorkoutOfDay)).toEqual([false, false]);
    expect(exerciseOrder(sheet(), null)[0]?.exerciseId).toBe('squat');
  });
});

describe('planPredownload', () => {
  it('takes the thumbnails, images, and posters always, and the videos of the workout of the day always', () => {
    const plan = planPredownload(sheet(), { workoutOfDayId: W_A, connection: CELLULAR });
    expect(urls(plan)).toEqual([
      variantUrl('a', 'thumb'),
      variantUrl('a', 'full'),
      variantUrl('c', 'poster'),
      variantUrl('c', 'video'),
      variantUrl('b', 'thumb'),
      variantUrl('b', 'full'),
      variantUrl('d', 'poster'),
    ]);
    expect(plan.skipped.map((a) => a.url)).toEqual([variantUrl('d', 'video')]);
    expect(plan.overBudget).toEqual([]);
  });

  it('takes the other videos on a fast connection that is not metered', () => {
    const plan = planPredownload(sheet(), { workoutOfDayId: W_A, connection: WIFI });
    expect(urls(plan)).toContain(variantUrl('d', 'video'));
    expect(urls(plan).at(-1)).toBe(variantUrl('d', 'video'));
    expect(plan.skipped).toEqual([]);
  });

  it('skips the other videos with the data saver or a slow connection', () => {
    for (const connection of [
      { ...WIFI, saveData: true },
      { ...WIFI, effectiveType: '3g' },
    ]) {
      const plan = planPredownload(sheet(), { workoutOfDayId: W_A, connection });
      expect(urls(plan)).not.toContain(variantUrl('d', 'video'));
    }
  });

  it('without the API (iPhone), takes all videos when the total is below 50 MB', () => {
    const small = planPredownload(sheet(4 * MB), { workoutOfDayId: W_A, connection: NO_API });
    expect(urls(small)).toContain(variantUrl('d', 'video'));
    expect(small.totalBytes).toBeLessThan(SMALL_TOTAL_BYTES);
  });

  it('without the API (iPhone), skips the other videos when the total is 50 MB or more', () => {
    const large = planPredownload(sheet(30 * MB), { workoutOfDayId: W_A, connection: NO_API });
    expect(urls(large)).toContain(variantUrl('c', 'video'));
    expect(urls(large)).not.toContain(variantUrl('d', 'video'));
    expect(large.totalBytes).toBeGreaterThanOrEqual(SMALL_TOTAL_BYTES);
  });

  it('without the API (iPhone), counts only the videos for the 50 MB rule, not the images (R-W14)', () => {
    const heavyImages: PlannerSheet = {
      ...sheet(4 * MB),
      exercises: sheet(4 * MB).exercises.map((exercise) => ({
        ...exercise,
        media: exercise.media.map((item) =>
          item.kind === 'IMAGE'
            ? imageMedia(
                exercise.id === 'squat' ? 'a' : 'b',
                { id: item.id, position: item.position },
                { thumb: MB, full: 40 * MB },
              )
            : item,
        ),
      })),
    };
    const plan = planPredownload(heavyImages, { workoutOfDayId: W_A, connection: NO_API });
    expect(plan.totalBytes).toBeGreaterThanOrEqual(SMALL_TOTAL_BYTES);
    expect(urls(plan)).toContain(variantUrl('d', 'video'));
  });

  it('takes all videos with "Baixar tudo agora", whatever the connection', () => {
    const plan = planPredownload(sheet(30 * MB), {
      workoutOfDayId: W_A,
      connection: CELLULAR,
      force: true,
    });
    expect(urls(plan)).toContain(variantUrl('d', 'video'));
  });

  it('never stores YouTube items and counts a shared file once', () => {
    const shared = sheet();
    const squat = shared.exercises[0]!;
    const twin = { id: 'twin', media: squat.media };
    const withTwin: PlannerSheet = {
      workouts: [
        ...shared.workouts,
        { id: 'w-c', order: 2, items: [{ exerciseId: 'twin', order: 0 }] },
      ],
      exercises: [...shared.exercises, twin],
    };
    const plan = planPredownload(withTwin, { workoutOfDayId: W_A, connection: WIFI });
    expect(urls(plan).filter((u) => u === variantUrl('a', 'thumb'))).toHaveLength(1);
    expect(urls(plan).some((u) => u.includes('youtube') || u.includes('ytimg'))).toBe(false);
    expect(plan.sheetUrls.size).toBe(urls(plan).length);
  });

  it('keeps the total below the cache budget and skips the files after it', () => {
    const plan = planPredownload(sheet(4 * MB), {
      workoutOfDayId: W_A,
      connection: WIFI,
      budgetBytes: 5 * MB,
    });
    const used = plan.assets.reduce((sum, a) => sum + a.bytes, 0);
    expect(used).toBeLessThanOrEqual(5 * MB);
    expect(urls(plan)).toContain(variantUrl('c', 'video'));
    expect(plan.skipped.map((a) => a.url)).toEqual([variantUrl('d', 'video')]);
    // R-W6: the plan tells the files over the budget from the optional videos.
    expect(plan.overBudget.map((a) => a.url)).toEqual([variantUrl('d', 'video')]);
    // The skipped files still belong to the sheet: the cache cleanup keeps them.
    expect(plan.sheetUrls.has(variantUrl('d', 'video'))).toBe(true);
  });

  it('gives an empty plan for a sheet without media', () => {
    const plan = planPredownload(
      { workouts: [{ id: W_A, order: 0, items: [] }], exercises: [] },
      { workoutOfDayId: W_A, connection: WIFI },
    );
    expect(plan).toEqual({
      assets: [],
      skipped: [],
      overBudget: [],
      sheetUrls: new Set(),
      totalBytes: 0,
    });
  });
});

describe('MEDIA_URL_PATTERN', () => {
  it('matches the public media keys on any host and nothing else', () => {
    expect(MEDIA_URL_PATTERN.test(variantUrl('a', 'thumb'))).toBe(true);
    expect(MEDIA_URL_PATTERN.test(variantUrl('a', 'video'))).toBe(true);
    expect(
      MEDIA_URL_PATTERN.test(
        `http://localhost:3000/v1/media/local/public/ex/${'f'.repeat(64)}/poster.webp`,
      ),
    ).toBe(true);
    expect(MEDIA_URL_PATTERN.test('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')).toBe(false);
    expect(MEDIA_URL_PATTERN.test(`https://cdn.test/ex/${'f'.repeat(64)}/video.webp`)).toBe(false);
    expect(MEDIA_URL_PATTERN.test(`https://cdn.test/ex/${'f'.repeat(63)}/thumb.webp`)).toBe(false);
  });
});
