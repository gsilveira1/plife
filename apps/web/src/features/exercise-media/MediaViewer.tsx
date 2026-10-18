import { youtubeEmbedUrl, youtubeThumbnailUrl } from '@personallife/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../i18n/index.ts';
import { PlayBadge } from './ExerciseMediaThumb.tsx';
import { useOnline, useReducedMotion } from './hooks.ts';
import {
  fullImageUrlOf,
  inDisplayOrder,
  isStartEndPair,
  mediaAlt,
  type DisplayMedia,
} from './media.ts';

/** Section 15.4: the two poses alternate every second, like a GIF. */
export const ALTERNATE_MS = 1000;

export interface MediaViewerProps {
  media: readonly DisplayMedia[];
  exerciseName: string;
}

const FRAME = 'w-full max-h-[40dvh] rounded-card bg-surface-sunken object-contain';

/** iOS starts a muted video only when the `muted` attribute is in the DOM; React sets only the property. */
function muteVideo(element: HTMLVideoElement | null): void {
  if (!element) return;
  element.muted = true;
  element.defaultMuted = true;
  element.setAttribute('muted', '');
}

/**
 * The muted looping video (section 15.4). R-W1 (WCAG 2.2.2): a visible button always pauses or plays the
 * motion. The page calls `play()` itself to know the result of the autoplay: when the browser blocks it
 * (iOS Low Power Mode, a data saver, an autoplay policy), the large play button shows on the poster.
 */
function VideoPlayer({ video, poster, alt }: { video: string; poster?: string; alt: string }) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLVideoElement | null>(null);
  const [started, setStarted] = useState(false);
  // With autoplay, the video plays until the browser says otherwise (a `pause` event or a refused `play()`).
  const [playing, setPlaying] = useState(!reduced);
  const [blocked, setBlocked] = useState(false);

  const play = useCallback(() => {
    const element = ref.current;
    if (!element) return;
    const blockedBy = (error: unknown) => {
      console.warn('[media] the video did not start', error);
      setBlocked(true);
      setPlaying(false);
    };
    try {
      const result = element.play();
      if (result && typeof result.then === 'function') {
        result.then(() => setBlocked(false), blockedBy);
      }
    } catch (error) {
      blockedBy(error);
    }
  }, []);

  useEffect(() => {
    if (!reduced) play();
  }, [reduced, play, video]);

  const start = () => {
    setStarted(true);
    play();
  };
  const showStart = !playing && (blocked || (reduced && !started));

  return (
    <div className="flex flex-col gap-1">
      <div className="relative">
        {/* Exercise videos have no sound (RN40): a caption track does not apply. */}
        <video
          ref={(element) => {
            ref.current = element;
            muteVideo(element);
          }}
          src={video}
          poster={poster}
          aria-label={alt}
          muted
          loop
          playsInline
          autoPlay={!reduced}
          controls={reduced && started}
          preload={reduced ? 'none' : 'metadata'}
          data-autoplay={!reduced}
          onPlay={() => {
            setPlaying(true);
            setBlocked(false);
          }}
          onPause={() => setPlaying(false)}
          className={FRAME}
        />
        {showStart && (
          <button
            type="button"
            onClick={start}
            aria-label={t('media.playVideo')}
            className="absolute inset-0 flex items-center justify-center rounded-card"
          >
            <PlayBadge className="size-14" />
          </button>
        )}
      </div>
      {!showStart && (
        <button
          type="button"
          onClick={() => (playing ? ref.current?.pause() : start())}
          className="min-h-11 self-end rounded-card px-2 text-sm font-medium text-primary underline"
        >
          {playing ? t('media.pauseVideo') : t('media.playVideo')}
        </button>
      )}
    </div>
  );
}

function VideoSlide({ item, alt }: { item: DisplayMedia; alt: string }) {
  const video = item.variants?.video?.url;
  const poster = item.variants?.poster?.url;
  if (!video) return poster ? <img src={poster} alt={alt} className={FRAME} /> : null;
  return <VideoPlayer video={video} poster={poster} alt={alt} />;
}

function YoutubeSlide({ youtubeId, alt }: { youtubeId: string; alt: string }) {
  const online = useOnline();
  const [thumbFailed, setThumbFailed] = useState(false);
  if (online) {
    return (
      <iframe
        src={youtubeEmbedUrl(youtubeId)}
        title={alt}
        loading="lazy"
        // R-S4: the youtube-nocookie player needs scripts, its own origin (storage and postMessage), and
        // the presentation API (cast). No popups, no top navigation, no downloads, no forms.
        sandbox="allow-scripts allow-same-origin allow-presentation"
        // Only the features that the player uses. No sensors: an exercise video is not a 360 video.
        allow="encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        // The client page sends no referrer; the YouTube player needs the origin of the page.
        referrerPolicy="strict-origin-when-cross-origin"
        className="aspect-video w-full rounded-card bg-surface-sunken"
      />
    );
  }
  return (
    <div className="flex flex-col gap-2" data-youtube-offline>
      {!thumbFailed && (
        <img
          src={youtubeThumbnailUrl(youtubeId)}
          alt={alt}
          onError={() => setThumbFailed(true)}
          className="aspect-video w-full rounded-card bg-surface-sunken object-cover"
        />
      )}
      <p className="rounded-card bg-warning p-3 text-sm font-medium text-warning-fg">
        {t('media.youtubeOffline')}
      </p>
    </div>
  );
}

