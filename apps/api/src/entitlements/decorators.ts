import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import type { Entitlement } from '@personallife/contracts';
import { EntitlementsGuard } from './entitlements.guard';

export const REQUIRE_ENTITLEMENT_KEY = 'personallife:entitlement';

/**
 * The route needs the feature flag of the client switched on (RN29). The client is `:id` of the route for
 * trainer routes, or the client of the link session for `/v1/link/*` routes. Off: 403 `ENTITLEMENT_DISABLED`.
 */
export const RequireEntitlement = (feature: Entitlement) =>
  applyDecorators(SetMetadata(REQUIRE_ENTITLEMENT_KEY, feature), UseGuards(EntitlementsGuard));
