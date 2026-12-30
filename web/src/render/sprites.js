// Transparent Shahnameh miniature sprite manifest, pure sizing/facing helpers,
// and one-time decoded Image + pre-baked white flash silhouette cache.
// Pure helpers work in Node without DOM; missing/failed sprites always fall back
// cleanly to the procedural vector rigs in heroes.js / demons.js.

export const HERO_SPRITE_IDS = Object.freeze([
  'arash',
  'bahram',
  'bijan',
  'esfandiyar',
  'faramarz',
  'gordafarid',
  'kaveh',
  'rostam',
  'siavash',
  'sohrab',
  'tahmineh',
  'zal',
]);

export const ENEMY_SPRITE_IDS = Object.freeze([
  'camel_div',
  'chain_guard',
  'div_archer',
  'div_bomber',
  'div_forest',
  'div_heavy',
  'div_light',
  'div_shield',
  'div_stalker',
  'ice_div',
  'mirage_div',
  'snake_mage',
  'spider_black',
  'stone_thrower',
]);

export const BOSS_SPRITE_IDS = Object.freeze([
  'akvan',
  'arnavaz_guard',
  'arzhang_div',
  'avalanche_maker',
  'desert_dragon',
  'div_sepid',
  'div_sepid_reborn',
  'ifrit_mirage',
  'kolah_khod',
  'zahhak',
]);

export const SPRITE_ALLOW = Object.freeze({
  heroes: new Set(HERO_SPRITE_IDS),
  enemies: new Set(ENEMY_SPRITE_IDS),
  bosses: new Set(BOSS_SPRITE_IDS),
});

// Native art facing direction verified from sprites-contact.png:
// 1 = faces right (+x), -1 = faces left (-x).
// All 14 enemies and all 10 bosses face left; all heroes face right except kaveh.
const LEFT_FACING_HEROES = new Set(['kaveh']);

export function spriteFacing(kind, id) {
  if (kind === 'heroes') return LEFT_FACING_HEROES.has(id) ? -1 : 1;
  return -1;
}

/** Relative WebP sprite path for a character, or null if not in the manifest. */
export function spritePath(kind, id) {
  const set = SPRITE_ALLOW[kind];
  if (!set || typeof id !== 'string' || !set.has(id)) return null;
  return `./sprites/${kind}/${id}.webp`;
}

/**
 * Pure: compute target sprite height in world pixels.
 * Normal enemies (~46px), hero (~1.2x -> 56px), bosses (~2.5x -> 112-127px).
 */
export function targetSpriteHeight(kind, radius = 12) {
  const r = Math.max(8, Number(radius) || 12);
  if (kind === 'heroes') return 56;
  if (kind === 'bosses') return Math.round(112 + Math.max(0, r - 34) * 1.1);
  if (r <= 14) return Math.round(46 + Math.max(0, r - 11) * 1.5);
  return Math.round(54 + Math.max(0, r - 17) * 2.5);
}

/** Pure: compute draw width/height preserving aspect ratio and clamping overly wide art. */
export function fitSpriteBox(natW, natH, kind, radius = 12) {
  const w = Math.max(1, Number(natW) || 1);
  const h = Math.max(1, Number(natH) || 1);
  const th = targetSpriteHeight(kind, radius);
  let dh = th;
  let dw = th * (w / h);
  const maxW = th * 1.48;
  if (dw > maxW) {
    const s = maxW / dw;
    dw *= s;
    dh *= s;
  }
  return { w: dw, h: dh };
}

/**
 * Pre-bake a crisp warm-white silhouette canvas ONCE per loaded sprite so peak
 * 140-enemy hit-flash draws a single cached drawImage with zero per-frame filter or GC.
 */
function bakeFlashCanvas(img) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  try {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width || 128;
    c.height = img.naturalHeight || img.height || 128;
    const fc = c.getContext('2d');
    if (!fc) return null;
    fc.drawImage(img, 0, 0, c.width, c.height);
    fc.globalCompositeOperation = 'source-in';
    fc.fillStyle = '#fffdf7';
    fc.fillRect(0, 0, c.width, c.height);
    return c;
  } catch {
    return null;
  }
}

