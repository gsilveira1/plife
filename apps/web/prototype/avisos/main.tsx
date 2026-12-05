/**
 * PROTOTYPE harness (plife #23): renders the Avisos prototype outside the app (no API, no login), as one
 * static HTML file. Build: `pnpm --filter @personallife/web prototype:avisos`.
 */
import { createRoot } from 'react-dom/client';
import '../../src/styles/global.css';
import { AvisosPrototypePage } from '../../src/features/avisos-prototype/AvisosPrototypePage.tsx';

createRoot(document.getElementById('root')!).render(<AvisosPrototypePage />);
