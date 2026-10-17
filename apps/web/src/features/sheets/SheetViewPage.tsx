import type { Sheet } from '@personallife/contracts';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Modal } from '../../components/Modal.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import { isHttpError } from '../../services/http.ts';
import { useAuth, useUi } from '../../app/hooks.ts';
import { Select } from '../exercises/Select.tsx';
import {
  useActivateSheet,
  useArchiveSheet,
  useClients,
  useDeleteSheet,
  useDuplicateSheet,
  useSheetFull,
} from './api.ts';
import { SheetStatusBadge } from './SheetStatusBadge.tsx';

type Dialog = 'activate' | 'archive' | 'duplicate' | 'delete' | null;

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  return date.toLocaleDateString('pt-BR');
}

/** `/sheets/:id`: read-only view with the state transitions (activate, archive, duplicate, delete). */
export function SheetViewPage({ sheetId }: { sheetId: string }) {
  const query = useSheetFull(sheetId);
  const clients = useClients();
  const navigate = useNavigate();
  const pushToast = useUi((s) => s.pushToast);
  const can = useAuth((s) => s.can);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [targetClient, setTargetClient] = useState('');
  const activate = useActivateSheet();
  const archive = useArchiveSheet();
  const duplicate = useDuplicateSheet();
  const remove = useDeleteSheet();
  const busy = activate.isPending || archive.isPending || duplicate.isPending || remove.isPending;

  const fail = (error: unknown) => {
    const message = isHttpError(error)
      ? error.status === 400 && dialog === 'activate'
        ? t('sheets.view.activateEmpty')
        : tError(error.code)
      : t('common.networkError');
    pushToast(message, 'error');
  };

  const run = async (
    task: () => Promise<Sheet | void>,
    done: string,
    after?: (s: Sheet | void) => void,
  ) => {
    try {
      const result = await task();
      pushToast(done, 'success');
      setDialog(null);
      after?.(result);
    } catch (error) {
      fail(error);
    }
  };

  if (query.isPending) return <Skeleton lines={8} />;
  if (query.isError)
    return (
      <EmptyState
        title={
          isHttpError(query.error, 'NOT_FOUND')
            ? t('sheets.view.notFound')
            : isHttpError(query.error)
              ? tError(query.error.code)
              : t('common.networkError')
        }
      />
    );
  const sheet = query.data;
  const names = new Map(sheet.exercises.map((e) => [e.id, e.name]));
  const writable = sheet.status !== 'ARCHIVED' && can('sheet:write');
  const clientName = clients.data?.items.find((c) => c.id === sheet.clientId)?.name;

  return (
    <>
      <PageHeader
        title={sheet.name}
        subtitle={clientName}
        leading={
          <Link
            to="/clients/$clientId/sheets"
            params={{ clientId: sheet.clientId }}
            className="text-sm font-medium text-primary underline"
          >
            {t('sheets.view.backToClient')}
          </Link>
        }
        actions={<SheetStatusBadge status={sheet.status} />}
      />
      {sheet.status === 'ARCHIVED' && (
        <p
          role="status"
          className="mb-3 rounded-card bg-surface-sunken p-3 text-sm text-text-muted"
        >
          {t('sheets.view.readOnly')}
        </p>
      )}
      <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="font-medium text-text-muted">{t('sheets.view.goal')}</dt>
        <dd>{sheet.goal ?? '—'}</dd>
        <dt className="font-medium text-text-muted">{t('sheets.view.validUntil')}</dt>
        <dd>{formatDate(sheet.validUntil)}</dd>
        {sheet.activatedAt && (
          <>
            <dt className="font-medium text-text-muted">{t('sheets.view.activatedAt')}</dt>
            <dd>{formatDate(sheet.activatedAt)}</dd>
          </>
        )}
        {sheet.archivedAt && (
          <>
            <dt className="font-medium text-text-muted">{t('sheets.view.archivedAt')}</dt>
            <dd>{formatDate(sheet.archivedAt)}</dd>
          </>
        )}
        {sheet.copiedFromId && (
          <>
            <dt className="font-medium text-text-muted">{t('sheets.view.copiedFrom')}</dt>
            <dd>
              <Link
                to="/sheets/$sheetId"
                params={{ sheetId: sheet.copiedFromId }}
                className="text-primary underline"
              >
                {sheet.copiedFromId.slice(0, 8)}
              </Link>
            </dd>
          </>
        )}
      </dl>

      <div className="mb-4 flex flex-wrap gap-2">
        {writable && (
          <Link
            to="/sheets/$sheetId/edit"
            params={{ sheetId: sheet.id }}
            className="inline-flex min-h-11 items-center justify-center rounded-card border border-border bg-primary-soft px-4 font-semibold text-primary-soft-fg"
          >
            {t('sheets.view.edit')}
          </Link>
        )}
        {sheet.status === 'DRAFT' && can('sheet:activate') && (
          <Button onClick={() => setDialog('activate')}>{t('sheets.view.activate')}</Button>
        )}
        {sheet.status === 'ACTIVE' && can('sheet:activate') && (
          <Button variant="secondary" onClick={() => setDialog('archive')}>
            {t('sheets.view.archive')}
          </Button>
        )}
        {can('sheet:write') && (
          <Button variant="secondary" onClick={() => setDialog('duplicate')}>
            {t('sheets.view.duplicate')}
          </Button>
        )}
        {sheet.status === 'DRAFT' && can('sheet:write') && (
          <Button variant="danger" onClick={() => setDialog('delete')}>
            {t('sheets.view.delete')}
          </Button>
        )}
      </div>

      <section aria-labelledby="workouts-title" className="flex flex-col gap-3">
        <h2 id="workouts-title" className="text-lg font-semibold">
          {t('sheets.view.workouts')}
        </h2>
        {sheet.workouts.length === 0 && (
          <p className="text-sm text-text-muted">{t('sheets.view.noWorkouts')}</p>
        )}
        {sheet.workouts.map((workout) => (
          <article
            key={workout.id}
            className="rounded-card border border-border bg-surface-raised p-3"
          >
            <h3 className="mb-2 font-semibold">
              {workout.name}{' '}
              <span className="text-xs font-normal text-text-muted">
                {t('sheets.view.items', { count: workout.items.length })}
              </span>
            </h3>
            <ol className="flex flex-col gap-1 text-sm">
              {workout.items.map((item, i) => (
                <li key={item.id} className="flex flex-col">
                  <span className="font-medium">
                    {i + 1}. {names.get(item.exerciseId) ?? t('sheets.exercises.notFound')}
                  </span>
                  <span className="text-text-muted">
                    {t('sheets.view.sets', { sets: item.sets, reps: item.reps })}
                    {item.load && ` · ${t('sheets.view.load', { load: item.load })}`}
                    {item.restSeconds !== null &&
                      ` · ${t('sheets.view.rest', { seconds: item.restSeconds })}`}
                    {item.notes && ` · ${t('sheets.view.notes', { notes: item.notes })}`}
                  </span>
                </li>
              ))}
            </ol>
          </article>
        ))}
      </section>

      <Modal
        open={dialog === 'activate'}
        title={t('sheets.view.activateTitle')}
        onClose={() => setDialog(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              loading={busy}
              onClick={() =>
                void run(() => activate.mutateAsync(sheet.id), t('sheets.view.activated'))
              }
            >
              {t('sheets.view.activateConfirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm">{t('sheets.view.activateBody')}</p>
      </Modal>

      <Modal
        open={dialog === 'archive'}
        title={t('sheets.view.archiveTitle')}
        onClose={() => setDialog(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() =>
                void run(() => archive.mutateAsync(sheet.id), t('sheets.view.archived'))
              }
            >
              {t('sheets.view.archiveConfirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm">{t('sheets.view.archiveBody')}</p>
      </Modal>

      <Modal
        open={dialog === 'duplicate'}
        title={t('sheets.view.duplicateTitle')}
        onClose={() => setDialog(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              loading={busy}
              onClick={() =>
                void run(
                  () =>
                    duplicate.mutateAsync({ id: sheet.id, clientId: targetClient || undefined }),
                  t('sheets.view.duplicated'),
                  (copy) => {
                    if (copy)
                      void navigate({ to: '/sheets/$sheetId', params: { sheetId: copy.id } });
                  },
                )
              }
            >
              {t('sheets.view.duplicateConfirm')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm">{t('sheets.view.duplicateBody')}</p>
          <Select
            label={t('sheets.view.duplicateClient')}
            options={(clients.data?.items ?? []).map((c) => ({ value: c.id, label: c.name }))}
            value={targetClient || sheet.clientId}
            onChange={(e) => setTargetClient(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={dialog === 'delete'}
        title={t('sheets.view.deleteTitle')}
        onClose={() => setDialog(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() =>
                void run(
                  () => remove.mutateAsync(sheet.id),
                  t('sheets.view.deleted'),
                  () =>
                    void navigate({
                      to: '/clients/$clientId/sheets',
                      params: { clientId: sheet.clientId },
                    }),
                )
              }
            >
              {t('sheets.view.deleteConfirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm">{t('sheets.view.deleteBody')}</p>
      </Modal>
    </>
  );
}
