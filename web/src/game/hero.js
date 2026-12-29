// Hero movement, fury (special) and damage intake.

import { heroMods, emit, burst, nearestEnemy, damageEnemy, addFirePool } from './world.js';

export function moveHero(world, dt, data, input) {
  const h = world.hero;
  const mods = heroMods(world, data);

  let mx = 0;
  let my = 0;
  let mag = 1;
  const isVector = input.mode === 'vector' || typeof input.vx === 'number' || typeof input.vy === 'number';
  if (input.active && isVector) {
    // Floating thumbstick vector mode: direction + drag magnitude (never falls through
    // to screen x/y or WASD; holding the stick at center intentionally keeps the hero still).
    const vx = Number(input.vx) || 0;
    const vy = Number(input.vy) || 0;
    mag = Math.hypot(vx, vy);
    if (mag > 0) {
      mx = vx / mag;
      my = vy / mag;
      mag = Math.min(1, mag);
    }
  } else if (input.active && typeof input.x === 'number' && typeof input.y === 'number') {
    // Legacy target-point input (tests/simulations): walk toward the point at full speed.
    const dx = input.x - h.x;
    const dy = input.y - h.y;
    const len = Math.hypot(dx, dy);
    if (len > 8) {
      mx = dx / len;
      my = dy / len;
      mag = 1;
    }
  } else if (input.keys) {
    const kx = (input.keys.has('keyd') || input.keys.has('arrowright') ? 1 : 0) - (input.keys.has('keya') || input.keys.has('arrowleft') ? 1 : 0);
    const ky = (input.keys.has('keys') || input.keys.has('arrowdown') ? 1 : 0) - (input.keys.has('keyw') || input.keys.has('arrowup') ? 1 : 0);
    const len = Math.hypot(kx, ky);
    if (len > 0) {
      mx = kx / len;
      my = ky / len;
      mag = 1;
    }
  }

  if (mx || my) {
    const fwMult = h.firewalk?.active ? h.firewalk.speedMult || 1 : 1;
    const speed = h.speed * mods.speed * mag * fwMult;
    h.x += mx * speed * dt;
    h.y += my * speed * dt;
    h.moveX = mx;
    h.moveY = my;
    h.vel = speed;
  } else {
    h.vel = 0;
  }

  // Fury (Rostam)
  if (h.fury?.active) {
    h.fury.timer -= dt;
    if (h.fury.timer <= 0) h.fury.active = false;
  }
  // Charge dash (Sohrab): the hero flies a fixed distance in a straight line, is
  // invulnerable, and damages every enemy passed through.
  if (h.charge?.active) {
    const c = h.charge;
    const step = Math.min(dt, c.timer);
    h.x += c.dirX * c.speed * step;
    h.y += c.dirY * c.speed * step;
    c.timer -= dt;
    for (const e of world.enemies) {
      if (e.dead || c.hit.has(e)) continue;
      const reach = h.r + e.r + 4;
      if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 < reach * reach) {
        c.hit.add(e);
        damageEnemy(world, e, c.dmg, data, h.x - c.dirX * 20, h.y - c.dirY * 20, 60);
      }
    }
    if (c.timer <= 0) {
      c.active = false;
      c.hit = new Set();
      burst(world, h.x, h.y, '#0ea5e9', 10, 180);
    }
  }
  if (h.charge && !h.charge.active && h.charge.cooldown > 0) h.charge.cooldown -= dt;
  // Whirling shield (Gordafarid): timed state, halves damage (hurtHero) and
  // deals contact damage to every enemy touching the hero.
  if (h.whirl?.active) {
    h.whirl.timer -= dt;
    for (const e of world.enemies) {
      if (e.dead) continue;
      const reach = h.r + e.r + 6;
      if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 < reach * reach) {
        damageEnemy(world, e, h.whirl.dmg, data, h.x, h.y, 80);
      }
    }
    if (h.whirl.timer <= 0) h.whirl.active = false;
  }
  if (h.whirl && !h.whirl.active && h.whirl.cooldown > 0) h.whirl.cooldown -= dt;
  // Firewalk (Siavash): speed surge, 40% damage intake, trailing sacred fire pools.
  if (h.firewalk?.active) {
    const fw = h.firewalk;
    fw.timer -= dt;
    fw.dropTimer = (fw.dropTimer || 0) - dt;
    if (fw.dropTimer <= 0) {
      fw.dropTimer = 0.22;
      addFirePool(world, h.x, h.y, fw.poolRadius, fw.dmg, fw.poolLife, false);
    }
    if (fw.timer <= 0) fw.active = false;
  }
  if (h.firewalk && !h.firewalk.active && h.firewalk.cooldown > 0) h.firewalk.cooldown -= dt;
  // Passive recovery regen (merham-e simorgh meta upgrade).
  if (mods.recovery > 0 && h.hp > 0 && h.hp < h.maxHp) {
    h.hp = Math.min(h.maxHp, h.hp + mods.recovery * dt);
  }
  h.invuln = Math.max(0, h.invuln - dt);
  h.hurt = Math.max(0, h.hurt - dt);
}

export function activateFury(world) {
  const f = world.hero.fury;
  if (f.active || f.charges <= 0 || world.over) return false;  f.charges--;
  f.active = true;
  f.timer = f.duration;
  world.stats.furyUsed++;
  world.shake = 0.3;
  burst(world, world.hero.x, world.hero.y, '#f59e0b', 18, 220);
  emit(world, 'fury');
  return true;
}

