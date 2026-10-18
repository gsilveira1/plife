import { describe, expect, it } from 'vitest';
import {
  assertKeyOfBucket,
  bucketOfKey,
  buildObjectKey,
  contentTypeOfKey,
  parsePublicMediaKey,
  parseRawMediaKey,
  publicMediaKey,
  publicMediaUrl,
  rawMediaKey,
  keyBelongsTo,
  OBJECT_KEY_PATTERN,
  parseObjectKey,
  uploadRefusal,
} from './media-keys';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
const OTHER = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62';

describe('media keys', () => {
  it('builds tenants/<tenantId>/<purpose>/<uuid>.<ext>', () => {
    const key = buildObjectKey(TENANT, 'POSTURE_PHOTO', 'image/jpeg');
    expect(key).toMatch(OBJECT_KEY_PATTERN);
    expect(key.startsWith(`tenants/${TENANT}/POSTURE_PHOTO/`)).toBe(true);
    expect(key.endsWith('.jpg')).toBe(true);
    expect(parseObjectKey(key)).toMatchObject({
      tenantId: TENANT,
      purpose: 'POSTURE_PHOTO',
      contentType: 'image/jpeg',
    });
    expect(buildObjectKey(TENANT, 'EXERCISE_MEDIA', 'video/mp4').endsWith('.mp4')).toBe(true);
  });

  it('checks the tenant and the purpose of a key', () => {
    const key = buildObjectKey(TENANT, 'POSTURE_PHOTO', 'image/png');
    expect(keyBelongsTo(key, TENANT, 'POSTURE_PHOTO')).toBe(true);
    expect(keyBelongsTo(key, OTHER, 'POSTURE_PHOTO')).toBe(false);
    expect(keyBelongsTo(key, TENANT, 'EXERCISE_MEDIA')).toBe(false);
  });

  it('rejects keys that are not the canonical shape (path traversal, other prefixes)', () => {
    expect(parseObjectKey(`tenants/${TENANT}/POSTURE_PHOTO/../../etc/passwd`)).toBeNull();
    expect(parseObjectKey(`tenants/${TENANT}/POSTURE_PHOTO/photo.jpg`)).toBeNull();
    expect(parseObjectKey(`/tenants/${TENANT}/POSTURE_PHOTO/${TENANT}.jpg`)).toBeNull();
    expect(parseObjectKey(`tenants/${TENANT}/OTHER/${TENANT}.jpg`)).toBeNull();
    expect(parseObjectKey(`tenants/${TENANT}/POSTURE_PHOTO/${TENANT}.exe`)).toBeNull();
  });

  it('S7: a POSTURE_PHOTO key with a video extension does not belong to the purpose', () => {
    const video = `tenants/${TENANT}/POSTURE_PHOTO/${OTHER}.mp4`;
    expect(parseObjectKey(video)).not.toBeNull();
    expect(keyBelongsTo(video, TENANT, 'POSTURE_PHOTO')).toBe(false);
  });

  it('S7: allows only image types for POSTURE_PHOTO and refuses EXERCISE_MEDIA', () => {
    expect(uploadRefusal('POSTURE_PHOTO', 'image/jpeg')).toBeNull();
    expect(uploadRefusal('POSTURE_PHOTO', 'image/png')).toBeNull();
    expect(uploadRefusal('POSTURE_PHOTO', 'image/webp')).toBeNull();
    expect(uploadRefusal('POSTURE_PHOTO', 'video/mp4')).toEqual({
      path: 'contentType',
      message: expect.stringContaining('POSTURE_PHOTO'),
    });
    expect(uploadRefusal('EXERCISE_MEDIA', 'image/jpeg')).toEqual({
      path: 'purpose',
      message: expect.stringContaining('EXERCISE_MEDIA'),
    });
  });
});

