import { describe, expect, it } from 'vitest';
import {
  compareMediaOrder,
  AddYoutubeMediaRequest,
  CreateExerciseMediaUploadRequest,
  Exercise,
  ExerciseForce,
  ExerciseMedia,
  LinkSheetResponse,
  MAX_MEDIA_PER_EXERCISE,
  MEDIA_LIMITS,
  MediaKind,
  MediaStatus,
  REPDB_ATTRIBUTION,
  REPDB_LICENSE,
  REPDB_SOURCE,
  ReorderExerciseMediaRequest,
  ResolvedExerciseMedia,
  SaveExerciseRequest,
  STORAGE_QUOTA_BYTES_BY_PLAN,
  TenantStorageUsage,
  maxBytesOfContentType,
  mediaKindOfContentType,
  parseYoutubeId,
  isUsableExerciseMedia,
  resolveExerciseMedia,
  resolveExerciseMediaWithOwner,
  resolveUsableExerciseMedia,
  toMediaFailReason,
  toPublicVariants,
  toResolvedExerciseMedia,
  variantsBytes,
  youtubeEmbedUrl,
  youtubeThumbnailUrl,
} from './index.js';
import type { MediaStatus as MediaStatusType, ResolvableMedia } from './index.js';

const MIB = 1024 * 1024;
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const VIDEO_ID = 'dQw4w9WgXcQ';

const item = (n: number, status: MediaStatusType, position: number): ResolvableMedia => ({
  id: ID(n),
  status,
  position,
});

describe('media enums and constants', () => {
  it('has the kinds, the states, and the RepDB force value', () => {
    expect(MediaKind.options).toEqual(['IMAGE', 'VIDEO', 'YOUTUBE']);
    expect(MediaStatus.options).toEqual(['PENDING', 'PROCESSING', 'READY', 'FAILED']);
    expect(ExerciseForce.options).toEqual(['PUSH', 'PULL', 'STATIC', 'DYNAMIC']);
  });

  it('has the RN36 and RN40 limits and the quota of each plan (binary units)', () => {
    expect(MAX_MEDIA_PER_EXERCISE).toBe(6);
    expect(MEDIA_LIMITS.image.maxBytes).toBe(10 * MIB);
    expect(MEDIA_LIMITS.video).toEqual({ maxBytes: 60 * MIB, maxDurationSec: 60 });
    expect(STORAGE_QUOTA_BYTES_BY_PLAN).toEqual({
      FREE: 200 * MIB,
      START: 2 * 1024 * MIB,
      PRO: 10 * 1024 * MIB,
      STUDIO: 50 * 1024 * MIB,
    });
  });

  it('has the RepDB license values of section 15.2.1', () => {
    expect(REPDB_SOURCE).toBe('repdb-free');
    expect(REPDB_LICENSE).toBe('RepDB Free Tier v1.0');
    expect(REPDB_ATTRIBUTION).toBe('Exercise data by RepDB (repdb.co)');
  });

  it('maps a content type to a kind and to a size limit', () => {
    expect(mediaKindOfContentType('image/gif')).toBe('IMAGE');
    expect(mediaKindOfContentType('video/quicktime')).toBe('VIDEO');
    expect(maxBytesOfContentType('image/webp')).toBe(10 * MIB);
    expect(maxBytesOfContentType('video/mp4')).toBe(60 * MIB);
  });

  it('maps an unknown stored fail reason to PROCESSING_ERROR', () => {
    expect(toMediaFailReason(null)).toBeNull();
    expect(toMediaFailReason('TOO_LONG')).toBe('TOO_LONG');
    expect(toMediaFailReason('ffmpeg exit 1')).toBe('PROCESSING_ERROR');
  });
});

