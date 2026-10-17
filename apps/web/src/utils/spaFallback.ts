/**
 * Routes that one static page serves for every sub-path. The infra agent builds the nginx rewrite
 * list from this file; `astro.config.mjs` uses it for the dev server.
 *
 * `/app/*`   -> `/app/index.html`   (trainer island)
 * `/admin/*` -> `/admin/index.html` (admin island)
 * `/l/*`     -> `/l/index.html`     (client island; the token is the last path segment)
 */
export const DYNAMIC_ROUTES = ['/app/*', '/admin/*', '/l/*'] as const;

/** Returns the page path that serves `pathname`, or null when the path is static. */
export function spaFallbackPath(pathname: string): string | null {
  for (const pattern of DYNAMIC_ROUTES) {
    const base = pattern.slice(0, -2);
    if (pathname === base || pathname === `${base}/` || pathname.startsWith(`${base}/`)) {
      if (/\.[a-z0-9]+$/i.test(pathname) && pathname !== base) return null;
      return `${base}/`;
    }
  }
  return null;
}
