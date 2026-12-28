// World state + shared helpers. Pure logic, no DOM: testable in Node.

import { TAU, makeRng } from '../core/engine.js';

export const ARENA_RADIUS = 720; // single source of truth for world boundary & renderer
export const MAX_PICKUPS = 160; // cap XP gems by merging into the nearest orb

export function createWorld({ hero, waves, upgrades, meta, weapons = null, goldenHands = false, rerolls = 0, seed = Date.now() }) {
  const numericSeed = Number.isFinite(Number(seed)) ? (Number(seed) >>> 0) : 1;
  const startWeaponDef = weapons?.[hero.startWeapon] || null;
  const startFrontReduce = Number(startWeaponDef?.frontReduce) > 0 ? Number(startWeaponDef.frontReduce) : 0;
  return {
    time: 0,
    over: false,
    won: false,
    hero: {
      id: hero.id || 'rostam',
      x: 0,
      y: 0,
      r: hero.radius,
      hp: hero.maxHp,
      maxHp: hero.maxHp,
      baseMaxHp: hero.maxHp,
      speed: hero.speed,
      color: hero.color || '#d97706',
      moveX: 1,
      moveY: 0,
      level: 1,
      xp: 0,
      xpNext: upgrades.xpToLevel[0],
      weapons: [],
      passives: {},
      // Both special slots always exist (the renderer reads h.fury.active directly);
      // only the hero's own special is armed, the other stays inactive with 0 charges.
      fury: {
        charges: hero.special.id === 'fury' ? hero.special.charges : 0,
        active: false,
        timer: 0,
        duration: hero.special.id === 'fury' ? hero.special.duration : 0,
        mult: hero.special.id === 'fury' ? hero.special.damageMultiplier : 1,
      },
      charge: hero.special.id === 'charge'
        ? {
            charges: hero.special.charges,
            active: false,
            timer: 0,
            duration: hero.special.duration,
            distance: hero.special.distance,
            dmg: hero.special.damage,
            cooldown: 0,
            cooldownMax: hero.special.cooldown,
            dirX: 0,
            dirY: 0,
            speed: 0,
            hit: new Set(),
          }
        : null,
      // Gordafarid whirling shield: while active, touching enemies take `dmg` and all
      // incoming damage is multiplied by `mult` (no invulnerability).
      whirl: hero.special.id === 'whirl'
        ? {
            charges: hero.special.charges,
            active: false,
            timer: 0,
            duration: hero.special.duration,
            dmg: hero.special.damage,
            mult: hero.special.damageTaken,
            cooldown: 0,
            cooldownMax: hero.special.cooldown,
          }
        : null,
      // Passive front shield driven by weapon def `frontReduce` (e.g. lanceshield.json).
      shieldFront: startFrontReduce,
      invuln: 0,
      hurt: 0,
    },
    enemies: [],
    bullets: [],
    pickups: [],
    particles: [],
    floaters: [],
    dust: [],
    slashArcs: [],
    shake: 0,
    hitstop: 0,
    lastBossHitstop: -99,
    bossWarning: null,
    bossWarned: {},
    kills: 0,
    score: 0,
    coins: 0,
    goldenHands: Boolean(goldenHands),
    rerolls: Math.max(0, Math.floor(Number(rerolls) || 0)),
    bossKills: 0,
    bossesSpawned: [],
    spawnTimer: 0,
    waveIdx: 0,
    pendingLevelUps: 0,
    stats: { damageDealt: 0, furyUsed: 0 },
    waves,
    upgrades,
    meta: meta || {},
    seed: numericSeed,
    rng: makeRng(numericSeed),
    events: [],
  };
}

export function emit(world, type, data = {}) {
  world.events.push({ type, ...data });
}

/** Aggregate multipliers from meta (permanent) and in-run passives. */
export function heroMods(world, data) {
  const p = world.hero.passives;
  const m = world.meta;
  const furyMult = world.hero.fury.active ? world.hero.fury.mult : 1;
  const metaVal = (id) => {
    const def = data?.meta?.upgrades?.find((u) => u.id === id);
    return def ? def.value * (m[id] || 0) : 0;
  };
  const passiveVal = (id, per) => (p[id] || 0) * per;
  return {
    maxHp: 1 + metaVal('vitality') + passiveVal('max_hp', 0.15),
    damage: (1 + metaVal('might') + passiveVal('damage', 0.1)) * furyMult,
    speed: 1 + metaVal('swiftness') + passiveVal('speed', 0.08),
    magnet: 1 + metaVal('greed') + passiveVal('magnet', 0.2),
    cooldown: 1 - passiveVal('cooldown', 0.08),
  };
}

/** Spawn just outside the visible area, around the hero's current position. */
export function spawnAtEdge(world, def, rng = world.rng || Math.random, radius = 650) {
  const a = rng() * TAU;
  return spawnEnemy(world, def, world.hero.x + Math.cos(a) * radius, world.hero.y + Math.sin(a) * radius);
}

