// Offline-first Service Worker for div-kosh.
// CACHE_NAME and ASSETS are deterministically stamped by `npm run sw:bump` (scripts/sw-bump.mjs).
const CACHE_NAME = 'divkosh-4a0936d57700';
const ASSETS = [
  './',
  './art/bosses/akvan.webp',
  './art/bosses/div_sepid.webp',
  './art/bosses/zahhak.webp',
  './art/heroes/arash.webp',
  './art/heroes/bahram.webp',
  './art/heroes/bijan.webp',
  './art/heroes/esfandiyar.webp',
  './art/heroes/faramarz.webp',
  './art/heroes/gordafarid.webp',
  './art/heroes/kaveh.webp',
  './art/heroes/rostam.webp',
  './art/heroes/siavash.webp',
  './art/heroes/sohrab.webp',
  './art/heroes/tahmineh.webp',
  './art/heroes/zal.webp',
  './art/stages/damavand.webp',
  './art/stages/damavand_peak.webp',
  './art/stages/desert.webp',
  './art/stages/glacier.webp',
  './art/stages/mazandaran.webp',
  './audio/music/battle-base.m4a',
  './audio/music/battle-intensity.m4a',
  './audio/music/boss.m4a',
  './audio/music/defeat.m4a',
  './audio/music/menu.m4a',
  './audio/music/victory.m4a',
  './data/achievements.json',
  './data/arcana.json',
  './data/bosses/akvan.json',
  './data/bosses/arnavaz_guard.json',
  './data/bosses/arzhang_div.json',
  './data/bosses/avalanche_maker.json',
  './data/bosses/desert_dragon.json',
  './data/bosses/div_sepid.json',
  './data/bosses/div_sepid_reborn.json',
  './data/bosses/ifrit_mirage.json',
  './data/bosses/kolah_khod.json',
  './data/bosses/zahhak.json',
  './data/chests.json',
  './data/daily.json',
  './data/dastan.json',
  './data/drops.json',
  './data/enemies/camel_div.json',
  './data/enemies/chain_guard.json',
  './data/enemies/div_archer.json',
  './data/enemies/div_bomber.json',
  './data/enemies/div_forest.json',
  './data/enemies/div_heavy.json',
  './data/enemies/div_light.json',
  './data/enemies/div_shield.json',
  './data/enemies/div_stalker.json',
  './data/enemies/ice_div.json',
  './data/enemies/mirage_div.json',
  './data/enemies/snake_mage.json',
  './data/enemies/spider_black.json',
  './data/enemies/stone_thrower.json',
  './data/evolutions.json',
  './data/heroes/arash.json',
  './data/heroes/bahram.json',
  './data/heroes/bijan.json',
  './data/heroes/esfandiyar.json',
  './data/heroes/faramarz.json',
  './data/heroes/gordafarid.json',
  './data/heroes/kaveh.json',
  './data/heroes/rostam.json',
  './data/heroes/siavash.json',
  './data/heroes/sohrab.json',
  './data/heroes/tahmineh.json',
  './data/heroes/zal.json',
  './data/landmarks.json',
  './data/meta.json',
  './data/music.json',
  './data/quests.json',
  './data/shop.json',
  './data/stages/damavand.json',
  './data/stages/damavand_peak.json',
  './data/stages/desert.json',
  './data/stages/glacier.json',
  './data/stages/mazandaran.json',
  './data/unions.json',
  './data/upgrades.json',
  './data/verses.json',
  './data/waves.json',
  './data/weapons/bow.json',
  './data/weapons/dagger.json',
  './data/weapons/damavand_rain.json',
  './data/weapons/firebrand.json',
  './data/weapons/kamand.json',
  './data/weapons/kaveh_axe.json',
  './data/weapons/lanceshield.json',
  './data/weapons/mace.json',
  './data/weapons/mirror_shield.json',
  './data/weapons/moon_ring.json',
  './data/weapons/simorgh.json',
  './data/weapons/spear.json',
  './data/weapons/twin_javelins.json',
  './data/weapons/war_drum.json',
  './data/weapons/whirlpool.json',
  './data/weapons/wind_whip.json',
  './favicon.ico',
  './fonts/gulzar-persian.woff2',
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
  './sprites/bosses/akvan.webp',
  './sprites/bosses/arnavaz_guard.webp',
  './sprites/bosses/arzhang_div.webp',
  './sprites/bosses/avalanche_maker.webp',
  './sprites/bosses/desert_dragon.webp',
  './sprites/bosses/div_sepid.webp',
  './sprites/bosses/div_sepid_reborn.webp',
  './sprites/bosses/ifrit_mirage.webp',
  './sprites/bosses/kolah_khod.webp',
  './sprites/bosses/zahhak.webp',
  './sprites/enemies/camel_div.webp',
  './sprites/enemies/chain_guard.webp',
  './sprites/enemies/div_archer.webp',
  './sprites/enemies/div_bomber.webp',
  './sprites/enemies/div_forest.webp',
  './sprites/enemies/div_heavy.webp',
  './sprites/enemies/div_light.webp',
  './sprites/enemies/div_shield.webp',
  './sprites/enemies/div_stalker.webp',
  './sprites/enemies/ice_div.webp',
  './sprites/enemies/mirage_div.webp',
  './sprites/enemies/snake_mage.webp',
  './sprites/enemies/spider_black.webp',
  './sprites/enemies/stone_thrower.webp',
  './sprites/heroes/arash.webp',
  './sprites/heroes/bahram.webp',
  './sprites/heroes/bijan.webp',
  './sprites/heroes/esfandiyar.webp',
  './sprites/heroes/faramarz.webp',
  './sprites/heroes/gordafarid.webp',
  './sprites/heroes/kaveh.webp',
  './sprites/heroes/rostam.webp',
  './sprites/heroes/siavash.webp',
  './sprites/heroes/sohrab.webp',
  './sprites/heroes/tahmineh.webp',
  './sprites/heroes/zal.webp',
  './src/core/ads.js',
  './src/core/audio.js',
  './src/core/engine.js',
  './src/core/music.js',
  './src/core/nav.js',
  './src/core/save.js',
  './src/core/tg.js',
  './src/core/time.js',
  './src/game/achievements.js',
  './src/game/affixes.js',
  './src/game/arcana.js',
  './src/game/chests.js',
  './src/game/daily.js',
  './src/game/dastan.js',
  './src/game/economy.js',
  './src/game/effects.js',
  './src/game/enemies.js',
  './src/game/hazards.js',
  './src/game/hero.js',
  './src/game/landmarks.js',
  './src/game/patrol.js',
  './src/game/props.js',
  './src/game/quests.js',
  './src/game/run-commit.js',
  './src/game/step.js',
  './src/game/streak.js',
  './src/game/waves.js',
  './src/game/weapons.js',
  './src/game/weekly.js',
  './src/game/world-map.js',
  './src/game/world.js',
  './src/main.js',
  './src/render/camera.js',
  './src/render/canvas.js',
  './src/render/demons.js',
  './src/render/heroes.js',
  './src/render/postfx.js',
  './src/render/rig.js',
  './src/render/sprites.js',
  './src/ui/art.js',
  './src/ui/icons.js',
  './src/ui/quests.js',
  './src/ui/records.js',
  './src/ui/streak.js',
  './src/ui/ui.js',
  './src/ui/verse-card.js',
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
