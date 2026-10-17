import { forwardRef, useId, useState, type InputHTMLAttributes } from 'react';
import { cn } from '../utils/cn.ts';
import { t } from '../i18n/index.ts';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  /** Adds a show/hide toggle for password fields. */
  revealable?: boolean;
}

/** Labelled input with error and hint text wired through `aria-describedby`. */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, revealable = false, className, type = 'text', required, ...rest },
  ref,
) {
  const id = useId();
  const [revealed, setRevealed] = useState(false);
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy =
    [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;
  const effectiveType = revealable && type === 'password' && revealed ? 'text' : type;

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
            revealable && 'pr-12',
          )}
          {...rest}
        />
        {revealable && type === 'password' && (
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            aria-pressed={revealed}
            className="absolute inset-y-0 right-0 min-w-12 px-2 text-sm font-medium text-text-muted"
          >
            {revealed ? t('form.hidePassword') : t('form.showPassword')}
          </button>
        )}
      </div>
      {hint && !error && (
        <p id={hintId} className="text-sm text-text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
});
