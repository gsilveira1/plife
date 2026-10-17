import { useAuth } from '../../app/hooks.ts';
import { t } from '../../i18n/index.ts';

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

/** RN05: red banner while a platform user works inside a tenant with a recorded reason. */
export function ImpersonationBanner() {
  const impersonation = useAuth((s) => s.impersonation);
  const leave = useAuth((s) => s.leaveImpersonation);
  if (!impersonation) return null;
  return (
    <div
      role="alert"
      data-testid="impersonation-banner"
      className="flex flex-wrap items-center gap-2 bg-danger px-4 py-2 text-sm text-danger-fg"
    >
      <span className="flex-1 font-medium">
        {t('adminConsole.impersonationBanner', {
          tenant: impersonation.tenantName,
          reason: impersonation.reason,
        })}
      </span>
      <span className="text-xs">
        {t('adminConsole.impersonationUntil', { time: formatTime(impersonation.expiresAt) })}
      </span>
      <button
        type="button"
        onClick={() => {
          void leave().then(() => window.location.assign('/admin/tenants'));
        }}
        className="min-h-9 rounded-card px-2 font-semibold underline"
      >
        {t('adminConsole.impersonationLeave')}
      </button>
    </div>
  );
}
