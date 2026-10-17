import { useId, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { cn } from '../utils/cn.ts';
import { t } from '../i18n/index.ts';

export interface PinInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Called when the sixth digit is typed or pasted. */
  onComplete?: (value: string) => void;
  length?: number;
  disabled?: boolean;
  error?: string | undefined;
  label?: string;
}

/**
 * Six-digit PIN input (RN14). One box per digit, numeric keyboard, paste support, auto-advance.
 * The value is masked: the PIN is a secret.
 */
export function PinInput({
  value,
  onChange,
  onComplete,
  length = 6,
  disabled = false,
  error,
  label,
}: PinInputProps) {
  const groupId = useId();
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? '');

  function commit(next: string) {
    const clean = next.replace(/\D/g, '').slice(0, length);
    onChange(clean);
    if (clean.length === length) onComplete?.(clean);
  }

  function focusAt(index: number) {
    refs.current[Math.max(0, Math.min(length - 1, index))]?.focus();
  }

  function handleInput(index: number, raw: string) {
    const typed = raw.replace(/\D/g, '');
    if (!typed) return;
    const next = value.slice(0, index) + typed + value.slice(index + typed.length);
    commit(next);
    focusAt(index + typed.length);
  }

  function handleKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace') {
      event.preventDefault();
      if (value[index]) {
        commit(value.slice(0, index) + value.slice(index + 1));
      } else if (index > 0) {
        commit(value.slice(0, index - 1) + value.slice(index));
        focusAt(index - 1);
      }
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusAt(index - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusAt(index + 1);
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const pasted = event.clipboardData.getData('text');
    commit(pasted);
    focusAt(Math.min(length - 1, pasted.replace(/\D/g, '').length));
  }

  return (
    <div
      role="group"
      aria-labelledby={`${groupId}-label`}
      aria-describedby={error ? `${groupId}-error` : undefined}
      className="flex flex-col items-center gap-3"
    >
      <span id={`${groupId}-label`} className="text-sm font-medium text-text">
        {label ?? t('link.pinLabel')}
      </span>
      <div className="flex gap-2">
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="password"
            inputMode="numeric"
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            pattern="[0-9]*"
            maxLength={length}
            value={digit}
            disabled={disabled}
            aria-label={t('link.pinDigit', { index: index + 1 })}
            aria-invalid={error ? true : undefined}
            onChange={(e) => handleInput(index, e.target.value)}
            onKeyDown={(e) => handleKeyDown(index, e)}
            onPaste={handlePaste}
            onFocus={(e) => e.target.select()}
            className={cn(
              'size-12 rounded-card border bg-surface-raised text-center text-2xl font-bold text-text',
              error ? 'border-danger' : 'border-border-strong',
              'disabled:opacity-60',
            )}
          />
        ))}
      </div>
      {error && (
        <p id={`${groupId}-error`} role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