describe('resolveExerciseMedia (RN38)', () => {
  it('gives the tenant list when it has a READY item, and never mixes the platform list', () => {
    const tenant = [item(1, 'READY', 1), item(2, 'PENDING', 0)];
    const platform = [item(10, 'READY', 0), item(11, 'READY', 1)];
    expect(resolveExerciseMedia(tenant, platform).map((m) => m.id)).toEqual([ID(1)]);
    expect(resolveExerciseMediaWithOwner(tenant, platform).owner).toBe('TENANT');
  });

  it('gives the platform list when the tenant list has no READY item', () => {
    const tenant = [item(1, 'PENDING', 0), item(2, 'PROCESSING', 1), item(3, 'FAILED', 2)];
    const platform = [item(11, 'READY', 1), item(10, 'READY', 0), item(12, 'FAILED', 2)];
    const result = resolveExerciseMediaWithOwner(tenant, platform);
    expect(result.owner).toBe('PLATFORM');
    expect(result.items.map((m) => m.id)).toEqual([ID(10), ID(11)]);
  });

  it('gives an empty list when no list has a READY item', () => {
    expect(resolveExerciseMediaWithOwner([], [])).toEqual({ owner: null, items: [] });
    expect(resolveExerciseMedia([item(1, 'FAILED', 0)], [item(2, 'PENDING', 0)])).toEqual([]);
  });

  it('sorts by position, then by id, and keeps a maximum of 6 items', () => {
    const tenant = [9, 8, 7, 6, 5, 4, 3, 2].map((n) => item(n, 'READY', n));
    tenant.push(item(20, 'READY', 2));
    const ids = resolveExerciseMedia(tenant, []).map((m) => m.id);
    expect(ids).toEqual([ID(2), ID(20), ID(3), ID(4), ID(5), ID(6)]);
  });

  it('does not change the input lists and keeps the item type', () => {
    const tenant = [
      { ...item(2, 'READY', 1), caption: 'b' },
      { ...item(1, 'READY', 0), caption: 'a' },
    ];
    const copy = structuredClone(tenant);
    const result = resolveExerciseMedia(tenant, []);
    expect(result.map((m) => m.caption)).toEqual(['a', 'b']);
    expect(tenant).toEqual(copy);
  });
});

describe('resolveUsableExerciseMedia (RN38 with the usable filter, review finding R-A11)', () => {
  const variants = {
    thumb: { url: 'https://cdn.test/ex/a/thumb.webp', width: 320, height: 320, bytes: 1 },
  };
  const media = (
    n: number,
    overrides: Partial<Parameters<typeof isUsableExerciseMedia>[0]> = {},
  ) => ({
    ...item(n, 'READY', 0),
    kind: 'IMAGE' as const,
    variants,
    youtubeId: null,
    ...overrides,
  });

  it('a READY image or video needs variants, and a READY YouTube item needs its id', () => {
    expect(isUsableExerciseMedia(media(1))).toBe(true);
    expect(isUsableExerciseMedia(media(1, { variants: null }))).toBe(false);
    expect(isUsableExerciseMedia(media(1, { status: 'PROCESSING' }))).toBe(false);
    expect(
      isUsableExerciseMedia(media(1, { kind: 'YOUTUBE', variants: null, youtubeId: VIDEO_ID })),
    ).toBe(true);
    expect(
      isUsableExerciseMedia(media(1, { kind: 'YOUTUBE', variants: null, youtubeId: null })),
    ).toBe(false);
  });

  it('gives the platform list when the READY tenant items are not usable', () => {
    const result = resolveUsableExerciseMedia([media(1, { variants: null })], [media(10)]);
    expect(result.owner).toBe('PLATFORM');
    expect(result.items.map((m) => m.id)).toEqual([ID(10)]);
  });
});

describe('variants', () => {
  const stored = {
    thumb: { key: 'ex/abc/thumb.webp', width: 320, height: 320, bytes: 1000 },
    full: { key: 'ex/abc/full.webp', width: 512, height: 512, bytes: 5000 },
  };

  it('converts the stored keys to public URLs and keeps the sizes', () => {
    const variants = toPublicVariants(stored, (key) => `https://cdn.test/${key}`);
    expect(variants).toEqual({
      thumb: { url: 'https://cdn.test/ex/abc/thumb.webp', width: 320, height: 320, bytes: 1000 },
      full: { url: 'https://cdn.test/ex/abc/full.webp', width: 512, height: 512, bytes: 5000 },
    });
    expect(Object.keys(variants)).not.toContain('video');
  });

  it('adds the bytes of all variants for the quota', () => {
    expect(variantsBytes(stored)).toBe(6000);
    expect(variantsBytes(null)).toBe(0);
    expect(variantsBytes({})).toBe(0);
  });
});

