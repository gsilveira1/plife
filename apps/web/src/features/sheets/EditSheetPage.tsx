import { useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import { isHttpError } from '../../services/http.ts';
import { useUi } from '../../app/hooks.ts';
import { useSheetFull } from './api.ts';
import { SheetBuilder } from './SheetBuilder.tsx';

/** `/sheets/:id/edit`: the builder in edit mode. An archived sheet goes back to the read-only view. */
export function EditSheetPage({ sheetId }: { sheetId: string }) {
  const sheet = useSheetFull(sheetId);
  const navigate = useNavigate();
  const pushToast = useUi((s) => s.pushToast);
  const archived = sheet.data?.status === 'ARCHIVED';

  useEffect(() => {
    if (!archived) return;
    pushToast(t('sheets.builder.archivedRedirect'), 'warning');
    void navigate({ to: '/sheets/$sheetId', params: { sheetId }, replace: true });
  }, [archived, navigate, pushToast, sheetId]);

  return (
    <>
      <PageHeader title={t('sheets.builder.editTitle')} subtitle={sheet.data?.name} />
      {sheet.isPending && <Skeleton lines={8} />}
      {sheet.isError && (
        <EmptyState
          title={isHttpError(sheet.error) ? tError(sheet.error.code) : t('common.networkError')}
        />
      )}
      {sheet.data && !archived && (
        <SheetBuilder
          key={`${sheet.data.id}:${sheet.data.version}`}
          mode="edit"
          sheet={sheet.data}
          onSaved={(saved) =>
            void navigate({ to: '/sheets/$sheetId', params: { sheetId: saved.id } })
          }
          onReload={() => void sheet.refetch()}
        />
      )}
    </>
  );
}
