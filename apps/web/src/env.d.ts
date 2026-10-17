/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly PUBLIC_API_URL: string;
  readonly PUBLIC_OTLP_URL: string;
  readonly PUBLIC_APP_VERSION: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/**
 * Virtual module of `vite-plugin-pwa`. The plugin is a transitive dependency of `@vite-pwa/astro`,
 * so the project declares the small part of its types that it uses.
 */
declare module 'virtual:pwa-register' {
  export interface RegisterSWOptions {
    immediate?: boolean;
    onNeedRefresh?: () => void;
    onOfflineReady?: () => void;
    onRegisteredSW?: (swUrl: string, registration: ServiceWorkerRegistration | undefined) => void;
    onRegisterError?: (error: unknown) => void;
  }
  export function registerSW(options?: RegisterSWOptions): (reloadPage?: boolean) => Promise<void>;
}

declare module 'virtual:pwa-info' {
  export interface PwaInfo {
    webManifest: { href: string; useCredentials: boolean; linkTag: string };
    registerSW?: {
      inline: boolean;
      scope: string;
      inlinePath: string;
      registerPath: string;
      type: string;
    };
  }
  export const pwaInfo: PwaInfo | undefined;
}

/** Background Sync API (not in lib.dom for all targets). */
interface SyncManager {
  register(tag: string): Promise<void>;
  getTags(): Promise<string[]>;
}
interface ServiceWorkerRegistration {
  readonly sync?: SyncManager;
}
