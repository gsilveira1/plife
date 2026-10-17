import { SetMetadata } from '@nestjs/common';

export const AUTHENTICATED_KEY = 'personallife:authenticated';

export interface AuthenticatedOptions {
  /** Accept the short-lived MFA token (purpose `setup`) in place of an access token. Only for the MFA setup routes. */
  allowMfaSetupToken?: boolean;
}

/** Marks a route that needs a valid user session but no specific permission (own profile, logout, MFA). */
export const Authenticated = (options: AuthenticatedOptions = {}) =>
  SetMetadata(AUTHENTICATED_KEY, options);
