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
};

export function updateWeapons(world, dt, data) {
  const h = world.hero;
  const mods = heroMods(world, data);
  for (const w of h.weapons) {
    const def = data.weapons[w.id];
    const s = def.levels[w.level - 1];
    if (def.kind === 'orbit') {
      w.orbit = { count: s.count, radius: s.radius };
      w.angle += s.spin * dt;
      const hitTimes = (w.hitTimes ||= new Map());
      for (const [enemy, lastT] of hitTimes) {
        if (!enemy || enemy.dead || world.time - lastT >= ORBIT_HIT_COOLDOWN) {
          hitTimes.delete(enemy);
        }
      }
      for (let i = 0; i < s.count; i++) {
        const a = w.angle + (i / s.count) * TAU;
        const bx = h.x + Math.cos(a) * s.radius;
        const by = h.y + Math.sin(a) * s.radius;
        for (const e of world.enemies) {
          if (e.dead || hitTimes.has(e)) continue;
          if (dist2(bx, by, e.x, e.y) < (14 + e.r) ** 2) {
            hitTimes.set(e, world.time);
            damageEnemy(world, e, s.damage, data, h.x, h.y, 55, { weight: 0.9 });
          }
        }
      }
      continue;
    }

    w.timer = Math.max(0, w.timer - dt);
    if (w.timer > 0) continue;
    const fired = FIRE[def.kind]?.(world, w, def, s, data);
    w.timer = fired ? def.cooldown * mods.cooldown : 0;
  }
}

function fireMeleeArc(world, w, def, s, data) {
  const h = world.hero;
  const target = nearestEnemy(world, h.x, h.y, s.range + 40);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const dx = Math.cos(base);
  const dy = Math.sin(base);
  world.swings = world.swings || [];
  world.swings.push({ x: h.x, y: h.y, base, arc: s.arc, range: s.range, t: 0, dur: 0.18, color: '#fde68a' });

  // Fire kick, heavy mace flash, subtle ground crater mark, directional cam kick.
  addMuzzleFlash(world, { x: h.x + dx * (h.r + 18), y: h.y + dy * (h.r + 18), angle: base, size: 20, color: '#ffe49e', dur: 0.1, kind: 'burst' });
  addDecal(world, { kind: 'crater', x: h.x + dx * Math.min(s.range * 0.68, 56), y: h.y + dy * Math.min(s.range * 0.68, 56), r: 16, rot: base, color: 'rgba(15,10,20,0.45)', alpha: 0.34 });
  applyHeroRecoil(world, base, 3.0);
  addCameraKick(world, dx, dy, 5.2);
  world.shake = Math.max(world.shake || 0, 0.13);

  for (const e of world.enemies) {
    if (e.dead) continue;
    const ex = e.x - h.x;
    const ey = e.y - h.y;
    const d = Math.hypot(ex, ey);
    if (d > s.range + e.r) continue;
    const a = Math.atan2(ey, ex);
    const diff = Math.abs(((a - base + Math.PI) % TAU + TAU) % TAU - Math.PI);
    if (diff <= s.arc / 2) damageEnemy(world, e, s.damage, data, h.x, h.y, s.knockback, { weight: 1.4 });
  }
  return true;
}

function fireNearest(world, w, def, s, data) {
  const h = world.hero;
  const rnd = world.rng || Math.random;
  const reach = s.speed * 1.6;
  const target = nearestEnemy(world, h.x, h.y, reach);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const dx = Math.cos(base);
  const dy = Math.sin(base);
  addMuzzleFlash(world, { x: h.x + dx * (h.r + 12), y: h.y + dy * (h.r + 12), angle: base, size: 13, color: '#fef08a', dur: 0.08, kind: 'arrowFlash' });
  applyHeroRecoil(world, base, 1.4);
  addCameraKick(world, dx, dy, 2.0);
  emit(world, 'whiz', { x: h.x, y: h.y, kind: 'arrow' });

  for (let i = 0; i < s.count; i++) {
    const spread = (i - (s.count - 1) / 2) * 0.18 + (rnd() - 0.5) * 0.08;
    const a = base + spread;
    world.bullets.push({
      x: h.x + dx * 8,
      y: h.y + dy * 8,
      vx: Math.cos(a) * s.speed,
      vy: Math.sin(a) * s.speed,
      r: 4,
      dmg: s.damage,
      kb: 75,
      weight: 0.9,
      life: 1.6,
      pierce: s.pierce,
      hostile: false,
      color: '#fbbf24',
      shape: 'arrow',
      angle: a,
      trail: [],
    });
  }
  return true;
}

function fireAimed(world, w, def, s, data) {
  const h = world.hero;
  const rnd = world.rng || Math.random;
  const reach = s.speed * 1.4;
  const target = nearestEnemy(world, h.x, h.y, reach);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const dx = Math.cos(base);
  const dy = Math.sin(base);
  addMuzzleFlash(world, { x: h.x + dx * (h.r + 10), y: h.y + dy * (h.r + 10), angle: base, size: 11, color: '#dbeafe', dur: 0.075, kind: 'burst' });
  applyHeroRecoil(world, base, 0.9);
  addCameraKick(world, dx, dy, 1.3);
  emit(world, 'dagger', { x: h.x, y: h.y });
  emit(world, 'whiz', { x: h.x, y: h.y, kind: 'dagger' });

  for (let i = 0; i < s.count; i++) {
    const a = base + (i - (s.count - 1) / 2) * 0.12 + (rnd() - 0.5) * 0.1;
    world.bullets.push({
      x: h.x + dx * 6,
      y: h.y + dy * 6,
      vx: Math.cos(a) * s.speed,
      vy: Math.sin(a) * s.speed,
      r: 4,
      dmg: s.damage,
      kb: 48,
      weight: 0.72,
      life: 1.4,
      pierce: s.pierce,
      hostile: false,
      color: '#93c5fd',
      shape: 'knife',
      angle: a,
      trail: [],
    });
  }
  return true;
}

function fireOrbit() {
  return true;
}

function fireSpearThrust(world, w, def, s, data) {
  const h = world.hero;
  const target = nearestEnemy(world, h.x, h.y, s.range + 20);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const dx = Math.cos(base);
  const dy = Math.sin(base);
  const spearLen = Math.round(Math.max(24, Math.min(40, s.range * 0.25)));
  addMuzzleFlash(world, { x: h.x + dx * (h.r + 16), y: h.y + dy * (h.r + 16), angle: base, size: 18, color: def.id === 'lanceshield' ? '#fbcfe8' : '#bae6fd', dur: 0.09, kind: 'spearFlash' });
  applyHeroRecoil(world, base, 2.3);
  addCameraKick(world, dx, dy, 3.6);
  world.shake = Math.max(world.shake || 0, 0.09);
  emit(world, 'whiz', { x: h.x, y: h.y, kind: 'spear' });

  for (let i = 0; i < s.count; i++) {
    const off = s.count > 1 ? (i - (s.count - 1) / 2) * 18 : 0;
    world.bullets.push({
      x: h.x - Math.sin(base) * off,
      y: h.y + Math.cos(base) * off,
      vx: Math.cos(base) * def.thrustSpeed,
      vy: Math.sin(base) * def.thrustSpeed,
      r: s.width / 2,
      dmg: s.damage,
      kb: 145,
      weight: 1.25,
      life: s.range / def.thrustSpeed,
      pierce: 99,
      hostile: false,
      color: def.id === 'lanceshield' ? '#f9a8d4' : '#7dd3fc',
      shape: 'spear',
      len: spearLen,
      angle: base,
      trail: [],
    });
  }
  return true;
}
