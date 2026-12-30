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
  weaponDefFor,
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
  'lasso-arc': fireLassoArc,
  'axe-lob': fireAxeLob,
  'whip-lash': fireWhipLash,
  'reflect-ring': fireReflectRing,
  'vortex-pool': fireVortexPool,
  'twin-darts': fireTwinDarts,
  boomerang: fireBoomerang,
  'meteor-rain': fireMeteorRain,
  'drum-pulse': fireDrumPulse,
  'union-horizon-arrow': fireHorizonArrow,
  'union-iron-citadel': fireIronCitadel,
  'union-turan-rain': fireTuranRain,
};

function evoStats(w) {
  return w?.evolved && w.evo ? w.evo : null;
}

function isGoldEvo(w) {
  const evo = evoStats(w);
  return Boolean(evo && evo.goldTint !== false);
}

function lbOf(w) {
  return w?.lbMods || { damageMult: 1, rangeMult: 1, cooldownMult: 1, extraCount: 0 };
}

function addShake(world, amount) {
  if (world?.settings?.screenShake === false) return;
  world.shake = Math.max(world.shake || 0, amount);
}

export function updateWeapons(world, dt, data) {
  const h = world.hero;
  const mods = heroMods(world, data);
  try {
  for (const w of h.weapons) {
    const def = weaponDefFor(data, w.id);
    if (!def) continue;
    world._activeWeaponId = w.id;
    const prevBullets = world.bullets.length;
    const lb = lbOf(w);
    const evo = evoStats(w);
    if (def.kind === 'union-phoenix' || def.kind === 'union-peyk-farrokh') {
      const isPeyk = def.kind === 'union-peyk-farrokh';
      const count = (def.count || 2) + (lb.extraCount || 0) + (mods.extraCount || 0);
      const radius = (def.radius || 88) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
      const spin = def.spin || 3.4;
      const dmg = (def.damage || 48) * (lb.damageMult || 1);
      w.orbit = { count, radius, evolved: true, phoenix: !isPeyk, union: true };
      w.angle = (w.angle || 0) + spin * dt;
      const hitTimes = (w.hitTimes ||= new Map());
      for (const [enemy, lastT] of hitTimes) {
        if (!enemy || enemy.dead || world.time - lastT >= 0.5) hitTimes.delete(enemy);
      }
      w.poolDropTimer = (w.poolDropTimer || 0) - dt;
      const dropPool = !isPeyk && w.poolDropTimer <= 0;
      if (dropPool) w.poolDropTimer = 0.55;
      const shootDart = isPeyk && (w.pulseTimer = (w.pulseTimer || 0) - dt) <= 0;
      if (shootDart) w.pulseTimer = (def.fireCooldown || 1.1) * (lb.cooldownMult || 1);
      for (let i = 0; i < count; i++) {
        const a = w.angle + (i / count) * TAU;
        const bx = h.x + Math.cos(a) * radius;
        const by = h.y + Math.sin(a) * radius;
        if (dropPool && i === 0) {
          addFirePool(world, bx, by, (def.poolRadius || 40) * (lb.rangeMult || 1), (def.poolDamage || 24) * (lb.damageMult || 1), (def.poolLife || 2.6) * (mods.durationMult || 1), true);
        }
        if (shootDart && i === 0) {
          const tgt = nearestEnemy(world, bx, by, 380);
          if (tgt) {
            const ang = Math.atan2(tgt.y - by, tgt.x - bx);
            const sp = (def.dartSpeed || 480) * (mods.projSpeedMult || 1);
            world.bullets.push({
              x: bx, y: by, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: 4,
              dmg: (def.dartDamage || 34) * (lb.damageMult || 1), kb: 55, weight: 0.85,
              life: 1.1, pierce: 2, hostile: false, color: '#ffd460', shape: 'arrow', angle: ang, trail: [], evolved: true,
            });
          }
        }
        for (const e of world.enemies) {
          if (e.dead || hitTimes.has(e)) continue;
          if (dist2(bx, by, e.x, e.y) < (18 + e.r) ** 2) {
            hitTimes.set(e, world.time);
            damageEnemy(world, e, dmg, data, h.x, h.y, 70, { weight: 1.0 });
          }
        }
      }
      if (!isPeyk) {
        w.pulseTimer = (w.pulseTimer || 0) - dt;
        if (w.pulseTimer <= 0) {
          w.pulseTimer = (def.pulseCooldown || 3.0) * (lb.cooldownMult || 1);
          const pr = (def.pulseRadius || 125) * (lb.rangeMult || 1);
          const pd = (def.pulseDamage || 64) * (lb.damageMult || 1);
          (world.swings ||= []).push({ x: h.x, y: h.y, base: 0, arc: TAU, range: pr, t: 0, dur: 0.28, color: '#f97316', evolved: true });
          world.particles.push({ x: h.x, y: h.y, vx: 0, vy: 0, life: 0.3, t: 0, color: '#f5c15d', r: pr * 0.45, ring: true });
          for (const e of world.enemies) {
            if (e.dead) continue;
            const reach = pr + e.r;
            if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 <= reach * reach) {
              damageEnemy(world, e, pd, data, h.x, h.y, 110, { weight: 1.0 });
            }
          }
        }
      }
      continue;
    }

    const s = def.levels ? def.levels[Math.min(def.levels.length - 1, Math.max(0, (w.level || 1) - 1))] : def;
    if (def.kind === 'orbit') {
      const count = s.count + (evo?.extraCount || 0) + (lb.extraCount || 0) + (mods.extraCount || 0);
      const spin = s.spin * (evo?.spinMult || 1);
      const radius = s.radius * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
      const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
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

    w.timer = Math.max(0, (w.timer || 0) - dt);
    if (w.timer > 0) continue;
    const fired = FIRE[def.kind]?.(world, w, def, s, data, mods);
    for (let bi = prevBullets; bi < world.bullets.length; bi++) {
      if (!world.bullets[bi].weaponId) world.bullets[bi].weaponId = w.id;
    }
    w.timer = fired ? def.cooldown * mods.cooldown * (evo?.cooldownMult || 1) * (lb.cooldownMult || 1) : 0;
  }
  } finally {
    world._activeWeaponId = null;
  }
}

