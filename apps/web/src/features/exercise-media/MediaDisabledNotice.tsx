import { useEffect, useState } from 'react';
import { mediaDisabledText } from './labels.ts';

/** The time that a screen reader gets to register the empty region before the text arrives. */
const REGION_DELAY_MS = 100;

/**
 * Patch 2: the notice of `MEDIA_DISABLED` (503). The media is off in this environment (preview apps), so
 * the screen shows a neutral status message in place of an error.
 *
 * P2-W17 (WCAG 4.1.3): a screen reader reads a status region when its text changes, not always when the
 * page adds the region with its text. Thus the region renders empty first, and the text goes into it a
 * short time after the mount. `UploaderFeedback` keeps the region mounted and sets `active` on a 503.
 */
export function MediaDisabledNotice({ active = true }: { active?: boolean }) {
  const [registered, setRegistered] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setRegistered(true), REGION_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status" data-media-disabled-status>
      {active && registered && (
        <p
          data-media-disabled
          className="rounded-card bg-primary-soft p-3 text-sm text-primary-soft-fg"
        >
          {mediaDisabledText()}
        </p>
      )}
    </div>
  );
}