describe('exercise media keys (patch 1)', () => {
  const MEDIA = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f99';
  const SHA = 'a'.repeat(64);

  it('builds and parses the raw key of a tenant item and of a platform item', () => {
    const tenantKey = rawMediaKey(TENANT, MEDIA, 'video/quicktime');
    expect(tenantKey).toBe(`exercise-media/tenants/${TENANT}/${MEDIA}.mov`);
    expect(parseRawMediaKey(tenantKey)).toEqual({
      tenantId: TENANT,
      mediaId: MEDIA,
      extension: 'mov',
      contentType: 'video/quicktime',
    });
    const platformKey = rawMediaKey(null, MEDIA, 'image/gif');
    expect(platformKey).toBe(`exercise-media/platform/${MEDIA}.gif`);
    expect(parseRawMediaKey(platformKey)).toMatchObject({
      tenantId: null,
      contentType: 'image/gif',
    });
  });

  it('refuses a raw key with a bad id, and a bad tenant id or media id on build', () => {
    expect(parseRawMediaKey(`exercise-media/tenants/x/${MEDIA}.mp4`)).toBeNull();
    expect(parseRawMediaKey(`exercise-media/platform/${MEDIA}.exe`)).toBeNull();
    expect(parseRawMediaKey(`exercise-media/platform/../${MEDIA}.mp4`)).toBeNull();
    expect(() => rawMediaKey('../etc', MEDIA, 'image/png')).toThrow(
      'Invalid tenant id or media id',
    );
    expect(() => rawMediaKey(null, 'x', 'image/png')).toThrow('Invalid tenant id or media id');
  });

  it('builds the public key ex/<sha256>/<variant>.<ext> and its URL', () => {
    expect(publicMediaKey(SHA, 'thumb')).toBe(`ex/${SHA}/thumb.webp`);
    expect(publicMediaKey(SHA, 'full')).toBe(`ex/${SHA}/full.webp`);
    expect(publicMediaKey(SHA, 'poster')).toBe(`ex/${SHA}/poster.webp`);
    expect(publicMediaKey(SHA, 'video')).toBe(`ex/${SHA}/video.mp4`);
    expect(parsePublicMediaKey(`ex/${SHA}/video.mp4`)).toEqual({
      sha256: SHA,
      variant: 'video',
      contentType: 'video/mp4',
    });
    expect(publicMediaUrl('https://cdn.test/', `ex/${SHA}/thumb.webp`)).toBe(
      `https://cdn.test/ex/${SHA}/thumb.webp`,
    );
  });

  it('refuses a bad digest, a variant with the wrong extension, and a URL of a key that is not public', () => {
    expect(() => publicMediaKey('A'.repeat(64), 'thumb')).toThrow('Invalid SHA-256 digest');
    expect(() => publicMediaKey('abc', 'thumb')).toThrow('Invalid SHA-256 digest');
    expect(parsePublicMediaKey(`ex/${SHA}/thumb.mp4`)).toBeNull();
    expect(parsePublicMediaKey(`ex/${SHA}/video.webp`)).toBeNull();
    expect(() =>
      publicMediaUrl('https://cdn.test', buildObjectKey(TENANT, 'POSTURE_PHOTO', 'image/png')),
    ).toThrow('Invalid public media key');
  });

  it('gives each key shape exactly one bucket', () => {
    const privateKey = buildObjectKey(TENANT, 'POSTURE_PHOTO', 'image/png');
    const rawKey = rawMediaKey(TENANT, MEDIA, 'image/png');
    const publicKey = publicMediaKey(SHA, 'full');
    expect(bucketOfKey(privateKey)).toBe('private');
    expect(bucketOfKey(rawKey)).toBe('raw');
    expect(bucketOfKey(publicKey)).toBe('public');
    expect(bucketOfKey('../x')).toBeNull();
    expect(contentTypeOfKey('raw', rawKey)).toBe('image/png');
    expect(contentTypeOfKey('public', privateKey)).toBeNull();
    expect(() => assertKeyOfBucket('public', privateKey)).toThrow(
      'Invalid object key for the public bucket',
    );
    expect(() => assertKeyOfBucket('raw', rawKey)).not.toThrow();
  });
});