function fireMeleeArc(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const range = s.range * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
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
  addShake(world, gold ? 0.06 : 0.04);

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

function fireNearest(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const count = s.count + (evo?.extraCount || 0) + (lb.extraCount || 0) + (mods.extraCount || 0);
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
  const pierce = s.pierce + (evo?.extraPierce || 0);
  const kb = 75 * (evo?.knockbackMult || 1);
  const rnd = world.rng || Math.random;
  const speed = s.speed * (mods.projSpeedMult || 1);
  const reach = s.speed * 1.6 * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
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
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      r: 4,
      dmg,
      kb,
      weight: 0.9,
      life: ((1.6 * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1)) / (mods.projSpeedMult || 1)) * (mods.durationMult || 1),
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

function fireAimed(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const count = s.count + (evo?.extraCount || 0) + (lb.extraCount || 0) + (mods.extraCount || 0);
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
  const pierce = s.pierce + (evo?.extraPierce || 0);
  const kb = 48 * (evo?.knockbackMult || 1);
  const rnd = world.rng || Math.random;
  const speed = s.speed * (mods.projSpeedMult || 1);
  const reach = s.speed * 1.4 * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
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
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      r: 4,
      dmg,
      kb,
      weight: 0.72,
      life: ((1.4 * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1)) / (mods.projSpeedMult || 1)) * (mods.durationMult || 1),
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

function fireSpearThrust(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const range = s.range * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
  const count = s.count + (evo?.extraCount || 0) + (lb.extraCount || 0) + (mods.extraCount || 0);
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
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
  addShake(world, gold ? 0.04 : 0.025);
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

function fireRing(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const radius = s.radius * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
  const poolDmg = s.poolDamage * (evo?.damageMult || 1) * (lb.damageMult || 1);
  const poolRadius = s.poolRadius * (evo?.rangeMult || 1) * (lb.rangeMult || 1);
  const poolLife = s.poolLife * (evo?.rangeMult ? 1.15 : 1) * (mods.durationMult || 1);
  const pulses = 1 + (evo?.extraCount || 0) + (lb.extraCount || 0) + (mods.extraCount || 0);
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
  addShake(world, gold ? 0.05 : 0.03);

  for (const e of world.enemies) {
    if (e.dead) continue;
    const reach = radius + e.r;
    if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 <= reach * reach) {
      damageEnemy(world, e, dmg, data, h.x, h.y, 45 * (evo?.knockbackMult || 1), { weight: 0.7 });
    }
  }
  return true;
}

function fireHorizonArrow(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const lb = lbOf(w);
  const range = (def.range || 520) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
  const dmg = (def.damage || 145) * (lb.damageMult || 1);
  const count = 1 + (lb.extraCount || 0) + (mods.extraCount || 0);
  const speed = (def.speed || 640) * (mods.projSpeedMult || 1);
  const shockR = (def.shockRadius || 54) * (lb.rangeMult || 1);
  const target = nearestEnemy(world, h.x, h.y, range + 80);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const dx = Math.cos(base);
  const dy = Math.sin(base);
  addMuzzleFlash(world, { x: h.x + dx * (h.r + 16), y: h.y + dy * (h.r + 16), angle: base, size: 22, color: '#f5c15d', dur: 0.1, kind: 'spearFlash' });
  applyHeroRecoil(world, base, 2.8);
  addCameraKick(world, dx, dy, 4.8);
  addShake(world, 0.06);
  emit(world, 'whiz', { x: h.x, y: h.y, kind: 'spear' });

  for (let i = 0; i < count; i++) {
    const a = base + (i - (count - 1) / 2) * 0.12;
    world.bullets.push({
      x: h.x + dx * 10,
      y: h.y + dy * 10,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      r: (def.width || 16) * 0.5,
      dmg,
      kb: 165,
      weight: 1.4,
      life: range / speed,
      pierce: 99,
      hostile: false,
      color: '#ffd460',
      shape: 'horizon-arrow',
      len: 48,
      shockRadius: shockR,
      angle: a,
      trail: [],
      evolved: true,
      union: true,
    });
  }
  return true;
}

function fireIronCitadel(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const lb = lbOf(w);
  const range = (def.range || 128) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
  const dmg = (def.damage || 120) * (lb.damageMult || 1);
  const kb = def.knockback || 290;
  const target = nearestEnemy(world, h.x, h.y, range + 40);
  if (!target) return false;
  (world.swings ||= []).push({ x: h.x, y: h.y, base: 0, arc: TAU, range, t: 0, dur: 0.25, color: '#f5c15d', evolved: true });
  world.particles.push({ x: h.x, y: h.y, vx: 0, vy: 0, life: 0.26, t: 0, color: '#f5c15d', r: range * 0.5, ring: true });
  addDecal(world, { kind: 'crater', x: h.x, y: h.y, r: 22, rot: 0, color: 'rgba(15,10,20,0.42)', alpha: 0.28 });
  addCameraKick(world, 0, 1, 5.5);
  addShake(world, 0.07);

  for (const e of world.enemies) {
    if (e.dead) continue;
    const reach = range + e.r;
    if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 <= reach * reach) {
      damageEnemy(world, e, dmg, data, h.x, h.y, kb, { weight: 1.6 });
    }
  }
  return true;
}

