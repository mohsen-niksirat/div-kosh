// Hero movement, fury (special) and damage intake.

import { heroMods, emit, burst, nearestEnemy, damageEnemy, addFirePool } from './world.js';
import { hasArcana } from './arcana.js';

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

  const fwMult = h.firewalk?.active ? h.firewalk.speedMult || 1 : 1;
  const slowMult = h.slowTimer > 0 ? Math.max(0.25, Math.min(1, Number(h.slowMult) || 0.6)) : 1;
  const targetSpd = h.speed * mods.speed * mag * fwMult * slowMult;
  if (h.onIce) {
    const tvx = mx || my ? mx * targetSpd : 0;
    const tvy = mx || my ? my * targetSpd : 0;
    const lerp = Math.min(1, dt * 1.9);
    h.iceVx = (Number(h.iceVx) || 0) + (tvx - (Number(h.iceVx) || 0)) * lerp;
    h.iceVy = (Number(h.iceVy) || 0) + (tvy - (Number(h.iceVy) || 0)) * lerp;
    h.x += h.iceVx * dt;
    h.y += h.iceVy * dt;
    if (mx || my) {
      h.moveX = mx;
      h.moveY = my;
    }
    h.vel = Math.hypot(h.iceVx, h.iceVy);
  } else if (mx || my) {
    h.x += mx * targetSpd * dt;
    h.y += my * targetSpd * dt;
    h.iceVx = mx * targetSpd;
    h.iceVy = my * targetSpd;
    h.moveX = mx;
    h.moveY = my;
    h.vel = targetSpd;
  } else {
    h.iceVx = 0;
    h.iceVy = 0;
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
  // Phase D hero special cooldowns & Kaveh banner duration/pulse.
  if (h.simorghCall && h.simorghCall.cooldown > 0) h.simorghCall.cooldown = Math.max(0, h.simorghCall.cooldown - dt);
  if (h.borderArrow && h.borderArrow.cooldown > 0) h.borderArrow.cooldown = Math.max(0, h.borderArrow.cooldown - dt);
  if (h.kavehBanner) {
    const b = h.kavehBanner;
    if (b.active) {
      b.timer -= dt;
      b.pulseTimer = (b.pulseTimer || 0) - dt;
      if (b.pulseTimer <= 0) {
        b.pulseTimer = 0.6;
        const r = Number(b.radius) || 145;
        const pd = Number(b.pulseDamage) || 18;
        world.particles.push({ x: b.x, y: b.y, vx: 0, vy: 0, life: 0.3, t: 0, color: '#f5c15d', r: r * 0.45, ring: true });
        for (const e of world.enemies) {
          if (e.dead) continue;
          const reach = r + e.r;
          if ((e.x - b.x) ** 2 + (e.y - b.y) ** 2 <= reach * reach) {
            damageEnemy(world, e, pd, data, b.x, b.y, 45, { weight: 0.7 });
          }
        }
      }
      if (b.timer <= 0) b.active = false;
    } else if (b.cooldown > 0) {
      b.cooldown = Math.max(0, b.cooldown - dt);
    }
  }
  if (h.slowTimer > 0) {
    h.slowTimer = Math.max(0, h.slowTimer - dt);
    if (h.slowTimer <= 0) h.slowMult = 1;
  }
  if (h.kinTimer > 0) h.kinTimer = Math.max(0, h.kinTimer - dt);
  if (h.drumBuffTimer > 0) h.drumBuffTimer = Math.max(0, h.drumBuffTimer - dt);
  if (h.shieldCounterTimer > 0) h.shieldCounterTimer = Math.max(0, h.shieldCounterTimer - dt);
  if (h.rooyinBody) {
    if (h.rooyinBody.active) {
      h.rooyinBody.timer -= dt;
      if (h.rooyinBody.timer <= 0) h.rooyinBody.active = false;
    } else if (h.rooyinBody.cooldown > 0) h.rooyinBody.cooldown = Math.max(0, h.rooyinBody.cooldown - dt);
  }
  if (h.moonGaze && h.moonGaze.cooldown > 0) h.moonGaze.cooldown = Math.max(0, h.moonGaze.cooldown - dt);
  if (h.battleLeap && h.battleLeap.cooldown > 0) h.battleLeap.cooldown = Math.max(0, h.battleLeap.cooldown - dt);
  if (h.doubleVolley && h.doubleVolley.cooldown > 0) h.doubleVolley.cooldown = Math.max(0, h.doubleVolley.cooldown - dt);
  if (h.lionRush) {
    if (h.lionRush.active) {
      h.lionRush.timer -= dt;
      if (h.lionRush.timer <= 0) h.lionRush.active = false;
    } else if (h.lionRush.cooldown > 0) h.lionRush.cooldown = Math.max(0, h.lionRush.cooldown - dt);
  }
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

/** Zal's special «ندای سیمرغ»: feather shockwave that damages foes and heals hero. */
export function activateSimorghCall(world, data) {
  const h = world.hero;
  const sc = h.simorghCall;
  if (!sc || sc.charges <= 0 || sc.cooldown > 0 || world.over) return false;
  sc.charges--;
  sc.cooldown = sc.cooldownMax;
  const heal = Math.round(h.maxHp * (Number(sc.healFraction) || 0.25));
  h.hp = Math.min(h.maxHp, h.hp + heal);
  const rad = Number(sc.radius) || 190;
  const dmg = Number(sc.damage) || 34;
  for (const e of world.enemies) {
    if (e.dead) continue;
    const reach = rad + e.r;
    if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 <= reach * reach) {
      damageEnemy(world, e, dmg, data, h.x, h.y, 130, { weight: 1.0 });
    }
  }
  world.shake = Math.max(world.shake || 0, 0.24);
  world.particles.push({ x: h.x, y: h.y, vx: 0, vy: 0, life: 0.34, t: 0, color: '#e5e7eb', r: rad * 0.45, ring: true });
  world.floaters.push({ x: h.x, y: h.y - h.r - 8, text: `+${heal} جان`, t: 0, color: '#4ade80' });
  burst(world, h.x, h.y, '#e2e8f0', 18, 220);
  emit(world, 'simorghCall');
  return true;
}

