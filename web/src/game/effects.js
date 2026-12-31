// Bullets (player + hostile), pickups (xp / coin / heal), timed VFX,
// pillar/wall projectile impact decals, tumbling debris, and flung corpse slides.
// Uses in-place compaction loops to avoid per-frame array allocations.

import { dist2 } from '../core/engine.js';
import {
  damageEnemy,
  heroMods,
  emit,
  triggerMagnet,
  ARENA_RADIUS,
  PILLARS,
  resolveWorldBounds,
  addDecal,
  addSparks,
  addDebris,
  addFirePool,
} from './world.js';
import { hurtHero } from './hero.js';
import { hasArcana } from './arcana.js';
import { difficultyDef } from './economy.js';

const BULLET_BOUND = ARENA_RADIUS + 800;
const MAX_TRAIL = 5;

function compactInPlace(arr, keep) {
  if (!arr || !arr.length) return;
  let w = 0;
  for (let i = 0; i < arr.length; i++) {
    if (keep(arr[i])) arr[w++] = arr[i];
  }
  arr.length = w;
}

function handleWorldBulletHit(world, b, surface, hx, hy, normalAngle) {
  b.life = 0;
  addSparks(world, hx, hy, normalAngle, 5, '#fde68a', 0.85, 155);
  addDebris(world, hx, hy, normalAngle, 'chip', 2, '#9e8d77');
  addDecal(world, {
    kind: b.shape === 'arrow' || b.shape === 'spear' ? 'embedded' : 'chip',
    x: hx,
    y: hy,
    r: b.shape === 'spear' ? 12 : b.shape === 'arrow' ? 9 : 4.5,
    rot: Number.isFinite(b.angle) ? b.angle : Math.atan2(b.vy, b.vx),
    color: b.shape === 'arrow' || b.shape === 'spear' ? '#8b6a44' : '#7a6c5d',
    alpha: 0.52,
  });
  emit(world, 'wallHit', { x: hx, y: hy, surface });
}

