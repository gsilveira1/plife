import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { setDictionary } from '../i18n/index.ts';
import { ptBR } from '../i18n/pt-BR.ts';

// The islands register their texts at boot. Unit tests render single components: give them all texts.
// `i18n/client-messages.test.ts` proves that the client page registers every text that it uses.
setDictionary(ptBR);

// jsdom has no `matchMedia`; components read it for the theme and the install hint.
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

afterEach(() => {
  cleanup();
});

// jsdom does not implement media playback. The video components call `play()` to read the autoplay result.
if (typeof HTMLMediaElement !== 'undefined') {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLMediaElement.prototype.pause = () => undefined;
}

// axe-core probes the canvas; jsdom has none. A silent stub keeps the test output clean.
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = (() =>
    null) as unknown as HTMLCanvasElement['getContext'];
}
