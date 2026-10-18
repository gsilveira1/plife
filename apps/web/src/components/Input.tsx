import { forwardRef, useId, useState, type InputHTMLAttributes } from 'react';
import { cn } from '../utils/cn.ts';
import { t } from '../i18n/index.ts';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  error?: string | undefined;
  /** A help text. By default an error replaces it. */
  hint?: string | undefined;
  /**
   * The hint stays visible next to an error, and `aria-describedby` links both (for example, the rules of
   * a new password: requirement 11 of the patch 2 review).
   */
  persistentHint?: boolean;
  /** Adds a show/hide toggle for password fields. */
  revealable?: boolean;
}

/** The eye icon of the reveal toggle. `crossed` shows the state "the password is visible". */
function EyeIcon({ crossed }: { crossed: boolean }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      className="size-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {crossed && <path d="M4 4l16 16" />}
    </svg>
  );
}

/**
 * Labelled input with error and hint text wired through `aria-describedby`.
 * P2-W16 (patch 2, wave C): the show/hide button has one fixed name ("Mostrar senha") and tells its state
 * with `aria-pressed`. A name that changes together with `aria-pressed` announces the opposite state.
 * The button is a 48 px target, and the focus stays on it after a press.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    label,
    error,
    hint,
    persistentHint = false,
    revealable = false,
    className,
    type = 'text',
    required,
    ...rest
  },
  ref,
) {
  const id = useId();
  const [revealed, setRevealed] = useState(false);
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const showHint = Boolean(hint) && (persistentHint || !error);
  // Only the texts that the page shows are in the description.
  const describedBy =
    [error ? errorId : null, showHint ? hintId : null].filter(Boolean).join(' ') || undefined;
  const canReveal = revealable && type === 'password';
  const effectiveType = canReveal && revealed ? 'text' : type;

  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label
        htmlFor={id}
        className={cn(
          'text-sm font-medium text-text',
          required && "after:ml-0.5 after:text-danger after:content-['*']",
        )}
      >
        {label}
      </label>
      <div className="relative">
        <input
          ref={ref}
          id={id}
          type={effectiveType}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'min-h-12 w-full rounded-card border bg-surface-raised px-3 text-base text-text placeholder:text-text-muted',
            error ? 'border-danger' : 'border-border-strong',
            canReveal && 'pr-14',
          )}
          {...rest}
        />
        {canReveal && (
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            aria-pressed={revealed}
            aria-label={t('form.showPassword')}
            className="absolute inset-y-0 right-0 inline-flex min-h-12 min-w-12 items-center justify-center rounded-card text-text-muted hover:text-text aria-pressed:text-primary"
          >
            <EyeIcon crossed={revealed} />
          </button>
        )}
      </div>
      {error && (
        <p id={errorId} className="text-sm text-danger">
          {error}
        </p>
      )}
      {showHint && (
        <p id={hintId} className="text-sm text-text-muted">
          {hint}
        </p>
      )}
    </div>
  );
});
