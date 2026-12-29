// The per-step update pipeline. Order matters:
// hero -> waves -> enemies -> weapons -> bullets -> pickups -> effects -> level-up checks.

import { moveHero } from './hero.js';
import { updateWaves, upcomingBoss } from './waves.js';
import { updateEnemies } from './enemies.js';
import { updateWeapons } from './weapons.js';
import { updateBullets, updatePickups, updateEffects, addDust, addEmbers } from './effects.js';
import { emit, addWeapon, burst, damageEnemy, ARENA_RADIUS, resolveWorldBounds } from './world.js';

export { ARENA_RADIUS };

function pickBossSpawnPoint(world, bossId) {
  const idx = Math.max(0, (world.waves?.bosses || []).findIndex((b) => b.boss === bossId));
  const angle = idx * 2.1 + 0.45;
  const distFromHero = 320;
  let x = world.hero.x + Math.cos(angle) * distFromHero;
  let y = world.hero.y + Math.sin(angle) * distFromHero;
  const d = Math.hypot(x, y);
  const maxR = ARENA_RADIUS - 80;
  if (d > maxR) {
    x = (x / d) * maxR;
    y = (y / d) * maxR;
  }
  return { x, y };
}

export function stepWorld(world, dt, data, input) {
  if (world.over) return;
  world.events.length = 0;

  // Brief impact hitstop freezes combat/movement ticks without stalling the loop.
  if (world.hitstop > 0) {
    world.hitstop = Math.max(0, Math.min(0.06, world.hitstop) - dt);
    world.shake = Math.max(0, world.shake - dt * 2.2);
    return;
  }

  world.time += dt;

  // Pre-spawn boss telegraph (1.5s countdown at the exact future spawn point).
  const up = upcomingBoss(world.waves, world.time, 1.5, data.bosses);
  if (up && !world.bossWarned?.[up.id] && !world.bossesSpawned.includes(up.id)) {
    world.bossWarned ||= {};
    world.bossWarned[up.id] = true;
    const pt = pickBossSpawnPoint(world, up.id);
    world.bossWarning = { id: up.id, name: up.name, x: pt.x, y: pt.y, timer: up.remaining, maxTimer: 1.5 };
    emit(world, 'bossWarning', { id: up.id, name: up.name, x: pt.x, y: pt.y, remaining: up.remaining });
  } else if (world.bossWarning) {
    world.bossWarning.timer = Math.max(0, world.bossWarning.timer - dt);
    if (world.bossesSpawned.includes(world.bossWarning.id)) world.bossWarning = null;
  }

  moveHero(world, dt, data, input);
  const h = world.hero;
  h.recoilKick = Math.max(0, (h.recoilKick || 0) - dt * 9.5);
  resolveWorldBounds(h, h.r);
  if (h.vel > 40 && Math.floor(world.time * 9) !== Math.floor((world.time - dt) * 9)) {
    addDust(world, h.x - (h.moveX || 0) * 6, h.y + 8, 1);
  }

  updateWaves(world, dt, data, world.rng || Math.random);
  updateEnemies(world, dt, data);
  updateWeapons(world, dt, data);
  updateBullets(world, dt, data);
  updateFirePools(world, dt, data);
  updatePickups(world, dt, data);
  updateEffects(world, dt);

  world.shake = Math.max(0, world.shake - dt * 2.2);
  world.camKickX = (world.camKickX || 0) * Math.exp(-18 * dt);
  world.camKickY = (world.camKickY || 0) * Math.exp(-18 * dt);
  if (Math.abs(world.camKickX) < 0.05) world.camKickX = 0;
  if (Math.abs(world.camKickY) < 0.05) world.camKickY = 0;
  world.score += dt * 2; // survival time component

  // End of run: survived the full duration and killed the final boss
  if (world.time >= world.waves.duration && world.bossKills >= world.waves.bosses.length) {
    world.over = true;
    world.won = true;
    emit(world, 'victory');
  }
}

function updateFirePools(world, dt, data) {
  const pools = world.firePools;
  if (!pools || !pools.length) return;
  const rnd = world.rng || Math.random;
  let wp = 0;
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i];
    p.life -= dt;
    if (p.life <= 0) continue;
    p.tick = (p.tick || 0) - dt;
    if (p.tick <= 0) {
      p.tick = 0.3;
      for (const e of world.enemies) {
        if (e.dead) continue;
        const reach = p.r + e.r;
        if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 <= reach * reach) {
          damageEnemy(world, e, p.dmg, data, p.x, p.y, 18, { weight: 0.45 });
        }
      }
      if (rnd() < 0.65) addEmbers(world, p.x, p.y, 2, p.evolved ? '#f5c15d' : '#f97316');
    }
    pools[wp++] = p;
  }
  pools.length = wp;
}

export function applyPassive(world, id) {
  world.hero.passives[id] = (world.hero.passives[id] || 0) + 1;
  if (id === 'max_hp') {
    const base = world.hero.baseMaxHp || world.hero.maxHp;
    const inc = base * 0.15;
    world.hero.maxHp += inc;
    world.hero.hp += inc;
  }
}