/** Arash's special «تیر مرزگشا»: blazing arena-crossing horizon arrow. */
export function activateBorderArrow(world) {
  const h = world.hero;
  const ba = h.borderArrow;
  if (!ba || ba.charges <= 0 || ba.cooldown > 0 || world.over) return false;
  ba.charges--;
  ba.cooldown = ba.cooldownMax;
  let dx = h.moveX;
  let dy = h.moveY;
  const target = nearestEnemy(world, h.x, h.y, (Number(ba.range) || 620) + 120);
  if (target) {
    const d = Math.hypot(target.x - h.x, target.y - h.y) || 1;
    dx = (target.x - h.x) / d;
    dy = (target.y - h.y) / d;
  } else if (!dx && !dy) {
    dx = 1;
    dy = 0;
  }
  const len = Math.hypot(dx, dy) || 1;
  const ang = Math.atan2(dy / len, dx / len);
  const speed = 700;
  const range = Number(ba.range) || 620;
  world.bullets.push({
    x: h.x + Math.cos(ang) * 12,
    y: h.y + Math.sin(ang) * 12,
    vx: Math.cos(ang) * speed,
    vy: Math.sin(ang) * speed,
    r: (Number(ba.width) || 20) * 0.5,
    dmg: Number(ba.damage) || 150,
    kb: 190,
    weight: 1.5,
    life: range / speed,
    pierce: 99,
    hostile: false,
    color: '#38bdf8',
    shape: 'horizon-arrow',
    len: 54,
    shockRadius: 48,
    angle: ang,
    trail: [],
    evolved: true,
    union: true,
  });
  world.shake = Math.max(world.shake || 0, 0.28);
  burst(world, h.x, h.y, '#38bdf8', 14, 210);
  emit(world, 'borderArrow');
  return true;
}

/** Kaveh's special «درفش کاویانی»: plants an empowering banner with radial pulses. */
export function activateKavehBanner(world) {
  const h = world.hero;
  const b = h.kavehBanner;
  if (!b || b.active || b.charges <= 0 || b.cooldown > 0 || world.over) return false;
  b.charges--;
  b.cooldown = b.cooldownMax;
  b.active = true;
  b.timer = Number(b.duration) || 5.5;
  b.pulseTimer = 0.6;
  b.x = h.x;
  b.y = h.y;
  world.shake = Math.max(world.shake || 0, 0.25);
  world.particles.push({ x: b.x, y: b.y, vx: 0, vy: 0, life: 0.36, t: 0, color: '#f5c15d', r: (Number(b.radius) || 145) * 0.4, ring: true });
  burst(world, b.x, b.y, '#f5c15d', 18, 200);
  emit(world, 'kavehBanner');
  return true;
}