describe('parseYoutubeId', () => {
  it.each([
    `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    `https://youtube.com/watch?v=${VIDEO_ID}&t=30s`,
    `https://m.youtube.com/watch?feature=share&v=${VIDEO_ID}`,
    `http://www.youtube.com/watch?v=${VIDEO_ID}`,
    `https://youtu.be/${VIDEO_ID}`,
    `https://youtu.be/${VIDEO_ID}?si=abc`,
    `https://www.youtube.com/shorts/${VIDEO_ID}`,
    `https://www.youtube.com/embed/${VIDEO_ID}`,
    `https://www.youtube.com/live/${VIDEO_ID}`,
    `https://www.youtube-nocookie.com/embed/${VIDEO_ID}`,
    `  https://YOUTU.BE/${VIDEO_ID}  `,
  ])('accepts %s', (url) => {
    expect(parseYoutubeId(url)).toBe(VIDEO_ID);
  });

  it.each([
    'not a url',
    `https://vimeo.com/${VIDEO_ID}`,
    `https://youtube.com.evil.test/watch?v=${VIDEO_ID}`,
    `https://evilyoutube.com/watch?v=${VIDEO_ID}`,
    `https://youtube.com@evil.test/watch?v=${VIDEO_ID}`,
    `https://user:pass@youtube.com/watch?v=${VIDEO_ID}`,
    `https://youtube.com:8443/watch?v=${VIDEO_ID}`,
    `javascript:alert(1)//youtube.com/watch?v=${VIDEO_ID}`,
    `ftp://youtube.com/watch?v=${VIDEO_ID}`,
    'https://www.youtube.com/watch?v=short',
    `https://www.youtube.com/watch?v=${VIDEO_ID}x`,
    `https://www.youtube.com/channel/${VIDEO_ID}`,
    `https://youtu.be/${VIDEO_ID}/extra`,
    'https://www.youtube.com/watch',
  ])('refuses %s', (url) => {
    expect(parseYoutubeId(url)).toBeNull();
  });

  it('builds the nocookie embed URL and the thumbnail URL', () => {
    expect(youtubeEmbedUrl(VIDEO_ID)).toBe(`https://www.youtube-nocookie.com/embed/${VIDEO_ID}`);
    expect(youtubeThumbnailUrl(VIDEO_ID)).toBe(`https://i.ytimg.com/vi/${VIDEO_ID}/hqdefault.jpg`);
  });
});

