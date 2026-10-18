import { useEffect, useId, useRef, type ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import { focusProgrammatically } from './focus.ts';

export interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

/** Bottom sheet on phones, centered dialog on larger screens. Uses the native `<dialog>` for focus trap and Escape. */
export function Modal({ open, title, onClose, children, footer }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      // P2-W4: a dialog that replaces another dialog opens while the focus is on a removed element (the
      // body). Without `showModal` (jsdom, old browsers) the focus also stays outside. The title gets it
      // then. A parent effect runs after this one, so it can still move the focus to its first field.
      if (!dialog.contains(document.activeElement)) focusProgrammatically(titleRef.current);
    } else if (!open && dialog.open) {
      // jsdom has no `close()`; the attribute fallback mirrors the `showModal` fallback above.
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-0 w-full max-w-none self-end rounded-t-2xl bg-surface-raised p-0 text-text shadow-card backdrop:bg-text/40 sm:m-auto sm:max-w-md sm:self-center sm:rounded-card"
    >
      {open && (
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <h2 id={titleId} ref={titleRef} tabIndex={-1} className="text-lg font-semibold">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('a11y.closeDialog')}
              className="min-h-10 min-w-10 rounded-card text-xl leading-none"
            >
              ×
            </button>
          </div>
          <div>{children}</div>
          {footer && <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
