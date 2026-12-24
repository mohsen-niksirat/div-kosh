// Headless smoke test of the game rules (runs with `node tests/run.mjs`).
// Simulates a full run with a simple AI and asserts the invariants from DESIGN.md.

import { readFileSync } from 'node:fs';
import { createWorld, addWeapon, heroMods } from '../web/src/game/world.js';
import { stepWorld, rollChoices, applyChoice } from '../web/src/game/step.js';
import { activateFury } from '../web/src/game/hero.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: Object.fromEntries(['mace', 'bow', 'dagger', 'simorgh'].map((id) => [id, j(`weapons/${id}.json`)])),
  enemies: Object.fromEntries(['div_light', 'div_heavy', 'div_archer', 'div_bomber', 'div_shield', 'div_stalker'].map((id) => [id, j(`enemies/${id}.json`)])),
  bosses: { div_sepid: j('bosses/div_sepid.json'), akvan: j('bosses/akvan.json') },
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
};

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
  } else {
    console.log('ok  -', msg);
  }
}

function run(seconds, { useFury = true } = {}) {
  const hero = data.heroes.rostam;
  const world = createWorld({ hero, waves: data.waves, upgrades: data.upgrades, meta: {} });
  world.hero.maxHp = Math.round(hero.maxHp * heroMods(world, data).maxHp);
  world.hero.hp = world.hero.maxHp;
  addWeapon(world, hero.startWeapon);
  const dt = 1 / 60;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps && !world.over; i++) {
    // kiting AI: move away from the centre of mass of nearby enemies
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const e of world.enemies) {
      const dx = world.hero.x - e.x;
      const dy = world.hero.y - e.y;
      if (dx * dx + dy * dy < 220 * 220) {
        sx += dx;
        sy += dy;
        n++;
      }
    }
    let nx = 0;
    let ny = 0;
    if (n) {
      const len = Math.hypot(sx, sy) || 1;
      nx = sx / len;
      ny = sy / len;
    }
    // also drift back toward the arena centre so we never get pinned on the edge
    const back = Math.hypot(world.hero.x, world.hero.y);
    if (back > 500) {
      nx = nx * 0.5 - (world.hero.x / back) * 0.5;
      ny = ny * 0.5 - ( (world.hero.y) / back) * 0.5;
    }
    const input = { active: true, x: world.hero.x + nx * 50, y: world.hero.y + ny * 50, keys: null };
    stepWorld(world, dt, data, input);
    while (world.pendingLevelUps > 0 && !world.over) {
      const choices = rollChoices(world, data);
      assert(choices.length >= 1, 'level-up offers at least one choice');
      const pick = choices.find((c) => c.type !== 'passive') || choices[0];
      applyChoice(world, pick, data);
    }
    if (useFury && i === 60 * 60) activateFury(world);
  }
  return world;
}

// 1. Short run: world is consistent, no NaN, enemies spawn.
{
  const w = run(45);
  assert(w.enemies.length > 0, 'enemies spawn within 45s');
  assert(Number.isFinite(w.hero.x) && Number.isFinite(w.hero.y), 'hero position is finite');
  assert(Number.isFinite(w.score) && w.score > 0, 'score accumulates');
  assert(w.time > 44 && w.time < 46 && !w.over, 'kiting AI survives 20s (time advances)');
}

// 2. A run with no input: the hero dies (contact damage works).
{
  const hero = data.heroes.rostam;
  const world = createWorld({ hero, waves: data.waves, upgrades: data.upgrades, meta: {} });
  addWeapon(world, hero.startWeapon);
  const dt = 1 / 60;
  let i = 0;
  while (!world.over && i < 60 * 120) {
    stepWorld(world, dt, data, { active: false, x: 0, y: 0, keys: null });
    i++;
  }
  assert(world.over, 'stationary hero dies');
  assert(world.hero.hp === 0, 'hp reaches zero on death');
}

