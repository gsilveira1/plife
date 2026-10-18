import { ExerciseMedia, ResolvedExerciseMedia } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import type { ExerciseMedia as ExerciseMediaRow } from '../generated/prisma/client';
import { publicMediaUrl } from '../media/media-keys';
import {
  hasBrokenVariants,
  isUsable,
  publicVariantsOf,
  resolveForClient,
  splitByOwner,
  toExerciseMediaDto,
  toListResponse,
} from './exercise-media.mapper';

const BASE = 'https://cdn.test/media';
const urlOf = (key: string) => publicMediaUrl(BASE, key);
const SHA = 'a'.repeat(64);
const TENANT = '00000000-0000-4000-8000-0000000000aa';
const EXERCISE = '00000000-0000-4000-8000-0000000000ee';

let counter = 0;
function row(overrides: Partial<ExerciseMediaRow> = {}): ExerciseMediaRow {
  counter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    tenantId: TENANT,
    exerciseId: EXERCISE,
    kind: 'IMAGE',
    status: 'READY',
    position: 0,
    rawKey: null,
    sha256: SHA,
    variants: {
      thumb: { key: `ex/${SHA}/thumb.webp`, width: 320, height: 320, bytes: 1000 },
      full: { key: `ex/${SHA}/full.webp`, width: 960, height: 960, bytes: 5000 },
    },
    bytes: 6000,
    durationSec: null,
    youtubeId: null,
    caption: 'Posição inicial',
    source: null,
    license: null,
    sourceCommit: null,
    attribution: null,
    failReason: null,
    createdById: null,
    createdAt: new Date('2026-10-18T10:00:00.000Z'),
    updatedAt: new Date('2026-10-18T10:00:00.000Z'),
    processedAt: new Date('2026-10-18T10:01:00.000Z'),
    deletedAt: null,
    ...overrides,
  };
}

describe('toExerciseMediaDto', () => {
  it('maps a READY tenant image with public URLs and passes the contract', () => {
    const dto = toExerciseMediaDto(row(), urlOf);
    expect(dto.owner).toBe('TENANT');
    expect(dto.variants?.thumb?.url).toBe(`${BASE}/ex/${SHA}/thumb.webp`);
    expect(dto.variants?.full).toEqual({
      url: `${BASE}/ex/${SHA}/full.webp`,
      width: 960,
      height: 960,
      bytes: 5000,
    });
    expect(ExerciseMedia.safeParse(dto).success).toBe(true);
  });

  it('gives no variants before READY and maps an unknown fail reason to PROCESSING_ERROR', () => {
    const pending = toExerciseMediaDto(row({ status: 'PENDING' }), urlOf);
    expect(pending.variants).toBeNull();
    const failed = toExerciseMediaDto(row({ status: 'FAILED', failReason: 'boom' }), urlOf);
    expect(failed.failReason).toBe('PROCESSING_ERROR');
    expect(ExerciseMedia.safeParse(failed).success).toBe(true);
  });

  it('marks a platform row and keeps its credit', () => {
    const dto = toExerciseMediaDto(
      row({ tenantId: null, attribution: 'Exercise data by RepDB (repdb.co)' }),
      urlOf,
    );
    expect(dto.owner).toBe('PLATFORM');
    expect(dto.attribution).toBe('Exercise data by RepDB (repdb.co)');
  });
});

describe('publicVariantsOf', () => {
  it('gives null for invalid JSON and for a key outside the public bucket', () => {
    expect(publicVariantsOf({ thumb: { key: 'x' } }, urlOf)).toBeNull();
    expect(
      publicVariantsOf(
        { thumb: { key: 'tenants/evil.webp', width: 1, height: 1, bytes: 1 } },
        urlOf,
      ),
    ).toBeNull();
    expect(publicVariantsOf(null, urlOf)).toBeNull();
  });

  it('marks a READY image with broken variants as not usable', () => {
    const dto = toExerciseMediaDto(row({ variants: { thumb: { key: 'bad' } } }), urlOf);
    expect(hasBrokenVariants(dto)).toBe(true);
    expect(isUsable(dto)).toBe(false);
  });
});

describe('RN38 in the mapper', () => {
  const youtube = (overrides: Partial<ExerciseMediaRow> = {}) =>
    row({
      kind: 'YOUTUBE',
      youtubeId: 'dQw4w9WgXcQ',
      variants: null,
      sha256: null,
      bytes: 0,
      ...overrides,
    });

  it('shows the tenant list when it has a READY item, never mixed with the platform list', () => {
    const dtos = [
      row({ tenantId: null, position: 0 }),
      youtube({ position: 1 }),
      row({ position: 0, status: 'PROCESSING' }),
    ].map((item) => toExerciseMediaDto(item, urlOf));
    const resolved = resolveForClient(splitByOwner(dtos));
    expect(resolved).toHaveLength(1);
    expect(resolved[0]?.youtubeId).toBe('dQw4w9WgXcQ');
    expect(resolved.every((item) => ResolvedExerciseMedia.safeParse(item).success)).toBe(true);
    expect(toListResponse(splitByOwner(dtos)).visibleOwner).toBe('TENANT');
  });

  it('falls back to the platform list when the tenant has no usable READY item', () => {
    const dtos = [
      row({ tenantId: null, position: 1, caption: 'Posição final' }),
      row({ tenantId: null, position: 0, caption: 'Posição inicial' }),
      row({ status: 'FAILED', failReason: 'TOO_LARGE' }),
      row({ variants: { thumb: { key: 'bad' } } }),
    ].map((item) => toExerciseMediaDto(item, urlOf));
    const lists = splitByOwner(dtos);
    expect(resolveForClient(lists).map((item) => item.caption)).toEqual([
      'Posição inicial',
      'Posição final',
    ]);
    const response = toListResponse(lists);
    expect(response.visibleOwner).toBe('PLATFORM');
    expect(response.tenant).toHaveLength(2);
  });

  it('gives an empty list and no owner when nothing is READY', () => {
    const dtos = [row({ status: 'PENDING' })].map((item) => toExerciseMediaDto(item, urlOf));
    expect(resolveForClient(splitByOwner(dtos))).toEqual([]);
    expect(toListResponse(splitByOwner(dtos)).visibleOwner).toBeNull();
  });

  it('keeps a maximum of 6 items, sorted by position', () => {
    const dtos = [6, 5, 4, 3, 2, 1, 0].map((position) =>
      toExerciseMediaDto(youtube({ position }), urlOf),
    );
    const resolved = resolveForClient(splitByOwner(dtos));
    expect(resolved.map((item) => item.position)).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
