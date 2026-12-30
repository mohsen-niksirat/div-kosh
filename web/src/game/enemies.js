// Enemy behaviours: chase, ranged keep-distance, exploder, and boss patterns.

import { TAU } from '../core/engine.js';
import { killEnemy, spawnEnemy, emit, burst, resolveWorldBounds, addDecal, addDebris, addMuzzleFlash, addCameraKick } from './world.js';
import { hurtHero } from './hero.js';
import { waveFor } from './waves.js';
import { isOnIcePatch } from './hazards.js';

function moveTowards(e, tx, ty, speed, dt) {
  const dx = tx - e.x;
  const dy = ty - e.y;
  const len = Math.hypot(dx, dy) || 1;
  e.x += (dx / len) * speed * dt;
  e.y += (dy / len) * speed * dt;
}

export function updateEnemies(world, dt, data) {
  const h = world.hero;
  for (const e of world.enemies) {
    if (e.dead) continue;
    e.flash = Math.max(0, e.flash - dt);
    if (e.stun > 0) {
      e.stun -= dt;
      continue;
    }
    // knockback decay
    if (e.kbx || e.kby) {
      e.x += e.kbx * dt;
      e.y += e.kby * dt;
      e.kbx *= Math.pow(0.0001, dt);
      e.kby *= Math.pow(0.0001, dt);
      if (Math.abs(e.kbx) < 1) e.kbx = 0;
      if (Math.abs(e.kby) < 1) e.kby = 0;
    }

    const dx = h.x - e.x;
    const dy = h.y - e.y;
    const d = Math.hypot(dx, dy) || 1;

    const baseSpeed = e.speed;
    e.aliveTime = (e.aliveTime || 0) + dt;
    // Final boss enrage/summon phase after 60s alive.
    const enrageAfter = Number(data?.chests?.finalBossEnrageSec) || 60;
    if (e.boss && e.finalBoss && !e.enraged && e.aliveTime >= enrageAfter) {
      e.enraged = true;
      e.speed = baseSpeed * 1.25;
      emit(world, 'bossEnrage', { name: e.def.name });
    }
    if (e.enraged && e.boss) {
      e.speed = baseSpeed * 1.25;
    }
    if (e.slowTimer > 0) {
      e.slowTimer = Math.max(0, e.slowTimer - dt);
      e.speed *= 0.5;
    }
    e.speed *= (world.fogEnemySlow || 1) * (e.cmdSpd || 1);
    const prevEx = e.x;
    const prevEy = e.y;
    if (e.sweep) {
      e.x += e.sweep.vx * dt;
      e.y += e.sweep.vy * dt;
      e.sweep.life -= dt;
      if (e.sweep.life <= 0) e.dead = true;
    } else if (e.charge) updateCharger(world, e, dt, d, dx / d, dy / d, data);
    else if (e.ranged) updateRanged(world, e, dt, d, dx / d, dy / d, data);
    else if (e.exploder) updateBomber(world, e, dt, d, dx / d, dy / d, data);
    else if (e.flank) updateFlanker(world, e, dt, d);
    else moveTowards(e, h.x, h.y, e.speed, dt);
    if (!e.boss && isOnIcePatch(world, prevEx, prevEy) && dt > 0) {
      const wantVx = (e.x - prevEx) / dt;
      const wantVy = (e.y - prevEy) / dt;
      const lerp = Math.min(1, dt * 1.8);
      e.iceVx = (Number(e.iceVx) || wantVx * 0.5) + (wantVx - (Number(e.iceVx) || wantVx * 0.5)) * lerp;
      e.iceVy = (Number(e.iceVy) || wantVy * 0.5) + (wantVy - (Number(e.iceVy) || wantVy * 0.5)) * lerp;
      e.x = prevEx + e.iceVx * dt;
      e.y = prevEy + e.iceVy * dt;
    }
    e.speed = baseSpeed;

    // Keep enemies inside optional bounded arena only; infinite mode lets them roam freely.
    if (!e.sweep) resolveWorldBounds(e, e.r, world);

    // Boss summons + shockwave (phase-2 <50% HP accelerates by 35%, finalBoss enrage by 60%)
    const phaseDt = e.enraged ? dt * 1.6 : e.boss && e.hp > 0 && e.hp < e.maxHp * 0.5 ? dt * 1.35 : dt;
    if (e.summon) {
      e.summon.timer -= phaseDt;
      if (e.summon.timer <= 0) {
        e.summon.timer = e.summon.cooldown;
        const def = data.enemies[e.summon.enemy];
        const cap = (waveFor(world.waves, world.time).cfg?.maxEnemies ?? 140) + 4;
        const slots = Math.max(0, cap - world.enemies.length);
        const count = Math.min(e.summon.count, slots);
        for (let i = 0; i < count; i++) {
          const a = (i / Math.max(1, count)) * TAU;
          spawnEnemy(world, def, e.x + Math.cos(a) * 60, e.y + Math.sin(a) * 60);
        }
        if (count > 0) {
          burst(world, e.x, e.y, e.def.color, 14, 200);
          emit(world, 'summon', { name: e.def.name });
        }
      }
    }
    if (e.shockwave) updateShockwave(world, e, phaseDt, data);

    // contact damage (uses scaled e.damage locked at spawn + commander aura)
    if (!e.exploder && d < e.r + h.r && e.charge?.state !== 'windup') {
      hurtHero(world, Math.round((e.damage ?? e.def.damage) * (e.cmdDmg || 1)), data, e.x, e.y, e.def?.name);
    }
  }
  world.enemies = world.enemies.filter((e) => !e.dead);
}

