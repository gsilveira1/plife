import { mediaDisabledText } from './labels.ts';

/**
 * Patch 2: the notice of `MEDIA_DISABLED` (503). The media is off in this environment (preview apps), so
 * the screen shows a neutral status message in place of an error.
 */
export function MediaDisabledNotice() {
  return (
    <p
      role="status"
      data-media-disabled
      className="rounded-card bg-primary-soft p-3 text-sm text-primary-soft-fg"
    >
      {mediaDisabledText()}
    </p>
  );
}
