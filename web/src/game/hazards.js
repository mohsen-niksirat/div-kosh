// Periodic stage environmental hazards with clear visual telegraphs.
// Designed to encourage movement and tactical kiting, never cheap one-shot deaths.
// Pure DOM-free module.

import { TAU } from '../core/engine.js';
import { emit, damageEnemy, resolveWorldBounds } from './world.js';
import { hurtHero } from './hero.js';

export const HAZARD_MIN_INTERVAL = 45;
export const HAZARD_MAX_INTERVAL = 75;
export const HAZARD_HERO_DMG_CAP = 10; // hard cap per lava fissure eruption

export const STAGE_HAZARDS = Object.freeze({
  mazandaran: Object.freeze({ kind: 'fog', name: 'مه غلیظ جنگل', warnHint: 'مه غلیظ جنگل! دید کم می‌شود و دیوها کندترند', warnSec: 2.5, activeSec: 10.0 }),
  desert: Object.freeze({ kind: 'sandstorm', name: 'طوفان شن', warnHint: 'طوفان شن! جهت باد را دنبال کن و از هجوم دور شو', warnSec: 2.5, activeSec: 8.0, pushSpeed: 48 }),
  glacier: Object.freeze({ kind: 'ice_patch', name: 'زمین لغزنده', warnHint: 'زمین لغزنده! شتاب و ترمز روی یخ کمتر می‌شود', warnSec: 2.0, activeSec: 14.0, patchCount: 3, patchRadius: 105 }),
  damavand: Object.freeze({ kind: 'lava_fissure', name: 'ترک گدازه', warnHint: 'ترک گدازه! دیوها را روی آتش بکش (دیو ۷۰ آسیب، تو ≤۱۰)', warnSec: 2.5, activeSec: 1.2, fissureCount: 4, fissureRadius: 56, heroDmg: 10, enemyDmg: 70 }),
  damavand_peak: Object.freeze({ kind: 'lava_fissure', name: 'فوران گدازه', warnHint: 'فوران گدازه! دیوها را روی آتش بکش (دیو ۸۰ آسیب، تو ≤۱۰)', warnSec: 2.5, activeSec: 1.2, fissureCount: 4, fissureRadius: 60, heroDmg: 10, enemyDmg: 80 }),
});

/** Schedule next periodic hazard interval strictly within 45..75s. */
export function nextHazardInterval(rng = Math.random) {
  return HAZARD_MIN_INTERVAL + rng() * (HAZARD_MAX_INTERVAL - HAZARD_MIN_INTERVAL);
}

/** Resolve hazard config for a stage id. */
export function hazardDefFor(stageId) {
  return STAGE_HAZARDS[stageId] || STAGE_HAZARDS.damavand;
}

/** Start a hazard telegraph immediately (used by scheduler and unit tests). */
export function startHazard(world, stageId = world?.stage?.id || 'damavand', rng = world?.rng || Math.random) {
  const def = hazardDefFor(stageId);
  const h = world.hero;
  const hz = {
    kind: def.kind,
    stageId,
    name: def.name,
    warnHint: def.warnHint || def.name,
    phase: 'warning',
    timer: def.warnSec,
    maxTimer: def.warnSec,
    activeSec: def.activeSec,
    dirX: 0,
    dirY: 0,
    pushSpeed: def.pushSpeed || 0,
    patches: [],
    fissures: [],
    heroHitDone: false,
  };
  if (def.kind === 'sandstorm') {
    const ang = rng() * TAU;
    hz.dirX = Math.cos(ang);
    hz.dirY = Math.sin(ang);
  } else if (def.kind === 'ice_patch') {
    const n = def.patchCount || 3;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rng() * 0.7;
      const d = i === 0 ? 45 : 140 + rng() * 85;
      hz.patches.push({
        x: h.x + Math.cos(a) * d,
        y: h.y + Math.sin(a) * d,
        r: def.patchRadius || 105,
      });
    }
  } else if (def.kind === 'lava_fissure') {
    const n = def.fissureCount || 4;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rng() * 0.8;
      const d = i === 0 ? 60 + rng() * 50 : 120 + rng() * 140;
      hz.fissures.push({
        x: h.x + Math.cos(a) * d,
        y: h.y + Math.sin(a) * d,
        r: def.fissureRadius || 56,
        erupted: false,
        enemyHit: false,
      });
    }
  }
  world.hazard = hz;
  emit(world, 'hazardWarning', { kind: hz.kind, name: hz.name, hint: hz.warnHint, dirX: hz.dirX, dirY: hz.dirY });
  return hz;
}