export function updateBullets(world, dt, data) {
  const h = world.hero;
  for (const b of world.bullets) {
    if (b.trail) {
      b.trail.push({ x: b.x, y: b.y });
      if (b.trail.length > MAX_TRAIL) b.trail.shift();
    }
    if (b.lob) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vz = (Number(b.vz) || 0) - (Number(b.gravity) || 700) * dt;
      b.z = Math.max(0, (Number(b.z) || 0) + b.vz * dt);
      b.angle = (b.angle || 0) + (b.spin || 11) * dt;
      b.life -= dt;
      if (b.life <= 0 || b.z <= 0) {
        const rad = b.lobRadius || 48;
        addDecal(world, { kind: 'crater', x: b.x, y: b.y, r: rad * 0.42, rot: b.angle, color: 'rgba(15,10,20,0.48)', alpha: 0.36 });
        addSparks(world, b.x, b.y, 0, 8, b.evolved ? '#f5c15d' : '#fb923c', 3.14, 180);
        (world.swings ||= []).push({ x: b.x, y: b.y, base: 0, arc: Math.PI * 2, range: rad, t: 0, dur: 0.24, color: b.evolved ? '#f5c15d' : '#f97316', evolved: b.evolved });
        if (world?.settings?.screenShake !== false) {
          world.shake = Math.max(world.shake || 0, 0.045);
          world.hitstop = Math.max(world.hitstop || 0, 0.014);
        }
        for (const e of world.enemies) {
          if (e.dead) continue;
          if (dist2(b.x, b.y, e.x, e.y) <= (rad + e.r) ** 2) {
            damageEnemy(world, e, b.dmg, data, b.x, b.y, b.kb ?? 180, { weight: 1.5, ignoreFrontal: true, weaponId: b.weaponId || null });
          }
        }
        b.life = 0;
      }
      continue;
    }
    if (b.homingTarget && !b.homingTarget.dead) {
      const sp = Math.hypot(b.vx, b.vy) || 380;
      const curAng = Math.atan2(b.vy, b.vx);
      const wantAng = Math.atan2(b.homingTarget.y - b.y, b.homingTarget.x - b.x);
      let diff = ((wantAng - curAng + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      const maxTurn = 5.2 * dt;
      diff = Math.max(-maxTurn, Math.min(maxTurn, diff));
      const nextAng = curAng + diff;
      b.vx = Math.cos(nextAng) * sp;
      b.vy = Math.sin(nextAng) * sp;
      b.angle = nextAng;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt;
    if (b.boomerang && b.maxLife > 0 && b.life < b.maxLife * 0.55) {
      const dx = h.x - b.x;
      const dy = h.y - b.y;
      const d = Math.hypot(dx, dy) || 1;
      const sp = Math.hypot(b.vx, b.vy) || 320;
      if (!b.returnedOnce) {
        b.returnedOnce = true;
        b.vx = (dx / d) * sp;
        b.vy = (dy / d) * sp;
        b.hitSet?.clear?.();
      } else {
        b.vx += ((dx / d) * sp - b.vx) * Math.min(1, dt * 8);
        b.vy += ((dy / d) * sp - b.vy) * Math.min(1, dt * 8);
      }
      b.angle = Math.atan2(b.vy, b.vx);
    }
    if (b.life <= 0) continue;

    // Bounded courtyard pillars & wall apply only when world.bounded === true.
    let hitSolid = false;
    if (world.bounded) {
      for (let i = 0; i < PILLARS.length; i++) {
        const p = PILLARS[i];
        const hitR = p.r + (b.r || 4) * 0.4;
        const dx = b.x - p.x;
        const dy = b.y - p.y;
        if (dx * dx + dy * dy <= hitR * hitR) {
          const d = Math.hypot(dx, dy) || 1;
          const hx = p.x + (dx / d) * p.r;
          const hy = p.y + (dy / d) * p.r;
          if (!b.hostile && hasArcana(world, 'band_simorgh') && (b.bouncesLeft ?? 1) > 0) {
            const nx = dx / d;
            const ny = dy / d;
            const dot = b.vx * nx + b.vy * ny;
            if (dot < 0) {
              b.vx -= 2 * dot * nx;
              b.vy -= 2 * dot * ny;
            } else {
              b.vx = -b.vx;
              b.vy = -b.vy;
            }
            b.angle = Math.atan2(b.vy, b.vx);
            b.x = p.x + nx * (hitR + 1.5);
            b.y = p.y + ny * (hitR + 1.5);
            b.bouncesLeft = 0;
            b.hitSet?.clear?.();
            addSparks(world, hx, hy, Math.atan2(ny, nx), 4, '#bae6fd', 0.85, 145);
            emit(world, 'wallHit', { x: hx, y: hy, surface: 'pillar' });
          } else {
            handleWorldBulletHit(world, b, 'pillar', hx, hy, Math.atan2(dy, dx));
            hitSolid = true;
          }
          break;
        }
      }
      if (hitSolid) continue;

      const distOrigin = Math.hypot(b.x, b.y);
      if (distOrigin >= ARENA_RADIUS) {
        const ux = b.x / distOrigin;
        const uy = b.y / distOrigin;
        if (!b.hostile && hasArcana(world, 'band_simorgh') && (b.bouncesLeft ?? 1) > 0) {
          const nx = -ux;
          const ny = -uy;
          const dot = b.vx * nx + b.vy * ny;
          if (dot < 0) {
            b.vx -= 2 * dot * nx;
            b.vy -= 2 * dot * ny;
          } else {
            b.vx = -b.vx;
            b.vy = -b.vy;
          }
          b.angle = Math.atan2(b.vy, b.vx);
          b.x = ux * (ARENA_RADIUS - 2.5);
          b.y = uy * (ARENA_RADIUS - 2.5);
          b.bouncesLeft = 0;
          b.hitSet?.clear?.();
          addSparks(world, ux * ARENA_RADIUS, uy * ARENA_RADIUS, Math.atan2(ny, nx), 4, '#bae6fd', 0.85, 145);
          emit(world, 'wallHit', { x: ux * ARENA_RADIUS, y: uy * ARENA_RADIUS, surface: 'wall' });
          continue;
        }
        handleWorldBulletHit(world, b, 'wall', ux * ARENA_RADIUS, uy * ARENA_RADIUS, Math.atan2(-uy, -ux));
        continue;
      }
    }

    if (b.hostile) {
      if (dist2(b.x, b.y, h.x, h.y) < (b.r + h.r) ** 2) {
        if (Number(b.slowDuration) > 0) {
          h.slowTimer = Math.max(h.slowTimer || 0, Number(b.slowDuration));
          h.slowMult = Math.min(h.slowMult || 1, Number(b.slowMult) > 0 ? Number(b.slowMult) : 0.6);
        }
        hurtHero(world, b.dmg, data, b.x - b.vx * dt, b.y - b.vy * dt, b.attackerName || null);
        b.life = 0;
      }
      continue;
    }
    for (const e of world.enemies) {
      if (e.dead || (b.hitSet && b.hitSet.has(e))) continue;
      if (dist2(b.x, b.y, e.x, e.y) < (b.r + e.r) ** 2) {
        damageEnemy(world, e, b.dmg, data, b.x - b.vx, b.y - b.vy, b.kb ?? 55, { weight: b.weight ?? 0.85, weaponId: b.weaponId || null });
        if (Number(b.shockRadius) > 0) {
          const sr = Number(b.shockRadius);
          world.particles.push({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.22, t: 0, color: '#f5c15d', r: sr * 0.42, ring: true });
          for (const other of world.enemies) {
            if (other === e || other.dead) continue;
            if (dist2(e.x, e.y, other.x, other.y) <= (sr + other.r) ** 2) {
              damageEnemy(world, other, b.dmg * 0.45, data, e.x, e.y, 65, { weight: 0.7, weaponId: b.weaponId || null });
            }
          }
        }
        (b.hitSet ||= new Set()).add(e);
        b.pierce--;
        if (b.pierce <= 0) {
          const intrinsicBounce = Number.isFinite(b.bouncesLeft) ? b.bouncesLeft : (hasArcana(world, 'band_simorgh') ? 1 : 0);
          if (!world.bounded && intrinsicBounce > 0) {
            b.bouncesLeft = intrinsicBounce - 1;
            b.pierce = 1;
            const sp = Math.hypot(b.vx, b.vy) || 320;
            let best = null;
            let bestD2 = 360 * 360;
            for (const o of world.enemies) {
              if (o === e || o.dead || b.hitSet.has(o)) continue;
              const dd = dist2(b.x, b.y, o.x, o.y);
              if (dd < bestD2) { bestD2 = dd; best = o; }
            }
            if (best) {
              const ang = Math.atan2(best.y - b.y, best.x - b.x);
              b.vx = Math.cos(ang) * sp;
              b.vy = Math.sin(ang) * sp;
              b.angle = ang;
            } else {
              b.vx = -b.vx;
              b.vy = -b.vy;
              b.angle = Math.atan2(b.vy, b.vx);
            }
            b.life = Math.max(b.life, 0.5);
            addSparks(world, b.x, b.y, b.angle, 4, b.shape === 'javelin' ? '#fb7185' : '#bae6fd', 0.85, 145);
            break;
          }
          if (b.shape === 'arrow' || b.shape === 'knife') {
            addDebris(world, b.x, b.y, Math.atan2(b.vy, b.vx) + Math.PI, 'shaft', 1, b.shape === 'arrow' ? '#9a6b38' : '#cbd5e1');
          }
          b.life = 0;
          break;
        }
      }
    }
  }
  const bound2 = BULLET_BOUND * BULLET_BOUND;
  compactInPlace(world.bullets, (b) => b.life > 0 && dist2(b.x, b.y, h.x, h.y) < bound2);
}

export function updatePickups(world, dt, data) {
  const h = world.hero;
  const mods = heroMods(world, data);
  const magnetR = 70 * mods.magnet;
  for (const p of world.pickups) {
    if (p.taken) continue;
    const dx = h.x - p.x;
    const dy = h.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    if (p.vacuum && p.kind !== 'chest') {
      // Vampire-Survivors map-wide vacuum: accelerates cleanly and survives level-up pauses.
      p.vacSpeed = Math.min(780, (Number(p.vacSpeed) || 220) + 520 * dt);
      const step = Math.min(d, p.vacSpeed * dt);
      p.x += (dx / d) * step;
      p.y += (dy / d) * step;
    } else if (p.kind !== 'chest' && d < magnetR) {
      const pull = 140 + 260 * (1 - d / magnetR);
      p.x += (dx / d) * pull * dt;
      p.y += (dy / d) * pull * dt;
    }
    const collectR = h.r + (p.kind === 'xp' || p.kind === 'coin' ? 6 : 12);
    if (Math.hypot(h.x - p.x, h.y - p.y) < collectR) {
      p.taken = true;
      if (p.kind === 'xp') {
        gainXp(world, p.value, data);
        emit(world, 'pickup', { kind: 'xp' });
      } else if (p.kind === 'coin') {
        const coinMult =
          (world.modifiers?.hyper ? 1.5 : 1) *
          (1 + 0.12 * (Number(world.modifiers?.curse) || 0)) *
          (1 + 0.1 * Math.max(0, Number(world.meta?.curse) || 0)) *
          difficultyDef(world.difficulty?.level ?? world.difficulty).rewardMult *
          (world.weeklyRule === 'high_stakes' ? 1.25 : 1);
        const val = Math.round(p.value * coinMult);
        world.coins += val;
        emit(world, 'pickup', { kind: 'coin' });
        world.floaters.push({ x: p.x, y: p.y, text: `+${val} سکه`, t: 0, color: '#fbbf24' });
      } else if (p.kind === 'gold') {
        const baseBonus = Number(p.value) || data?.drops?.gold?.coins || 30;
        const coinMult =
          (world.modifiers?.hyper ? 1.5 : 1) *
          (1 + 0.12 * (Number(world.modifiers?.curse) || 0)) *
          (1 + 0.1 * Math.max(0, Number(world.meta?.curse) || 0)) *
          difficultyDef(world.difficulty?.level ?? world.difficulty).rewardMult *
          (world.weeklyRule === 'high_stakes' ? 1.25 : 1);
        const bonus = Math.round(baseBonus * coinMult);
        world.coins += bonus;
        emit(world, 'gold', { amount: bonus });
        world.floaters.push({ x: p.x, y: p.y - 6, text: `+${bonus} سکه`, t: 0, color: '#f5c15d' });
      } else if (p.kind === 'heal') {
        const val = Number(p.value) || data?.drops?.heal?.healFraction || 0.25;
        const healAmt = val > 0 && val <= 1 ? Math.round(h.maxHp * val) : Math.round(val);
        h.hp = Math.min(h.maxHp, h.hp + healAmt);
        if (hasArcana(world, 'atash_siavash')) {
          const ringR = 85;
          world.particles.push({ x: h.x, y: h.y, vx: 0, vy: 0, life: 0.3, t: 0, color: '#f97316', r: ringR * 0.42, ring: true });
          for (const e of world.enemies) {
            if (e.dead) continue;
            const reach = ringR + e.r;
            if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 <= reach * reach) {
              damageEnemy(world, e, 30, data, h.x, h.y, 90, { weight: 0.9 });
            }
          }
        }
        emit(world, 'heal', { amount: healAmt });
        world.floaters.push({ x: p.x, y: p.y - 6, text: `+${healAmt} جان`, t: 0, color: '#4ade80' });
      } else if (p.kind === 'magnet') {
        triggerMagnet(world);
        world.floaters.push({ x: p.x, y: p.y - 8, text: 'آهنربا!', t: 0, color: '#38bdf8' });
      } else if (p.kind === 'chest') {
        world.pendingChests = (Number(world.pendingChests) || 0) + 1;
        (world.pendingChestQueue ||= []).push({ minCount: Number(p.value) || 0 });
        emit(world, 'chest', { minCount: Number(p.value) || 0 });
        world.floaters.push({ x: p.x, y: p.y - 10, text: 'صندوقچه!', t: 0, color: '#f5c15d' });
      } else if (p.kind === 'purge') {
        const sweepR = Number(data?.drops?.purge?.sweepRadius) || 280;
        const dmg = Number(p.value) || Number(data?.drops?.purge?.damage) || 120;
        const bossCap = Number(data?.drops?.purge?.bossCapDamage) || 24;
        for (const e of world.enemies) {
          if (e.dead) continue;
          const ed = Math.hypot(e.x - h.x, e.y - h.y);
          if (ed <= sweepR + e.r) {
            if (e.boss) {
              const chip = Math.min(bossCap, Math.round(e.maxHp * 0.05));
              e.hp = Math.max(1, e.hp - chip);
              e.flash = 0.08;
            } else {
              damageEnemy(world, e, dmg, data, h.x, h.y, 90, { weight: 1.0 });
            }
          }
        }
        world.particles.push({ x: h.x, y: h.y, vx: 0, vy: 0, life: 0.34, t: 0, color: '#f5c15d', r: 34, ring: true });
        emit(world, 'purge', { r: sweepR });
        world.floaters.push({ x: p.x, y: p.y - 8, text: 'تطهیر!', t: 0, color: '#f5c15d' });
      }
    }
  }
  compactInPlace(world.pickups, (p) => !p.taken);
}

export function gainXp(world, value, data) {
  const h = world.hero;
  const modCurseXp = 1 + 0.12 * (Number(world.modifiers?.curse) || 0);
  const metaCurseXp = 1 + 0.1 * Math.max(0, Number(world.meta?.curse) || 0);
  const diffRewardXp = difficultyDef(world.difficulty?.level ?? world.difficulty).rewardMult;
  const scaled = value * (heroMods(world, data).growth || 1) * modCurseXp * metaCurseXp * diffRewardXp;
  h.xp += scaled;
  const table = data.upgrades.xpToLevel;
  while (h.xp >= h.xpNext) {
    h.xp -= h.xpNext;
    h.level++;
    const over = Math.max(0, h.level - table.length);
    const last = table[table.length - 1];
    h.xpNext = over > 0
      ? Math.round(last + over * 420 + over * over * 55)
      : table[Math.max(0, h.level - 1)];
    world.pendingLevelUps++;
    if (h.level % 5 === 0 && hasArcana(world, 'pand_zal')) {
      const rnd = world.rng || Math.random;
      const keys = ['damage', 'range', 'cooldown'];
      const pick = keys[Math.floor(rnd() * keys.length)];
      world.pandBonuses ||= { damage: 0, range: 0, cooldown: 0 };
      world.pandBonuses[pick] = (world.pandBonuses[pick] || 0) + 0.04;
      world.floaters.push({ x: h.x, y: h.y - h.r - 12, text: 'پند زال +۴٪', t: 0, color: '#f5c15d' });
    }
  }
}

const MAX_PARTICLES = 180;
const MAX_FLOATERS = 48;
const MAX_DUST = 72;
const MAX_SLASH_ARCS = 16;

export function addSlashArc(world, { x, y, base, arc, range, dur = 0.2, color = '#f5c15d' }) {
  const list = (world.slashArcs ||= []);
  list.push({ x, y, base, arc, range, t: 0, dur, color });
  if (list.length > MAX_SLASH_ARCS) list.splice(0, list.length - MAX_SLASH_ARCS);
}

export function addDust(world, x, y, count = 3, color = 'rgba(214,193,157,0.42)') {
  const rnd = world.rng || Math.random;
  const list = (world.dust ||= []);
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    const sp = 14 + rnd() * 28;
    list.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 4, r: 2.5 + rnd() * 3.5, t: 0, life: 0.35 + rnd() * 0.25, color });
  }
  if (list.length > MAX_DUST) list.splice(0, list.length - MAX_DUST);
}

