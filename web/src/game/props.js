// Destructible world props placed deterministically inside infinite-map chunks.
// Broken by player weapons ONLY (never by enemy contact). Secondary income only.
// Pure DOM-free module.

import { TAU } from '../core/engine.js';
import { CHUNK_SIZE, chunkHash } from './world-map.js';
import { addDropPickup, addXpPickup, addDecal, addDebris, burst, emit, triggerMagnet } from './world.js';
import { difficultyDef } from './economy.js';

export const MAX_ACTIVE_PROPS = 28;
export const PROP_RADIUS = 13;

export const PROP_KINDS = Object.freeze({
  clay_jar: Object.freeze({ id: 'clay_jar', name: 'کوزه‌ی سفالی', color: '#c2714f', accent: '#8f472b', sfx: 'clay', radius: 12 }),
  wood_crate: Object.freeze({ id: 'wood_crate', name: 'صندوق چوبی', color: '#8c5a32', accent: '#5a361a', sfx: 'wood', radius: 13 }),
  dry_trunk: Object.freeze({ id: 'dry_trunk', name: 'تنه‌ی خشک', color: '#5b432c', accent: '#362719', sfx: 'wood', radius: 14 }),
  desert_amphora: Object.freeze({ id: 'desert_amphora', name: 'خمره‌ی بیابان', color: '#d6a360', accent: '#8e622b', sfx: 'clay', radius: 13 }),
  ice_crystal: Object.freeze({ id: 'ice_crystal', name: 'بلور یخ', color: '#7dd3fc', accent: '#e0f2fe', sfx: 'ice', radius: 13 }),
  lava_rock: Object.freeze({ id: 'lava_rock', name: 'سنگ گدازه', color: '#453447', accent: '#fb923c', sfx: 'stone', radius: 14 }),
});

const STAGE_PROP_POOL = Object.freeze({
  mazandaran: Object.freeze(['clay_jar', 'wood_crate', 'dry_trunk']),
  desert: Object.freeze(['clay_jar', 'wood_crate', 'desert_amphora']),
  glacier: Object.freeze(['clay_jar', 'wood_crate', 'ice_crystal']),
  damavand: Object.freeze(['clay_jar', 'wood_crate', 'lava_rock']),
  damavand_peak: Object.freeze(['clay_jar', 'wood_crate', 'lava_rock']),
});

// Weighted drop table: secondary income (~2.9 base coins/prop expected).
export const PROP_DROP_TABLE = Object.freeze([
  Object.freeze({ kind: 'coin', weight: 48 }),
  Object.freeze({ kind: 'xp', weight: 22 }),
  Object.freeze({ kind: 'heal', weight: 10 }),
  Object.freeze({ kind: 'magnet', weight: 4 }),
  Object.freeze({ kind: 'chest', weight: 1 }),
  Object.freeze({ kind: 'none', weight: 15 }),
]);

export const PROP_DROP_TOTAL_WEIGHT = PROP_DROP_TABLE.reduce((s, e) => s + e.weight, 0);

/** Pick weighted prop drop kind using caller RNG. */
export function rollPropDrop(rng = Math.random) {
  let r = rng() * PROP_DROP_TOTAL_WEIGHT;
  for (let i = 0; i < PROP_DROP_TABLE.length; i++) {
    r -= PROP_DROP_TABLE[i].weight;
    if (r <= 0) return PROP_DROP_TABLE[i].kind;
  }
  return 'none';
}

/** Deterministically generate destructible props inside one chunk (zero Math.random). */
export function generateChunkDestructibles(stageId, cx, cy, seed = 0) {
  const pool = STAGE_PROP_POOL[stageId] || STAGE_PROP_POOL.damavand;
  const h0 = chunkHash(cx, cy, (seed | 0) ^ 0x45d9f3b);
  // Tastefully sparse: ~0.48 destructibles per 320x320 chunk (keeps prop income clearly secondary).
  const count = h0 % 11 === 0 ? 2 : h0 % 3 === 0 ? 1 : 0;
  const pad = 48;
  const span = CHUNK_SIZE - pad * 2;
  const ox = cx * CHUNK_SIZE;
  const oy = cy * CHUNK_SIZE;
  const out = [];
  for (let i = 0; i < count; i++) {
    const hs = chunkHash(cx, cy, (seed | 0) + (i + 1) * 1933 + 77);
    const kind = pool[hs % pool.length];
    const def = PROP_KINDS[kind] || PROP_KINDS.clay_jar;
    out.push({
      key: `${cx},${cy},${i}`,
      kind,
      x: ox + pad + ((hs >>> 6) % 1000) * 0.001 * span,
      y: oy + pad + ((hs >>> 16) % 1000) * 0.001 * span,
      r: def.radius,
      color: def.color,
      accent: def.accent,
      sfx: def.sfx,
      broken: false,
    });
  }
  return out;
}