function fireLassoArc(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const range = s.range * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
  const pull = (s.pull || 28) * (evo?.knockbackMult || 1);
  const stunDur = (s.stun || 0.45) * (evo ? 1.25 : 1);
  const target = nearestEnemy(world, h.x, h.y, range + 40);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  (world.swings ||= []).push({
    x: h.x,
    y: h.y,
    base,
    arc: s.arc || 0.95,
    range,
    t: 0,
    dur: 0.22,
    kind: 'lasso',
    color: gold ? '#f5c15d' : '#d6b47c',
    evolved: gold,
  });
  addCameraKick(world, Math.cos(base), Math.sin(base), 2.5);
  emit(world, 'whiz', { x: h.x, y: h.y, kind: 'lasso' });
  for (const e of world.enemies) {
    if (e.dead) continue;
    const ex = e.x - h.x;
    const ey = e.y - h.y;
    const d = Math.hypot(ex, ey);
    if (d > range + e.r) continue;
    const a = Math.atan2(ey, ex);
    const diff = Math.abs(((a - base + Math.PI) % TAU + TAU) % TAU - Math.PI);
    if (diff <= (s.arc || 0.95) / 2) {
      const pullStep = e.boss ? pull * 0.15 : Math.min(pull, Math.max(0, d - h.r - e.r - 6));
      if (d > 1 && pullStep > 0) {
        e.x -= (ex / d) * pullStep;
        e.y -= (ey / d) * pullStep;
      }
      e.stun = Math.max(e.stun || 0, stunDur);
      damageEnemy(world, e, dmg, data, h.x, h.y, 0, { weight: 0.9 });
    }
  }
  return true;
}

