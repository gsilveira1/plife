import { describe, expect, it } from 'vitest';
import {
  buildObjectKey,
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