/** Sync active destructibles near the hero, caching per chunk boundary for zero per-tick churn. */
export function syncActiveProps(world, viewDiag = world?.viewDiag || 735) {
  if (!world || world.bounded) {
    world.destructibles = [];
    return world?.destructibles || [];
  }
  const h = world.hero;
  const broken = (world.brokenProps ||= new Set());
  const stageId = world.stage?.id || 'damavand';
  const seed = world.seed || 0;
  const hcx = Math.floor(h.x / CHUNK_SIZE);
  const hcy = Math.floor(h.y / CHUNK_SIZE);
  if (
    world._propsHcx === hcx &&
    world._propsHcy === hcy &&
    world._propsBrokenSize === broken.size &&
    world._propsStage === stageId &&
    world._propsSeed === seed &&
    Array.isArray(world.destructibles)
  ) {
    return world.destructibles;
  }
  const span = Math.max(420, Math.min(720, viewDiag * 0.72));
  const cMinX = Math.floor((h.x - span) / CHUNK_SIZE);
  const cMaxX = Math.floor((h.x + span) / CHUNK_SIZE);
  const cMinY = Math.floor((h.y - span) / CHUNK_SIZE);
  const cMaxY = Math.floor((h.y + span) / CHUNK_SIZE);

  const candidates = [];
  for (let cy = cMinY; cy <= cMaxY; cy++) {
    for (let cx = cMinX; cx <= cMaxX; cx++) {
      const list = generateChunkDestructibles(stageId, cx, cy, seed);
      for (let i = 0; i < list.length; i++) {
        const pr = list[i];
        if (broken.has(pr.key)) continue;
        const d2 = (pr.x - h.x) ** 2 + (pr.y - h.y) ** 2;
        if (d2 <= (span + 80) ** 2) {
          pr._d2 = d2;
          candidates.push(pr);
        }
      }
    }
  }
  if (candidates.length > MAX_ACTIVE_PROPS) {
    candidates.sort((a, b) => a._d2 - b._d2);
    candidates.length = MAX_ACTIVE_PROPS;
  }
  world.destructibles = candidates;
  world._propsHcx = hcx;
  world._propsHcy = hcy;
  world._propsBrokenSize = broken.size;
  world._propsStage = stageId;
  world._propsSeed = seed;
  return candidates;
}

/** Break one destructible prop, record it permanently for this run, spawn matching VFX & drop. */
export function breakProp(world, prop, data, rng = world?.rng || Math.random) {
  if (!world || !prop || prop.broken) return null;
  const broken = (world.brokenProps ||= new Set());
  if (broken.has(prop.key)) return null;
  prop.broken = true;
  broken.add(prop.key);
  world.propBreaks = (Number(world.propBreaks) || 0) + 1;

  // Matching debris, subtle shard scatter, and short decal
  addDecal(world, {
    kind: prop.sfx === 'ice' ? 'shard' : 'chip',
    x: prop.x,
    y: prop.y + 4,
    r: 8,
    rot: rng() * TAU,
    color: prop.accent,
    alpha: 0.36,
  });
  addDebris(world, prop.x, prop.y, rng() * TAU, prop.sfx === 'wood' ? 'splinter' : 'shard', 3, prop.color);
  burst(world, prop.x, prop.y - 4, prop.color, 7, 130);

  const dropKind = rollPropDrop(rng);
  let coinsAdded = 0;
  if (dropKind === 'coin') {
    const baseCoins = 4 + Math.floor(rng() * 5); // 4..8
    const coinMult =
      (world.modifiers?.hyper ? 1.5 : 1) *
      (1 + 0.12 * (Number(world.modifiers?.curse) || 0)) *
      (1 + 0.1 * Math.max(0, Number(world.meta?.curse) || 0)) *
      difficultyDef(world.difficulty?.level ?? world.difficulty).rewardMult *
      (world.weeklyRule === 'high_stakes' ? 1.25 : 1);
    const val = Math.max(1, Math.round(baseCoins * coinMult));
    coinsAdded = val;
    world.propCoins = (Number(world.propCoins) || 0) + val;
    addDropPickup(world, 'coin', prop.x, prop.y, baseCoins, 7);
  } else if (dropKind === 'xp') {
    addXpPickup(world, prop.x, prop.y, 2);
  } else if (dropKind === 'heal') {
    addDropPickup(world, 'heal', prop.x, prop.y, 0.08, 8);
  } else if (dropKind === 'magnet') {
    addDropPickup(world, 'magnet', prop.x, prop.y, 0, 9);
  } else if (dropKind === 'chest') {
    addDropPickup(world, 'chest', prop.x, prop.y, 1, 11);
  }

  emit(world, 'propBreak', { kind: prop.kind, sfx: prop.sfx, x: prop.x, y: prop.y, drop: dropKind, coins: coinsAdded });
  return { dropKind, coinsAdded };
}

