/**
 * Per-link web app manifest (section 6.4).
 *
 * After the unlock, the page injects `<link rel="manifest">` that points to the API. The browser fetches
 * the manifest without custom headers, so the service worker (`public/sw-extras.js`) adds the
 * `X-Link-Token` header from the URL of the page (`/l/<token>`) when it proxies that request.
 * The API validates the token hash and answers the manifest with `start_url` and `scope` on `/l/<token>`.
 */
export const LINK_MANIFEST_PATH = '/v1/link/manifest.webmanifest';
export const LINK_TOKEN_HEADER = 'X-Link-Token';

export function linkManifestUrl(apiUrl: string): string {
  return `${apiUrl.replace(/\/$/, '')}${LINK_MANIFEST_PATH}`;
}

/** Replaces any manifest link of the document with the per-link manifest. Idempotent. */
export function injectLinkManifest(apiUrl: string, doc: Document = document): HTMLLinkElement {
  const href = linkManifestUrl(apiUrl);
  const existing = doc.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (existing && existing.href === href) return existing;
  existing?.remove();
  const link = doc.createElement('link');
  link.rel = 'manifest';
  link.href = href;
  link.crossOrigin = 'use-credentials';
  doc.head.appendChild(link);
  return link;
}

export function removeLinkManifest(doc: Document = document): void {
  doc.querySelector('link[rel="manifest"]')?.remove();
}

/** Reads the link token from a client page path. */
export function tokenFromPath(pathname: string): string | null {
  const m = /^\/l\/([^/?#]+)\/?$/.exec(pathname);
  return m?.[1] ?? null;
}
