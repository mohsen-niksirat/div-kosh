// Art manifest & pure DOM-free fallback/parallax helpers.
// Every image is strictly optional: missing or broken files always fall back
// cleanly to the procedural canvas/SVG look with zero layout shift.

export const HERO_ART_IDS = Object.freeze([
  'rostam',
  'sohrab',
  'gordafarid',
  'siavash',
  'zal',
  'arash',
  'kaveh',
  'esfandiyar',
  'bahram',
  'bijan',
  'faramarz',
  'tahmineh',
]);

export const STAGE_ART_IDS = Object.freeze([
  'mazandaran',
  'desert',
  'glacier',
  'damavand',
  'damavand_peak',
]);

export const BOSS_ART_IDS = Object.freeze([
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

export const COMPANION_ART_IDS = Object.freeze([
  'fereydun',
  'rakhsh',
]);

export const CARD_ART_IDS = Object.freeze([
  'angha_atashin',
  'atash_kaveh',
  'atash_siavash',
  'atashfeshan_sepand',
  'atashkadeh_javid',
  'ayeneh_eskandar',
  'band_simorgh',
  'bow',
  'chah_bijan',
  'cooldown',
  'dagger',
  'damage',
  'damavand_rain',
  'derafsh_atashin',
  'dezh_rooyin',
  'dopeykan_tahamtan',
  'farr_simorgh',
  'firebrand',
  'ganj_afrasiab',
  'gold_bag',
  'gorz_gawsar',
  'gorz_sam',
  'heal_flask',
  'helal_jamshid',
  'kaman_arash',
  'kamand',
  'kamand_ezhdahaband',
  'kaveh_axe',
  'kherad_bozorgmehr',
  'kin_iraj',
  'koos_shahi',
  'lanceshield',
  'mace',
  'magnet',
  'max_hp',
  'mehr_div_sepid',
  'mirror_shield',
  'moon_ring',
  'neyzeh_tahamtan',
  'pand_zal',
  'peyk_arash',
  'peyk_farrokh',
  'separ_rooyintan',
  'simorgh',
  'spear',
  'speed',
  'tigh_tizpar',
  'tir_arash_kamangir',
  'tondbad_shomal',
  'turan_rain',
  'twin_javelins',
  'war_drum',
  'whirlpool',
  'wind_whip',
]);

export const POSTER_ART_IDS = Object.freeze([
  'akvan-card',
  'div-sepid-card',
  'gordafarid-card',
  'rostam-card',
]);

export const ART_LIMITS = Object.freeze({
  portraitMaxBytes: 120 * 1024,
  backgroundMaxBytes: 250 * 1024,
  cardMaxBytes: 60 * 1024,
  posterMaxBytes: 500 * 1024,
  totalMaxBytes: 8 * 1024 * 1024,
});

const ALLOW = Object.freeze({
  heroes: new Set(HERO_ART_IDS),
  stages: new Set(STAGE_ART_IDS),
  bosses: new Set(BOSS_ART_IDS),
  companions: new Set(COMPANION_ART_IDS),
  cards: new Set(CARD_ART_IDS),
  posters: new Set(POSTER_ART_IDS),
});

/** Canonical relative WebP path for an art asset, or null if not in the manifest. */
export function artPath(kind, id) {
  const set = ALLOW[kind];
  if (!set || typeof id !== 'string' || !set.has(id)) return null;
  return `./art/${kind}/${id}.webp`;
}

/**
 * Pure: decide whether to show an art image or fall back to procedural rendering.
 * `available` may be null/undefined (attempt load with onerror fallback), a Set,
 * an Array of strings (`kind/id` or `id`), or a plain boolean map.
 */
export function resolveArtSrc({ kind, id, available = null } = {}) {
  const path = artPath(kind, id);
  if (!path) return null;
  if (available === null || available === undefined) return path;
  const key = `${kind}/${id}`;
  if (available instanceof Set) {
    return available.has(key) || available.has(path) || available.has(id) ? path : null;
  }
  if (Array.isArray(available)) {
    return available.includes(key) || available.includes(path) || available.includes(id) ? path : null;
  }
  if (typeof available === 'object') {
    return available[key] === true || available[path] === true || available[id] === true ? path : null;
  }
  return null;
}

/**
 * Pure: compute clamped background parallax offset in pixels so stage backdrop
 * edges never show at any camera coordinate.
 */
export function clampParallax(camX = 0, camY = 0, { factor = 0.12, maxShift = 48 } = {}) {
  const x = -((Number(camX) || 0) * factor);
  const y = -((Number(camY) || 0) * factor);
  const lim = Math.max(0, Number(maxShift) || 0);
  return {
    x: Math.max(-lim, Math.min(lim, Math.round(x * 10) / 10)) || 0,
    y: Math.max(-lim, Math.min(lim, Math.round(y * 10) / 10)) || 0,
  };
}
