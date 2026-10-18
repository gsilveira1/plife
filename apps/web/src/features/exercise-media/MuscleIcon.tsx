import { cn } from '../../utils/cn.ts';
import { bodyRegionOf, type BodyRegion } from './media.ts';

export interface MuscleIconProps {
  primaryMuscles?: readonly string[] | null;
  className?: string;
}

const ON = 'fill-primary';
// R-W12: `border` against `primary` gives 4.0:1 (light) and 3.6:1 (dark) for the three hues. The
// `border-strong` token gave only 1.47:1 to 2.72:1.
const OFF = 'fill-border';

function fillOf(part: Exclude<BodyRegion, 'full'>, region: BodyRegion): string {
  return region === 'full' || region === part ? ON : OFF;
}

/**
 * Fallback of the thumbnail (section 15.4): a body figure with the region of the first primary muscle
 * in the primary color. Decorative: the control that contains it has the accessible name.
 */
export function MuscleIcon({ primaryMuscles, className }: MuscleIconProps) {
  const region = bodyRegionOf(primaryMuscles);
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      data-region={region}
      className={cn('size-3/4', className)}
    >
      <circle cx="12" cy="3.5" r="2.5" className={fillOf('upper', region)} />
      <rect x="7.5" y="7" width="9" height="5" rx="1.5" className={fillOf('upper', region)} />
      <rect x="4" y="7.5" width="2.5" height="7" rx="1.25" className={fillOf('upper', region)} />
      <rect x="17.5" y="7.5" width="2.5" height="7" rx="1.25" className={fillOf('upper', region)} />
      <rect x="8" y="12.5" width="8" height="3" rx="1" className={fillOf('core', region)} />
      <rect x="8" y="16" width="3.5" height="7" rx="1.5" className={fillOf('lower', region)} />
      <rect x="12.5" y="16" width="3.5" height="7" rx="1.5" className={fillOf('lower', region)} />
    </svg>
  );
}
