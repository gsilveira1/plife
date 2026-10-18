/** pt-BR labels of the media manager: kinds, statuses, failure reasons, sizes, and errors. */
import type { MediaFailReason, MediaKind, MediaStatus } from '@personallife/contracts';
import { t, tError, type TranslationKey } from '../../i18n/index.ts';
import { isHttpError, isNetworkError } from '../../services/http.ts';
import { UploadError } from '../assessments/upload.ts';

export const kindLabel = (kind: MediaKind) => t(`media.kind${kind}` as TranslationKey);
export const statusLabel = (status: MediaStatus) => t(`media.status${status}` as TranslationKey);
export const failReasonLabel = (reason: MediaFailReason | null) =>
  t(`media.fail${reason ?? 'PROCESSING_ERROR'}` as TranslationKey);

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

/** Binary units, like the quota of the plans (section 15.3): "12,5 MB", "2 GB". */
export function formatBytes(bytes: number): string {
  const format = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  if (bytes >= GIB) return `${format(bytes / GIB)} GB`;
  return `${format(bytes / MIB)} MB`;
}

/**
 * Patch 2: the API answers 503 `MEDIA_DISABLED` when the media is off in this environment (preview apps).
 * It is not a failure of the user: the media screens show a notice in place of an error.
 */
export function isMediaDisabled(error: unknown): boolean {
  return isHttpError(error, 'MEDIA_DISABLED');
}

/** The pt-BR notice of `MEDIA_DISABLED`. */
export const mediaDisabledText = () => tError('MEDIA_DISABLED');

/** The pt-BR text of a failed upload or a failed API call. Null for an unknown error (report it). */
export function mediaErrorText(error: unknown): string | null {
  if (isHttpError(error)) {
    // `reason: "IN_FLIGHT"`: the tenant has too many items in PENDING or PROCESSING. It is not RN36.
    if (error.code === 'MEDIA_LIMIT_REACHED' && error.problem.reason === 'IN_FLIGHT') {
      return t('media.errorInFlight');
    }
    return tError(error.code);
  }
  if (error instanceof UploadError) {
    return error.reason === 'network'
      ? t('media.errorUploadNetwork')
      : t('media.errorUploadRejected');
  }
  if (isNetworkError(error)) return t('common.networkError');
  return null;
}
