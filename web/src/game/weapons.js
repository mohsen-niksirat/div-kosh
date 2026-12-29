// Weapon behaviours. Includes all combat-juice fire cues: weapon kick/recoil,
// release/muzzle flashes, deterministic angular spread, projectile trails,
// directional camera kick, and weighty mass-scaled knockback.

import { TAU, dist2 } from '../core/engine.js';
import {
  damageEnemy,
  nearestEnemy,
  heroMods,
  addMuzzleFlash,
  addDecal,
  addCameraKick,
  applyHeroRecoil,
  addFirePool,
  emit,
} from './world.js';

const ORBIT_HIT_COOLDOWN = 0.6;

const FIRE = {
  'melee-arc': fireMeleeArc,
  'projectile-nearest': fireNearest,
  'projectile-aimed': fireAimed,
  orbit: fireOrbit,
  'spear-thrust': fireSpearThrust,
  'lance-shield': fireSpearThrust,
  'fire-ring': fireRing,
};

function evoStats(w) {
  return w?.evolved && w.evo ? w.evo : null;
}

function isGoldEvo(w) {
  const evo = evoStats(w);
  return Boolean(evo && evo.goldTint !== false);
}

export function updateWeapons(world, dt, data) {
  const h = world.hero;
  const mods = heroMods(world, data);
  for (const w of h.weapons) {
    const def = data.weapons[w.id];
    const s = def.levels[w.level - 1];
    const evo = evoStats(w);
    if (def.kind === 'orbit') {
      const count = s.count + (evo?.extraCount || 0);
      const spin = s.spin * (evo?.spinMult || 1);
      const radius = s.radius * (evo?.rangeMult || 1);
      const dmg = s.damage * (evo?.damageMult || 1);
      w.orbit = { count, radius, evolved: isGoldEvo(w) };
      w.angle += spin * dt;
      const hitTimes = (w.hitTimes ||= new Map());
      for (const [enemy, lastT] of hitTimes) {
        if (!enemy || enemy.dead || world.time - lastT >= ORBIT_HIT_COOLDOWN) {
          hitTimes.delete(enemy);
        }
      }
      for (let i = 0; i < count; i++) {
        const a = w.angle + (i / count) * TAU;
        const bx = h.x + Math.cos(a) * radius;
        const by = h.y + Math.sin(a) * radius;
        for (const e of world.enemies) {
          if (e.dead || hitTimes.has(e)) continue;
          if (dist2(bx, by, e.x, e.y) < (14 + e.r) ** 2) {
            hitTimes.set(e, world.time);
            damageEnemy(world, e, dmg, data, h.x, h.y, 55 * (evo?.knockbackMult || 1), { weight: 0.9 });
          }
        }
      }
      continue;
    }

    w.timer = Math.max(0, w.timer - dt);
    if (w.timer > 0) continue;
    const fired = FIRE[def.kind]?.(world, w, def, s, data);
    w.timer = fired ? def.cooldown * mods.cooldown * (evo?.cooldownMult || 1) : 0;
  }
}

function fireMeleeArc(world, w, def, s, data) {
  const h = world.hero;
  const evo = evoStats(w);
  const gold = isGoldEvo(w);
  const range = s.range * (evo?.rangeMult || 1);
  const dmg = s.damage * (evo?.damageMult || 1);
  const kb = s.knockback * (evo?.knockbackMult || 1);
  const target = nearestEnemy(world, h.x, h.y, range + 40);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const dx = Math.cos(base);
  const dy = Math.sin(base);
  world.swings = world.swings || [];
  world.swings.push({
    x: h.x,
    y: h.y,
    base,
    arc: s.arc,
    range,
    t: 0,
    dur: 0.18,
    color: gold ? '#f5c15d' : '#fde68a',
    evolved: gold,
  });

  // Fire kick, heavy mace flash, subtle ground crater mark, directional cam kick.
  addMuzzleFlash(world, { x: h.x + dx * (h.r + 18), y: h.y + dy * (h.r + 18), angle: base, size: gold ? 26 : 20, color: gold ? '#f5c15d' : '#ffe49e', dur: 0.1, kind: 'burst' });
  addDecal(world, { kind: 'crater', x: h.x + dx * Math.min(range * 0.68, 56), y: h.y + dy * Math.min(range * 0.68, 56), r: gold ? 20 : 16, rot: base, color: 'rgba(15,10,20,0.45)', alpha: 0.34 });
  applyHeroRecoil(world, base, 3.0);
  addCameraKick(world, dx, dy, gold ? 6.4 : 5.2);
  world.shake = Math.max(world.shake || 0, gold ? 0.18 : 0.13);

  for (const e of world.enemies) {
    if (e.dead) continue;
    const ex = e.x - h.x;
    const ey = e.y - h.y;
    const d = Math.hypot(ex, ey);
    if (d > range + e.r) continue;
    const a = Math.atan2(ey, ex);
    const diff = Math.abs(((a - base + Math.PI) % TAU + TAU) % TAU - Math.PI);
    if (diff <= s.arc / 2) damageEnemy(world, e, dmg, data, h.x, h.y, kb, { weight: 1.4 });
  }
  return true;
}