/** Check whether world coordinates lie inside any active ice patch. */
export function isOnIcePatch(world, x, y) {
  const hz = world?.hazard;
  if (!hz || hz.kind !== 'ice_patch' || hz.phase !== 'active' || !Array.isArray(hz.patches)) return false;
  for (let i = 0; i < hz.patches.length; i++) {
    const p = hz.patches[i];
    if ((x - p.x) ** 2 + (y - p.y) ** 2 <= p.r * p.r) return true;
  }
  return false;
}

/** Advance periodic hazard scheduler and active hazard effects. */
export function updateHazards(world, dt, data) {
  if (!world) return;
  if (world.settings?.envHazards === false) {
    world.hazard = null;
    world.hero.onIce = false;
    world.fogEnemySlow = 1;
    return;
  }
  const rng = world.rng || Math.random;
  world.fogEnemySlow = 1;
  world.hero.onIce = false;

  if (!world.hazard) {
    if (!Number.isFinite(world.nextHazardAt)) {
      world.nextHazardAt = world.time + nextHazardInterval(rng);
    }
    if (world.time >= world.nextHazardAt) {
      startHazard(world, world.stage?.id || 'damavand', rng);
    }
    return;
  }

  const hz = world.hazard;
  hz.timer -= dt;

  if (hz.phase === 'warning') {
    if (hz.timer <= 0) {
      hz.phase = 'active';
      hz.timer = hz.activeSec;
      hz.maxTimer = hz.activeSec;
      emit(world, 'hazardStart', { kind: hz.kind, name: hz.name });
      // Lava fissure triggers eruption burst immediately on phase transition
      if (hz.kind === 'lava_fissure') {
        const def = hazardDefFor(hz.stageId);
        const heroDmg = Math.min(HAZARD_HERO_DMG_CAP, Number(def.heroDmg) || 10);
        const enemyDmg = Number(def.enemyDmg) || 70;
        const h = world.hero;
        for (let i = 0; i < hz.fissures.length; i++) {
          const f = hz.fissures[i];
          f.erupted = true;
          world.particles.push({ x: f.x, y: f.y, vx: 0, vy: 0, life: 0.28, t: 0, color: '#fb923c', r: f.r * 0.48, ring: true });
          if (!hz.heroHitDone && Math.hypot(h.x - f.x, h.y - f.y) <= f.r + h.r * 0.7) {
            hz.heroHitDone = true;
            hurtHero(world, heroDmg, data, f.x, f.y, hz.name);
          }
          for (let ei = 0; ei < world.enemies.length; ei++) {
            const e = world.enemies[ei];
            if (!e || e.dead) continue;
            if (Math.hypot(e.x - f.x, e.y - f.y) <= f.r + e.r) {
              // Raw hazard damage scaled by 1/1 so enemy dies nicely when lured onto cracks.
              damageEnemy(world, e, enemyDmg, data, f.x, f.y, 40, { ignoreFrontal: true, skipCrit: true, weight: 0.9 });
            }
          }
        }
        emit(world, 'hazardErupt', { kind: hz.kind, count: hz.fissures.length });
      }
    } else {
      return;
    }
  }

  // Active phase effects
  if (hz.kind === 'fog') {
    world.fogEnemySlow = 0.72;
  } else if (hz.kind === 'sandstorm') {
    const push = (Number(hz.pushSpeed) || 48) * dt;
    world.hero.x += hz.dirX * push;
    world.hero.y += hz.dirY * push;
    resolveWorldBounds(world.hero, world.hero.r, world);
    for (let i = 0; i < world.enemies.length; i++) {
      const e = world.enemies[i];
      if (!e || e.dead) continue;
      const mul = e.boss ? 0.25 : 1;
      e.x += hz.dirX * push * mul;
      e.y += hz.dirY * push * mul;
    }
  } else if (hz.kind === 'ice_patch') {
    world.hero.onIce = isOnIcePatch(world, world.hero.x, world.hero.y);
  }

  if (hz.timer <= 0) {
    world.hazard = null;
    world.hero.onIce = false;
    world.fogEnemySlow = 1;
    world.nextHazardAt = world.time + nextHazardInterval(rng);
    emit(world, 'hazardEnd', { kind: hz.kind });
  }
}
