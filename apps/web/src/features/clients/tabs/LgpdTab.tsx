import type { Client, ClientExport } from '@personallife/contracts';
import { useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Modal } from '../../../components/Modal.tsx';
import { t, tError } from '../../../i18n/index.ts';
import type { Container } from '../../../services/container.ts';
import { isHttpError } from '../../../services/http.ts';
import { useDeleteClient, useExportClient } from '../queries.ts';

export interface LgpdTabProps {
  container: Container;
  client: Client;
  onDeleted: () => void;
  /** Test seam: how the JSON file reaches the user. Default: a download through an object URL. */
  download?: (fileName: string, data: ClientExport) => void;
}

export function downloadJson(fileName: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(href);
}

/** Section 9: export (JSON download) and delete with confirmation. */
export function LgpdTab({ container, client, onDeleted, download = downloadJson }: LgpdTabProps) {
  const exportData = useExportClient(container, client.id);
  const remove = useDeleteClient(container, client.id);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const toast = (message: string, kind: 'success' | 'error' = 'success') =>
    container.uiStore.getState().pushToast(message, kind);

  function report(error: unknown, component: string) {
    toast(isHttpError(error) ? tError(error.code) : t('common.unknownError'), 'error');
    if (!isHttpError(error)) container.telemetry.trackError(error, { component });
  }

  async function handleExport() {
    try {
      const data = await exportData.mutateAsync();
      download(`cliente-${client.id}.json`, data);
      toast(t('clients.lgpd.exported'));
    } catch (error) {
      report(error, 'LgpdTab.export');
    }
  }

  async function handleDelete() {
    try {
      await remove.mutateAsync();
      setConfirmOpen(false);
      toast(t('clients.lgpd.deleted'));
      onDeleted();
    } catch (error) {
      setConfirmOpen(false);
      report(error, 'LgpdTab.delete');
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-lg font-semibold text-text">{t('clients.lgpd.title')}</h2>
      <section className="flex flex-col gap-2 rounded-card border border-border bg-surface-raised p-4">
        <h3 className="font-semibold text-text">{t('clients.lgpd.exportTitle')}</h3>
        <p className="text-sm text-text-muted">{t('clients.lgpd.exportBody')}</p>
        <div>
          <Button
            variant="secondary"
            loading={exportData.isPending}
            loadingLabel={t('clients.lgpd.exporting')}
            onClick={() => void handleExport()}
          >
            {t('clients.lgpd.exportAction')}
          </Button>
        </div>
      </section>
      <section className="flex flex-col gap-2 rounded-card border border-danger bg-surface-raised p-4">
        <h3 className="font-semibold text-text">{t('clients.lgpd.deleteTitle')}</h3>
        <p className="text-sm text-text-muted">{t('clients.lgpd.deleteBody')}</p>
        <div>
          <Button variant="danger" onClick={() => setConfirmOpen(true)}>
            {t('clients.lgpd.deleteAction')}
          </Button>
        </div>
      </section>
      <Modal
        open={confirmOpen}
        title={t('clients.lgpd.deleteConfirmTitle', { name: client.name })}
        onClose={() => setConfirmOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              loadingLabel={t('clients.lgpd.deleting')}
              onClick={() => void handleDelete()}
            >
              {t('clients.lgpd.deleteConfirmAction')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-text">{t('clients.lgpd.deleteBody')}</p>
        <p className="mt-2 text-sm font-medium text-text">{t('clients.lgpd.deleteConfirmBody')}</p>
      </Modal>
    </div>
  );
}