function fireNearest(world, w, def, s, data) {
  const h = world.hero;
  const evo = evoStats(w);
  const gold = isGoldEvo(w);
  const count = s.count + (evo?.extraCount || 0);
  const dmg = s.damage * (evo?.damageMult || 1);
  const pierce = s.pierce + (evo?.extraPierce || 0);
  const kb = 75 * (evo?.knockbackMult || 1);
  const rnd = world.rng || Math.random;
  const reach = s.speed * 1.6 * (evo?.rangeMult || 1);
  const target = nearestEnemy(world, h.x, h.y, reach);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const dx = Math.cos(base);
  const dy = Math.sin(base);
  addMuzzleFlash(world, { x: h.x + dx * (h.r + 12), y: h.y + dy * (h.r + 12), angle: base, size: gold ? 17 : 13, color: gold ? '#f5c15d' : '#fef08a', dur: 0.08, kind: 'arrowFlash' });
  applyHeroRecoil(world, base, 1.4);
  addCameraKick(world, dx, dy, 2.0);
  emit(world, 'whiz', { x: h.x, y: h.y, kind: 'arrow' });

  for (let i = 0; i < count; i++) {
    const spread = (i - (count - 1) / 2) * 0.18 + (rnd() - 0.5) * 0.08;
    const a = base + spread;
    world.bullets.push({
      x: h.x + dx * 8,
      y: h.y + dy * 8,
      vx: Math.cos(a) * s.speed,
      vy: Math.sin(a) * s.speed,
      r: 4,
      dmg,
      kb,
      weight: 0.9,
      life: 1.6 * (evo?.rangeMult || 1),
      pierce,
      hostile: false,
      color: gold ? '#ffd460' : '#fbbf24',
      shape: 'arrow',
      angle: a,
      trail: [],
      evolved: gold,
    });
  }
  return true;
}

function fireAimed(world, w, def, s, data) {
  const h = world.hero;
  const evo = evoStats(w);
  const gold = isGoldEvo(w);
  const count = s.count + (evo?.extraCount || 0);
  const dmg = s.damage * (evo?.damageMult || 1);
  const pierce = s.pierce + (evo?.extraPierce || 0);
  const kb = 48 * (evo?.knockbackMult || 1);
  const rnd = world.rng || Math.random;
  const reach = s.speed * 1.4 * (evo?.rangeMult || 1);
  const target = nearestEnemy(world, h.x, h.y, reach);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const dx = Math.cos(base);
  const dy = Math.sin(base);
  addMuzzleFlash(world, { x: h.x + dx * (h.r + 10), y: h.y + dy * (h.r + 10), angle: base, size: gold ? 15 : 11, color: gold ? '#f5c15d' : '#dbeafe', dur: 0.075, kind: 'burst' });
  applyHeroRecoil(world, base, 0.9);
  addCameraKick(world, dx, dy, 1.3);
  emit(world, 'dagger', { x: h.x, y: h.y });
  emit(world, 'whiz', { x: h.x, y: h.y, kind: 'dagger' });

  for (let i = 0; i < count; i++) {
    const a = base + (i - (count - 1) / 2) * 0.12 + (rnd() - 0.5) * 0.1;
    world.bullets.push({
      x: h.x + dx * 6,
      y: h.y + dy * 6,
      vx: Math.cos(a) * s.speed,
      vy: Math.sin(a) * s.speed,
      r: 4,
      dmg,
      kb,
      weight: 0.72,
      life: 1.4 * (evo?.rangeMult || 1),
      pierce,
      hostile: false,
      color: gold ? '#f5c15d' : '#93c5fd',
      shape: 'knife',
      angle: a,
      trail: [],
      evolved: gold,
    });
  }
  return true;
}

