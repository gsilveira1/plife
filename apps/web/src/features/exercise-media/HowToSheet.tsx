import { REPDB_ATTRIBUTION } from '@personallife/contracts';
import { useEffect, useId, useRef } from 'react';
import { t } from '../../i18n/index.ts';
import { attributionsOf, type DisplayMedia } from './media.ts';
import { MediaViewer } from './MediaViewer.tsx';

/** The exercise fields that the sheet shows. `SheetWithExercises['exercises'][number]` has them. */
export interface HowToExercise {
  id: string;
  name: string;
  instructions: readonly string[];
  media: readonly DisplayMedia[];
  /** The fallback icon of a media file that does not load highlights this region (section 15.5). */
  primaryMuscles?: readonly string[] | null;
}

export interface HowToSheetProps {
  /** The exercise to show. Null closes the sheet. */
  exercise: HowToExercise | null;
  /** The note of the trainer for this exercise in the sheet (`WorkoutExercise.notes`). */
  notes?: string | null;
  onClose: () => void;
}

const REPDB_URL = 'https://repdb.co';

/**
 * R-W2 (WCAG 2.4.11): while the sheet is open, the browser keeps a focused control of the page above the
 * sheet when it scrolls the control into view. The sheet covers at most 60 % of the screen.
 */
const SHEET_SCROLL_PADDING = '60dvh';

function Credit({ text }: { text: string }) {
  if (text !== REPDB_ATTRIBUTION) return <span>{text}</span>;
  return (
    <a
      href={REPDB_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-text-muted underline"
    >
      {/* R-W16: the link opens a new window. The credit text itself stays in English (license term 2). */}
      {text} <span className="sr-only">{t('media.opensNewWindow')}</span>
    </a>
  );
}

/**
 * "Como fazer" bottom sheet (section 15.4): the media in focus, the steps, the note of the trainer, and the
 * credit of the platform media. It does not block the session: it has no backdrop, it covers at most 60 %
 * of the screen, and the page behind it stays usable (the rest timer and the set buttons).
 * Keyboard (R-W2): the sheet is not modal, so Tab does not stay inside it and the set buttons stay
 * reachable. The focus moves to the close button on open. Escape closes the sheet when the focus is in
 * the sheet or on the control that opened it. On close, the focus goes back to that control.
 */
export function HowToSheet({ exercise, notes, onClose }: HowToSheetProps) {
  const titleId = useId();
  const sheetRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const open = exercise !== null;

  useEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body ? active : null;
    openerRef.current = opener;
    const sheet = sheetRef.current;
    closeRef.current?.focus();
    const root = document.documentElement;
    const previousPadding = root.style.scrollPaddingBottom;
    root.style.scrollPaddingBottom = SHEET_SCROLL_PADDING;
    return () => {
      root.style.scrollPaddingBottom = previousPadding;
      openerRef.current = null;
      // Give the focus back only when it was in the sheet (now removed, so on body). A user who works
      // on the page behind the sheet keeps the focus there.
      const now = document.activeElement;
      const lost = now === null || now === document.body || sheet?.contains(now);
      if (lost && opener?.isConnected) opener.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const active = document.activeElement;
      const inSheet = sheetRef.current?.contains(active) ?? false;
      if (!inSheet && (active === null || active !== openerRef.current)) return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!exercise) return null;
  const credits = attributionsOf(exercise.media);
  const note = notes?.trim();

  return (
    <section
      ref={sheetRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      data-how-to-sheet
      className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[60dvh] w-full max-w-lg flex-col rounded-t-2xl border border-border bg-surface-raised text-text shadow-card"
    >
      <header className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <h2 id={titleId} className="text-lg font-semibold">
          {t('media.howToName', { name: exercise.name })}
        </h2>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label={t('a11y.closeDialog')}
          className="min-h-11 min-w-11 rounded-card text-xl leading-none"
        >
          ×
        </button>
      </header>
      <div className="flex flex-col gap-4 overflow-y-auto px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <MediaViewer
          key={exercise.id}
          media={exercise.media}
          exerciseName={exercise.name}
          primaryMuscles={exercise.primaryMuscles}
        />
        {exercise.instructions.length > 0 && (
          <section aria-labelledby={`${titleId}-steps`}>
            <h3 id={`${titleId}-steps`} className="mb-1 font-semibold">
              {t('media.steps')}
            </h3>
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              {exercise.instructions.map((step, index) => (
                <li key={index}>{step}</li>
              ))}
            </ol>
          </section>
        )}
        {note && (
          <section
            aria-labelledby={`${titleId}-note`}
            className="rounded-card border border-border bg-warning p-3 text-warning-fg"
          >
            <h3 id={`${titleId}-note`} className="text-sm font-semibold">
              {t('media.trainerNote')}
            </h3>
            <p className="text-base">{note}</p>
          </section>
        )}
        {credits.length > 0 && (
          <p className="text-xs text-text-muted" data-media-credit>
            <span className="sr-only">{t('media.credit')}: </span>
            {credits.map((text, index) => (
              <span key={text}>
                {index > 0 && ' · '}
                <Credit text={text} />
              </span>
            ))}
          </p>
        )}
      </div>
    </section>
  );
}
