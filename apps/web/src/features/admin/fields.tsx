import {
  useId,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '../../utils/cn.ts';

interface LabelledProps {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
}

function Labelled({
  id,
  label,
  error,
  hint,
  children,
  className,
}: LabelledProps & { id: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-sm text-text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export interface SelectProps
  extends LabelledProps, Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  options: { value: string; label: string }[];
  /** Adds an empty first option with this label. */
  emptyLabel?: string;
}

/** Labelled native `<select>` with the same look as `Input`. */
export function Select({
  label,
  error,
  hint,
  options,
  emptyLabel,
  className,
  ...rest
}: SelectProps) {
  const id = useId();
  return (
    <Labelled id={id} label={label} error={error} hint={hint} className={className}>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={cn(
          'min-h-12 w-full rounded-card border bg-surface-raised px-3 text-base text-text',
          error ? 'border-danger' : 'border-border-strong',
        )}
        {...rest}
      >
        {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Labelled>
  );
}

export interface TextAreaProps
  extends LabelledProps, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {}

export function TextArea({ label, error, hint, className, ...rest }: TextAreaProps) {
  const id = useId();
  return (
    <Labelled id={id} label={label} error={error} hint={hint} className={className}>
      <textarea
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={cn(
          'min-h-24 w-full rounded-card border bg-surface-raised px-3 py-2 text-base text-text',
          error ? 'border-danger' : 'border-border-strong',
        )}
        {...rest}
      />
    </Labelled>
  );
}

export interface CheckboxProps {
  label: string;
  name: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function Checkbox({ label, name, checked, onChange }: CheckboxProps) {
  const id = useId();
  return (
    <div className="flex min-h-10 items-center gap-2">
      <input
        id={id}
        name={name}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-5 accent-primary"
      />
      <label htmlFor={id} className="text-sm text-text">
        {label}
      </label>
    </div>
  );
}

/** Form-level error block (same look as the auth forms). */
export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
      {message}
    </p>
  );
}

/** Query error block with a retry button. */
export function LoadError({
  message,
  onRetry,
  retryLabel,
}: {
  message: string;
  onRetry: () => void;
  retryLabel: string;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg"
    >
      <span className="flex-1">{message}</span>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-9 rounded-card px-2 font-semibold underline"
      >
        {retryLabel}
      </button>
    </div>
  );
}
