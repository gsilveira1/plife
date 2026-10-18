/**
 * Section 15.7 and review finding R-A15: a media file that does not load (CDN, CSP, or an empty offline
 * cache) goes to the log and to the PWA telemetry, one time for each URL. The event has the media kind
 * and the file role only: no URL, no exercise name, no personal data.
 */
import type { MediaKind } from '@personallife/contracts';
import { peekContainer } from '../../services/container.ts';

export type MediaFileRole = 'thumb' | 'full' | 'poster' | 'video' | 'youtube-thumb';

const reported = new Set<string>();

export function reportMediaLoadFailure(url: string, kind: MediaKind, role: MediaFileRole): void {
  if (reported.has(url)) return;
  reported.add(url);
  console.warn('[media] a media file did not load', { kind, role });
  const container = peekContainer();
  if (!container) {
    console.warn('[media] no telemetry: the container is not booted');
    return;
  }
  container.telemetry.trackEvent('media.load_failed', { 'media.kind': kind, 'media.role': role });
}

/** Test support: forget the reported URLs. */
export function resetMediaFailureReports(): void {
  reported.clear();
}