function fireAxeLob(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const range = s.range * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
  const kb = (s.knockback || 150) * (evo?.knockbackMult || 1);
  const target = nearestEnemy(world, h.x, h.y, range + 40);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const dx = Math.cos(base);
  const dy = Math.sin(base);
  (world.swings ||= []).push({
    x: h.x,
    y: h.y,
    base,
    arc: s.arc || 1.75,
    range,
    t: 0,
    dur: 0.2,
    kind: 'axe',
    color: gold ? '#f5c15d' : '#f97316',
    evolved: gold,
  });
  addMuzzleFlash(world, { x: h.x + dx * (h.r + 18), y: h.y + dy * (h.r + 18), angle: base, size: gold ? 26 : 20, color: gold ? '#f5c15d' : '#fb923c', dur: 0.1, kind: 'burst' });
  addDecal(world, { kind: 'crater', x: h.x + dx * Math.min(range * 0.65, 54), y: h.y + dy * Math.min(range * 0.65, 54), r: gold ? 21 : 17, rot: base, color: 'rgba(15,10,20,0.46)', alpha: 0.34 });
  applyHeroRecoil(world, base, 2.6);
  addCameraKick(world, dx, dy, gold ? 6.0 : 4.8);
  addShake(world, gold ? 0.06 : 0.04);
  for (const e of world.enemies) {
    if (e.dead) continue;
    const ex = e.x - h.x;
    const ey = e.y - h.y;
    const d = Math.hypot(ex, ey);
    if (d > range + e.r) continue;
    const a = Math.atan2(ey, ex);
    const diff = Math.abs(((a - base + Math.PI) % TAU + TAU) % TAU - Math.PI);
    if (diff <= (s.arc || 1.75) / 2) {
      damageEnemy(world, e, dmg, data, h.x, h.y, kb, { weight: 1.5, ignoreFrontal: Boolean(def.ignoreFrontal) });
    }
  }
  return true;
}

function fireWhipLash(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const range = s.range * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
  const halfW = ((s.width || 22) * (evo?.rangeMult ? 1.15 : 1)) * 0.5;
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
  const kb = 70 * (evo?.knockbackMult || 1);
  const bothSides = Boolean(s.bothSides || evo?.bothSides);
  const target = nearestEnemy(world, h.x, h.y, range + 40);
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const dirs = bothSides ? [base, base + Math.PI] : [base];
  for (const ang of dirs) {
    (world.swings ||= []).push({
      x: h.x,
      y: h.y,
      base: ang,
      arc: 0.25,
      range,
      width: halfW * 2,
      t: 0,
      dur: 0.16,
      kind: 'whip',
      color: gold ? '#f5c15d' : '#7dd3fc',
      evolved: gold,
    });
  }
  emit(world, 'whiz', { x: h.x, y: h.y, kind: 'whip' });
  const fx = Math.cos(base);
  const fy = Math.sin(base);
  for (const e of world.enemies) {
    if (e.dead) continue;
    const ex = e.x - h.x;
    const ey = e.y - h.y;
    const along = ex * fx + ey * fy;
    const perp = Math.abs(-ex * fy + ey * fx);
    const inFront = along >= -e.r && along <= range + e.r;
    const inBack = bothSides && along <= e.r && along >= -(range + e.r);
    if ((inFront || inBack) && perp <= halfW + e.r) {
      damageEnemy(world, e, dmg, data, h.x, h.y, kb, { weight: 0.9 });
    }
  }
  return true;
}

