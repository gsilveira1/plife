#!/usr/bin/env node
/**
 * Size budget of the client page (`/l/:token`, architecture section 6).
 *
 * The script reads `dist/l/index.html`, finds the island and renderer chunks and the module scripts,
 * and follows the static `import` statements of each chunk. Dynamic `import()` chunks are reported
 * but are not part of the budget, because the page does not load them at start.
 * Each chunk is compressed with gzip level 9. If the total is over the budget, the script exits with 1.
 *
 * Usage: node scripts/check-size.mjs [--json] (run `astro build` first).
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

/**
 * Budget in bytes of gzipped JavaScript that the client page loads at start.
 * Measurement of 2026-10-17: 211.2 KB before finding A3, 170.9 KB after. Budget: 170.9 KB plus about 10 %.
 */
export const CLIENT_PAGE_BUDGET = 188 * 1024;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const page = join(dist, 'l', 'index.html');

function gzipSize(source) {
  return gzipSync(source, { level: 9 }).length;
}

/** Returns the static and the dynamic import specifiers of an ES module chunk. */
export function importsOf(code) {
  const staticImports = new Set();
  const dynamicImports = new Set();
  // `import x from"./a.js"`, `import"./a.js"`, `export * from"./a.js"`.
  for (const m of code.matchAll(
    /(?:\bimport|\bexport)\s*(?:[\w$*{}\s,]+?\s*from\s*)?["'`]([^"'`]+\.js)["'`]/g,
  ))
    staticImports.add(m[1]);
  for (const m of code.matchAll(/\bimport\(\s*["'`]([^"'`]+\.js)["'`]\s*\)/g))
    dynamicImports.add(m[1]);
  for (const s of staticImports) dynamicImports.delete(s);
  return { staticImports: [...staticImports], dynamicImports: [...dynamicImports] };
}

/** Converts a URL of the page (`/_astro/a.js`) or a relative specifier to a path in `dist`. */
function resolveChunk(fromUrl, specifier) {
  const url = specifier.startsWith('/') ? specifier : posix.join(posix.dirname(fromUrl), specifier);
  return posix.normalize(url);
}

export function measure(html, readChunk) {
  const entries = new Set();
  for (const m of html.matchAll(/(?:component-url|renderer-url|before-hydration-url)="([^"]+)"/g))
    if (m[1]) entries.add(m[1]);
  for (const m of html.matchAll(/<script[^>]*\bsrc="([^"]+\.js)"/g)) entries.add(m[1]);
  for (const m of html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g))
    entries.add(m[1]);

  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1] ?? '')
    .join('\n');

  const loaded = new Map();
  const lazy = new Set();
  const queue = [...entries];
  while (queue.length > 0) {
    const url = queue.shift();
    if (loaded.has(url)) continue;
    const code = readChunk(url);
    loaded.set(url, gzipSize(code));
    const { staticImports, dynamicImports } = importsOf(code);
    for (const s of staticImports) queue.push(resolveChunk(url, s));
    for (const d of dynamicImports) lazy.add(resolveChunk(url, d));
  }
  for (const url of loaded.keys()) lazy.delete(url);
  const chunks = [...loaded.entries()].sort((a, b) => b[1] - a[1]);
  const total = chunks.reduce((sum, [, size]) => sum + size, 0) + gzipSize(inline);
  return { total, inline: gzipSize(inline), chunks, lazy: [...lazy] };
}

function main() {
  if (!existsSync(page)) {
    console.error(
      `[size] ${page} does not exist. Run "pnpm --filter @personallife/web build" first.`,
    );
    process.exit(2);
  }
  const html = readFileSync(page, 'utf8');
  const result = measure(html, (url) => readFileSync(join(dist, url), 'utf8'));
  const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
  const out = (line) => process.stdout.write(`${line}\n`);
  if (process.argv.includes('--json')) {
    out(JSON.stringify({ ...result, budget: CLIENT_PAGE_BUDGET }, null, 2));
  } else {
    out('[size] client page /l/:token, gzip -9 of the JavaScript loaded at start:');
    for (const [url, size] of result.chunks) out(`  ${kb(size).padStart(9)}  ${url}`);
    out(`  ${kb(result.inline).padStart(9)}  (inline scripts)`);
    if (result.lazy.length > 0) out(`  lazy chunks (not counted): ${result.lazy.join(', ')}`);
    out(`[size] total ${kb(result.total)}, budget ${kb(CLIENT_PAGE_BUDGET)}`);
  }
  if (result.total > CLIENT_PAGE_BUDGET) {
    console.error(
      `[size] FAIL: the client page loads ${kb(result.total)} of gzipped JavaScript. The budget is ${kb(CLIENT_PAGE_BUDGET)}.`,
    );
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
