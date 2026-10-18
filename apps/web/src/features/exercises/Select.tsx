import { useId, type SelectHTMLAttributes } from 'react';
import { cn } from '../../utils/cn.ts';
import type { Option } from './labels.ts';

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label: string;
  options: Option[];
  /** Text of the empty option. Without it the select has no empty option. */
  emptyLabel?: string;
  error?: string | undefined;
}

/** Labelled native select, same visual rules as `Input`. */
export function Select({ label, options, emptyLabel, error, className, ...rest }: SelectProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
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
      {error && (
        <p id={errorId} role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
