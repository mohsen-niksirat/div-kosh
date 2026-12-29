// Offline-first Service Worker for div-kosh.
// CACHE_NAME and ASSETS are deterministically stamped by `npm run sw:bump` (scripts/sw-bump.mjs).
const CACHE_NAME = 'divkosh-002d84b73c2f';
const ASSETS = [
  './',
  './data/achievements.json',
  './data/arcana.json',
  './data/bosses/akvan.json',
  './data/bosses/arzhang_div.json',
  './data/bosses/div_sepid.json',
  './data/bosses/kolah_khod.json',
  './data/chests.json',
  './data/daily.json',
  './data/drops.json',
  './data/enemies/div_archer.json',
  './data/enemies/div_bomber.json',
  './data/enemies/div_forest.json',
  './data/enemies/div_heavy.json',
  './data/enemies/div_light.json',
  './data/enemies/div_shield.json',
  './data/enemies/div_stalker.json',
  './data/enemies/spider_black.json',
  './data/evolutions.json',
  './data/heroes/arash.json',
  './data/heroes/gordafarid.json',
  './data/heroes/kaveh.json',
  './data/heroes/rostam.json',
  './data/heroes/siavash.json',
  './data/heroes/sohrab.json',
  './data/heroes/zal.json',
  './data/meta.json',
  './data/quests.json',
  './data/shop.json',
  './data/stages/damavand.json',
  './data/stages/mazandaran.json',
  './data/unions.json',
  './data/upgrades.json',
  './data/waves.json',
  './data/weapons/bow.json',
  './data/weapons/dagger.json',
  './data/weapons/firebrand.json',
  './data/weapons/kamand.json',
  './data/weapons/kaveh_axe.json',
  './data/weapons/lanceshield.json',
  './data/weapons/mace.json',
  './data/weapons/simorgh.json',
  './data/weapons/spear.json',
  './data/weapons/wind_whip.json',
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
  './src/game/achievements.js',
  './src/game/arcana.js',
  './src/game/chests.js',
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
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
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

  // Atomic versioned snapshot: serve HTML navigations and static ASSETS cache-first
  // from CACHE_NAME so HTML and JS/CSS/JSON never mix across versions.
  const isNav = req.mode === 'navigate' || url.pathname.endsWith('.html');
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(req).then((cached) => {
        if (cached) return cached;
        if (isNav) {
          return cache.match('./index.html').then((shell) => {
            if (shell) return shell;
            return fetch(req).then((res) => {
              if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
              return res;
            });
          });
        }
        return fetch(req).then((res) => {
          if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
          return res;
        });
      }),
    ),
  );
});