/**
 * Check active destructible props against player weapons ONLY (bullets, swings, orbits).
 * Enemies cannot break props by contact. Breaking props never consumes projectile pierce.
 */
export function updateProps(world, data) {
  if (!world || world.bounded) return 0;
  const props = syncActiveProps(world, world.viewDiag || 735);
  if (!props.length) return 0;
  let broke = 0;

  // 1) Friendly bullets
  const bullets = world.bullets || [];
  for (let bi = 0; bi < bullets.length; bi++) {
    const b = bullets[bi];
    if (!b || b.hostile || b.life <= 0) continue;
    const br = Number(b.r) || 4;
    for (let pi = 0; pi < props.length; pi++) {
      const pr = props[pi];
      if (pr.broken) continue;
      const rr = pr.r + br;
      if ((b.x - pr.x) ** 2 + (b.y - pr.y) ** 2 <= rr * rr) {
        if (breakProp(world, pr, data)) broke++;
      }
    }
  }

  // 2) Active melee swings / arcs / rings / whips
  const swings = world.swings || [];
  for (let si = 0; si < swings.length; si++) {
    const s = swings[si];
    if (!s || s.t > 0.08) continue;
    const range = Number(s.range) || 50;
    const arc = Number(s.arc) || TAU;
    for (let pi = 0; pi < props.length; pi++) {
      const pr = props[pi];
      if (pr.broken) continue;
      const dx = pr.x - s.x;
      const dy = pr.y - s.y;
      const d = Math.hypot(dx, dy);
      if (d > range + pr.r) continue;
      if (arc >= TAU - 0.05) {
        if (breakProp(world, pr, data)) broke++;
      } else {
        const a = Math.atan2(dy, dx);
        const diff = Math.abs(((a - s.base + Math.PI) % TAU + TAU) % TAU - Math.PI);
        if (diff <= arc * 0.5 + 0.12) {
          if (breakProp(world, pr, data)) broke++;
        }
      }
    }
  }

  // 3) Orbiting birds (Simorgh / Phoenix / Peyk)
  const h = world.hero;
  const weapons = h?.weapons || [];
  for (let wi = 0; wi < weapons.length; wi++) {
    const wp = weapons[wi];
    if (!wp?.orbit) continue;
    const o = wp.orbit;
    for (let j = 0; j < o.count; j++) {
      const ang = (wp.angle || 0) + (j / o.count) * TAU;
      const bx = h.x + Math.cos(ang) * o.radius;
      const by = h.y + Math.sin(ang) * o.radius;
      for (let pi = 0; pi < props.length; pi++) {
        const pr = props[pi];
        if (pr.broken) continue;
        const rr = pr.r + 16;
        if ((bx - pr.x) ** 2 + (by - pr.y) ** 2 <= rr * rr) {
          if (breakProp(world, pr, data)) broke++;
        }
      }
    }
  }

  if (broke > 0) {
    world.destructibles = props.filter((p) => !p.broken);
  }
  return broke;
}

/** Optional helper kept exported for tests verifying magnet drop trigger parity. */
export { triggerMagnet };