/** Esfandiyar's special «تن رویین»: temporary invulnerability + golden shock ring. */
export function activateRooyinBody(world, data) {
  const h = world.hero;
  const rb = h.rooyinBody;
  if (!rb || rb.active || rb.charges <= 0 || rb.cooldown > 0 || world.over) return false;
  rb.charges--;
  rb.active = true;
  rb.timer = Number(rb.duration) || 3.5;
  rb.cooldown = rb.cooldownMax;
  h.invuln = Math.max(h.invuln, rb.timer);
  const rad = Number(rb.radius) || 150;
  for (const e of world.enemies) {
    if (e.dead) continue;
    const reach = rad + e.r;
    if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 <= reach * reach) {
      damageEnemy(world, e, Number(rb.damage) || 38, data, h.x, h.y, 170, { weight: 1.2 });
    }
  }
  world.particles.push({ x: h.x, y: h.y, vx: 0, vy: 0, life: 0.34, t: 0, color: '#f5c15d', r: rad * 0.45, ring: true });
  burst(world, h.x, h.y, '#f5c15d', 18, 220);
  emit(world, 'rooyinBody');
  return true;
}

/** Tahmineh's special «نگاه ماه»: slows nearby foes and pulses lunar damage. */
export function activateMoonGaze(world, data) {
  const h = world.hero;
  const mg = h.moonGaze;
  if (!mg || mg.charges <= 0 || mg.cooldown > 0 || world.over) return false;
  mg.charges--;
  mg.cooldown = mg.cooldownMax;
  const rad = Number(mg.radius) || 220;
  const slow = Number(mg.slowDuration) || 3.0;
  for (const e of world.enemies) {
    if (e.dead) continue;
    const reach = rad + e.r;
    if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 <= reach * reach) {
      e.slowTimer = Math.max(e.slowTimer || 0, slow);
      damageEnemy(world, e, Number(mg.damage) || 28, data, h.x, h.y, 70, { weight: 0.8 });
    }
  }
  world.particles.push({ x: h.x, y: h.y, vx: 0, vy: 0, life: 0.36, t: 0, color: '#a78bfa', r: rad * 0.42, ring: true });
  burst(world, h.x, h.y, '#c4b5fd', 16, 190);
  emit(world, 'moonGaze');
  return true;
}

/** Bijan's special «خیز رزم»: short forward leap + landing slam. */
export function activateBattleLeap(world, data) {
  const h = world.hero;
  const bl = h.battleLeap;
  if (!bl || bl.charges <= 0 || bl.cooldown > 0 || world.over) return false;
  bl.charges--;
  bl.cooldown = bl.cooldownMax;
  const len = Math.hypot(h.moveX || 0, h.moveY || 0) || 1;
  const dx = (h.moveX || 1) / len;
  const dy = (h.moveY || 0) / len;
  h.x += dx * (Number(bl.distance) || 180);
  h.y += dy * (Number(bl.distance) || 180);
  h.invuln = Math.max(h.invuln, 0.45);
  const rad = Number(bl.radius) || 110;
  for (const e of world.enemies) {
    if (e.dead) continue;
    const reach = rad + e.r;
    if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 <= reach * reach) {
      damageEnemy(world, e, Number(bl.damage) || 56, data, h.x, h.y, 160, { weight: 1.3 });
    }
  }
  world.particles.push({ x: h.x, y: h.y, vx: 0, vy: 0, life: 0.3, t: 0, color: '#22c55e', r: rad * 0.45, ring: true });
  burst(world, h.x, h.y, '#4ade80', 16, 200);
  emit(world, 'battleLeap');
  return true;
}

/** Faramarz's special «طوفان دوجانبه»: 360-degree ring of piercing javelins. */
export function activateDoubleVolley(world) {
  const h = world.hero;
  const dv = h.doubleVolley;
  if (!dv || dv.charges <= 0 || dv.cooldown > 0 || world.over) return false;
  dv.charges--;
  dv.cooldown = dv.cooldownMax;
  const count = Number(dv.count) || 10;
  const speed = Number(dv.speed) || 460;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    world.bullets.push({
      x: h.x + Math.cos(a) * 10,
      y: h.y + Math.sin(a) * 10,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      r: 5,
      dmg: Number(dv.damage) || 40,
      kb: 95,
      weight: 1.0,
      life: 1.25,
      pierce: 4,
      hostile: false,
      color: '#fb7185',
      shape: 'spear',
      len: 28,
      angle: a,
      trail: [],
    });
  }
  burst(world, h.x, h.y, '#fb7185', 16, 210);
  emit(world, 'doubleVolley');
  return true;
}

