import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t } from '../../i18n/index.ts';
import { Select } from '../exercises/Select.tsx';
import { useClients } from './api.ts';
import { SheetBuilder } from './SheetBuilder.tsx';

/** `/sheets/new?clientId=`: the client chooser (when missing) and the builder in create mode. */
export function NewSheetPage({ clientId }: { clientId?: string }) {
  const [chosen, setChosen] = useState(clientId ?? '');
  const clients = useClients();
  const navigate = useNavigate();
  const target = clientId ?? chosen;
  return (
    <>
      <PageHeader title={t('sheets.builder.newTitle')} />
      {!clientId && (
        <div className="mb-4 max-w-md">
          {clients.isPending ? (
            <Skeleton lines={1} />
          ) : (
            <Select
              label={t('sheets.builder.clientLabel')}
              emptyLabel={t('sheets.builder.clientPlaceholder')}
              options={(clients.data?.items ?? []).map((c) => ({ value: c.id, label: c.name }))}
              value={chosen}
              onChange={(e) => setChosen(e.target.value)}
            />
          )}
        </div>
      )}
      {target && (
        <SheetBuilder
          key={target}
          mode="create"
          clientId={target}
          onSaved={(sheet) =>
            void navigate({ to: '/sheets/$sheetId', params: { sheetId: sheet.id } })
          }
        />
      )}
    </>
  );
}
