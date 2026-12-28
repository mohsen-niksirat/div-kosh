// Weapon behaviours. A weapon's kind (from its JSON) selects the behaviour here;
// adding a new kind means adding one function to FIRE and one entry in data/weapons.

import { TAU, dist2 } from '../core/engine.js';
import { damageEnemy, nearestEnemy, heroMods } from './world.js';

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
      // Per-enemy hit cooldown map (prevents global clear double-hits and O(N*M) scans).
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
            damageEnemy(world, e, s.damage, data, h.x, h.y, 40);
          }
        }
      }
      continue;
    }

    w.timer = Math.max(0, w.timer - dt);
    if (w.timer > 0) continue;
    const fired = FIRE[def.kind]?.(world, w, def, s, data);
    // Keep weapon cocked (timer=0) when no enemy is in reach so it fires immediately on entry.
    w.timer = fired ? def.cooldown * mods.cooldown : 0;
  }
}

function fireMeleeArc(world, w, def, s, data) {
  const h = world.hero;
  const target = nearestEnemy(world, h.x, h.y, s.range + 40);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  world.swings = world.swings || [];
  world.swings.push({ x: h.x, y: h.y, base, arc: s.arc, range: s.range, t: 0, dur: 0.18, color: '#fde68a' });
  for (const e of world.enemies) {
    if (e.dead) continue;
    const dx = e.x - h.x;
    const dy = e.y - h.y;
    const d = Math.hypot(dx, dy);
    if (d > s.range + e.r) continue;
    const a = Math.atan2(dy, dx);
    const diff = Math.abs(((a - base + Math.PI) % TAU + TAU) % TAU - Math.PI);
    if (diff <= s.arc / 2) damageEnemy(world, e, s.damage, data, h.x, h.y, s.knockback);
  }
  return true;
}

function fireNearest(world, w, def, s, data) {
  const h = world.hero;
  const reach = s.speed * 1.6;
  const target = nearestEnemy(world, h.x, h.y, reach);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  for (let i = 0; i < s.count; i++) {
    const spread = (i - (s.count - 1) / 2) * 0.18;
    const a = base + spread;
    world.bullets.push({ x: h.x, y: h.y, vx: Math.cos(a) * s.speed, vy: Math.sin(a) * s.speed, r: 4, dmg: s.damage, life: 1.6, pierce: s.pierce, hostile: false, color: '#fbbf24', shape: 'arrow', angle: a });
  }
  return true;
}

function fireAimed(world, w, def, s, data) {
  const h = world.hero;
  const reach = s.speed * 1.4;
  const target = nearestEnemy(world, h.x, h.y, reach);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  for (let i = 0; i < s.count; i++) {
    const a = base + (i - (s.count - 1) / 2) * 0.12;
    world.bullets.push({ x: h.x, y: h.y, vx: Math.cos(a) * s.speed, vy: Math.sin(a) * s.speed, r: 4, dmg: s.damage, life: 1.4, pierce: s.pierce, hostile: false, color: '#93c5fd', shape: 'knife', angle: a });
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
  const spearLen = Math.round(Math.max(24, Math.min(40, s.range * 0.25)));
  for (let i = 0; i < s.count; i++) {
    const off = s.count > 1 ? (i - (s.count - 1) / 2) * 18 : 0;
    world.bullets.push({
      x: h.x - Math.sin(base) * off,
      y: h.y + Math.cos(base) * off,
      vx: Math.cos(base) * def.thrustSpeed,
      vy: Math.sin(base) * def.thrustSpeed,
      r: s.width / 2,
      dmg: s.damage,
      life: s.range / def.thrustSpeed,
      pierce: 99,
      hostile: false,
      color: def.id === 'lanceshield' ? '#f9a8d4' : '#7dd3fc',
      shape: 'spear',
      len: spearLen,
      angle: base,
    });
  }
  return true;
}
