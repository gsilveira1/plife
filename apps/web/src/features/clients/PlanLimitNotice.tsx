import { t } from '../../i18n/index.ts';
import type { HttpError } from '../../services/http.ts';

/** Link to the plan information. The billing page comes after the MVP; the landing explains the plans. */
export const PLAN_INFO_HREF = '/#planos';

/** RN36 message with the limit from the problem document and a link to the plan information. */
export function PlanLimitNotice({ problem }: { problem: HttpError }) {
  const limit = problem.problem['limit'];
  const plan = problem.problem['plan'];
  const hasLimit = typeof limit === 'number' && typeof plan === 'string';
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-card bg-warning p-4 text-warning-fg">
      <p className="font-semibold">{t('clients.planLimitTitle')}</p>
      <p className="text-sm">
        {hasLimit
          ? t('clients.planLimitBody', { plan, limit })
          : t('clients.planLimitBodyNoLimit')}
      </p>
      <a href={PLAN_INFO_HREF} className="text-sm font-semibold underline">
        {t('clients.planLimitLink')}
      </a>
    </div>
  );
}
