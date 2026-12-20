import { useState, type FormEvent } from 'react';
import type { WhatsappMessageKind } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { Select, TextArea } from '../admin/fields.tsx';
import { isRecipientBlocked, whatsappErrorMessage } from './errors.ts';
import { useSendClientWhatsappMessage, useWhatsappStatus, whatsappKeys } from './api.ts';

export interface SendViaWhatsappProps {
  container: Container;
  clientId: string;
  /**
   * Fixed message kind. When set the kind picker is hidden (and the text box only appears for `CUSTOM`).
   * When omitted the trainer picks the kind and can type a text.
   */
  kind?: WhatsappMessageKind;
  /** Link included in the message (for example the magic link shown once). */
  url?: string | undefined;
  /** Initial value of the text box. */
  defaultText?: string;
  /** Optional section heading and description (the component renders none by default). */
  heading?: string;
  description?: string;
  blockButton?: boolean;
  onSent?: () => void;
}

const KINDS: readonly WhatsappMessageKind[] = [
  'WORKOUT_REMINDER',
  'MAGIC_LINK',
  'EVALUATION_REMINDER',
  'CUSTOM',
];

/**
 * "Send via WhatsApp": sends a WhatsApp message to a client through the tenant's connected instance.
 * Renders nothing unless the paid add-on is enabled (hidden, not disabled), and translates the 422
 * `WHATSAPP_RECIPIENT_BLOCKED` reason (not in portfolio / inactive / overdue).
 */
export function SendViaWhatsapp({
  container,
  clientId,
  kind,
  url,
  defaultText = '',
  heading,
  description,
  blockButton = false,
  onSent,
}: SendViaWhatsappProps) {
  const status = useWhatsappStatus(container);
  const send = useSendClientWhatsappMessage(container, clientId);
  const [pickedKind, setPickedKind] = useState<WhatsappMessageKind>('WORKOUT_REMINDER');
  const [text, setText] = useState(defaultText);
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);

  if (!status.data?.enabled) return null;

  const activeKind = kind ?? pickedKind;
  const showText = kind === undefined || kind === 'CUSTOM';
  const toast = (message: string, tone: 'success' | 'error') =>
    container.uiStore.getState().pushToast(message, tone);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = text.trim();
    if (activeKind === 'CUSTOM' && !trimmed) {
      toast(t('whatsapp.send.textRequired'), 'error');
      return;
    }
    setBlockedMessage(null);
    try {
      await send.mutateAsync({ kind: activeKind, text: trimmed || undefined, url });
      setText('');
      toast(t('whatsapp.send.sent'), 'success');
      onSent?.();
    } catch (error) {
      const message = whatsappErrorMessage(error);
      if (isRecipientBlocked(error)) setBlockedMessage(message);
      if (isHttpError(error) && error.code === 'WHATSAPP_INSTANCE_NOT_READY') {
        // The API found a number that is down: the stored status of the page is old.
        void container.queryClient.invalidateQueries({ queryKey: whatsappKeys.status });
      }
      toast(message, 'error');
    }
  }

  const form = (
    <form onSubmit={handleSubmit} noValidate className="flex max-w-md flex-col gap-3">
      {kind === undefined && (
        <Select
          name="whatsappKind"
          label={t('whatsapp.send.kindLabel')}
          options={KINDS.map((k) => ({ value: k, label: t(`whatsapp.send.kind${k}`) }))}
          value={pickedKind}
          onChange={(e) => setPickedKind(e.target.value as WhatsappMessageKind)}
        />
      )}
      {showText && (
        <TextArea
          name="whatsappText"
          label={t('whatsapp.send.textLabel')}
          placeholder={t('whatsapp.send.textPlaceholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      {blockedMessage && (
        <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
          {blockedMessage}
        </p>
      )}
      <div>
        <Button
          type="submit"
          variant="secondary"
          block={blockButton}
          loading={send.isPending}
          loadingLabel={t('whatsapp.send.sending')}
        >
          {t('whatsapp.send.sendAction')}
        </Button>
      </div>
    </form>
  );

  if (!heading) return form;
  return (
    <section aria-labelledby={`whatsapp-send-title-${clientId}`} className="flex flex-col gap-3">
      <h2 id={`whatsapp-send-title-${clientId}`} className="text-lg font-semibold text-text">
        {heading}
      </h2>
      {description && <p className="text-sm text-text-muted">{description}</p>}
      {form}
    </section>
  );
}
