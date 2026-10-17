import { randomUUID } from 'node:crypto';
import type { CreateUploadRequest } from '@personallife/contracts';

export type MediaPurpose = CreateUploadRequest['purpose'];
export type MediaContentType = CreateUploadRequest['contentType'];

/** File extension of each accepted content type. */
export const EXTENSION_BY_CONTENT_TYPE: Record<MediaContentType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
};

/**
 * Review S7: the content types that each purpose accepts. `EXERCISE_MEDIA` stays in the frozen contract
 * enum (a removal is not additive), but no module uses it, so the API accepts no type for it.
 */
export const CONTENT_TYPES_BY_PURPOSE: Record<MediaPurpose, readonly MediaContentType[]> = {
  POSTURE_PHOTO: ['image/jpeg', 'image/png', 'image/webp'],
  EXERCISE_MEDIA: [],
};

/** The reason to refuse an upload of this purpose and type, as a validation error item. Null when it is allowed. */
export function uploadRefusal(
  purpose: MediaPurpose,
  contentType: MediaContentType,
): { path: 'purpose' | 'contentType'; message: string } | null {
  const allowed = CONTENT_TYPES_BY_PURPOSE[purpose];
  if (allowed.length === 0)
    return { path: 'purpose', message: `Uploads of purpose ${purpose} are not enabled` };
  if (!allowed.includes(contentType))
    return {
      path: 'contentType',
      message: `Purpose ${purpose} accepts only ${allowed.join(', ')}`,
    };
  return null;
}

const CONTENT_TYPE_BY_EXTENSION: Record<string, MediaContentType> = Object.fromEntries(
  Object.entries(EXTENSION_BY_CONTENT_TYPE).map(([type, ext]) => [ext, type as MediaContentType]),
);

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** `tenants/<tenantId>/<purpose>/<uuid>.<ext>`. The only key shape the API accepts, so a key never walks the file system. */
export const OBJECT_KEY_PATTERN = new RegExp(
  `^tenants/(${UUID})/(POSTURE_PHOTO|EXERCISE_MEDIA)/(${UUID})\\.(jpg|png|webp|mp4)$`,
);

export interface ParsedObjectKey {
  tenantId: string;
  purpose: MediaPurpose;
  objectId: string;
  extension: string;
  contentType: MediaContentType;
}

export function parseObjectKey(key: string): ParsedObjectKey | null {
  const match = OBJECT_KEY_PATTERN.exec(key);
  if (!match) return null;
  const [, tenantId, purpose, objectId, extension] = match;
  const contentType = CONTENT_TYPE_BY_EXTENSION[extension!];
  if (!tenantId || !purpose || !objectId || !extension || !contentType) return null;
  return { tenantId, purpose: purpose as MediaPurpose, objectId, extension, contentType };
}

export function buildObjectKey(
  tenantId: string,
  purpose: MediaPurpose,
  contentType: MediaContentType,
): string {
  return `tenants/${tenantId}/${purpose}/${randomUUID()}.${EXTENSION_BY_CONTENT_TYPE[contentType]}`;
}

/** True when the key has the valid shape, belongs to the tenant and to the purpose, and has a type of the purpose. */
export function keyBelongsTo(key: string, tenantId: string, purpose: MediaPurpose): boolean {
  const parsed = parseObjectKey(key);
  return (
    parsed !== null &&
    parsed.tenantId === tenantId &&
    parsed.purpose === purpose &&
    uploadRefusal(purpose, parsed.contentType) === null
  );
}
