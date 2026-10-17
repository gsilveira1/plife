import type { Client, ClientModality } from '@personallife/contracts';
import { useState, type FormEvent } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { t } from '../../../i18n/index.ts';
import type { Container } from '../../../services/container.ts';
import { MODALITIES, formatDateTime, modalityLabel } from '../labels.ts';
import { useChangeModality, useModalityHistory } from '../queries.ts';
import { useFormSubmit } from '../useFormSubmit.ts';
import { useHydrated } from '../useHydrated.ts';

export interface ModalityTabProps {
  container: Container;
  client: Client;
}

/** RN23, RN24: the current modality, the change form, and the history. */
export function ModalityTab({ container, client }: ModalityTabProps) {
  const hydrated = useHydrated();
  const history = useModalityHistory(container, client.id);
  const change = useChangeModality(container, client.id);
  const submit = useFormSubmit(container.telemetry, 'ModalityTab');
  const [selected, setSelected] = useState<ClientModality>(client.modality);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selected === client.modality) {
      await submit.run(async () => undefined, { modality: t('clients.modality.sameValue') });
      return;
    }
    const ok = await submit.run(() =>
      change.mutateAsync({ modality: selected }).then(() => undefined),
    );
    if (ok) container.uiStore.getState().pushToast(t('clients.modality.changed'), 'success');
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-base text-text">
        <span className="text-sm font-medium text-text-muted">
          {t('clients.modality.current')}:{' '}
        </span>
        <span className="font-semibold">{modalityLabel(client.modality)}</span>
      </p>
      <form onSubmit={handleSubmit} noValidate className="flex max-w-md flex-col gap-3">
        <label htmlFor="modality-select" className="text-sm font-medium text-text">
          {t('clients.modality.changeLabel')}
        </label>
        <select
          id="modality-select"
          value={selected}
          onChange={(e) => setSelected(e.target.value as ClientModality)}
          aria-invalid={submit.fieldErrors.modality ? true : undefined}
          aria-describedby={submit.fieldErrors.modality ? 'modality-error' : undefined}
          className="min-h-12 rounded-card border border-border bg-surface-raised px-3 text-base text-text"
        >
          {MODALITIES.map((m) => (
            <option key={m} value={m}>
              {modalityLabel(m)}
            </option>
          ))}
        </select>
        {submit.fieldErrors.modality && (
          <p id="modality-error" role="alert" className="text-sm text-danger">
            {submit.fieldErrors.modality}
          </p>
        )}
        {submit.formError && (
          <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
            {submit.formError}
          </p>
        )}
        <Button
          type="submit"
          disabled={!hydrated}
          loading={submit.busy}
          loadingLabel={t('clients.modality.changing')}
        >
          {t('clients.modality.changeAction')}
        </Button>
      </form>
      <section aria-labelledby="modality-history-title" className="flex flex-col gap-2">
        <h2 id="modality-history-title" className="text-lg font-semibold text-text">
          {t('clients.modality.historyTitle')}
        </h2>
        {history.isPending && <Skeleton lines={3} />}
        {history.isError && (
          <p role="alert" className="text-sm text-danger">
            {t('clients.modality.historyError')}
          </p>
        )}
        {history.isSuccess && history.data.length === 0 && (
          <p className="text-sm text-text-muted">{t('clients.modality.historyEmpty')}</p>
        )}
        {history.isSuccess && history.data.length > 0 && (
          <ol className="flex flex-col divide-y divide-border">
            {history.data.map((entry) => (
              <li key={entry.id} className="flex flex-col gap-0.5 py-2">
                <span className="text-base text-text">
                  {entry.from
                    ? t('clients.modality.historyChange', {
                        from: modalityLabel(entry.from),
                        to: modalityLabel(entry.to),
                      })
                    : t('clients.modality.historyStart', { to: modalityLabel(entry.to) })}
                </span>
                <span className="text-xs text-text-muted">{formatDateTime(entry.changedAt)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
