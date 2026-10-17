import type { LinkScope, LinkType } from '@personallife/contracts';

/**
 * Fixed scopes for each link type (section 5.3). The `MagicLinkGuard` applies them with `@RequireLinkScope(...)`.
 */
export const LINK_SCOPES: Record<LinkType, readonly LinkScope[]> = {
  CLIENT: ['consent:accept', 'sheet:view', 'session:log', 'history:view', 'assessments:view'],
  ANAMNESIS: ['consent:accept', 'anamnesis:view', 'anamnesis:submit'],
};

export function scopesOf(type: LinkType): LinkScope[] {
  return [...LINK_SCOPES[type]];
}