function MediaSlide({ item, exerciseName }: { item: DisplayMedia; exerciseName: string }) {
  const alt = mediaAlt(exerciseName, item.caption);
  let body = null;
  if (item.kind === 'IMAGE') {
    const url = fullImageUrlOf(item);
    body = url ? <img src={url} alt={alt} className={FRAME} /> : null;
  } else if (item.kind === 'VIDEO') {
    body = <VideoSlide item={item} alt={alt} />;
  } else if (item.kind === 'YOUTUBE' && item.youtubeId) {
    body = <YoutubeSlide youtubeId={item.youtubeId} alt={alt} />;
  }
  return (
    <figure className="flex flex-col gap-1">
      {body}
      {item.caption && (
        <figcaption className="text-center text-sm text-text-muted">{item.caption}</figcaption>
      )}
    </figure>
  );
}

/** Two poses that alternate every second. A button pauses the motion (WCAG 2.2.2). */
function AlternatingPair({ items, exerciseName }: { items: DisplayMedia[]; exerciseName: string }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const handle = setInterval(() => setIndex((current) => (current + 1) % 2), ALTERNATE_MS);
    return () => clearInterval(handle);
  }, [paused]);

  const ordered = inDisplayOrder(items);
  return (
    <figure data-media-alternating className="flex flex-col gap-2">
      <div className="relative">
        {ordered.map((item, i) => (
          <img
            key={item.id}
            src={fullImageUrlOf(item) ?? ''}
            alt={mediaAlt(exerciseName, item.caption)}
            hidden={i !== index}
            className={FRAME}
          />
        ))}
      </div>
      <figcaption className="flex items-center justify-between gap-2 text-sm text-text-muted">
        <span>{ordered[index]?.caption}</span>
        <button
          type="button"
          onClick={() => setPaused((value) => !value)}
          className="min-h-10 rounded-card px-2 font-medium text-primary underline"
        >
          {paused ? t('media.playAnimation') : t('media.pauseAnimation')}
        </button>
      </figcaption>
    </figure>
  );
}

/** Carousel with swipe (scroll snap) and buttons for the keyboard and the screen readers. */
function Carousel({ items, exerciseName }: { items: DisplayMedia[]; exerciseName: string }) {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);
  const total = items.length;

  const go = (next: number) => {
    const target = Math.min(total - 1, Math.max(0, next));
    setIndex(target);
    const track = trackRef.current;
    track?.scrollTo?.({ left: target * track.clientWidth, behavior: reduced ? 'auto' : 'smooth' });
  };

  const onScroll = () => {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;
    const current = Math.round(track.scrollLeft / track.clientWidth);
    if (current !== index) setIndex(current);
  };

  return (
    <section
      aria-roledescription={t('media.carouselRole')}
      aria-label={t('media.carousel')}
      className="flex flex-col gap-2"
    >
      <div
        ref={trackRef}
        onScroll={onScroll}
        className="flex snap-x snap-mandatory overflow-x-auto"
      >
        {items.map((item, i) => (
          <div
            key={item.id}
            role="group"
            aria-roledescription={t('media.slideRole')}
            aria-label={t('media.slideOf', { index: i + 1, total })}
            className="w-full shrink-0 snap-center"
          >
            <MediaSlide item={item} exerciseName={exerciseName} />
          </div>
        ))}
      </div>
      {total > 1 && (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => go(index - 1)}
            disabled={index === 0}
            aria-label={t('media.previous')}
            className="min-h-11 min-w-11 rounded-card border border-border-strong text-lg text-text disabled:opacity-40"
          >
            ‹
          </button>
          <p aria-live="polite" className="text-sm text-text-muted">
            {t('media.slideOf', { index: index + 1, total })}
          </p>
          <button
            type="button"
            onClick={() => go(index + 1)}
            disabled={index === total - 1}
            aria-label={t('media.next')}
            className="min-h-11 min-w-11 rounded-card border border-border-strong text-lg text-text disabled:opacity-40"
          >
            ›
          </button>
        </div>
      )}
    </section>
  );
}

/**
 * The media in focus of the "Como fazer" sheet (section 15.4): a muted looping video, an image carousel,
 * or the start and end poses that alternate. With reduced motion, nothing moves by itself.
 */
export function MediaViewer({ media, exerciseName }: MediaViewerProps) {
  const reduced = useReducedMotion();
  const items = inDisplayOrder(media);
  if (items.length === 0) return null;
  if (!reduced && isStartEndPair(items)) {
    return <AlternatingPair items={items} exerciseName={exerciseName} />;
  }
  return <Carousel items={items} exerciseName={exerciseName} />;
}
