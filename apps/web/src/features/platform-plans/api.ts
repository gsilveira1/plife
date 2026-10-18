/**
 * Server state of the platform plan catalog (RN43, `GET /v1/platform/plans`), read only.
 * The limits and the prices change only when the platform admin saves the config.
 */
import { useQuery } from '@tanstack/react-query';
import { PlatformPlanCatalog } from '@personallife/contracts';
import { getContainer } from '../../services/container.ts';

export const PLATFORM_PLANS_PATH = '/v1/platform/plans';

export const platformPlanKeys = {
  catalog: ['platform', 'plans'] as const,
};

export function usePlatformPlans() {
  return useQuery({
    queryKey: platformPlanKeys.catalog,
    queryFn: () => getContainer().http.get(PLATFORM_PLANS_PATH, { schema: PlatformPlanCatalog }),
    staleTime: 5 * 60_000,
  });
}
