/**
 * PROTOTYPE harness (plife #11): renders the WhatsApp prototype outside the app (no API, no login), so it can be
 * shared as one static HTML file. Build: `pnpm --filter @personallife/web prototype:whatsapp`.
 */
import { createRoot } from 'react-dom/client';
import '../../src/styles/global.css';
import { WhatsappPrototypePage } from '../../src/features/whatsapp-prototype/WhatsappPrototypePage.tsx';

createRoot(document.getElementById('root')!).render(
  <div className="mx-auto max-w-6xl px-4">
    <WhatsappPrototypePage />
  </div>,
);
