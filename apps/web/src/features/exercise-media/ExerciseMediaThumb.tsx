import { useState } from 'react';
import { cn } from '../../utils/cn.ts';
import { inDisplayOrder, mediaAlt, thumbSourceOf, type DisplayMedia } from './media.ts';
import { reportMediaLoadFailure, type MediaFileRole } from './mediaTelemetry.ts';
import { MuscleIcon } from './MuscleIcon.tsx';

export interface ExerciseMediaThumbProps {
  /** The media of the exercise. The thumbnail shows the first item in display order. */
  media: readonly DisplayMedia[];
  exerciseName: string;
  /** The fallback icon highlights the region of the first primary muscle. */
  primaryMuscles?: readonly string[] | null;
  size?: 'sm' | 'md' | 'lg';
  /** True when the exercise name is next to the thumbnail: the image gets an empty `alt`. */
  decorative?: boolean;
  className?: string;
}

const SIZE = { sm: 'size-10', md: 'size-14', lg: 'size-20' } as const;

/** The file that `thumbSourceOf` gives for each kind. */
const THUMB_ROLE: Record<DisplayMedia['kind'], MediaFileRole> = {
  IMAGE: 'thumb',
  VIDEO: 'poster',
  YOUTUBE: 'youtube-thumb',
};

/** A play triangle on a dark disc, for video and YouTube items. */
export function PlayBadge({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'absolute inset-0 m-auto flex size-6 items-center justify-center rounded-full bg-text/70',
        className,
      )}
    >
      <svg viewBox="0 0 12 12" focusable="false" className="ml-0.5 size-3 fill-surface">
        <path d="M2 1.5v9l8-4.5z" />
      </svg>
    </span>
  );
}

/**
 * Square thumbnail of an exercise (section 15.4): the first media (the poster with a play icon for a
 * video, the YouTube thumbnail for a link). Without media, or when the file does not load (offline with
 * an empty cache), the muscle-group icon fills the same square: there is never an empty space.
 */
export function ExerciseMediaThumb({
  media,
  exerciseName,
  primaryMuscles,
  size = 'md',
  decorative = false,
  className,
}: ExerciseMediaThumbProps) {
  const first = inDisplayOrder(media)[0];
  const source = first ? thumbSourceOf(first) : null;
  // The URL that failed to load. A new URL (new media) gets a new attempt without an effect.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = source !== null && failedUrl !== source.url;

  return (
    <span
      data-media-thumb={showImage ? 'image' : 'fallback'}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-card border border-border bg-surface-sunken',
        SIZE[size],
        className,
      )}
    >
      {showImage ? (
        <>
          <img
            src={source.url}
            alt={decorative ? '' : mediaAlt(exerciseName, first?.caption)}
            loading="lazy"
            decoding="async"
            onError={() => {
              if (first) reportMediaLoadFailure(source.url, first.kind, THUMB_ROLE[first.kind]);
              setFailedUrl(source.url);
            }}
            className="size-full object-cover"
          />
          {source.playable && <PlayBadge />}
        </>
      ) : (
        <MuscleIcon primaryMuscles={primaryMuscles} />
      )}
    </span>
  );
}
