// Weapon behaviours. A weapon's kind (from its JSON) selects the behaviour here;
// adding a new kind means adding one function to FIRE and one entry in data/weapons.

import { TAU, dist2 } from '../core/engine.js';
import { damageEnemy, nearestEnemy, heroMods, burst } from './world.js';

const FIRE = {
  'melee-arc': fireMeleeArc,
  'projectile-nearest': fireNearest,
  'projectile-direction': fireDirection,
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
      // Simorgh: continuous orbit damage, no cooldown
      w.angle += s.spin * dt;
      const hit = w.hitSet;
      hit.forEach((id, k) => {
        // clear hits periodically so a circling bird can hit the same enemy again
        if (!world.enemies.some((e) => e === k)) hit.delete(k);
      });
      for (let i = 0; i < s.count; i++) {
        const a = w.angle + (i / s.count) * TAU;
        const bx = h.x + Math.cos(a) * s.radius;
        const by = h.y + Math.sin(a) * s.radius;
        for (const e of world.enemies) {
          if (e.dead || hit.has(e)) continue;
          if (dist2(bx, by, e.x, e.y) < (14 + e.r) ** 2) {
            hit.add(e);
            damageEnemy(world, e, s.damage, data, h.x, h.y, 40);
          }
        }
      }
      // release hit enemies after a short while (tracked via world time)
      if (!w.lastRelease || world.time - w.lastRelease > 0.6) {
        w.lastRelease = world.time;
        hit.clear();
      }
      continue;
    }

    w.timer -= dt;
    if (w.timer > 0) continue;
    w.timer = def.cooldown * mods.cooldown;
    FIRE[def.kind]?.(world, w, def, s, data);
  }
}

function fireMeleeArc(world, w, def, s, data) {
  const h = world.hero;
  // Only swing when an enemy is actually within reach.
  const target = nearestEnemy(world, h.x, h.y, s.range + 40);
  if (!target) return;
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
    let diff = Math.abs(((a - base + Math.PI) % TAU + TAU) % TAU - Math.PI);
    if (diff <= s.arc / 2) damageEnemy(world, e, s.damage, data, h.x, h.y, s.knockback);
  }
}

function fireNearest(world, w, def, s, data) {
  const h = world.hero;
  // Fire only when an enemy is inside the bow's reach (arrow range = speed * life).
  const reach = s.speed * 1.6;
  const target = nearestEnemy(world, h.x, h.y, reach);
  if (!target) return;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  for (let i = 0; i < s.count; i++) {
    const spread = (i - (s.count - 1) / 2) * 0.18;
    const a = base + spread;
    world.bullets.push({ x: h.x, y: h.y, vx: Math.cos(a) * s.speed, vy: Math.sin(a) * s.speed, r: 4, dmg: s.damage, life: 1.6, pierce: s.pierce, hostile: false, color: '#fbbf24', shape: 'arrow', angle: a });
  }
}

function fireDirection(world, w, def, s, data) {
  const h = world.hero;
  // Daggers fly in the facing direction: throw only if an enemy sits in that cone.
  const base = Math.atan2(h.moveY, h.moveX);
  const reach = s.speed * 1.4;
  const halfCone = 0.6; // ~35° on each side
  const hasTargetAhead = world.enemies.some((e) => {
    if (e.dead) return false;
    const dx = e.x - h.x;
    const dy = e.y - h.y;
    const d = Math.hypot(dx, dy);
    if (d > reach + e.r) return false;
    const a = Math.atan2(dy, dx);
    return Math.abs(((a - base + Math.PI) % TAU + TAU) % TAU - Math.PI) <= halfCone;
  });
  if (!hasTargetAhead) return;
  for (let i = 0; i < s.count; i++) {
    const a = base + (i - (s.count - 1) / 2) * 0.22;
    world.bullets.push({ x: h.x, y: h.y, vx: Math.cos(a) * s.speed, vy: Math.sin(a) * s.speed, r: 4, dmg: s.damage, life: 1.4, pierce: s.pierce, hostile: false, color: '#93c5fd', shape: 'knife', angle: a });
  }
}

function fireOrbit() {
  // handled continuously in updateWeapons
}

// Sohrab's spear: a quick piercing thrust in the facing direction.
// Like the mace it aims at the nearest enemy when one is close; otherwise it thrusts
// straight ahead. The thrust is a short, fast, wide "lunge" bullet so the renderer
// draws it like any other projectile.
function fireSpearThrust(world, w, def, s, data) {
  const h = world.hero;
  // Thrust only when an enemy is within the spear's reach.
  const target = nearestEnemy(world, h.x, h.y, s.range + 20);
  if (!target) return;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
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
      color: '#7dd3fc',
      shape: 'knife',
      angle: base,
    });
  }
}