/**
 * Sohrab's special «یال‌تازان»: dash forward ~`distance` px over `duration` s,
 * invulnerable, damaging enemies passed through. Costs one of `charges` charges
 * (no regeneration) and must wait `cooldown` s between uses.
 */
export function activateCharge(world) {
  const h = world.hero;
  const c = h.charge;
  if (!c || c.active || c.charges <= 0 || c.cooldown > 0 || world.over) return false;
  // Face the movement direction; when idle, face the nearest enemy (like the mace).
  let dx = h.moveX;
  let dy = h.moveY;
  if (!dx && !dy) {
    const t = nearestEnemy(world, h.x, h.y);
    if (t) {
      const d = Math.hypot(t.x - h.x, t.y - h.y) || 1;
      dx = (t.x - h.x) / d;
      dy = (t.y - h.y) / d;
    }
  }
  const len = Math.hypot(dx, dy) || 1;
  c.dirX = dx / len;
  c.dirY = dy / len;
  c.speed = c.distance / c.duration;
  c.timer = c.duration;
  c.active = true;
  c.hit = new Set();
  c.charges--;
  c.cooldown = c.cooldownMax;
  h.invuln = Math.max(h.invuln, c.duration + 0.05);
  h.chargeDir = { x: c.dirX, y: c.dirY };
  world.shake = 0.25;
  burst(world, h.x, h.y, '#0ea5e9', 14, 200);
  emit(world, 'charge');
  return true;
}

export function activateShield(world) {
  const h = world.hero;
  const s = h.whirl;
  if (!s || s.active || s.charges <= 0 || s.cooldown > 0 || world.over) return false;
  s.active = true;
  s.timer = s.duration;
  s.charges--;
  s.cooldown = s.cooldownMax;
  world.shake = 0.25;
  burst(world, h.x, h.y, '#ec4899', 16, 200);
  emit(world, 'shield');
  return true;
}

/** Siavash's special «گذر از آتش»: speed surge, reduced damage, burning trail. */
export function activateFirewalk(world) {
  const h = world.hero;
  const fw = h.firewalk;
  if (!fw || fw.active || fw.charges <= 0 || fw.cooldown > 0 || world.over) return false;
  fw.active = true;
  fw.timer = fw.duration;
  fw.dropTimer = 0.22;
  fw.charges--;
  fw.cooldown = fw.cooldownMax;
  world.shake = 0.25;
  addFirePool(world, h.x, h.y, fw.poolRadius, fw.dmg, fw.poolLife, false);
  burst(world, h.x, h.y, '#f97316', 18, 210);
  emit(world, 'firewalk');
  return true;
}

export function hurtHero(world, amount, data, srcX, srcY, attackerName = null) {
  const h = world.hero;
  if (h.invuln > 0 || h.fury?.active || h.charge?.active || world.over) return false;
  if (typeof attackerName === 'string' && attackerName.trim()) {
    world.lastAttacker = attackerName.trim();
  }
  let dmg = amount;
  // Passive shield (Gordafarid): blows landing on the front 180° deal 50%.
  // attackerDir = travel direction of the incoming hit (source -> hero); it points
  // against the hero's facing when the source sits in front of her.
  if (h.shieldFront && Number.isFinite(srcX) && Number.isFinite(srcY)) {
    const ax = h.x - srcX;
    const ay = h.y - srcY;
    const len = Math.hypot(ax, ay) || 1;
    if ((ax / len) * h.moveX + (ay / len) * h.moveY < 0) dmg *= 1 - Math.min(0.8, h.shieldFront);
  }
  // Whirling shield: every incoming blow is halved for the duration (not removed).
  if (h.whirl?.active) dmg *= h.whirl.mult;
  // Firewalk (Siavash): flames temper incoming hits to 40%.
  if (h.firewalk?.active) dmg *= h.firewalk.mult;
  // Flat armor reduction (zereh-e rooyin meta upgrade), clamped to minimum 1 damage.
  const armor = heroMods(world, data).armor || 0;
  if (armor > 0) dmg = Math.max(1, dmg - armor);
  h.hp -= dmg;
  h.invuln = 0.5;
  h.hurt = 0.3;
  world.shake = 0.35;
  burst(world, h.x, h.y, '#dc2626', 8, 140);
  emit(world, 'hurt');
  if (h.hp <= 0) {
    if ((h.revivesLeft || 0) > 0) {
      h.revivesLeft--;
      h.hp = Math.max(1, Math.round(h.maxHp * 0.5));
      h.invuln = 2.0;
      for (const e of world.enemies) {
        if (e.dead) continue;
        const dx = e.x - h.x;
        const dy = e.y - h.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d <= 220) {
          const kb = e.boss ? 60 : 260;
          e.kbx = (e.kbx || 0) + (dx / d) * kb;
          e.kby = (e.kby || 0) + (dy / d) * kb;
        }
      }
      burst(world, h.x, h.y, '#f5c15d', 20, 220);
      world.particles.push({ x: h.x, y: h.y, vx: 0, vy: 0, life: 0.36, t: 0, color: '#f5c15d', r: 26, ring: true });
      world.floaters.push({ x: h.x, y: h.y - h.r - 10, text: 'رستاخیز!', t: 0, color: '#f5c15d' });
      emit(world, 'revive');
      return true;
    }
    h.hp = 0;
    world.over = true;
    emit(world, 'death');
  }
  return true;
}
