import { MEDIA_LIMITS, STORAGE_QUOTA_BYTES_BY_PLAN } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import { DomainError } from '../common/errors/domain-error';
import {
  assertFileSize,
  assertInFlightFree,
  assertMediaSlotFree,
  assertOrderMatches,
  assertQuota,
  fitsInQuota,
  nextPosition,
  quotaOf,
  uploadedSizeRefusal,
} from './exercise-media.rules';

function errorOf(fn: () => void): DomainError {
  try {
    fn();
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('expected a DomainError');
}

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

describe('R-S3: maximum of items in PENDING or PROCESSING for each tenant', () => {
  it('accepts an upload below the limit', () => {
    expect(() => assertInFlightFree(9, 10)).not.toThrow();
  });

  it('refuses at the limit with MEDIA_LIMIT_REACHED (409) and the reason IN_FLIGHT', () => {
    const error = errorOf(() => assertInFlightFree(10, 10));
    expect(error.code).toBe('MEDIA_LIMIT_REACHED');
    expect(error.status).toBe(409);
    expect(error.extensions).toEqual({ reason: 'IN_FLIGHT', limit: 10 });
  });
});

describe('RN36: maximum of 6 items for each exercise and owner', () => {
  it('accepts the sixth item', () => {
    expect(() => assertMediaSlotFree(5)).not.toThrow();
  });

  it('refuses the seventh item with MEDIA_LIMIT_REACHED (409) and the limit', () => {
    const error = errorOf(() => assertMediaSlotFree(6));
    expect(error.code).toBe('MEDIA_LIMIT_REACHED');
    expect(error.status).toBe(409);
    expect(error.extensions).toEqual({ limit: 6 });
  });
});

describe('RN40: size limit of each file', () => {
  it('accepts an image of 10 MB and a video of 60 MB', () => {
    expect(() => assertFileSize('image/jpeg', MEDIA_LIMITS.image.maxBytes)).not.toThrow();
    expect(() => assertFileSize('video/quicktime', MEDIA_LIMITS.video.maxBytes)).not.toThrow();
  });

  it('refuses an image larger than 10 MB and an empty file', () => {
    expect(errorOf(() => assertFileSize('image/gif', MEDIA_LIMITS.image.maxBytes + 1)).code).toBe(
      'VALIDATION_FAILED',
    );
    expect(errorOf(() => assertFileSize('video/mp4', 0)).status).toBe(400);
  });

  it('refuses a video larger than 60 MB', () => {
    expect(errorOf(() => assertFileSize('video/mp4', MEDIA_LIMITS.video.maxBytes + 1)).code).toBe(
      'VALIDATION_FAILED',
    );
  });
});

describe('section 15.3: storage quota of the plan', () => {
  it('uses the limit of the plan', () => {
    expect(quotaOf('FREE', 0).limitBytes).toBe(STORAGE_QUOTA_BYTES_BY_PLAN.FREE);
    expect(quotaOf('STUDIO', 5)).toEqual({
      plan: 'STUDIO',
      usedBytes: 5,
      limitBytes: STORAGE_QUOTA_BYTES_BY_PLAN.STUDIO,
    });
  });

  it('accepts a file that fills the quota exactly', () => {
    const quota = quotaOf('FREE', STORAGE_QUOTA_BYTES_BY_PLAN.FREE - 100);
    expect(fitsInQuota(quota, 100)).toBe(true);
    expect(() => assertQuota(quota, 100)).not.toThrow();
  });

  it('refuses one byte more with STORAGE_QUOTA_EXCEEDED (409) and the usage', () => {
    const quota = quotaOf('FREE', STORAGE_QUOTA_BYTES_BY_PLAN.FREE - 100);
    const error = errorOf(() => assertQuota(quota, 101));
    expect(error.code).toBe('STORAGE_QUOTA_EXCEEDED');
    expect(error.status).toBe(409);
    expect(error.extensions).toEqual({
      plan: 'FREE',
      limitBytes: STORAGE_QUOTA_BYTES_BY_PLAN.FREE,
      usedBytes: STORAGE_QUOTA_BYTES_BY_PLAN.FREE - 100,
    });
  });
});

describe('positions', () => {
  it('starts at 0 and continues after the last item', () => {
    expect(nextPosition(null)).toBe(0);
    expect(nextPosition(0)).toBe(1);
    expect(nextPosition(4)).toBe(5);
  });
});

describe('order validation', () => {
  it('accepts all the ids of the owner in any order', () => {
    expect(() => assertOrderMatches([C, A, B], [A, B, C])).not.toThrow();
  });

  it('refuses a missing id', () => {
    const error = errorOf(() => assertOrderMatches([A, B], [A, B, C]));
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.extensions['errors']).toEqual([
      { path: `ids:${C}`, message: 'Missing media item' },
    ]);
  });

  it('refuses an id of another owner or of another exercise', () => {
    const error = errorOf(() => assertOrderMatches([A, B, C], [A, B]));
    expect(error.extensions['errors']).toEqual([
      { path: `ids:${C}`, message: 'Unknown media item' },
    ]);
  });

  it('refuses a duplicate id', () => {
    const error = errorOf(() => assertOrderMatches([A, A], [A]));
    expect(error.extensions['errors']).toEqual([
      { path: 'ids', message: 'The ids must be unique' },
    ]);
  });
});

describe('size of the stored original', () => {
  it('accepts a file of the declared size or smaller', () => {
    expect(uploadedSizeRefusal('image/png', 1000, 1000)).toBeNull();
    expect(uploadedSizeRefusal('image/png', 1000, 900)).toBeNull();
  });

  it('refuses a file larger than the declared size or the limit, and an empty file', () => {
    expect(uploadedSizeRefusal('image/png', 1000, 1001)).toBe('TOO_LARGE');
    expect(
      uploadedSizeRefusal(
        'image/png',
        MEDIA_LIMITS.video.maxBytes,
        MEDIA_LIMITS.image.maxBytes + 1,
      ),
    ).toBe('TOO_LARGE');
    expect(uploadedSizeRefusal('video/mp4', 1000, 0)).toBe('EMPTY');
  });
});
