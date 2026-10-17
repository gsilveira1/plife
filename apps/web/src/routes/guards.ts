/**
 * Pure route guards. The route trees call them in `beforeLoad` and throw a redirect with the result.
 */
import type { Permission } from '@personallife/authz';
import type { AuthStore } from '../stores/authStore.ts';

export type GuardResult =
  | { allow: true }
  | { allow: false; redirectTo: string; reason: 'anonymous' | 'forbidden' | 'platform-only' };

type AuthSnapshot = Pick<AuthStore, 'status' | 'can' | 'isPlatformMember'>;

export function loginUrl(next: string): string {
  return `/login?next=${encodeURIComponent(next)}`;
}

/** Trainer area: the user must be authenticated. */
export function requireAuth(auth: AuthSnapshot, next: string): GuardResult {
  if (auth.status !== 'authenticated')
    return { allow: false, redirectTo: loginUrl(next), reason: 'anonymous' };
  return { allow: true };
}

/** A section that needs one permission. Without it the user goes to the area home. */
export function requirePermission(
  auth: AuthSnapshot,
  next: string,
  permission: Permission,
  home: string,
): GuardResult {
  const base = requireAuth(auth, next);
  if (!base.allow) return base;
  if (!auth.can(permission)) return { allow: false, redirectTo: home, reason: 'forbidden' };
  return { allow: true };
}

/** Admin console: the user must hold a platform membership. */
export function requirePlatform(auth: AuthSnapshot, next: string): GuardResult {
  const base = requireAuth(auth, next);
  if (!base.allow) return base;
  if (!auth.isPlatformMember())
    return { allow: false, redirectTo: '/app', reason: 'platform-only' };
  return { allow: true };
}

/** Accepts only a same-origin relative path for the `next` parameter, to prevent open redirects. */
export function safeNext(value: string | null | undefined, fallback: string): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\'))
    return fallback;
  return value;
}