function fireReflectRing(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const r = s.radius * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
  const kb = (s.knockback || 80) * (evo?.knockbackMult || 1);
  let reflected = 0;
  for (const b of world.bullets) {
    if (!b.hostile) continue;
    if ((b.x - h.x) ** 2 + (b.y - h.y) ** 2 <= (r + (b.r || 4)) ** 2) {
      b.hostile = false;
      b.vx = -b.vx * 1.25;
      b.vy = -b.vy * 1.25;
      b.dmg = Math.max(b.dmg * 1.8, dmg);
      b.angle = Math.atan2(b.vy, b.vx);
      b.color = gold ? '#f5c15d' : '#7dd3fc';
      b.life = Math.max(b.life, 1.2);
      reflected++;
    }
  }
  let hit = 0;
  for (const e of world.enemies) {
    if (e.dead) continue;
    if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 <= (r + e.r) ** 2) {
      damageEnemy(world, e, dmg, data, h.x, h.y, kb, { weight: 0.85 });
      hit++;
    }
  }
  if (!reflected && !hit) return false;
  (world.swings ||= []).push({ x: h.x, y: h.y, base: 0, arc: TAU, range: r, t: 0, dur: 0.22, color: gold ? '#f5c15d' : '#bae6fd', evolved: gold });
  return true;
}

function fireVortexPool(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const r = s.radius * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
  const pull = (s.pull || 22) * (evo ? 1.25 : 1);
  const target = nearestEnemy(world, h.x, h.y, r + 60);
  if (!target) return false;
  const cx = (h.x + target.x) * 0.5;
  const cy = (h.y + target.y) * 0.5;
  world.particles.push({ x: cx, y: cy, vx: 0, vy: 0, life: 0.34, t: 0, color: gold ? '#f5c15d' : '#38bdf8', r: r * 0.45, ring: true });
  for (const e of world.enemies) {
    if (e.dead) continue;
    const dx = cx - e.x;
    const dy = cy - e.y;
    const d = Math.hypot(dx, dy);
    if (d <= r + e.r) {
      const step = e.boss ? pull * 0.15 : Math.min(pull, Math.max(0, d - 6));
      if (d > 1 && step > 0) {
        e.x += (dx / d) * step;
        e.y += (dy / d) * step;
      }
      damageEnemy(world, e, dmg, data, cx, cy, 0, { weight: 0.65 });
    }
  }
  return true;
}

function fireTwinDarts(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const target = nearestEnemy(world, h.x, h.y, 440 * (lb.rangeMult || 1) * (mods.rangeMult || 1));
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const pairs = s.count + (evo?.extraCount || 0) + (lb.extraCount || 0) + (mods.extraCount || 0);
  const sp = s.speed * (mods.projSpeedMult || 1);
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
  const pierce = s.pierce + (evo?.extraPierce || 0);
  for (let p = 0; p < pairs; p++) {
    const spread = (p - (pairs - 1) / 2) * 0.18;
    for (const ang of [base + spread, base + Math.PI + spread]) {
      world.bullets.push({
        x: h.x + Math.cos(ang) * 8, y: h.y + Math.sin(ang) * 8,
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: 4,
        dmg, kb: 65, weight: 0.85, life: 1.2 * (lb.rangeMult || 1) * (mods.rangeMult || 1) * (mods.durationMult || 1),
        pierce, hostile: false, color: gold ? '#ffd460' : '#fb7185',
        shape: 'spear', len: 24, angle: ang, trail: [], evolved: gold,
      });
    }
  }
  emit(world, 'whiz', { x: h.x, y: h.y, kind: 'spear' });
  return true;
}

function fireBoomerang(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const target = nearestEnemy(world, h.x, h.y, 380 * (lb.rangeMult || 1) * (mods.rangeMult || 1));
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const count = s.count + (evo?.extraCount || 0) + (lb.extraCount || 0) + (mods.extraCount || 0);
  const sp = s.speed * (mods.projSpeedMult || 1);
  const life = (s.life || 0.9) * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1) * (mods.durationMult || 1);
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
  for (let i = 0; i < count; i++) {
    const a = base + (i - (count - 1) / 2) * 0.3;
    world.bullets.push({
      x: h.x + Math.cos(a) * 8, y: h.y + Math.sin(a) * 8,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 6,
      dmg, kb: 55, weight: 0.85, life, maxLife: life,
      boomerang: true, pierce: s.pierce + (evo?.extraPierce || 0),
      hostile: false, color: gold ? '#ffd460' : '#a78bfa',
      shape: 'moon', angle: a, trail: [], evolved: gold,
    });
  }
  return true;
}

