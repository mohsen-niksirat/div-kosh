// Bullets (player + hostile), pickups (xp / coin / heal) and timed effects.

import { dist2 } from '../core/engine.js';
import { damageEnemy, heroMods, emit } from './world.js';
import { hurtHero } from './hero.js';

export function updateBullets(world, dt, data) {
  const h = world.hero;
  for (const b of world.bullets) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt;
    if (b.hostile) {
      if (dist2(b.x, b.y, h.x, h.y) < (b.r + h.r) ** 2) {
        hurtHero(world, b.dmg, data, b.x - b.vx * dt, b.y - b.vy * dt);
        b.life = 0;
      }
      continue;
    }
    for (const e of world.enemies) {
      if (e.dead || (b.hitSet && b.hitSet.has(e))) continue;
      if (dist2(b.x, b.y, e.x, e.y) < (b.r + e.r) ** 2) {
        damageEnemy(world, e, b.dmg, data, b.x - b.vx, b.y - b.vy, 30);
        (b.hitSet ||= new Set()).add(e);
        b.pierce--;
        if (b.pierce <= 0) {
          b.life = 0;
          break;
        }
      }
    }
  }
  world.bullets = world.bullets.filter((b) => b.life > 0 && Math.abs(b.x) < 1400 && Math.abs(b.y) < 1400);
}

export function updatePickups(world, dt, data) {
  const h = world.hero;
  const mods = heroMods(world, data);
  const magnetR = 70 * mods.magnet;
  for (const p of world.pickups) {
    const dx = h.x - p.x;
    const dy = h.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < magnetR) {
      const pull = 140 + 260 * (1 - d / magnetR);
      p.x += (dx / d) * pull * dt;
      p.y += (dy / d) * pull * dt;
    }
    if (d < h.r + 6) {
      p.taken = true;
      if (p.kind === 'xp') gainXp(world, p.value, data);
      else if (p.kind === 'coin') world.coins += p.value;
      else if (p.kind === 'heal') h.hp = Math.min(h.maxHp, h.hp + p.value);
      emit(world, 'pickup', { kind: p.kind });
      world.floaters.push({ x: p.x, y: p.y, text: p.kind === 'xp' ? '' : p.kind === 'coin' ? `+${p.value} سکه` : `+${p.value} جان`, t: 0, color: p.kind === 'heal' ? '#4ade80' : '#fbbf24' });
    }
  }
  world.pickups = world.pickups.filter((p) => !p.taken);
}

export function gainXp(world, value, data) {
  const h = world.hero;
  h.xp += value;
  const table = data.upgrades.xpToLevel;
  while (h.xp >= h.xpNext) {
    h.xp -= h.xpNext;
    h.level++;
    const next = table[Math.min(h.level - 1, table.length - 1)];
    h.xpNext = next;
    world.pendingLevelUps++;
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
  const list = (world.dust ||= []);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 14 + Math.random() * 28;
    list.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 4, r: 2.5 + Math.random() * 3.5, t: 0, life: 0.35 + Math.random() * 0.25, color });
  }
  if (list.length > MAX_DUST) list.splice(0, list.length - MAX_DUST);
}

export function addEmbers(world, x, y, count = 5, color = '#f5c15d') {
  const list = (world.particles ||= []);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 55 + Math.random() * 95;
    list.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 15, life: 0.28 + Math.random() * 0.25, t: 0, color, r: 1.5 + Math.random() * 2, ember: true });
  }
  if (list.length > MAX_PARTICLES) list.splice(0, list.length - MAX_PARTICLES);
}

export function updateEffects(world, dt) {
  for (const p of world.particles) {
    p.t += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.92;
    p.vy *= 0.92;
  }
  world.particles = world.particles.filter((p) => p.t < p.life);
  if (world.particles.length > MAX_PARTICLES) world.particles.splice(0, world.particles.length - MAX_PARTICLES);
  for (const d of world.dust || []) {
    d.t += dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.vx *= 0.9;
    d.vy *= 0.9;
  }
  world.dust = (world.dust || []).filter((d) => d.t < d.life);
  for (const f of world.floaters) {
    f.t += dt;
    f.y -= 32 * dt;
  }
  world.floaters = world.floaters.filter((f) => f.t < 0.9);
  if (world.floaters.length > MAX_FLOATERS) world.floaters.splice(0, world.floaters.length - MAX_FLOATERS);
  for (const s of world.swings || []) s.t += dt;
  world.swings = (world.swings || []).filter((s) => s.t < s.dur);
  for (const a of world.slashArcs || []) a.t += dt;
  world.slashArcs = (world.slashArcs || []).filter((a) => a.t < a.dur);
}
