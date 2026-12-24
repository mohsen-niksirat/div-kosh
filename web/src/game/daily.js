// Daily challenge — deterministic per-day config. Pure logic, no DOM, no fetch.
//
// HOW TO WIRE (main.js):
//   1. Load web/data/daily.json into data.daily (add 'daily.json' to INDEX; it has no folder,
//      so treat it like waves/upgrades/meta: `if (p === 'daily.json') data.daily = j;`).
//   2. Start a daily run: `const cfg = getDailyConfig(getDailyKey(), data.daily);` then build the
//      world with hero `data.heroes[cfg.hero] || data.heroes.rostam` and call `applyDaily(world, cfg)`.
//   3. Enemy spawn site (waves.js): pass `dailySpawnHook(world, def)` to spawnAtEdge instead of
//      `def`. Bosses are NOT scaled — only wave enemies.
//   4. Result screen: `score = dailyScore(w.score, cfg)`; run length is `cfg.duration` (600s).
//   5. UI copy: `cfg.label` (mode title), `cfg.name` (today's template), `cfg.desc` (description).

const DAY_MS = 86400000;
export const DAILY_DEFAULTS = Object.freeze({
  duration: 600,
  label: 'چالش روزانه',
  fallbackTemplate: Object.freeze({ name: 'تعادل روز', desc: '', enemySpeed: 1, spawnRate: 1, scoreMult: 1 }),
  fallbackHeroes: Object.freeze(['rostam']),
});

/** 'YYYY-MM-DD' in UTC for the given date (default: now). */
export function getDailyKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Day-of-year in UTC (1-based) for a 'YYYY-MM-DD' key. */
export function dayOfYear(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / DAY_MS) + 1;
}

/** Deterministic 32-bit unsigned integer hash of a string (FNV-1a). */
export function seedFor(key) {
  let h = 0x811c9dc5;
  const s = String(key);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Day config: template and hero rotate by dayOfYear; everything is derived from the key. */
export function getDailyConfig(key, daily) {
  const d = daily || {};
  const templates = Array.isArray(d.templates) && d.templates.length ? d.templates : [DAILY_DEFAULTS.fallbackTemplate];
  const heroes = Array.isArray(d.heroes) && d.heroes.length ? d.heroes : [...DAILY_DEFAULTS.fallbackHeroes];
  const doy = dayOfYear(key);
  const tpl = templates[((doy % templates.length) + templates.length) % templates.length];
  return {
    key,
    seed: seedFor(key),
    hero: heroes[((doy % heroes.length) + heroes.length) % heroes.length],
    modifiers: {
      enemySpeed: tpl.enemySpeed,
      spawnRate: tpl.spawnRate,
      scoreMult: tpl.scoreMult,
    },
    duration: DAILY_DEFAULTS.duration,
    label: DAILY_DEFAULTS.label,
    name: tpl.name,
    desc: tpl.desc,
    templateIndex: templates.indexOf(tpl),
  };
}

/** Store cfg on world and scale wave spawn pacing by 1/spawnRate. Waves are cloned, so the
 *  shared data.waves object loaded once at boot is never mutated. Enemy speed is NOT changed here;
 *  it is applied per spawn via dailySpawnHook (and so only to enemies, not bosses). */
export function applyDaily(world, cfg) {
  world.daily = cfg;
  const rate = cfg && cfg.modifiers ? cfg.modifiers.spawnRate : 1;
  const minutes = (world.waves && world.waves.minutes) || [];
  world.waves = { ...world.waves, minutes: minutes.map((m) => ({ ...m, spawnEvery: m.spawnEvery / rate })) };
  return world;
}

/** Call at the spawn site with the enemy def; returns a shallow clone with speed × enemySpeed.
 *  Without a daily config on the world, or for bosses, the original def is returned untouched. */
export function dailySpawnHook(world, def) {
  const cfg = world && world.daily;
  if (!cfg || !cfg.modifiers || (def && def.boss)) return def;
  return { ...def, speed: def.speed * cfg.modifiers.enemySpeed };
}

/** Final daily score = raw score × the day's score multiplier, rounded to an integer. */
export function dailyScore(score, cfg) {
  const m = cfg && cfg.modifiers && Number.isFinite(cfg.modifiers.scoreMult) ? cfg.modifiers.scoreMult : 1;
  return Math.round((Number(score) || 0) * m);
}
