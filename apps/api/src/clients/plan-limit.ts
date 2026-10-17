/**
 * RN36: a tenant that reached the active client limit of its plan cannot activate one more client.
 * `limit === null` means "no limit" (STUDIO). Pure function, so the rule has a unit test without a database.
 */
export function canActivateClient(activeCount: number, limit: number | null): boolean {
  if (limit === null) return true;
  return activeCount < limit;
}

// RN37: the limit of each plan comes from `PlatformConfigService.planLimitOf` (common/platform-config.service.ts).