function evolutionList(data) {
  const raw = data?.evolutions;
  return Array.isArray(raw) ? raw : Array.isArray(raw?.evolutions) ? raw.evolutions : [];
}

/** Build the 3 offered choices for a level-up. */
export function rollChoices(world, data, rng = world.rng || Math.random) {
  const h = world.hero;
  const pool = [];

  // Eligible legendary evolutions take priority in slot 0.
  const eligibleEvos = [];
  for (const evo of evolutionList(data)) {
    const w = h.weapons.find((it) => it.id === evo.weapon);
    const def = data.weapons?.[evo.weapon];
    if (!w || !def || w.evolved) continue;
    if (w.level >= def.maxLevel && (h.passives[evo.passive] || 0) >= 1) {
      eligibleEvos.push({
        type: 'evolution',
        id: evo.id,
        weaponId: evo.weapon,
        name: evo.name,
        desc: evo.desc,
        weight: 99,
      });
    }
  }

  for (const w of h.weapons) {
    const def = data.weapons[w.id];
    if (w.level < def.maxLevel) pool.push({ type: 'weapon', id: w.id, name: def.name, desc: `ارتقا به سطح ${w.level + 1}`, weight: 3 });
  }
  const owned = new Set(h.weapons.map((w) => w.id));
  const newWeapons = [];
  if (h.weapons.length < 4) {
    for (const id of Object.keys(data.weapons)) {
      if (!owned.has(id)) {
        const wDef = data.weapons[id];
        newWeapons.push({ type: 'new-weapon', id, name: wDef.name, desc: wDef.summary || 'سلاح جدید', weight: 2 });
      }
    }
    pool.push(...newWeapons);
  }
  for (const p of data.upgrades.passives) {
    const lv = h.passives[p.id] || 0;
    if (lv < p.maxLevel) pool.push({ type: 'passive', id: p.id, name: p.name, desc: p.desc, weight: 1 });
  }

  // Guarantee: prioritize an eligible evolution in slot 0; otherwise, until the
  // hero holds 3 weapons, always offer a new weapon.
  const out = [];
  const copy = pool.slice();
  if (eligibleEvos.length) {
    out.push(eligibleEvos[0]);
  }
  if (out.length < 3 && h.weapons.length < 3 && newWeapons.length) {
    const pick = newWeapons[Math.floor(rng() * newWeapons.length)];
    out.push(pick);
    const idx = copy.indexOf(pick);
    if (idx >= 0) copy.splice(idx, 1);
  }
  while (out.length < 3 && copy.length) {
    let total = 0;
    for (const c of copy) total += c.weight;
    let r = rng() * total;
    let pickIdx = 0;
    for (let i = 0; i < copy.length; i++) {
      r -= copy[i].weight;
      if (r <= 0) {
        pickIdx = i;
        break;
      }
    }
    out.push(copy.splice(pickIdx, 1)[0]);
  }
  return out;
}

export function applyChoice(world, choice, data) {
  const h = world.hero;
  if (choice.type === 'evolution') {
    const evo = evolutionList(data).find((it) => it.id === choice.id);
    const w = evo ? h.weapons.find((it) => it.id === evo.weapon) : null;
    if (evo && w && !w.evolved) {
      w.evolved = true;
      w.evolvedName = evo.name;
      w.evo = { ...(evo.stats || {}) };
      if (Number(w.evo.frontReduce) > 0) {
        h.shieldFront = Math.max(h.shieldFront || 0, Number(w.evo.frontReduce));
      }
      burst(world, h.x, h.y, '#f5c15d', 24, 230);
      emit(world, 'evolution', { id: evo.id, weaponId: evo.weapon, name: evo.name });
    }
  } else if (choice.type === 'weapon') {
    const w = h.weapons.find((w) => w.id === choice.id);
    if (w) w.level++;
  } else if (choice.type === 'new-weapon') {
    addWeapon(world, choice.id, data?.weapons?.[choice.id] || null);
  } else if (choice.type === 'passive') {
    applyPassive(world, choice.id);
  }
  world.pendingLevelUps = Math.max(0, world.pendingLevelUps - 1);
}

/**
 * Spend one reroll token to roll fresh level-up choices via world.rng.
 * Returns null when no reroll tokens remain. Avoids returning the exact same
 * set of choice keys when alternatives exist.
 */
export function rerollChoices(world, data, currentChoices = [], rng = world.rng || Math.random) {
  if (!world || !(world.rerolls > 0)) return null;
  world.rerolls = Math.max(0, world.rerolls - 1);
  const sig = (list) =>
    (Array.isArray(list) ? list : [])
      .map((c) => `${c.type}:${c.id}`)
      .sort()
      .join('|');
  const prevSig = sig(currentChoices);
  let next = rollChoices(world, data, rng);
  for (let attempt = 0; attempt < 5 && prevSig && sig(next) === prevSig; attempt++) {
    next = rollChoices(world, data, rng);
  }
  return next;
}