describe('request DTOs of section 15.6', () => {
  const upload = (body: object) =>
    CreateExerciseMediaUploadRequest.safeParse({ rightsConfirmed: true, ...body });

  it('accepts an upload within the RN40 limits of its type', () => {
    expect(upload({ contentType: 'image/gif', sizeBytes: 10 * MIB }).success).toBe(true);
    expect(upload({ contentType: 'video/quicktime', sizeBytes: 60 * MIB }).success).toBe(true);
    expect(
      upload({ contentType: 'image/png', sizeBytes: 1, caption: ' Posição inicial ' }),
    ).toEqual({
      success: true,
      data: {
        contentType: 'image/png',
        sizeBytes: 1,
        caption: 'Posição inicial',
        rightsConfirmed: true,
      },
    });
  });

  it('refuses an image larger than 10 MB on the sizeBytes path', () => {
    const result = upload({ contentType: 'image/jpeg', sizeBytes: 10 * MIB + 1 });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['sizeBytes']);
  });

  it('refuses a video larger than 60 MB, an empty file, and other types', () => {
    expect(upload({ contentType: 'video/mp4', sizeBytes: 60 * MIB + 1 }).success).toBe(false);
    expect(upload({ contentType: 'video/mp4', sizeBytes: 0 }).success).toBe(false);
    expect(upload({ contentType: 'image/svg+xml', sizeBytes: 10 }).success).toBe(false);
    expect(
      upload({ contentType: 'image/png', sizeBytes: 10, caption: 'x'.repeat(121) }).success,
    ).toBe(false);
  });

  it('RN42: requires the confirmation of the rights to use the media', () => {
    const body = { contentType: 'image/png', sizeBytes: 10 };
    expect(CreateExerciseMediaUploadRequest.safeParse(body).success).toBe(false);
    expect(
      CreateExerciseMediaUploadRequest.safeParse({ ...body, rightsConfirmed: false }).success,
    ).toBe(false);
    expect(AddYoutubeMediaRequest.safeParse({ url: `https://youtu.be/${VIDEO_ID}` }).success).toBe(
      false,
    );
  });

  it('accepts only YouTube URLs', () => {
    const add = (url: string) => AddYoutubeMediaRequest.safeParse({ url, rightsConfirmed: true });
    expect(add(`https://youtu.be/${VIDEO_ID}`).success).toBe(true);
    expect(add(`https://vimeo.com/${VIDEO_ID}`).success).toBe(false);
  });

  it('accepts 1 to 6 unique ids for the order', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => ID(i + 1));
    expect(ReorderExerciseMediaRequest.safeParse({ ids: ids(6) }).success).toBe(true);
    expect(ReorderExerciseMediaRequest.safeParse({ ids: ids(7) }).success).toBe(false);
    expect(ReorderExerciseMediaRequest.safeParse({ ids: [] }).success).toBe(false);
    expect(ReorderExerciseMediaRequest.safeParse({ ids: [ID(1), ID(1)] }).success).toBe(false);
    expect(ReorderExerciseMediaRequest.safeParse({ ids: ['x'] }).success).toBe(false);
  });

  it('accepts a storage usage of more than 4 GB', () => {
    const usage = { usedBytes: 5 * 1024 * MIB, limitBytes: 50 * 1024 * MIB, plan: 'STUDIO' };
    expect(TenantStorageUsage.parse(usage)).toEqual(usage);
  });
});

describe('read DTOs', () => {
  const media = {
    id: ID(1),
    exerciseId: ID(2),
    owner: 'PLATFORM',
    tenantId: null,
    kind: 'IMAGE',
    status: 'READY',
    position: 0,
    variants: {
      thumb: { url: 'https://cdn.test/ex/a/thumb.webp', width: 320, height: 320, bytes: 10 },
    },
    durationSec: null,
    youtubeId: null,
    caption: 'Posição inicial',
    source: 'repdb-free',
    license: 'RepDB Free Tier v1.0',
    attribution: 'Exercise data by RepDB (repdb.co)',
    failReason: null,
    createdAt: '2026-10-18T10:00:00.000Z',
  } as const;

  it('parses a media item and gives the client page shape', () => {
    const parsed = ExerciseMedia.parse(media);
    const resolved = toResolvedExerciseMedia(parsed);
    expect(ResolvedExerciseMedia.parse(resolved)).toEqual({
      id: ID(1),
      kind: 'IMAGE',
      position: 0,
      variants: media.variants,
      durationSec: null,
      youtubeId: null,
      caption: 'Posição inicial',
      attribution: 'Exercise data by RepDB (repdb.co)',
    });
  });

  it('refuses a variant URL that is not http or https', () => {
    const bad = {
      ...media,
      variants: { thumb: { url: 'javascript:alert(1)', width: 1, height: 1, bytes: 1 } },
    };
    expect(ExerciseMedia.safeParse(bad).success).toBe(false);
  });

  it('gives defaults to the new exercise fields, so an old cached exercise still parses', () => {
    const old = {
      id: ID(3),
      tenantId: null,
      name: 'Agachamento livre',
      category: null,
      level: null,
      force: 'DYNAMIC',
      mechanic: null,
      equipment: null,
      primaryMuscles: [],
      secondaryMuscles: [],
      instructions: [],
      mediaUrl: null,
      source: null,
      sourceId: null,
      active: true,
      updatedAt: '2026-10-18T10:00:00.000Z',
    };
    expect(Exercise.parse(old)).toMatchObject({
      nameEn: null,
      description: null,
      tips: [],
      tags: [],
      met: null,
      isUnilateral: false,
    });
  });

  it('adds an empty media list to an exercise of an old link sheet', () => {
    const sheet = {
      id: ID(4),
      clientId: ID(5),
      trainerId: ID(6),
      name: 'Ficha',
      goal: null,
      status: 'ACTIVE',
      activatedAt: null,
      archivedAt: null,
      validUntil: null,
      copiedFromId: null,
      workouts: [],
      version: 1,
      createdAt: '2026-10-18T10:00:00.000Z',
      updatedAt: '2026-10-18T10:00:00.000Z',
      exercises: [
        {
          id: ID(3),
          name: 'Agachamento livre',
          equipment: null,
          primaryMuscles: [],
          instructions: [],
          mediaUrl: null,
        },
      ],
    };
    const parsed = LinkSheetResponse.parse({
      sheet,
      nextWorkoutId: null,
      openSession: null,
      recentSessions: [],
      entitlements: { POSTURE_ASSESSMENT: false, SKINFOLD_ASSESSMENT: false },
    });
    expect(parsed.sheet?.exercises[0]?.media).toEqual([]);
  });
});