export function addEmbers(world, x, y, count = 5, color = '#f5c15d') {
  const rnd = world.rng || Math.random;
  const list = (world.particles ||= []);
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    const sp = 55 + rnd() * 95;
    list.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 15, life: 0.28 + rnd() * 0.25, t: 0, color, r: 1.5 + rnd() * 2, ember: true });
  }
  if (list.length > MAX_PARTICLES) list.splice(0, list.length - MAX_PARTICLES);
}

export function updateEffects(world, dt, data = null) {
  // Expanding sonic rings (war_drum)
  const rings = world.expandingRings || (world.expandingRings = []);
  for (const rg of rings) {
    rg.r += rg.speed * dt;
    if (data) {
      for (const e of world.enemies) {
        if (e.dead || rg.hitSet.has(e)) continue;
        const d = Math.hypot(e.x - rg.x, e.y - rg.y);
        if (d <= rg.r + e.r) {
          rg.hitSet.add(e);
          damageEnemy(world, e, rg.dmg, data, rg.x, rg.y, rg.kb, { weight: 1.2, weaponId: rg.weaponId || null });
        }
      }
    }
  }
  compactInPlace(rings, (rg) => rg.r < rg.maxR);

  // Persistent whirlpool vortex zones
  const vortexes = world.vortexZones || (world.vortexZones = []);
  for (const vz of vortexes) {
    vz.life -= dt;
    vz.tick -= dt;
    const doDmg = vz.tick <= 0;
    if (doDmg) vz.tick = 0.42;
    for (const e of world.enemies) {
      if (e.dead) continue;
      const dx = vz.x - e.x;
      const dy = vz.y - e.y;
      const d = Math.hypot(dx, dy);
      if (d <= vz.r + e.r) {
        if (d > 6) {
          const pullStep = (e.boss ? vz.pull * 0.25 : vz.pull * 2.2) * dt;
          e.x += (dx / d) * pullStep - (dy / d) * pullStep * 0.35;
          e.y += (dy / d) * pullStep + (dx / d) * pullStep * 0.35;
        }
        if (doDmg && data) {
          damageEnemy(world, e, vz.dmg, data, vz.x, vz.y, 0, { weight: 0.65, weaponId: vz.weaponId || null });
        }
      }
    }
  }
  compactInPlace(vortexes, (vz) => vz.life > 0);

  // Delayed meteor telegraphs (damavand_rain) -> impact blast + short lava pool
  const meteors = world.meteorTelegraphs || (world.meteorTelegraphs = []);
  for (const m of meteors) {
    m.timer -= dt;
    if (m.timer <= 0) {
      addDecal(world, { kind: 'scorch', x: m.x, y: m.y, r: m.r * 0.55, rot: 0, color: 'rgba(18,12,20,0.5)', alpha: 0.34 });
      addFirePool(world, m.x, m.y, m.r * 0.52, Math.max(6, Math.round(m.dmg * 0.22)), 2.2, m.evolved);
      (world.swings ||= []).push({ x: m.x, y: m.y, base: 0, arc: Math.PI * 2, range: m.r, t: 0, dur: 0.28, color: m.evolved ? '#f5c15d' : '#f97316', evolved: m.evolved });
      addSparks(world, m.x, m.y, 0, 8, '#fb923c', 3.14, 190);
      if (data) {
        for (const e of world.enemies) {
          if (e.dead) continue;
          if (dist2(m.x, m.y, e.x, e.y) <= (m.r + e.r) ** 2) {
            damageEnemy(world, e, m.dmg, data, m.x, m.y, 95, { weight: 1.25, weaponId: m.weaponId || null });
          }
        }
      }
      if (world?.settings?.screenShake !== false) world.shake = Math.max(world.shake || 0, 0.05);
    }
  }
  compactInPlace(meteors, (m) => m.timer > 0);

  // Kamand lasso hooks pulling hooked target toward hero
  const hooks = world.kamandHooks || (world.kamandHooks = []);
  const h = world.hero;
  for (const hk of hooks) {
    hk.t += dt;
    const tgt = hk.target;
    if (tgt && !tgt.dead && h) {
      const dx = h.x - tgt.x;
      const dy = h.y - tgt.y;
      const d = Math.hypot(dx, dy) || 1;
      const minStop = (h.r || 14) + (tgt.r || 12) + 8;
      if (d > minStop) {
        const pull = Math.min(d - minStop, hk.pullSpeed * dt);
        tgt.x += (dx / d) * pull;
        tgt.y += (dy / d) * pull;
      }
    }
  }
  compactInPlace(hooks, (hk) => hk.t < hk.dur && hk.target && !hk.target.dead);

  const mBeams = world.mirrorBeams || (world.mirrorBeams = []);
  for (const bm of mBeams) bm.t += dt;
  compactInPlace(mBeams, (bm) => bm.t < bm.dur);

  for (const p of world.particles) {
    p.t += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const drag = p.spark ? 0.85 : 0.92;
    p.vx *= drag;
    p.vy *= drag;
  }
  compactInPlace(world.particles, (p) => p.t < p.life);
  if (world.particles.length > MAX_PARTICLES) world.particles.splice(0, world.particles.length - MAX_PARTICLES);

  const dust = world.dust || (world.dust = []);
  for (const d of dust) {
    d.t += dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.vx *= 0.9;
    d.vy *= 0.9;
  }
  compactInPlace(dust, (d) => d.t < d.life);

  // Brief muzzle / weapon release flashes
  const flashes = world.muzzleFlashes || (world.muzzleFlashes = []);
  for (const fl of flashes) fl.t += dt;
  compactInPlace(flashes, (fl) => fl.t < fl.dur);

  // Tumbling spent debris (arrow shafts, shards, stone chips) that settle permanently into decals
  const debris = world.debris || (world.debris = []);
  for (const db of debris) {
    db.t += dt;
    db.x += db.vx * dt;
    db.y += db.vy * dt;
    db.vx *= Math.pow(0.08, dt);
    db.vy *= Math.pow(0.08, dt);
    db.vz -= 260 * dt;
    db.z += db.vz * dt;
    db.rot += db.vrot * dt;
    if (db.z <= 0) {
      db.z = 0;
      db.vz = Math.abs(db.vz) * 0.35;
      db.vrot *= 0.5;
      db.bounces++;
    }
    if (db.t >= db.life || db.bounces >= 2) {
      db.settled = true;
      addDecal(world, {
        kind: db.kind,
        x: db.x,
        y: db.y,
        r: db.size,
        rot: db.rot,
        color: db.color,
        alpha: 0.42,
      });
    }
  }
  compactInPlace(debris, (db) => !db.settled);

  // Flung lethal corpses slide rapidly, leave a smear decal, and slam into pillars/walls.
  const corpses = world.corpses || (world.corpses = []);
  for (const c of corpses) {
    c.t += dt;
    const speed = Math.hypot(c.vx, c.vy);
    if (speed > 2) {
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.vrot * dt;
      const damp = Math.pow(0.03, dt);
      c.vx *= damp;
      c.vy *= damp;
      c.vrot *= damp;
      if (!c.smeared && c.t >= 0.08) {
        c.smeared = true;
        addDecal(world, { kind: 'smear', x: c.x, y: c.y, r: c.r * 1.1, rot: Math.atan2(c.vy, c.vx), color: c.splatColor, alpha: 0.36 });
      }
      const hit = resolveWorldBounds(c, c.r * 0.7, world);
      if ((hit.hitPillar || hit.hitWall) && !c.slammed && speed > 70) {
        c.slammed = true;
        c.vx = 0;
        c.vy = 0;
        c.vrot = 0;
        addDust(world, c.x, c.y, 4, 'rgba(214,193,157,0.52)');
        addSparks(world, c.x, c.y, Math.atan2(hit.ny, hit.nx), 4, '#fde68a', 0.9, 120);
        addDecal(world, { kind: 'splatter', x: c.x, y: c.y, r: c.r * 0.95, rot: Math.atan2(hit.ny, hit.nx), color: c.splatColor, alpha: 0.48 });
        emit(world, 'wallHit', { x: c.x, y: c.y, surface: hit.hitPillar ? 'pillar' : 'wall' });
      }
    }
  }
  compactInPlace(corpses, (c) => c.t < c.life);

  for (const f of world.floaters) {
    f.t += dt;
    f.y -= 32 * dt;
  }
  compactInPlace(world.floaters, (f) => f.t < 0.9);
  if (world.floaters.length > MAX_FLOATERS) world.floaters.splice(0, world.floaters.length - MAX_FLOATERS);

  const swings = world.swings || (world.swings = []);
  for (const s of swings) s.t += dt;
  compactInPlace(swings, (s) => s.t < s.dur);

  const arcs = world.slashArcs || (world.slashArcs = []);
  for (const a of arcs) a.t += dt;
  compactInPlace(arcs, (a) => a.t < a.dur);

  const beams = world.arashBeams || (world.arashBeams = []);
  for (const bm of beams) bm.t += dt;
  compactInPlace(beams, (bm) => bm.t < bm.dur);
}