/** Bahram Gur's special «شتاب شیر»: timed speed & cooldown surge. */
export function activateLionRush(world) {
  const h = world.hero;
  const lr = h.lionRush;
  if (!lr || lr.active || lr.charges <= 0 || lr.cooldown > 0 || world.over) return false;
  lr.charges--;
  lr.active = true;
  lr.timer = Number(lr.duration) || 4.0;
  lr.cooldown = lr.cooldownMax;
  burst(world, h.x, h.y, '#eab308', 16, 210);
  emit(world, 'lionRush');
  return true;
}

export function hurtHero(world, amount, data, srcX, srcY, attackerName = null) {
  const h = world.hero;
  if (h.invuln > 0 || h.fury?.active || h.charge?.active || h.rooyinBody?.active || world.over) return false;
  if (typeof attackerName === 'string' && attackerName.trim()) {
    world.lastAttacker = attackerName.trim();
  }
  let dmg = amount;
  // Passive shield (Gordafarid): blows landing on the front 180° deal 50%.
  // attackerDir = travel direction of the incoming hit (source -> hero); it points
  // against the hero's facing when the source sits in front of her.
  if ((h.shieldFront || h.shieldCounterTimer > 0) && Number.isFinite(srcX) && Number.isFinite(srcY)) {
    const ax = h.x - srcX;
    const ay = h.y - srcY;
    const len = Math.hypot(ax, ay) || 1;
    const fx = h.moveX || 1;
    const fy = h.moveY || 0;
    if ((ax / len) * fx + (ay / len) * fy < 0) {
      const red = Math.max(h.shieldFront || 0, h.shieldCounterTimer > 0 ? 0.5 : 0);
      dmg *= 1 - Math.min(0.8, red);
      if (h.shieldCounterTimer > 0) {
        h.shieldCounterTimer = 0;
        for (const e of world.enemies) {
          if (e.dead) continue;
          if ((e.x - srcX) ** 2 + (e.y - srcY) ** 2 <= 42 * 42) {
            damageEnemy(world, e, Math.max(12, amount * 1.4), data, h.x, h.y, 175, { weight: 1.2 });
          }
        }
        emit(world, 'shieldHit', { x: h.x, y: h.y });
      }
    }
  }
  // Whirling shield: every incoming blow is halved for the duration (not removed).
  if (h.whirl?.active) dmg *= h.whirl.mult;
  // Firewalk (Siavash): flames temper incoming hits to 40%.
  if (h.firewalk?.active) dmg *= h.firewalk.mult;
  // Flat armor reduction (zereh-e rooyin meta upgrade), clamped to minimum 1 damage.
  const armor = heroMods(world, data).armor || 0;
  if (armor > 0) dmg = Math.max(1, dmg - armor);
  h.hp -= dmg;
  if (hasArcana(world, 'kin_iraj')) h.kinTimer = 4.0;
  h.invuln = 0.5;
  h.hurt = 0.3;
  world.shake = 0.35;
  burst(world, h.x, h.y, '#dc2626', 8, 140);
  emit(world, 'hurt');
  if (h.hp <= 0) {
    const usedMeta = (h.revivesLeft || 0) > 0;
    const usedSpring = !usedMeta && (world.springRevives || 0) > 0;
    if (usedMeta || usedSpring) {
      if (usedMeta) h.revivesLeft--;
      else world.springRevives--;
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
      burst(world, h.x, h.y, usedSpring ? '#22d3ee' : '#f5c15d', 20, 220);
      world.particles.push({ x: h.x, y: h.y, vx: 0, vy: 0, life: 0.36, t: 0, color: usedSpring ? '#22d3ee' : '#f5c15d', r: 26, ring: true });
      world.floaters.push({ x: h.x, y: h.y - h.r - 10, text: usedSpring ? 'آب حیات!' : 'رستاخیز!', t: 0, color: usedSpring ? '#22d3ee' : '#f5c15d' });
      emit(world, 'revive', { source: usedSpring ? 'spring' : 'meta' });
      return true;
    }
    h.hp = 0;
    world.over = true;
    emit(world, 'death');
  }
  return true;
}