// 3. Fury grants invulnerability and consumes charges.
{
  const hero = data.heroes.rostam;
  const world = createWorld({ hero, waves: data.waves, upgrades: data.upgrades, meta: {} });
  addWeapon(world, hero.startWeapon);
  const ok = activateFury(world);
  assert(ok, 'fury activates');
  assert(world.hero.fury.charges === 2, 'fury charge consumed');
  const hp = world.hero.hp;
  // run into enemies for 3 seconds while furious
  for (let i = 0; i < 180 && !world.over; i++) {
    stepWorld(world, 1 / 60, data, { active: false, x: 0, y: 0, keys: null });
  }
  assert(world.hero.hp === hp, 'fury prevents damage');
  assert(activateFury(world) === false, 'cannot re-activate fury while active');
}

// 4. Data integrity: every referenced id exists.
{
  for (const b of data.waves.bosses) assert(!!data.bosses[b.boss], `boss ${b.boss} exists`);
  for (const m of data.waves.minutes) for (const id of Object.keys(m.mix)) assert(!!data.enemies[id], `enemy ${id} exists`);
  for (const w of Object.values(data.weapons)) assert(w.levels.length === w.maxLevel, `${w.id}: levels match maxLevel`);
  assert(!!data.weapons[data.heroes.rostam.startWeapon], 'start weapon exists');
}

// 5. Boss phase: the charger (Div-e Sepid) and the summoner (Akvan) run without errors
//    and deal damage; the boss hp bar has a sane max.
{
  const hero = data.heroes.rostam;
  const world = createWorld({ hero, waves: data.waves, upgrades: data.upgrades, meta: { vitality: 5 } });
  world.hero.maxHp = 10000; // keep the test hero alive through both bosses
  world.hero.hp = 10000;
  addWeapon(world, 'mace');
  const dt = 1 / 60;
  for (let i = 0; i < 60 * 330 && !world.over; i++) {
    stepWorld(world, dt, data, { active: false, x: 0, y: 0, keys: null });
    while (world.pendingLevelUps > 0 && !world.over) applyChoice(world, rollChoices(world, data)[0], data);
  }
  const bosses = world.enemies.filter((e) => e.boss);
  assert(world.bossesSpawned.includes('div_sepid'), 'Div-e Sepid spawned at 5:00');
  assert(world.stats.damageDealt > 0, 'player weapons damage the boss phase');
  assert(world.bossKills + bosses.length >= 1, 'boss is present or was killed');
  assert(bosses.every((b) => Number.isFinite(b.x) && Number.isFinite(b.y)), 'boss positions are finite');
  assert(bosses.every((b) => b.hp <= b.maxHp), 'boss hp never exceeds max');
    assert(!world.over, 'player with huge hp survives boss phase');
}


// 6. Regression: Akvan's shockwave must not crash (data was missing from the call).
{
  const hero = data.heroes.rostam;
  const world = createWorld({ hero, waves: data.waves, upgrades: data.upgrades, meta: {} });
  world.hero.maxHp = 5000;
  world.hero.hp = 5000;
  addWeapon(world, 'mace');
  // spawn Akvan next to the hero and force the shockwave to fire immediately
  const { spawnEnemy } = await import('../web/src/game/world.js');
  const boss = spawnEnemy(world, data.bosses.akvan, 60, 0);
  boss.shockwave.timer = 0.01;
  for (let i = 0; i < 180 && !world.over; i++) stepWorld(world, 1 / 60, data, { active: false, x: 0, y: 0, keys: null });
  assert(world.events.length >= 0 && Number.isFinite(world.hero.hp), 'shockwave path runs without ReferenceError');
  assert(world.hero.hp < 5000, 'shockwave damages a nearby hero');
}


// 7. Level-up always offers a new weapon until the hero holds 3 (fixes "only one weapon")
{
  const hero = data.heroes.rostam;
  const world = createWorld({ hero, waves: data.waves, upgrades: data.upgrades, meta: {} });
  addWeapon(world, 'mace');
  for (let round = 0; round < 2; round++) {
    const c = rollChoices(world, data);
    assert(c.some((x) => x.type === 'new-weapon'), `level-up ${round + 1} offers a new weapon`);
    applyChoice(world, c.find((x) => x.type === 'new-weapon'), data);
  }
  assert(world.hero.weapons.length === 3, 'hero reaches 3 weapons after two level-ups');
  const c3 = rollChoices(world, data);
  assert(c3.length === 3, 'three choices offered');
}

console.log(process.exitCode ? '\nSOME TESTS FAILED' : '\nAll tests passed');