function updateRanged(world, e, dt, d, nx, ny, data) {
  const r = e.ranged;
  if (d > r.keepDistance) moveTowards(e, world.hero.x, world.hero.y, e.speed, dt);
  else if (d < r.keepDistance * 0.6) moveTowards(e, world.hero.x, world.hero.y, -e.speed * 0.7, dt);
  r.timer -= dt;
  if (r.timer <= 0 && d < r.range) {
    r.timer = r.cooldown;
    const rnd = world.rng || Math.random;
    const base = Math.atan2(ny, nx);
    const a = base + (rnd() - 0.5) * 0.09;
    addMuzzleFlash(world, { x: e.x + Math.cos(base) * (e.r + 8), y: e.y + Math.sin(base) * (e.r + 8), angle: base, size: 10, color: r.slowDuration > 0 ? '#a7f3d0' : '#86efac', dur: 0.07, kind: 'burst' });
    const bullet = {
      x: e.x,
      y: e.y,
      vx: Math.cos(a) * r.arrowSpeed,
      vy: Math.sin(a) * r.arrowSpeed,
      r: r.slowDuration > 0 ? 5 : 4,
      dmg: r.arrowDamage * (world.weeklyRule === 'high_stakes' ? 1.25 : 1),
      hostile: true,
      life: 3,
      pierce: 1,
      color: r.slowDuration > 0 ? '#a7f3d0' : e.def.color,
      angle: a,
      shape: r.slowDuration > 0 ? 'web' : 'arrow',
      trail: [],
      attackerName: e.def?.name || null,
    };
    if (Number(r.slowDuration) > 0) {
      bullet.slowDuration = Number(r.slowDuration);
      bullet.slowMult = Number(r.slowMult) > 0 ? Number(r.slowMult) : 0.6;
    }
    world.bullets.push(bullet);
  }
}

function updateBomber(world, e, dt, d, nx, ny, data) {
  const x = e.exploder;
  if (x.fuse >= 0) {
    x.fuse -= dt;
    if (x.fuse <= 0) {
      e.dead = true;
      // Self-destruct is not counted as a player kill (no phantom XP/score/coin drift).
      world.shake = 0.4;
      addCameraKick(world, nx, ny, 7);
      addDecal(world, { kind: 'scorch', x: e.x, y: e.y, r: x.blastRadius * 0.52, rot: 0, color: 'rgba(18,12,20,0.62)', alpha: 0.34 });
      addDebris(world, e.x, e.y, 0, 'chip', 4, '#6b5c4d');
      burst(world, e.x, e.y, '#fb923c', 10, 155);
      world.particles.push({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.18, t: 0, color: '#fb923c', r: x.blastRadius * 0.18, ring: true });
      emit(world, 'explode', { x: e.x, y: e.y, r: x.blastRadius });
      const dh = Math.hypot(world.hero.x - e.x, world.hero.y - e.y);
      const hsDmgMult = world.weeklyRule === 'high_stakes' ? 1.25 : 1;
      if (dh < x.blastRadius + world.hero.r) hurtHero(world, Math.round(x.blastDamage * hsDmgMult), data, e.x, e.y, e.def?.name);
      for (const o of world.enemies) {
        if (o === e || o.dead) continue;
        const dd = Math.hypot(o.x - e.x, o.y - e.y);
        if (dd < x.blastRadius) {
          // Raw enemy-on-enemy blast damage (never scaled by hero damage multipliers).
          o.hp -= x.blastDamage;
          o.flash = 0.12;
          if (!o.boss) {
            const len = dd || 1;
            o.kbx = ((o.x - e.x) / len) * 80;
            o.kby = ((o.y - e.y) / len) * 80;
          }
          if (o.hp <= 0 && !o.dead) killEnemy(world, o, data);
        }
      }
    }
    return;
  }
  moveTowards(e, world.hero.x, world.hero.y, e.speed, dt);
  if (d < x.triggerRadius) x.fuse = 0.6;
}

