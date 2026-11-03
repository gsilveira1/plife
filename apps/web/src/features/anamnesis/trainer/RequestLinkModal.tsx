import { useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Modal } from '../../../components/Modal.tsx';
import { t } from '../../../i18n/index.ts';
import type { Container } from '../../../services/container.ts';
import { SendViaBotCenter } from '../../whatsapp/SendViaBotCenter.tsx';

export interface RequestLinkModalProps {
  container: Container;
  url: string | null;
  clientId?: string;
  onClose: () => void;
}

export function whatsAppShareUrl(url: string): string {
  return `https://wa.me/?text=${encodeURIComponent(t('anamnesis.linkShareMessage', { url }))}`;
}

/** Shows the anamnesis link once (RN13): copy and WhatsApp share. */
export function RequestLinkModal({ container, url, clientId, onClose }: RequestLinkModalProps) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied('ok');
    } catch (error) {
      container.telemetry.trackError(error, { component: 'RequestLinkModal.copy' });
      setCopied('failed');
    }
  }

  return (
    <Modal
      open={url !== null}
      title={t('anamnesis.linkTitle')}
      onClose={onClose}
      footer={<Button onClick={onClose}>{t('anamnesis.linkDone')}</Button>}
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-text-muted">{t('anamnesis.linkBody')}</p>
        <output
          aria-label={t('anamnesis.linkTitle')}
          className="rounded-card border border-border bg-surface-sunken p-3 text-sm break-all text-text select-all"
        >
          {url}
        </output>
        <Button variant="secondary" block onClick={() => void copy()}>
          {t('anamnesis.linkCopy')}
        </Button>
        {copied === 'ok' && (
          <p role="status" className="text-sm text-success-soft-fg">
            {t('anamnesis.linkCopied')}
          </p>
        )}
        {copied === 'failed' && (
          <p role="alert" className="text-sm text-danger">
            {t('anamnesis.linkCopyFailed')}
          </p>
        )}
        {url && (
          <a
            href={whatsAppShareUrl(url)}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex min-h-11 items-center justify-center rounded-card bg-primary px-4 font-semibold text-primary-fg"
          >
            {t('anamnesis.linkShareWhatsApp')}
          </a>
        )}
        {url && clientId && (
          <SendViaBotCenter
            container={container}
            clientId={clientId}
            kind="MAGIC_LINK"
            url={url}
            blockButton
          />
        )}
      </div>
    </Modal>
  );
}
