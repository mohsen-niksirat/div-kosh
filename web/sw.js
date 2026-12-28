// Offline-first Service Worker for div-kosh.
// CACHE_NAME and ASSETS are deterministically stamped by `npm run sw:bump` (scripts/sw-bump.mjs).
const CACHE_NAME = 'divkosh-e9fafb9ec765';
const ASSETS = [
  './',
  './data/bosses/akvan.json',
  './data/bosses/div_sepid.json',
  './data/daily.json',
  './data/enemies/div_archer.json',
  './data/enemies/div_bomber.json',
  './data/enemies/div_heavy.json',
  './data/enemies/div_light.json',
  './data/enemies/div_shield.json',
  './data/enemies/div_stalker.json',
  './data/heroes/gordafarid.json',
  './data/heroes/rostam.json',
  './data/heroes/sohrab.json',
  './data/meta.json',
  './data/quests.json',
  './data/shop.json',
  './data/upgrades.json',
  './data/waves.json',
  './data/weapons/bow.json',
  './data/weapons/dagger.json',
  './data/weapons/lanceshield.json',
  './data/weapons/mace.json',
  './data/weapons/simorgh.json',
  './data/weapons/spear.json',
  './favicon.ico',
  './fonts/vazirmatn-var-arabic.woff2',
  './fonts/vazirmatn-var-latin-ext.woff2',
  './fonts/vazirmatn-var-latin.woff2',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/icon.svg',
  './index.html',
  './manifest.webmanifest',
  './src/core/audio.js',
  './src/core/engine.js',
  './src/core/nav.js',
  './src/core/save.js',
  './src/core/tg.js',
  './src/core/time.js',
  './src/game/daily.js',
  './src/game/effects.js',
  './src/game/enemies.js',
  './src/game/hero.js',
  './src/game/quests.js',
  './src/game/run-commit.js',
  './src/game/step.js',
  './src/game/streak.js',
  './src/game/waves.js',
  './src/game/weapons.js',
  './src/game/world.js',
  './src/main.js',
  './src/render/camera.js',
  './src/render/canvas.js',
  './src/render/demons.js',
  './src/render/heroes.js',
  './src/render/postfx.js',
  './src/render/rig.js',
  './src/ui/icons.js',
  './src/ui/quests.js',
  './src/ui/records.js',
  './src/ui/streak.js',
  './src/ui/ui.js',
  './style.css',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('divkosh-') && k !== CACHE_NAME).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/')) return;

  // HTML navigations: network-first with cached fallback for offline launch.
  if (req.mode === 'navigate' || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html'))),
    );
    return;
  }

  // Static assets: stale-while-revalidate for fast offline-first startup.
  event.respondWith(
    caches.match(req).then((cached) => {
      const fresh = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || fresh;
    }),
  );
});
