import type { Client, Entitlement } from '@personallife/contracts';
import { t, tError } from '../../../i18n/index.ts';
import type { Container } from '../../../services/container.ts';
import { isHttpError } from '../../../services/http.ts';
import { useUpdateEntitlements } from '../queries.ts';

export interface EntitlementsTabProps {
  container: Container;
  client: Client;
}

const FEATURES: { key: Entitlement; label: () => string }[] = [
  { key: 'POSTURE_ASSESSMENT', label: () => t('clients.entitlements.posture') },
  { key: 'SKINFOLD_ASSESSMENT', label: () => t('clients.entitlements.skinfold') },
];

/** RN29, RN30: two switches. Each change is saved at once; a failure shows a toast and keeps the old value. */
export function EntitlementsTab({ container, client }: EntitlementsTabProps) {
  const update = useUpdateEntitlements(container, client.id);

  async function toggle(feature: Entitlement, enabled: boolean) {
    try {
      await update.mutateAsync({ entitlements: { [feature]: enabled } });
      container.uiStore.getState().pushToast(t('clients.entitlements.saved'), 'success');
    } catch (error) {
      container.uiStore
        .getState()
        .pushToast(isHttpError(error) ? tError(error.code) : t('common.unknownError'), 'error');
      if (!isHttpError(error))
        container.telemetry.trackError(error, { component: 'EntitlementsTab' });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold text-text">{t('clients.entitlements.title')}</h2>
        <p className="text-sm text-text-muted">{t('clients.entitlements.body')}</p>
      </div>
      <ul className="flex flex-col gap-3">
        {FEATURES.map((feature) => {
          const enabled = client.entitlements[feature.key];
          return (
            <li
              key={feature.key}
              className="flex items-center justify-between gap-3 rounded-card border border-border bg-surface-raised p-4"
            >
              <span id={`ent-${feature.key}`} className="text-base text-text">
                {feature.label()}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-labelledby={`ent-${feature.key}`}
                disabled={update.isPending}
                onClick={() => void toggle(feature.key, !enabled)}
                className={`relative h-8 w-14 shrink-0 rounded-full transition-colors disabled:opacity-60 ${enabled ? 'bg-primary' : 'bg-surface-sunken border border-border'}`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-1 size-6 rounded-full bg-surface-raised shadow-card transition-transform ${enabled ? 'translate-x-7' : 'translate-x-1'}`}
                />
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-text-muted">{t('clients.entitlements.keepsHistory')}</p>
    </div>
  );
}