function fireMeteorRain(world, w, def, s, data, mods = {}) {
  const living = world.enemies.filter((e) => !e.dead);
  if (!living.length) return false;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const count = s.count + (evo?.extraCount || 0) + (lb.extraCount || 0) + (mods.extraCount || 0);
  const rad = s.radius * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
  const rnd = world.rng || Math.random;
  for (let i = 0; i < count; i++) {
    const anchor = living[Math.min(living.length - 1, Math.floor(rnd() * living.length))];
    const mx = anchor.x;
    const my = anchor.y;
    (world.swings ||= []).push({ x: mx, y: my, base: 0, arc: TAU, range: rad, t: 0, dur: 0.28, color: gold ? '#f5c15d' : '#f97316', evolved: gold });
    addDecal(world, { kind: 'scorch', x: mx, y: my, r: rad * 0.52, rot: 0, color: 'rgba(18,12,20,0.52)', alpha: 0.34 });
    for (const e of world.enemies) {
      if (e.dead) continue;
      if ((e.x - mx) ** 2 + (e.y - my) ** 2 <= (rad + e.r) ** 2) {
        damageEnemy(world, e, dmg, data, mx, my, 95, { weight: 1.25 });
      }
    }
  }
  addShake(world, 0.06);
  return true;
}

function fireDrumPulse(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const evo = evoStats(w);
  const lb = lbOf(w);
  const gold = isGoldEvo(w);
  const r = s.radius * (evo?.rangeMult || 1) * (lb.rangeMult || 1) * (mods.rangeMult || 1);
  const dmg = s.damage * (evo?.damageMult || 1) * (lb.damageMult || 1);
  const kb = (s.knockback || 180) * (evo?.knockbackMult || 1);
  let hit = 0;
  for (const e of world.enemies) {
    if (e.dead) continue;
    if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 <= (r + e.r) ** 2) {
      damageEnemy(world, e, dmg, data, h.x, h.y, kb, { weight: 1.2 });
      hit++;
    }
  }
  if (!hit) return false;
  (world.swings ||= []).push({ x: h.x, y: h.y, base: 0, arc: TAU, range: r, t: 0, dur: 0.25, color: gold ? '#f5c15d' : '#eab308', evolved: gold });
  world.particles.push({ x: h.x, y: h.y, vx: 0, vy: 0, life: 0.3, t: 0, color: gold ? '#f5c15d' : '#eab308', r: r * 0.45, ring: true });
  return true;
}

function fireTuranRain(world, w, def, s, data, mods = {}) {
  const h = world.hero;
  const lb = lbOf(w);
  const target = nearestEnemy(world, h.x, h.y, 480 * (lb.rangeMult || 1) * (mods.rangeMult || 1));
  if (!target) return false;
  const base = Math.atan2(target.y - h.y, target.x - h.x);
  const count = (def.count || 5) + (lb.extraCount || 0) + (mods.extraCount || 0);
  const sp = (def.speed || 520) * (mods.projSpeedMult || 1);
  const dmg = (def.damage || 58) * (lb.damageMult || 1);
  for (let i = 0; i < count; i++) {
    const a = base + (i - (count - 1) / 2) * 0.16;
    world.bullets.push({
      x: h.x + Math.cos(a) * 10, y: h.y + Math.sin(a) * 10,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 5,
      dmg, kb: 90, weight: 1.0, life: 1.3 * (lb.rangeMult || 1) * (mods.rangeMult || 1) * (mods.durationMult || 1),
      pierce: def.pierce || 4, hostile: false, color: '#ffd460',
      shape: 'spear', len: 30, angle: a, trail: [], evolved: true, union: true,
    });
  }
  emit(world, 'whiz', { x: h.x, y: h.y, kind: 'spear' });
  return true;
}
