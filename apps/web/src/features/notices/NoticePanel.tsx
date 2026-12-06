import type { NoticeDto, NoticeListTab } from '@personallife/contracts';
import { useEffect, useId, useRef, useState } from 'react';
import { focusProgrammatically } from '../../components/focus.ts';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { Tabs } from '../clients/Tabs.tsx';
import { trapTab, useIsPhone } from './media.ts';
import { NoticeRow } from './NoticeRow.tsx';
import { useMarkAllNoticesRead, useNoticeList } from './queries.ts';

export interface NoticePanelProps {
  id: string;
  /** The unread count of the bell, or undefined when the count is not known. */
  unread: number | undefined;
  countFailed: boolean;
  onRetryCount: () => void;
  /** Closes the panel and gives the focus back to the bell. */
  onClose: () => void;
  onOpenNotice: (notice: NoticeDto) => void;
}

const LINK_BUTTON = 'min-h-10 rounded-card px-2 text-sm font-medium text-primary underline';

/**
 * The notice list of variant A: a panel below the bell on desktop and a full screen on phones (the `md`
 * breakpoint of the shell). The focus goes to the title when the panel opens.
 * AV-W1: on phones the panel is a modal dialog (`aria-modal`). Tab and Shift+Tab stay inside the panel.
 * "Fechar" and the bottom "Marcar todos como lidos" are only on phones. On desktop the panel stays a
 * non-modal popover.
 */
export function NoticePanel({
  id,
  unread,
  countFailed,
  onRetryCount,
  onClose,
  onOpenNotice,
}: NoticePanelProps) {
  const [tab, setTab] = useState<NoticeListTab>('unread');
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const markAll = useMarkAllNoticesRead();
  const phone = useIsPhone();

  useEffect(() => {
    focusProgrammatically(titleRef.current);
  }, []);

  useEffect(() => {
    const panel = panelRef.current;
    if (!phone || !panel) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab' && trapTab(panel, event)) event.preventDefault();
    };
    panel.addEventListener('keydown', onKeyDown);
    return () => panel.removeEventListener('keydown', onKeyDown);
  }, [phone]);

  function markAllRead() {
    markAll.mutate(undefined, {
      onError: (error) => {
        getContainer().telemetry.trackError(error, { component: 'NoticeBell.markAll' });
        getContainer().uiStore.getState().pushToast(t('notices.markAllError'), 'error');
      },
    });
  }

  const markAllButton = (placement: string) => (
    <button
      type="button"
      onClick={markAllRead}
      disabled={markAll.isPending}
      className={`${LINK_BUTTON} ${placement}`}
    >
      {t('notices.markAll')}
    </button>
  );

  return (
    <div
      id={id}
      role="dialog"
      aria-labelledby={titleId}
      aria-modal={phone ? 'true' : undefined}
      ref={panelRef}
      className="fixed inset-0 z-50 flex flex-col bg-surface-raised text-text md:absolute md:inset-auto md:top-12 md:right-0 md:max-h-[70vh] md:w-[400px] md:rounded-card md:border md:border-border md:shadow-card"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
        <h2 id={titleId} ref={titleRef} tabIndex={-1} className="font-bold outline-none">
          {t('notices.title')}
        </h2>
        {phone ? (
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 rounded-card px-2 text-sm underline"
          >
            {t('notices.close')}
          </button>
        ) : (
          markAllButton('')
        )}
      </div>
      {countFailed && (
        <p role="alert" className="flex items-center gap-2 px-4 pt-2 text-xs text-danger">
          {t('notices.countError')}
          <button type="button" onClick={onRetryCount} className="underline">
            {t('notices.retry')}
          </button>
        </p>
      )}
      <div className="flex-1 overflow-y-auto px-2 pt-2">
        <Tabs
          label={t('notices.tabsLabel')}
          active={tab}
          onChange={setTab}
          items={[
            { key: 'unread', label: t('notices.tabUnread', { count: unread ?? 0 }) },
            { key: 'all', label: t('notices.tabAll') },
          ]}
        >
          <NoticeList tab={tab} onOpenNotice={onOpenNotice} />
        </Tabs>
      </div>
      {phone && markAllButton('border-t border-border py-3')}
    </div>
  );
}

function NoticeList({
  tab,
  onOpenNotice,
}: {
  tab: NoticeListTab;
  onOpenNotice: (notice: NoticeDto) => void;
}) {
  const list = useNoticeList(tab);
  if (list.isPending) {
    return (
      <p role="status" className="px-4 py-10 text-center text-sm text-text-muted">
        {t('notices.loading')}
      </p>
    );
  }
  if (list.isError) {
    return (
      <div role="alert" className="flex flex-col items-center gap-2 px-4 py-10 text-sm">
        <p className="text-danger">{t('notices.listError')}</p>
        <button type="button" onClick={() => void list.refetch()} className={LINK_BUTTON}>
          {t('notices.retry')}
        </button>
      </div>
    );
  }
  const items = list.data.pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return <p className="px-4 py-10 text-center text-sm text-text-muted">{t('notices.empty')}</p>;
  }
  return (
    <>
      <ul className="-mx-2 divide-y divide-border">
        {items.map((notice) => (
          <NoticeRow key={notice.id} notice={notice} onOpen={onOpenNotice} />
        ))}
      </ul>
      {list.hasNextPage && (
        <div className="flex justify-center py-2">
          <button
            type="button"
            onClick={() => void list.fetchNextPage()}
            disabled={list.isFetchingNextPage}
            className={LINK_BUTTON}
          >
            {t('notices.loadMore')}
          </button>
        </div>
      )}
    </>
  );
}
