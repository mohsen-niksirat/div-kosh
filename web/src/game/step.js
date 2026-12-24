// The per-step update pipeline. Order matters:
// hero -> waves -> enemies -> weapons -> bullets -> pickups -> effects -> level-up checks.

import { moveHero } from './hero.js';
import { updateWaves } from './waves.js';
import { updateEnemies } from './enemies.js';
import { updateWeapons } from './weapons.js';
import { updateBullets, updatePickups, updateEffects } from './effects.js';
import { emit, addWeapon } from './world.js';

export const ARENA_RADIUS = 720; // soft boundary: hero cannot walk past this

export function stepWorld(world, dt, data, input) {
  if (world.over) return;
  world.events.length = 0;
  world.time += dt;

  moveHero(world, dt, data, input);
  const h = world.hero;
  const d = Math.hypot(h.x, h.y);
  if (d > ARENA_RADIUS) {
    h.x = (h.x / d) * ARENA_RADIUS;
    h.y = (h.y / d) * ARENA_RADIUS;
  }

  updateWaves(world, dt, data);
  updateEnemies(world, dt, data);
  updateWeapons(world, dt, data);
  updateBullets(world, dt, data);
  updatePickups(world, dt, data);
  updateEffects(world, dt);

  world.shake = Math.max(0, world.shake - dt * 2.2);
  world.score += dt * 2; // survival time component

  // End of run: survived the full duration and killed the final boss
  const lastBoss = world.waves.bosses[world.waves.bosses.length - 1];
  if (world.time >= world.waves.duration && world.bossKills >= world.waves.bosses.length) {
    world.over = true;
    world.won = true;
    emit(world, 'victory');
  }
}

export function applyPassive(world, id) {
  world.hero.passives[id] = (world.hero.passives[id] || 0) + 1;
  if (id === 'max_hp') {
    const inc = world.hero.maxHp * 0.15;
    world.hero.maxHp += inc;
    world.hero.hp += inc;
  }
}

/** Build the 3 offered choices for a level-up. */
export function rollChoices(world, data, rng = Math.random) {
  const h = world.hero;
  const pool = [];

  for (const w of h.weapons) {
    const def = data.weapons[w.id];
    if (w.level < def.maxLevel) pool.push({ type: 'weapon', id: w.id, name: def.name, desc: `ارتقا به سطح ${w.level + 1}`, weight: 3 });
  }
  const owned = new Set(h.weapons.map((w) => w.id));
  const newWeapons = [];
  if (h.weapons.length < 4) {
    for (const id of Object.keys(data.weapons)) {
      if (!owned.has(id)) newWeapons.push({ type: 'new-weapon', id, name: data.weapons[id].name, desc: 'سلاح جدید', weight: 2 });
    }
    pool.push(...newWeapons);
  }
  for (const p of data.upgrades.passives) {
    const lv = h.passives[p.id] || 0;
    if (lv < p.maxLevel) pool.push({ type: 'passive', id: p.id, name: p.name, desc: p.desc, weight: 1 });
  }

  // Guarantee: until the hero holds 3 weapons, a level-up always offers a new weapon.
  // (Otherwise a player can be stuck with one weapon if the weighted roll skips it.)
  const out = [];
  const copy = pool.slice();
  if (h.weapons.length < 3 && newWeapons.length) {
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
  if (choice.type === 'weapon') {
    const w = h.weapons.find((w) => w.id === choice.id);
    if (w) w.level++;
  } else if (choice.type === 'new-weapon') {
    addWeapon(world, choice.id);
  } else if (choice.type === 'passive') {
    applyPassive(world, choice.id);
  }
  world.pendingLevelUps = Math.max(0, world.pendingLevelUps - 1);
}
