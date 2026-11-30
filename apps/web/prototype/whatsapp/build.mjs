// PROTOTYPE: builds the WhatsApp prototype into one self-contained HTML file (dist-prototype/whatsapp.html).
import { readFileSync, writeFileSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, '../..');
const require = createRequire(path.join(realpathSync(path.join(web, 'node_modules/@astrojs/react')), 'package.json'));
const { build } = await import(require.resolve('vite'));
const react = (await import(require.resolve('@vitejs/plugin-react'))).default;

const out = path.join(web, 'dist-prototype');
await build({
  root: here,
  configFile: false,
  plugins: [react()],
  css: { postcss: web },
  define: { 'import.meta.env.VITE_PROTOTYPE': '"1"' },
  build: { outDir: out, emptyOutDir: true, assetsInlineLimit: 1e9, modulePreload: false },
  logLevel: 'warn',
});
let html = readFileSync(path.join(out, 'index.html'), 'utf8');
const assets = path.join(out, 'assets');
for (const f of readdirSync(assets)) {
  const code = readFileSync(path.join(assets, f), 'utf8');
  if (f.endsWith('.js')) {
    html = html.replace(new RegExp(`<script[^>]*src="[^"]*${f}"[^>]*></script>`), () => '');
    html = html.replace('</body>', () => `<script type="module">${code}</script></body>`);
  }
  if (f.endsWith('.css'))
    html = html.replace(new RegExp(`<link[^>]*href="[^"]*${f}"[^>]*>`), () => `<style>${code}</style>`);
}
writeFileSync(path.join(out, 'whatsapp.html'), html);
console.log('wrote', path.join(out, 'whatsapp.html'), html.length, 'bytes');
