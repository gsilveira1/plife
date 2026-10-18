import { metrics } from '@opentelemetry/api';
import type { MediaKind, MediaOwner } from '@personallife/contracts';

/**
 * Telemetry of the exercise media API (section 15.7). The attributes hold only the owner type, the kind,
 * the outcome, and a reason code: no tenant id, no user id, no file name (RC05).
 */
const meter = metrics.getMeter('personallife-api');

const uploads = meter.createCounter('personallife.exercise_media.uploads', {
  description:
    'Exercise media requests by outcome: requested (upload URL issued), completed (sent to processing or YouTube item added), refused (with a reason code)',
});

const enqueueFailures = meter.createCounter('personallife.exercise_media.enqueue_failures', {
  description: 'Confirmed uploads that the API could not send to the media.process queue',
});

const rawDeleteFailures = meter.createCounter('personallife.exercise_media.raw_delete_failures', {
  description:
    'Deleted items that were not READY whose raw original the API could not delete (the worker sweep retries)',
});

const brokenVariants = meter.createCounter('personallife.exercise_media.broken_variants', {
  description: 'READY items with variants that are not valid (not shown to the client)',
});

export type UploadOutcome = 'requested' | 'completed' | 'refused';

export interface UploadEvent {
  owner: MediaOwner;
  outcome: UploadOutcome;
  kind?: MediaKind;
  /** An `ErrorCode` or a `MediaFailReason` code. Only for `refused`. */
  reason?: string;
}

export const exerciseMediaMetrics = {
  upload(event: UploadEvent): void {
    uploads.add(1, {
      'media.owner': event.owner,
      'media.outcome': event.outcome,
      ...(event.kind ? { 'media.kind': event.kind } : {}),
      ...(event.reason ? { 'media.reason': event.reason } : {}),
    });
  },
  enqueueFailure(owner: MediaOwner): void {
    enqueueFailures.add(1, { 'media.owner': owner });
  },
  rawDeleteFailure(owner: MediaOwner): void {
    rawDeleteFailures.add(1, { 'media.owner': owner });
  },
  brokenVariants(count: number): void {
    if (count > 0) brokenVariants.add(count);
  },
};