/**
 * Create a browser sprite cache that decodes each WebP once, bakes its hit-flash
 * silhouette once, and safely returns null for missing/loading/broken entries.
 */
export function createSpriteCache({ preload = false } = {}) {
  const entries = new Map();
  const canLoad = typeof Image === 'function';

  function ensure(kind, id) {
    if (!canLoad) return null;
    const path = spritePath(kind, id);
    if (!path) return null;
    let rec = entries.get(path);
    if (rec) return rec.ready ? rec : null;

    rec = { img: new Image(), flash: null, ready: false, failed: false, dwCache: 0, dhCache: 0, rCache: -1 };
    entries.set(path, rec);
    const img = rec.img;
    img.decoding = 'async';

    const finalize = () => {
      if (rec.failed || rec.ready) return;
      if (!(img.naturalWidth > 0 && img.naturalHeight > 0)) {
        rec.failed = true;
        return;
      }
      rec.flash = bakeFlashCanvas(img);
      rec.ready = true;
    };

    img.onerror = () => {
      rec.failed = true;
    };
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(finalize, finalize);
      } else {
        finalize();
      }
    };
    img.src = path;
    return null;
  }

  function preloadAll() {
    if (!canLoad) return;
    for (const id of HERO_SPRITE_IDS) ensure('heroes', id);
    for (const id of ENEMY_SPRITE_IDS) ensure('enemies', id);
    for (const id of BOSS_SPRITE_IDS) ensure('bosses', id);
  }

  function preloadKinds(heroId = null) {
    if (!canLoad) return;
    if (heroId) ensure('heroes', heroId);
    for (const id of ENEMY_SPRITE_IDS) ensure('enemies', id);
    for (const id of BOSS_SPRITE_IDS) ensure('bosses', id);
  }

  if (preload && canLoad) preloadAll();

  return {
    get: ensure,
    preloadAll,
    preloadKinds,
    stats() {
      let ready = 0;
      let failed = 0;
      for (const r of entries.values()) {
        if (r.ready) ready++;
        else if (r.failed) failed++;
      }
      return { total: entries.size, ready, failed };
    },
  };
}

/**
 * Draw one cached sprite directly onto `ctx` at local origin (0, 0) with feet
 * anchored near `feetY`, horizontal flip (no rotation), subtle bob + squash/stretch,
 * and zero per-frame object allocations.
 * Returns the drawn height (>0) when rendered, or 0 to signal procedural fallback.
 */
export function drawCachedSprite(ctx, rec, kind, id, radius, dirX, moveMag, phase, feetY, flash = false) {
  if (!rec || !rec.ready) return 0;
  if (rec.rCache !== radius) {
    const box = fitSpriteBox(rec.img.naturalWidth, rec.img.naturalHeight, kind, radius);
    rec.dwCache = box.w;
    rec.dhCache = box.h;
    rec.rCache = radius;
  }
  const dw = rec.dwCache;
  const dh = rec.dhCache;
  const m = moveMag < 0 ? 0 : moveMag > 1 ? 1 : moveMag;
  const native = spriteFacing(kind, id);
  const flip = (dirX < 0 ? -1 : 1) * native;
  const wave = Math.sin(phase);
  const bob = Math.abs(wave) * (kind === 'bosses' ? 3.2 : 2.6) * m + Math.sin(phase * 0.5) * 0.65 * (1 - m * 0.6);
  const squashAmt = (kind === 'bosses' ? 0.025 : 0.042) * m + 0.008;
  const sx = flip * (1 + wave * squashAmt);
  const sy = 1 - wave * squashAmt;

  ctx.save();
  ctx.translate(0, feetY - bob);
  ctx.scale(sx, sy);
  if (flash && rec.flash) {
    ctx.drawImage(rec.flash, -dw * 0.5, -dh, dw, dh);
  } else {
    ctx.drawImage(rec.img, -dw * 0.5, -dh, dw, dh);
  }
  ctx.restore();
  return dh;
}
