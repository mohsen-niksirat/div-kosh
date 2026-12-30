// Infinite world chunks, deterministic stage prop generation with eviction cache,
// far-entity wrapping, and zero-allocation minimap projection + POI registry API.
// Pure DOM-free module: testable directly in Node.

import { TAU } from '../core/engine.js';

export const CHUNK_SIZE = 320;
export const MAX_CACHED_CHUNKS = 64;
export const WRAP_DIST_MULT = 2.5;
export const MINIMAP_SIZE_PX = 96;
export const MINIMAP_RANGE_MULT = 3.0; // diameter = 3x viewport diagonal

const STAGE_PROP_TYPES = Object.freeze({
  mazandaran: Object.freeze(['tree', 'rock']),
  desert: Object.freeze(['bones', 'cactus', 'ruin']),
  glacier: Object.freeze(['ice', 'crag']),
  damavand: Object.freeze(['basalt', 'broken_pillar']),
  damavand_peak: Object.freeze(['banner', 'cairn']),
});

/** Deterministic 32-bit integer hash from chunk coords and salt (no Math.random). */
export function chunkHash(cx, cy, salt = 0) {
  let h = (Math.imul(cx | 0, 374761393) + Math.imul(cy | 0, 668265263) + Math.imul(salt | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Generate sparse visual-only (non-colliding) props for one deterministic chunk. */
export function generateChunkProps(stageId, cx, cy, seed = 0) {
  const types = STAGE_PROP_TYPES[stageId] || STAGE_PROP_TYPES.damavand;
  const h0 = chunkHash(cx, cy, seed ^ 0x9e3779b9);
  // Sparse density: 1 to 2 props per 320x320 chunk (occasionally 3) keeps combat readable.
  const count = 1 + (h0 % 3 === 0 ? 1 : 0) + ((h0 >>> 3) % 7 === 0 ? 1 : 0);
  const pad = 42;
  const span = CHUNK_SIZE - pad * 2;
  const ox = cx * CHUNK_SIZE;
  const oy = cy * CHUNK_SIZE;
  const props = [];
  for (let i = 0; i < count; i++) {
    const hs = chunkHash(cx, cy, seed + (i + 1) * 977);
    const kind = types[hs % types.length];
    const px = ox + pad + ((hs >>> 6) % 1000) * 0.001 * span;
    const py = oy + pad + ((hs >>> 16) % 1000) * 0.001 * span;
    const scale = 0.8 + ((hs >>> 26) % 45) * 0.01;
    const flip = (hs & 1) === 1 ? -1 : 1;
    props.push({ kind, x: px, y: py, scale, flip, seed: hs & 1023 });
  }
  return props;
}

/** Bounded chunk prop cache; evicts distant chunks cleanly as the hero explores. */
export function createChunkCache(maxChunks = MAX_CACHED_CHUNKS) {
  const map = new Map();
  let lastStage = '';
  let lastSeed = 0;

  function get(stageId, cx, cy, seed = 0) {
    const sid = stageId || 'damavand';
    const s = seed | 0;
    if (sid !== lastStage || s !== lastSeed) {
      map.clear();
      lastStage = sid;
      lastSeed = s;
    }
    const key = `${cx},${cy}`;
    let hit = map.get(key);
    if (hit) return hit;
    if (map.size >= maxChunks) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
    }
    hit = generateChunkProps(sid, cx, cy, s);
    map.set(key, hit);
    return hit;
  }

  function prune(centerCx, centerCy, keepRadius = 4) {
    for (const key of map.keys()) {
      const comma = key.indexOf(',');
      const cx = Number(key.slice(0, comma));
      const cy = Number(key.slice(comma + 1));
      if (Math.abs(cx - centerCx) > keepRadius || Math.abs(cy - centerCy) > keepRadius) {
        map.delete(key);
      }
    }
  }

  return {
    get,
    prune,
    get size() { return map.size; },
    clear() { map.clear(); },
  };
}

/**
 * Wrap entities farther than `WRAP_DIST_MULT * viewDiag` from the hero:
 * - Regular enemies wrap back onto the off-screen spawn ring (maintains pressure floor).
 * - Pickups warp to the nearest edge inside view so XP/drops are never lost.
 * Bosses, minibosses, sweeps, and actively vacuuming gems are left untouched.
 */
export function wrapFarEntities(world, viewDiag = 735, rng = world?.rng || Math.random) {
  if (!world || world.bounded) return { wrappedEnemies: 0, wrappedPickups: 0 };
  const h = world.hero;
  const diag = Math.max(540, Number(viewDiag) || 735);
  const maxDist = diag * WRAP_DIST_MULT;
  const maxDist2 = maxDist * maxDist;
  const ringR = Math.max(460, Math.min(620, diag * 0.62));
  const pickupEdgeR = Math.max(220, Math.min(420, diag * 0.42));
  let wrappedEnemies = 0;
  let wrappedPickups = 0;

  for (let i = 0; i < world.enemies.length; i++) {
    const e = world.enemies[i];
    if (!e || e.dead || e.boss || e.miniboss || e.sweep) continue;
    const dx = e.x - h.x;
    const dy = e.y - h.y;
    if (dx * dx + dy * dy > maxDist2) {
      const a = rng() * TAU;
      e.x = h.x + Math.cos(a) * ringR;
      e.y = h.y + Math.sin(a) * ringR;
      e.kbx = 0;
      e.kby = 0;
      wrappedEnemies++;
    }
  }

  for (let i = 0; i < world.pickups.length; i++) {
    const p = world.pickups[i];
    if (!p || p.taken || p.vacuum) continue;
    const dx = p.x - h.x;
    const dy = p.y - h.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > maxDist2) {
      const d = Math.sqrt(d2) || 1;
      p.x = h.x + (dx / d) * pickupEdgeR;
      p.y = h.y + (dy / d) * pickupEdgeR;
      wrappedPickups++;
    }
  }

  return { wrappedEnemies, wrappedPickups };
}

/**
 * Pure zero-allocation projection from world coords into circular minimap local coords.
 * Clamps far targets onto the minimap rim (`clamped = true`). Writes into `out`.
 */
export function projectToMinimap(wx, wy, hx, hy, rangeRadius, minimapRadius, out) {
  const r = Math.max(1, Number(rangeRadius) || 1);
  const mr = Math.max(1, Number(minimapRadius) || 1);
  const dx = (wx - hx) / r;
  const dy = (wy - hy) / r;
  const dist = Math.hypot(dx, dy);
  if (dist > 1) {
    out.sx = (dx / dist) * mr;
    out.sy = (dy / dist) * mr;
    out.clamped = true;
    out.dist = dist;
  } else {
    out.sx = dx * mr;
    out.sy = dy * mr;
    out.clamped = false;
    out.dist = dist;
  }
  return out;
}

/** POI registry API for future stages (no POIs are populated during this stage). */
export function registerMinimapPoi(world, poi) {
  if (!world || !poi || typeof poi.id !== 'string' || !poi.id) return false;
  const list = (world.minimapPois ||= []);
  const entry = {
    id: poi.id,
    x: Number(poi.x) || 0,
    y: Number(poi.y) || 0,
    kind: typeof poi.kind === 'string' ? poi.kind : 'poi',
    color: typeof poi.color === 'string' ? poi.color : '#38bdf8',
    icon: typeof poi.icon === 'string' ? poi.icon : 'diamond',
    radius: Math.max(2, Number(poi.radius) || 4),
  };
  const idx = list.findIndex((p) => p.id === entry.id);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  return true;
}

export function removeMinimapPoi(world, id) {
  if (!world || !Array.isArray(world.minimapPois)) return false;
  const before = world.minimapPois.length;
  world.minimapPois = world.minimapPois.filter((p) => p.id !== id);
  return world.minimapPois.length !== before;
}

export function getMinimapPois(world) {
  return Array.isArray(world?.minimapPois) ? world.minimapPois : [];
}
