import { useEffect } from 'react';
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

export function Toast({ toast, onDismiss }: ToastProps) {
  useEffect(() => {
    if (toast.durationMs <= 0) return;
    const timer = setTimeout(() => onDismiss(toast.id), toast.durationMs);
    return () => clearTimeout(timer);
  }, [toast.id, toast.durationMs, onDismiss]);

  return (
    <div
      role={toast.kind === 'error' ? 'alert' : 'status'}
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
        className="min-h-8 min-w-8 rounded-card text-lg leading-none"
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

/** Fixed region at the bottom (thumb zone) that lists the active toasts. */
export function ToastRegion({ toasts, onDismiss }: ToastRegionProps) {
  return (
    <section
      aria-label={t('a11y.notifications')}
      aria-live="polite"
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
