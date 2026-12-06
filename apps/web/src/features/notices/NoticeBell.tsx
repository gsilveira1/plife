/**
 * The notice bell of the trainer header (notices plan, step 5, variant A). The badge shows the unread
 * count. A click opens the notice panel. The panel closes on Escape, on a click outside, with "Fechar"
 * (phones), and after a notice opens its target page. Urgent notices have no banner and no menu item.
 */
import type { NoticeDto } from '@personallife/contracts';
import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { bellLabel, formatBadgeCount } from './format.ts';
import { NoticePanel } from './NoticePanel.tsx';
import { useMarkNoticeRead, useNoticeCount } from './queries.ts';
import { noticeTarget } from './targets.ts';

export function NoticeBell() {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const navigate = useNavigate();
  const count = useNoticeCount();
  const markRead = useMarkNoticeRead();
  const unread = count.data?.unread;
  const badge = formatBadgeCount(unread ?? 0);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) bellRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close(true);
    };
    const onPointer = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open, close]);

  async function openNotice(notice: NoticeDto) {
    try {
      await markRead.mutateAsync(notice.id);
    } catch (error) {
      // The target page still opens. The trainer sees the failure and the telemetry gets it.
      getContainer().telemetry.trackError(error, { component: 'NoticeBell.markRead' });
      getContainer().uiStore.getState().pushToast(t('notices.markReadError'), 'warning');
    }
    // The route change moves the focus to the heading of the new page (Shell).
    close(false);
    await navigate({ to: noticeTarget(notice).to });
  }

  return (
    <div ref={wrapperRef} className="relative">
      <button
        ref={bellRef}
        type="button"
        aria-label={bellLabel(unread)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? close(true) : setOpen(true))}
        className="relative flex min-h-10 min-w-10 items-center justify-center rounded-full text-text hover:bg-surface-sunken"
      >
        <BellIcon />
        {badge && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-danger px-1 text-center text-xs leading-5 font-bold text-danger-fg"
          >
            {badge}
          </span>
        )}
      </button>
      {open && (
        <NoticePanel
          id={panelId}
          unread={unread}
          countFailed={count.isError}
          onRetryCount={() => void count.refetch()}
          onClose={() => close(true)}
          onOpenNotice={(notice) => void openNotice(notice)}
        />
      )}
    </div>
  );
}

function BellIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      className="size-6"
      aria-hidden="true"
    >
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}
