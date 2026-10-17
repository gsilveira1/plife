import { useEffect, useRef, useState } from 'react';
import { cn } from '../utils/cn.ts';
import { t } from '../i18n/index.ts';
import type { Toast as ToastModel, ToastKind } from '../stores/uiStore.ts';

const KIND: Record<ToastKind, string> = {
  info: 'bg-primary-soft text-primary-soft-fg border-primary',
  success: 'bg-success-soft text-success-soft-fg border-success',
  error: 'bg-danger-soft text-danger-soft-fg border-danger',
  warning: 'bg-warning text-warning-fg border-warning-fg',
};

export interface ToastProps {
  toast: ToastModel;
  onDismiss: (id: string) => void;
}

/**
 * One toast. It has no live role: the `ToastRegion` is the only live region, so a toast is spoken once.
 * The close timer pauses while the pointer is over the toast or the focus is in it (WCAG 2.2.1).
 */
export function Toast({ toast, onDismiss }: ToastProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  /** Time that is left before the close. A pause keeps the rest; it does not start again from zero. */
  const remaining = useRef(toast.durationMs);

  useEffect(() => {
    if (toast.durationMs <= 0 || paused) return;
    const startedAt = Date.now();
    const timer = setTimeout(() => onDismiss(toast.id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt));
    };
  }, [toast.id, toast.durationMs, paused, onDismiss]);

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
      data-paused={paused || undefined}
      className={cn(
        'flex items-start gap-3 rounded-card border-l-4 p-3 shadow-card',
        KIND[toast.kind],
      )}
    >
      <p className="flex-1 text-sm">{toast.message}</p>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label={t('a11y.dismiss')}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-card text-lg leading-none"
      >
        ×
      </button>
    </div>
  );
}

export interface ToastRegionProps {
  toasts: ToastModel[];
  onDismiss: (id: string) => void;
}

/**
 * Fixed region at the bottom (thumb zone) that lists the active toasts. It is the only live region of
 * the toasts (polite, additions only). The region stays mounted, so a new toast is always spoken.
 */
export function ToastRegion({ toasts, onDismiss }: ToastRegionProps) {
  return (
    <section
      aria-label={t('a11y.notifications')}
      aria-live="polite"
      aria-relevant="additions text"
      className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4"
    >
      {toasts.map((toast) => (
        <div key={toast.id} className="pointer-events-auto w-full max-w-md">
          <Toast toast={toast} onDismiss={onDismiss} />
        </div>
      ))}
    </section>
  );
}