export function spawnEnemy(world, def, x, y) {
  const e = {
    id: def.id,
    def,
    x,
    y,
    r: def.radius,
    hp: def.hp,
    maxHp: def.hp,
    speed: def.speed,
    flash: 0,
    kbx: 0,
    kby: 0,
    stun: 0,
    boss: !!def.boss,
    ranged: def.ranged ? { ...def.ranged, timer: def.ranged.cooldown * 0.5 } : null,
    exploder: def.exploder ? { ...def.exploder, armed: true, fuse: -1 } : null,
    charge: def.charge ? { ...def.charge, state: 'idle', timer: def.charge.cooldown, vx: 0, vy: 0, dirX: 0, dirY: 0 } : null,
    summon: def.summon ? { ...def.summon, timer: def.summon.cooldown } : null,
    shockwave: def.shockwave ? { ...def.shockwave, state: 'idle', timer: def.shockwave.cooldown, r: 0 } : null,
    frontal: def.frontal ? { ...def.frontal } : null,
    flank: def.flank
      ? { orbit: def.flank.orbit, speed: def.flank.speed, state: 'circle', timer: 2, angle: Math.atan2(y - world.hero.y, x - world.hero.x) }
      : null,
  };
  world.enemies.push(e);
  if (def.boss) emit(world, 'bossSpawn', { name: def.name });
  return e;
}

export function addWeapon(world, id, def = null) {
  const rnd = world.rng || Math.random;
  world.hero.weapons.push({ id, level: 1, timer: 0, angle: rnd() * TAU, hitSet: new Set(), hitTimes: new Map() });
  if (def && Number(def.frontReduce) > 0) {
    world.hero.shieldFront = Math.max(world.hero.shieldFront || 0, Number(def.frontReduce));
  }
}

export function nearestEnemy(world, x, y, maxDist = Infinity) {
  let best = null;
  let bestD = maxDist * maxDist;
  for (const e of world.enemies) {
    if (e.dead) continue;
    const dx = e.x - x;
    const dy = e.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

export function addXpPickup(world, x, y, value) {
  if (world.pickups.length >= MAX_PICKUPS) {
    let best = null;
    let bestD = Infinity;
    for (const p of world.pickups) {
      if (p.kind !== 'xp' || p.taken) continue;
      const dx = p.x - x;
      const dy = p.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD) {
        bestD = d2;
        best = p;
      }
    }
    if (best) {
      best.value += value;
      best.r = Math.min(9, 5 + Math.log2(Math.max(1, best.value)));
      return best;
    }
  }
  const orb = { x, y, kind: 'xp', value, r: 5, t: 0 };
  world.pickups.push(orb);
  return orb;
}

export function damageEnemy(world, e, amount, data, srcX, srcY, knockback = 0) {
  if (!e || e.dead) return 0;
  let mult = 1;
  if (e.frontal && Number.isFinite(srcX) && Number.isFinite(srcY)) {
    const h = world.hero;
    const fd = Math.hypot(h.x - e.x, h.y - e.y) || 1;
    const dot = ((h.x - e.x) / fd) * (srcX - e.x) + ((h.y - e.y) / fd) * (srcY - e.y);
    if (dot > 0) mult = 1 - e.frontal.reduction;
  }
  const dmg = amount * mult * heroMods(world, data).damage;
  e.hp -= dmg;
  e.flash = 0.12;
  world.stats.damageDealt += dmg;
  const prev = e.floater;
  if (prev && world.time - prev.t0 < 0.15) {
    prev.text = String(Math.round((Number(prev.text) || 0) + dmg));
    prev.t = 0;
    prev.t0 = world.time;
  } else {
    e.floater = { x: e.x, y: e.y - e.r, text: String(Math.round(dmg)), t: 0, t0: world.time, color: '#f8fafc', dmg: true };
    world.floaters.push(e.floater);
  }
  if (knockback && !e.boss) {
    const len = Math.hypot(e.x - srcX, e.y - srcY) || 1;
    e.kbx = ((e.x - srcX) / len) * knockback;
    e.kby = ((e.y - srcY) / len) * knockback;
  }
  if (e.hp <= 0 && !e.dead) killEnemy(world, e, data);
  else if (e.boss && !e.dead && world.time - (world.lastBossHitstop ?? -99) > 0.6) {
    world.lastBossHitstop = world.time;
    world.hitstop = Math.max(world.hitstop || 0, 0.035);
  }
  return dmg;
}

export function killEnemy(world, e, data) {
  if (e.dead) return;
  const rnd = world.rng || Math.random;
  e.dead = true;
  world.kills++;
  world.score += e.def.score;
  const baseCoins = e.boss ? 25 : e.def.xp >= 4 ? 2 : 1;
  const coins = world.goldenHands ? baseCoins * 2 : baseCoins;
  world.coins += coins;
  for (let i = 0; i < (e.boss ? 12 : Math.min(4, e.def.xp)); i++) {
    const a = rnd() * TAU;
    const s = 40 + rnd() * 120;
    world.particles.push({ x: e.x, y: e.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5 + rnd() * 0.4, t: 0, color: e.def.color, r: 2 + rnd() * 3 });
  }
  world.floaters.push({ x: e.x, y: e.y - e.r, text: `+${e.def.score}`, t: 0, color: '#fbbf24' });
  world.particles.push({ x: e.x, y: e.y, vx: 0, vy: 0, life: e.boss ? 0.6 : 0.3, t: 0, color: '#fde68a', r: e.r, ring: true });
  addXpPickup(world, e.x, e.y, e.def.xp);
  if (e.boss) {
    world.bossKills++;
    world.shake = 0.6;
    world.hitstop = Math.max(world.hitstop || 0, 0.045);
    emit(world, 'bossKill', { name: e.def.name });
  } else {
    emit(world, 'kill', { x: e.x, y: e.y, boss: false });
  }
}

export function burst(world, x, y, color, count = 8, speed = 160) {
  const rnd = world.rng || Math.random;
  for (let i = 0; i < count; i++) {
    const a = rnd() * TAU;
    const s = speed * (0.4 + rnd() * 0.6);
    world.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.35 + rnd() * 0.35, t: 0, color, r: 1.5 + rnd() * 2.5 });
  }
}
