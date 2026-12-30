// Deterministic Service Worker stamper (CRLF-normalized SHA-256 across web/).
// Usage:
//   node scripts/sw-bump.mjs          # update web/sw.js CACHE_NAME + ASSETS
//   node scripts/sw-bump.mjs --check  # exit 1 if web/sw.js is out of sync

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, extname, resolve } from 'node:path';

const ROOT = resolve(process.cwd());
const WEB_DIR = join(ROOT, 'web');
const SW_PATH = join(WEB_DIR, 'sw.js');
const CHECK_ONLY = process.argv.includes('--check');

const INCLUDE_EXT = new Set([
  '.html',
  '.css',
  '.js',
  '.json',
  '.woff2',
  '.svg',
  '.png',
  '.webp',
  '.ico',
  '.webmanifest',
  '.m4a',
  '.mp3',
]);
const TEXT_EXT = new Set(['.html', '.css', '.js', '.json', '.svg', '.webmanifest']);
// Social preview image is hashed for versioning, excluded from pre-cache to keep 3G install lean.
const EXCLUDE_PRECACHE = new Set(['og-image.png']);

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(full));
    } else if (entry.isFile()) {
      const rel = relative(WEB_DIR, full).replace(/\\/g, '/');
      if (rel === 'sw.js') continue;
      if (INCLUDE_EXT.has(extname(entry.name).toLowerCase())) out.push({ full, rel });
    }
  }
  return out;
}

const files = walk(WEB_DIR).sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
const hasher = createHash('sha256');
for (const f of files) {
  hasher.update(`${f.rel}\0`);
  const ext = extname(f.rel).toLowerCase();
  if (TEXT_EXT.has(ext)) {
    const normalized = readFileSync(f.full, 'utf8').replace(/\r\n/g, '\n');
    hasher.update(normalized, 'utf8');
  } else {
    hasher.update(readFileSync(f.full));
  }
  hasher.update('\0');
}
const digest = hasher.digest('hex').slice(0, 12);
const cacheName = `divkosh-${digest}`;
const precache = ['./', ...files.map((f) => `./${f.rel}`).filter((p) => !EXCLUDE_PRECACHE.has(p.slice(2)))];

const current = readFileSync(SW_PATH, 'utf8').replace(/\r\n/g, '\n');
const assetsBlock = `const ASSETS = [\n${precache.map((p) => `  '${p}',`).join('\n')}\n];`;
const next = current
  .replace(/const CACHE_NAME = '[^']*';/, `const CACHE_NAME = '${cacheName}';`)
  .replace(/const ASSETS = \[[\s\S]*?\];/, assetsBlock);

if (CHECK_ONLY) {
  if (current !== next) {
    console.error(`sw-check FAILED: web/sw.js is out of sync (expected ${cacheName}, ${precache.length} precached assets). Run: npm run sw:bump`);
    process.exit(1);
  }
  console.log(`sw-check ok: ${cacheName} (${files.length} hashed, ${precache.length} precached)`);
} else {
  writeFileSync(SW_PATH, next, 'utf8');
  console.log(`sw-bump wrote ${cacheName} (${files.length} hashed, ${precache.length} precached)`);
}