function updateCharger(world, e, dt, d, nx, ny, data) {
  const c = e.charge;
  if (c.state === 'idle') {
    moveTowards(e, world.hero.x, world.hero.y, e.speed, dt);
    c.timer -= dt;
    if (c.timer <= 0 && d < 420) {
      c.state = 'windup';
      c.timer = c.windup;
      // Lock the telegraphed charge direction at windup START so dodging is fair.
      c.dirX = nx;
      c.dirY = ny;
      c.vx = 0;
      c.vy = 0;
      emit(world, 'bossWindup', { name: e.def.name });
    }
  } else if (c.state === 'windup') {
    c.timer -= dt;
    if (c.timer <= 0) {
      c.state = 'charge';
      c.timer = c.duration;
      const dxL = c.dirX || c.dirY ? c.dirX : nx;
      const dyL = c.dirX || c.dirY ? c.dirY : ny;
      c.vx = dxL * c.speed;
      c.vy = dyL * c.speed;
    }
  } else {
    c.timer -= dt;
    e.x += c.vx * dt;
    e.y += c.vy * dt;
    if (d < e.r + world.hero.r + 4) {
      hurtHero(world, (e.damage ?? e.def.damage) * 1.5, data, e.x, e.y, e.def?.name);
      c.state = 'idle';
      c.timer = c.cooldown;
    }
    if (c.timer <= 0) {
      c.state = 'idle';
      c.timer = c.cooldown;
    }
  }
}

// «دیو ناشناس»: circle the hero at ~orbit px for 2 s (angle advancing at `speed`
// rad/s), then dash straight at the hero for 0.5 s, then repeat.
function updateFlanker(world, e, dt, d) {
  const f = e.flank;
  f.timer -= dt;
  if (f.state === 'circle') {
    f.angle += f.speed * dt;
    const tx = world.hero.x + Math.cos(f.angle) * f.orbit;
    const ty = world.hero.y + Math.sin(f.angle) * f.orbit;
    const dl = Math.hypot(tx - e.x, ty - e.y) || 1;
    const sp = Math.min(e.speed, (dl / Math.max(dt, 1e-4)) * 0.5);
    e.x += ((tx - e.x) / dl) * sp * dt;
    e.y += ((ty - e.y) / dl) * sp * dt;
    if (f.timer <= 0) {
      f.state = 'dash';
      f.timer = 0.5;
    }
  } else {
    moveTowards(e, world.hero.x, world.hero.y, e.speed, dt);
    if (f.timer <= 0) {
      f.state = 'circle';
      f.timer = 2;
      f.angle = Math.atan2(e.y - world.hero.y, e.x - world.hero.x);
    }
  }
}

function updateShockwave(world, e, dt, data) {
  const s = e.shockwave;
  if (s.state === 'idle') {
    s.timer -= dt;
    if (s.timer <= 0) {
      s.state = 'windup';
      s.timer = s.windup;
      emit(world, 'shockWindup', { name: e.def.name, x: e.x, y: e.y, r: s.radius });
    }
  } else if (s.state === 'windup') {
    s.timer -= dt;
    if (s.timer <= 0) {
      s.state = 'idle';
      s.timer = s.cooldown;
      s.r = 0;
      emit(world, 'shock', { x: e.x, y: e.y, r: s.radius });
      const dh = Math.hypot(world.hero.x - e.x, world.hero.y - e.y);
      if (dh < s.radius + world.hero.r) hurtHero(world, s.damage, data, e.x, e.y, e.def?.name);
    }
  }
}
