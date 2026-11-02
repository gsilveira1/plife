import type { Client, WhatsappMessageKind } from '@personallife/contracts';
import { useState, type FormEvent } from 'react';
import { Button } from '../../../components/Button.tsx';
import { PinInput } from '../../../components/PinInput.tsx';
import { t, tError } from '../../../i18n/index.ts';
import type { Container } from '../../../services/container.ts';
import { isHttpError } from '../../../services/http.ts';
import { Select, TextArea } from '../../admin/fields.tsx';
import { useSendClientWhatsappMessage } from '../../whatsapp/api.ts';
import { formatDateTime } from '../labels.ts';
import { useCreateLink, useSetPin } from '../queries.ts';
import { useFormSubmit } from '../useFormSubmit.ts';
import { useHydrated } from '../useHydrated.ts';
import { PinSchema } from '../validation.ts';

export interface LinkPinTabProps {
  container: Container;
  client: Client;
  /** Test seam: the clock that decides whether the PIN lock is still active. */
  now?: () => number;
}

export function whatsappShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

/** RN13 to RN18: generate or regenerate the client link (URL shown once), and set or reset the PIN. */
export function LinkPinTab({ container, client, now = () => Date.now() }: LinkPinTabProps) {
  const hydrated = useHydrated();
  const createLink = useCreateLink(container, client.id);
  const setPin = useSetPin(container, client.id);
  const sendWhatsapp = useSendClientWhatsappMessage(container, client.id);
  const pinSubmit = useFormSubmit(container.telemetry, 'LinkPinTab');
  const [url, setUrl] = useState<string | null>(null);
  const [pin, setPinValue] = useState('');
  const [messageKind, setMessageKind] = useState<WhatsappMessageKind>('WORKOUT_REMINDER');
  const [customText, setCustomText] = useState('');
  const toast = (message: string, kind: 'success' | 'error' = 'success') =>
    container.uiStore.getState().pushToast(message, kind);

  const kindOptions = [
    { value: 'WORKOUT_REMINDER', label: t('clients.link.botcenterKindWORKOUT_REMINDER') },
    { value: 'MAGIC_LINK', label: t('clients.link.botcenterKindMAGIC_LINK') },
    { value: 'EVALUATION_REMINDER', label: t('clients.link.botcenterKindEVALUATION_REMINDER') },
    { value: 'CUSTOM', label: t('clients.link.botcenterKindCUSTOM') },
  ];

  async function handleSendBotCenter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = customText.trim();
    if (messageKind === 'CUSTOM' && !trimmed) {
      toast(t('clients.link.botcenterTextRequired'), 'error');
      return;
    }
    try {
      await sendWhatsapp.mutateAsync({
        kind: messageKind,
        text: trimmed || undefined,
        url: url ?? undefined,
      });
      setCustomText('');
      toast(t('clients.link.botcenterSent'), 'success');
    } catch (error) {
      toast(isHttpError(error) ? tError(error.code) : t('common.unknownError'), 'error');
    }
  }

  async function generate() {
    try {
      const created = await createLink.mutateAsync();
      setUrl(created.url);
    } catch (error) {
      toast(isHttpError(error) ? tError(error.code) : t('common.unknownError'), 'error');
      if (!isHttpError(error)) container.telemetry.trackError(error, { component: 'LinkPinTab' });
    }
  }

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast(t('clients.link.copied'));
    } catch (error) {
      console.warn('[clients] clipboard write failed', error);
      toast(t('clients.link.copyFailed'), 'error');
    }
  }

  async function handlePin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!PinSchema.safeParse(pin).success) {
      await pinSubmit.run(async () => undefined, { pin: t('clients.form.pinInvalid') });
      return;
    }
    const ok = await pinSubmit.run(() => setPin.mutateAsync({ pin }));
    if (ok) {
      setPinValue('');
      toast(t('clients.link.pinSaved'));
    }
  }

  const lockedUntil = client.pinLockedUntil ? new Date(client.pinLockedUntil).getTime() : null;
  const locked = lockedUntil !== null && lockedUntil > now();

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="link-title" className="flex flex-col gap-3">
        <h2 id="link-title" className="text-lg font-semibold text-text">
          {t('clients.link.title')}
        </h2>
        <p className="text-sm text-text-muted">
          {client.activeLinkId ? t('clients.link.hasLink') : t('clients.link.noLink')}
        </p>
        {url && (
          <div
            role="status"
            className="flex flex-col gap-2 rounded-card bg-primary-soft p-4 text-primary-soft-fg"
          >
            <p className="text-sm font-medium">{t('clients.link.urlOnce')}</p>
            <label className="flex flex-col gap-1 text-sm">
              {t('clients.link.urlLabel')}
              <input
                readOnly
                value={url}
                onFocus={(e) => e.target.select()}
                className="min-h-11 rounded-card border border-border bg-surface-raised px-3 font-mono text-sm text-text"
              />
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button variant="secondary" onClick={() => void copy()}>
                {t('clients.link.copy')}
              </Button>
              <a
                href={whatsappShareUrl(
                  t('clients.link.whatsappMessage', {
                    name: client.name.split(/\s+/)[0] ?? '',
                    url,
                  }),
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center justify-center rounded-card bg-success px-4 font-semibold text-success-fg"
              >
                {t('clients.link.whatsapp')}
              </a>
            </div>
          </div>
        )}
        {client.activeLinkId && (
          <p className="text-sm text-text-muted">{t('clients.link.regenerateWarning')}</p>
        )}
        <div>
          <Button
            variant={client.activeLinkId ? 'secondary' : 'primary'}
            loading={createLink.isPending}
            loadingLabel={t('clients.link.generating')}
            onClick={() => void generate()}
          >
            {client.activeLinkId ? t('clients.link.regenerate') : t('clients.link.generate')}
          </Button>
        </div>
      </section>

      <section aria-labelledby="pin-title" className="flex flex-col gap-3">
        <h2 id="pin-title" className="text-lg font-semibold text-text">
          {t('clients.link.pinTitle')}
        </h2>
        <p
          className={
            client.hasPin
              ? 'text-sm text-text-muted'
              : 'rounded-card bg-warning p-3 text-sm text-warning-fg'
          }
        >
          {client.hasPin ? t('clients.link.pinSet') : t('clients.link.pinUnset')}
        </p>
        {locked && (
          <p role="status" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
            {t('clients.link.pinLocked', { time: formatDateTime(client.pinLockedUntil) })}
          </p>
        )}
        <form onSubmit={handlePin} noValidate className="flex max-w-md flex-col gap-3">
          <PinInput
            value={pin}
            onChange={setPinValue}
            label={t('clients.link.pinLabel')}
            disabled={pinSubmit.busy}
            error={pinSubmit.fieldErrors.pin}
          />
          {pinSubmit.formError && (
            <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
              {pinSubmit.formError}
            </p>
          )}
          <Button
            type="submit"
            disabled={!hydrated}
            loading={pinSubmit.busy}
            loadingLabel={t('clients.link.pinSaving')}
          >
            {client.hasPin ? t('clients.link.pinResetAction') : t('clients.link.pinAction')}
          </Button>
          <p className="text-sm text-text-muted">{t('clients.link.pinHint')}</p>
        </form>
      </section>

      <section aria-labelledby="whatsapp-botcenter-title" className="flex flex-col gap-3">
        <h2 id="whatsapp-botcenter-title" className="text-lg font-semibold text-text">
          {t('clients.link.botcenterTitle')}
        </h2>
        <p className="text-sm text-text-muted">{t('clients.link.botcenterSubtitle')}</p>
        <form onSubmit={handleSendBotCenter} noValidate className="flex max-w-md flex-col gap-3">
          <Select
            name="whatsappKind"
            label={t('clients.link.botcenterKindLabel')}
            options={kindOptions}
            value={messageKind}
            onChange={(e) => setMessageKind(e.target.value as WhatsappMessageKind)}
          />
          <TextArea
            name="whatsappText"
            label={t('clients.link.botcenterTextLabel')}
            placeholder={t('clients.link.botcenterTextPlaceholder')}
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
          />
          <div>
            <Button
              type="submit"
              variant="secondary"
              loading={sendWhatsapp.isPending}
              loadingLabel={t('clients.link.botcenterSending')}
            >
              {t('clients.link.botcenterSendAction')}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
