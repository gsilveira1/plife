import { describe, expect, it } from 'vitest';
import {
  injectLinkManifest,
  linkManifestUrl,
  removeLinkManifest,
  tokenFromPath,
} from './manifest.ts';

describe('link manifest', () => {
  it('builds the manifest URL on the API', () => {
    expect(linkManifestUrl('https://api.test/')).toBe(
      'https://api.test/v1/link/manifest.webmanifest',
    );
  });

  it('injects one manifest link and replaces an older one', () => {
    const old = document.createElement('link');
    old.rel = 'manifest';
    old.href = '/manifest.webmanifest';
    document.head.appendChild(old);
    injectLinkManifest('https://api.test');
    injectLinkManifest('https://api.test');
    const links = document.querySelectorAll('link[rel="manifest"]');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', 'https://api.test/v1/link/manifest.webmanifest');
    expect(links[0]).toHaveAttribute('crossorigin', 'use-credentials');
    removeLinkManifest();
    expect(document.querySelectorAll('link[rel="manifest"]')).toHaveLength(0);
  });

  it('reads the token from the page path', () => {
    expect(tokenFromPath('/l/abc-DEF_123')).toBe('abc-DEF_123');
    expect(tokenFromPath('/l/abc/')).toBe('abc');
    expect(tokenFromPath('/l/')).toBeNull();
    expect(tokenFromPath('/app')).toBeNull();
  });
});
