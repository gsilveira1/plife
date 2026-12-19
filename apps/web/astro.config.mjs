// @ts-check
import { existsSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import pwa from '@vite-pwa/astro';
import { spaFallbackPath } from './src/utils/spaFallback.ts';
import {
  MEDIA_CACHE_MAX_ENTRIES,
  MEDIA_CACHE_NAME,
  MEDIA_URL_PATTERN,
} from './src/features/exercise-media/offline/config.ts';

// Astro does not copy `.env` into `process.env` for this file; variables already in the environment win.
if (existsSync('.env')) process.loadEnvFile('.env');

/**
 * Dev-only twin of the nginx rewrites: `/app/*`, `/admin/*`, and `/l/*` get the page of the island.
 * @type {import('astro').AstroIntegration}
 */
const spaFallback = {
  name: 'spa-fallback',
  hooks: {
    'astro:server:setup': ({ server }) => {
      server.middlewares.use((req, _res, next) => {
        const [pathname, query] = (req.url ?? '').split('?');
        const page = spaFallbackPath(pathname ?? '');
        if (page) req.url = query === undefined ? page : `${page}?${query}`;
        next();
      });
    },
  },
};

export default defineConfig({
  output: 'static',
  integrations: [
    react(),
    spaFallback,
    pwa({
      // `prompt`: the app shows "Nova versão disponível" and the user decides when to reload (section 6.3).
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'PersonalLife',
        short_name: 'PersonalLife',
        description: 'O CRM do personal trainer, no celular e sem complicação.',
        lang: 'pt-BR',
        start_url: '/app/',
        scope: '/',
        display: 'standalone',
        background_color: '#f7f8fa',
        theme_color: '#14355f',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/icon-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // The integration adds the manifest itself; listing `webmanifest` here would duplicate the entry.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        // nginx answers `/404` with the status 404. Workbox then stops the install of the service worker,
        // and the app does not work offline. So the 404 page is not in the precache.
        globIgnores: ['**/node_modules/**/*', '404.html'],
        // Multi-page app: every page is precached under its own URL, so there is no global fallback.
        // Only the client page must open offline (section 6.1): `/l/<token>` gets the precached `/l` page.
        navigateFallback: '/l',
        navigateFallbackAllowlist: [/^\/l\/[^/]+\/?$/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        // Background Sync relay and the `X-Link-Token` header of the per-link manifest.
        importScripts: ['/sw-extras.js'],
        runtimeCaching: [
          {
            // The active sheet of the client: served stale, refreshed in the background (section 6.3).
            urlPattern: /\/v1\/link\/sheet(\?.*)?$/,
            handler: 'StaleWhileRevalidate',
            method: 'GET',
            options: {
              cacheName: 'link-sheet',
              expiration: { maxEntries: 4, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            // The media routes of an exercise are not cached: the status poll must see the server.
            urlPattern: /\/v1\/exercises(?:\?|$|\/(?![^/?]+\/media(?:[/?]|$)))/,
            handler: 'StaleWhileRevalidate',
            method: 'GET',
            options: {
              cacheName: 'exercises',
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            // Exercise media of the public bucket (section 15.5). It comes before the generic media route.
            // The page pre-downloads into the same cache (`features/exercise-media/offline`).
            // Only full 200 responses are stored; `rangeRequests` slices them into 206 responses, so
            // Safari plays a video from the cache. The 300 MB limit is kept by the page planner, because
            // the ExpirationPlugin has only an entry limit.
            urlPattern: MEDIA_URL_PATTERN,
            handler: 'CacheFirst',
            method: 'GET',
            options: {
              cacheName: MEDIA_CACHE_NAME,
              expiration: { maxEntries: MEDIA_CACHE_MAX_ENTRIES, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
              rangeRequests: true,
              // A CDN can send `Vary: Origin`: the CORS pre-download and the no-cors <img> must match.
              matchOptions: { ignoreVary: true },
            },
          },
          {
            // Media (exercise images, assessment photos): cache-first with a size limit.
            urlPattern: ({ request, url }) =>
              request.destination === 'image' || /\/media\//.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'media',
              expiration: {
                maxEntries: 300,
                maxAgeSeconds: 60 * 60 * 24 * 60,
                purgeOnQuotaError: true,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  vite: {
    optimizeDeps: {
      // Pre-bundle all React island dependencies upfront so navigating between islands in dev
      // does not trigger mid-flight re-optimization (`504 Outdated Optimize Dep`).
      include: [
        '@tanstack/react-query',
        '@tanstack/react-router',
        'dexie',
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-dev-runtime',
        'react/jsx-runtime',
        'uqr',
        'zod',
        'zustand',
        'zustand/middleware',
      ],
    },
    build: {
      // One chunk for each island keeps the client page light (section 6.1).
      rollupOptions: { output: { manualChunks: undefined } },
    },
  },
});