describe('SaveExerciseRequest (patch 1 fields)', () => {
  it('keeps tips, tags, and isUnilateral undefined when the request does not send them', () => {
    const parsed = SaveExerciseRequest.parse({ name: 'Remada unilateral' });
    expect(parsed.tips).toBeUndefined();
    expect(parsed.tags).toBeUndefined();
    expect(parsed.isUnilateral).toBeUndefined();
  });

  it('accepts valid tips and tags and refuses bad tags and too many tips', () => {
    const save = (body: object) => SaveExerciseRequest.safeParse({ name: 'Remada', ...body });
    expect(save({ tips: ['Costas retas'], tags: ['knee_safe'], isUnilateral: true }).success).toBe(
      true,
    );
    expect(save({ tags: ['Knee Safe'] }).success).toBe(false);
    expect(save({ tags: ['x'.repeat(41)] }).success).toBe(false);
    expect(save({ tips: Array.from({ length: 21 }, () => 'dica') }).success).toBe(false);
    expect(save({ tips: [''] }).success).toBe(false);
  });
});

describe('SaveExerciseRequest (description, section 8.3)', () => {
  it('keeps the description undefined when the request does not send it', () => {
    expect(SaveExerciseRequest.parse({ name: 'Remada' }).description).toBeUndefined();
  });

  it('trims the description, accepts null, and refuses more than 2000 characters', () => {
    const save = (description: unknown) =>
      SaveExerciseRequest.safeParse({ name: 'Remada', description });
    expect(save('  Exercício de costas.  ')).toMatchObject({
      success: true,
      data: { description: 'Exercício de costas.' },
    });
    expect(save(null)).toMatchObject({ success: true, data: { description: null } });
    expect(save('x'.repeat(2000)).success).toBe(true);
    expect(save('x'.repeat(2001)).success).toBe(false);
    expect(save(42).success).toBe(false);
  });
});

describe('compareMediaOrder (RN38 tie rule, finding R-A12)', () => {
  it('sorts by position, then by id when two items have the same position', () => {
    const items = [
      { id: 'c', position: 1 },
      { id: 'b', position: 0 },
      { id: 'a', position: 1 },
      { id: 'a', position: 0 },
    ];
    expect([...items].sort(compareMediaOrder)).toEqual([
      { id: 'a', position: 0 },
      { id: 'b', position: 0 },
      { id: 'a', position: 1 },
      { id: 'c', position: 1 },
    ]);
    expect(compareMediaOrder({ id: 'x', position: 2 }, { id: 'x', position: 2 })).toBe(0);
  });
});
