// Bullets (player + hostile), pickups (xp / coin / heal) and timed effects.
// Uses in-place compaction loops to avoid per-frame array allocations.

import { dist2 } from '../core/engine.js';
import { damageEnemy, heroMods, emit, ARENA_RADIUS } from './world.js';
import { hurtHero } from './hero.js';

const BULLET_BOUND = ARENA_RADIUS + 800;

function compactInPlace(arr, keep) {
  if (!arr || !arr.length) return;
  let w = 0;
  for (let i = 0; i < arr.length; i++) {
    if (keep(arr[i])) arr[w++] = arr[i];
  }
  arr.length = w;
}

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
  compactInPlace(world.bullets, (b) => b.life > 0 && Math.abs(b.x) < BULLET_BOUND && Math.abs(b.y) < BULLET_BOUND);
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
  compactInPlace(world.pickups, (p) => !p.taken);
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

export function updateEffects(world, dt) {
  for (const p of world.particles) {
    p.t += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.92;
    p.vy *= 0.92;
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
}
