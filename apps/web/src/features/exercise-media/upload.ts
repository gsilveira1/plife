/**
 * Upload of one exercise media file (section 15.3): the client checks (RN36, RN40), then
 * presign -> PUT -> complete. The worker checks the real bytes again; the client checks only save a
 * useless upload.
 */
import {
  ExerciseMediaContentType,
  MAX_MEDIA_PER_EXERCISE,
  MEDIA_LIMITS,
  maxBytesOfContentType,
  mediaKindOfContentType,
} from '@personallife/contracts';
import type { Interpolation, TranslationKey } from '../../i18n/index.ts';
import { putToSignedUrl } from '../assessments/upload.ts';
import type { ExerciseMediaApi } from './api.ts';

export interface MediaFileProblem {
  key: TranslationKey;
  values?: Interpolation;
}

const MIB = 1024 * 1024;
const mb = (bytes: number) => Math.round(bytes / MIB);

/** Reads the duration of a video file in the browser. Null when the browser cannot tell. */
export function readVideoDuration(file: File, timeoutMs = 5000): Promise<number | null> {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    const finish = (value: number | null) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    video.preload = 'metadata';
    video.onloadedmetadata = () => finish(Number.isFinite(video.duration) ? video.duration : null);
    video.onerror = () => finish(null);
    video.src = url;
  });
}

/**
 * The first rule that the file breaks, or null. `count` is the number of items in the owner list.
 * An unknown video duration passes: the worker checks it (RN40).
 */
export async function checkMediaFile(
  file: File,
  count: number,
  probeDuration: (file: File) => Promise<number | null> = readVideoDuration,
): Promise<MediaFileProblem | null> {
  if (count >= MAX_MEDIA_PER_EXERCISE) {
    return { key: 'media.errorLimit', values: { max: MAX_MEDIA_PER_EXERCISE } };
  }
  const type = ExerciseMediaContentType.safeParse(file.type);
  if (!type.success) return { key: 'media.errorType' };
  if (file.size === 0) return { key: 'media.errorEmpty' };
  const kind = mediaKindOfContentType(type.data);
  const max = maxBytesOfContentType(type.data);
  if (file.size > max) {
    return kind === 'IMAGE'
      ? { key: 'media.errorImageSize', values: { mb: mb(max) } }
      : { key: 'media.errorVideoSize', values: { mb: mb(max) } };
  }
  if (kind === 'VIDEO') {
    const seconds = await probeDuration(file);
    if (seconds !== null && seconds > MEDIA_LIMITS.video.maxDurationSec) {
      return {
        key: 'media.errorVideoLength',
        values: { seconds: MEDIA_LIMITS.video.maxDurationSec },
      };
    }
  }
  return null;
}

export interface UploadMediaOptions {
  caption?: string;
  onProgress?: (percent: number) => void;
  /** Test seam: the XHR constructor of the PUT. */
  xhr?: () => XMLHttpRequest;
  /** Called when the PENDING item of a failed PUT cannot be deleted (the caller reports it). */
  onDiscardError?: (error: unknown) => void;
}

/**
 * R-A3: a failed PUT leaves a PENDING item that holds quota and an RN36 slot until the sweep. Delete it.
 * A failed delete does not hide the upload error: it goes to the log and to `onDiscardError`.
 */
async function discardPending(
  api: ExerciseMediaApi,
  exerciseId: string,
  mediaId: string,
  onDiscardError: ((error: unknown) => void) | undefined,
): Promise<void> {
  try {
    await api.remove(exerciseId, mediaId);
  } catch (error) {
    console.warn('[media] cannot delete the PENDING item of a failed upload', { mediaId });
    onDiscardError?.(error);
  }
}

/** presign -> PUT -> complete. Returns the id of the new item (PENDING, then PROCESSING). */
export async function uploadExerciseMedia(
  api: ExerciseMediaApi,
  exerciseId: string,
  file: File,
  options: UploadMediaOptions = {},
): Promise<string> {
  const contentType = ExerciseMediaContentType.parse(file.type);
  const caption = options.caption?.trim();
  const target = await api.createUpload(exerciseId, {
    contentType,
    sizeBytes: file.size,
    ...(caption ? { caption } : {}),
    rightsConfirmed: true,
  });
  try {
    await putToSignedUrl(target, file, options.onProgress, options.xhr);
  } catch (error) {
    await discardPending(api, exerciseId, target.mediaId, options.onDiscardError);
    throw error;
  }
  await api.complete(exerciseId, target.mediaId);
  return target.mediaId;
}