function fireOrbit() {
  return true;
}

function fireSpearThrust(world, w, def, s, data) {
  const h = world.hero;
  const evo = evoStats(w);
  const gold = isGoldEvo(w);
  const range = s.range * (evo?.rangeMult || 1);
  const count = s.count + (evo?.extraCount || 0);
  const dmg = s.damage * (evo?.damageMult || 1);
  const kb = 145 * (evo?.knockbackMult || 1);
  const target = nearestEnemy(world, h.x, h.y, range + 20);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const dx = Math.cos(base);
  const dy = Math.sin(base);
  const spearLen = Math.round(Math.max(24, Math.min(44, range * 0.25)));
  addMuzzleFlash(world, { x: h.x + dx * (h.r + 16), y: h.y + dy * (h.r + 16), angle: base, size: gold ? 22 : 18, color: gold ? '#f5c15d' : def.id === 'lanceshield' ? '#fbcfe8' : '#bae6fd', dur: 0.09, kind: 'spearFlash' });
  applyHeroRecoil(world, base, 2.3);
  addCameraKick(world, dx, dy, gold ? 4.4 : 3.6);
  world.shake = Math.max(world.shake || 0, gold ? 0.12 : 0.09);
  emit(world, 'whiz', { x: h.x, y: h.y, kind: 'spear' });

  for (let i = 0; i < count; i++) {
    const off = count > 1 ? (i - (count - 1) / 2) * 18 : 0;
    world.bullets.push({
      x: h.x - Math.sin(base) * off,
      y: h.y + Math.cos(base) * off,
      vx: Math.cos(base) * def.thrustSpeed,
      vy: Math.sin(base) * def.thrustSpeed,
      r: s.width / 2,
      dmg,
      kb,
      weight: 1.25,
      life: range / def.thrustSpeed,
      pierce: 99 + (evo?.extraPierce || 0),
      hostile: false,
      color: gold ? '#f5c15d' : def.id === 'lanceshield' ? '#f9a8d4' : '#7dd3fc',
      shape: 'spear',
      len: spearLen,
      angle: base,
      trail: [],
      evolved: gold,
    });
  }
  return true;
}

function fireRing(world, w, def, s, data) {
  const h = world.hero;
  const evo = evoStats(w);
  const gold = isGoldEvo(w);
  const radius = s.radius * (evo?.rangeMult || 1);
  const dmg = s.damage * (evo?.damageMult || 1);
  const poolDmg = s.poolDamage * (evo?.damageMult || 1);
  const poolRadius = s.poolRadius * (evo?.rangeMult || 1);
  const poolLife = s.poolLife * (evo?.rangeMult ? 1.15 : 1);
  const pulses = 1 + (evo?.extraCount || 0);
  const target = nearestEnemy(world, h.x, h.y, radius + 40);
  if (!target) return false;

  addMuzzleFlash(world, { x: h.x, y: h.y, angle: 0, size: gold ? 26 : 18, color: gold ? '#f5c15d' : '#fb923c', dur: 0.14, kind: 'burst' });
  addFirePool(world, h.x, h.y, poolRadius, poolDmg, poolLife, gold);
  world.swings = world.swings || [];
  for (let p = 0; p < pulses; p++) {
    const ringR = radius * (p === 0 ? 1 : 0.72);
    world.swings.push({
      x: h.x,
      y: h.y,
      base: p * 1.4,
      arc: TAU,
      range: ringR,
      t: 0,
      dur: 0.24 + p * 0.06,
      color: gold ? '#f5c15d' : '#f97316',
      evolved: gold,
    });
  }
  world.shake = Math.max(world.shake || 0, gold ? 0.14 : 0.08);

  for (const e of world.enemies) {
    if (e.dead) continue;
    const reach = radius + e.r;
    if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 <= reach * reach) {
      damageEnemy(world, e, dmg, data, h.x, h.y, 45 * (evo?.knockbackMult || 1), { weight: 0.7 });
    }
  }
  return true;
}
