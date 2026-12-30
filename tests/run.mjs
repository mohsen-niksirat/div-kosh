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

// 8. Phase 3 invariants: determinism, dead guard, max_hp linear parity, MAX_PICKUPS merge,
//    weapon ready-timer, orbit per-enemy cooldown, Div Sepid aim-lock, bomber self-destruct rule.
{
  const { damageEnemy, addXpPickup, MAX_PICKUPS } = await import('../web/src/game/world.js');
  const { applyPassive } = await import('../web/src/game/step.js');
  const { updateWeapons } = await import('../web/src/game/weapons.js');
  const { updateEnemies } = await import('../web/src/game/enemies.js');
  const { spawnEnemy } = await import('../web/src/game/world.js');

  // 8a. Determinism: same seed produces identical simulation state
  const runSeeded = (seed) => {
    const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed });
    addWeapon(w, 'mace', data.weapons.mace);
    for (let i = 0; i < 60 * 15; i++) stepWorld(w, 1 / 60, data, { active: false, keys: null });
    return { kills: w.kills, score: w.score, enemies: w.enemies.map((e) => [Math.round(e.x), Math.round(e.y), e.id]) };
  };
  assert(JSON.stringify(runSeeded(424242)) === JSON.stringify(runSeeded(424242)), 'same seed produces identical 15s run');

  // 8b. damageEnemy dead guard
  const wd = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {} });
  const deadEn = spawnEnemy(wd, data.enemies.div_light, 30, 0);
  deadEn.dead = true;
  const dmgAfterDead = damageEnemy(wd, deadEn, 99, data, 0, 0);
  assert(dmgAfterDead === 0 && wd.stats.damageDealt === 0, 'damageEnemy ignores already-dead enemies');

  // 8c. max_hp passive linear scaling matches heroMods
  const wh = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {} });
  applyPassive(wh, 'max_hp');
  applyPassive(wh, 'max_hp');
  const expectedMax = data.heroes.rostam.maxHp * (1 + 2 * 0.15);
  assert(Math.abs(wh.hero.maxHp - expectedMax) < 1e-6, `max_hp scales linearly (${wh.hero.maxHp} === ${expectedMax})`);

  // 8d. MAX_PICKUPS merge cap
  const wp = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {} });
  for (let i = 0; i < MAX_PICKUPS + 25; i++) addXpPickup(wp, i % 10, Math.floor(i / 10), 2);
  assert(wp.pickups.length === MAX_PICKUPS, `pickups capped at ${MAX_PICKUPS}`);
  const totalXp = wp.pickups.reduce((s, p) => s + p.value, 0);
  assert(totalXp === (MAX_PICKUPS + 25) * 2, 'merged XP value preserved exactly');

  // 8e. Weapon stays cocked (timer = 0) when no enemy in reach, fires immediately on entry
  const ww = createWorld({ hero: data.heroes.rostam, waves: { minutes: [{ t: 0, spawnEvery: 999, maxEnemies: 0, mix: {} }], bosses: [] }, upgrades: data.upgrades, meta: {} });
  addWeapon(ww, 'bow', data.weapons.bow);
  updateWeapons(ww, 1 / 60, data);
  assert(ww.hero.weapons[0].timer === 0, 'weapon timer stays 0 when no target in range');
  spawnEnemy(ww, data.enemies.div_light, 120, 0);
  updateWeapons(ww, 1 / 60, data);
  assert(ww.bullets.length === 1 && ww.hero.weapons[0].timer > 0, 'weapon fires immediately when enemy enters range');

  // 8f. Orbit per-enemy hit cooldown (no global clear double-hit)
  const wo = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {} });
  addWeapon(wo, 'simorgh', data.weapons.simorgh);
  wo.hero.weapons[0].angle = 0;
  const oe = spawnEnemy(wo, data.enemies.div_heavy, 55, 0);
  oe.hp = 500;
  wo.time = 0.58;
  updateWeapons(wo, 0, data);
  const hp1 = oe.hp;
  wo.time = 0.65;
  updateWeapons(wo, 0, data);
  assert(hp1 < 500 && oe.hp === hp1, 'orbit respects per-enemy cooldown across 0.6s boundary');

  // 8g. Div Sepid locks charge direction at windup START
  const wc = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {} });
  const sep = spawnEnemy(wc, data.bosses.div_sepid, 200, 0);
  sep.charge.timer = 0.01;
  wc.hero.x = 0; wc.hero.y = 0;
  updateEnemies(wc, 0.02, data); // enters windup pointing left (-1, 0)
  assert(sep.charge.state === 'windup' && sep.charge.dirX < -0.9, 'Div Sepid locks aim at windup start');
  wc.hero.x = 200; wc.hero.y = 200; // hero dodges sideways during windup
  updateEnemies(wc, sep.charge.windup + 0.05, data);
  assert(sep.charge.state === 'charge' && sep.charge.vx < -300 && Math.abs(sep.charge.vy) < 50, 'Div Sepid charges along locked windup direction');

  // 8h. Bomber self-destruct does not inflate kills and deals raw (unscaled) enemy blast damage
  const wb = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: { might: 5 } });
  const bm = spawnEnemy(wb, data.enemies.div_bomber, 10, 0);
  const bystander = spawnEnemy(wb, data.enemies.div_heavy, 40, 0);
  bm.exploder.fuse = 0.01;
  const h0 = bystander.hp;
  updateEnemies(wb, 0.02, data);
  assert(wb.kills === 0 && (h0 - bystander.hp) === data.enemies.div_bomber.exploder.blastDamage, 'bomber self-destruct skips kill inflation and hero damage mult');
}

// 9. Phase 4 invariants: goldenHands 2x coins, rerollChoices token spend, save.js sanitization
{
  const { killEnemy, spawnEnemy } = await import('../web/src/game/world.js');
  const { rerollChoices } = await import('../web/src/game/step.js');
  const { migrateSave } = await import('../web/src/core/save.js');

  const wNorm = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, goldenHands: false, seed: 7 });
  const wGold = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, goldenHands: true, rerolls: 2, seed: 7 });
  killEnemy(wNorm, spawnEnemy(wNorm, data.enemies.div_heavy, 50, 0), data);
  killEnemy(wGold, spawnEnemy(wGold, data.enemies.div_heavy, 50, 0), data);
  assert(wGold.coins === wNorm.coins * 2 && wGold.coins > 0, 'goldenHands doubles dropped run coins');

  addWeapon(wGold, 'mace', data.weapons.mace);
  const first = rollChoices(wGold, data);
  const second = rerollChoices(wGold, data, first);
  assert(Array.isArray(second) && second.length === 3 && wGold.rerolls === 1, 'rerollChoices consumes 1 token and rolls 3 choices');
  assert(rerollChoices(wGold, data, second) !== null && wGold.rerolls === 0, 'second reroll consumes last token');
  assert(rerollChoices(wGold, data, second) === null && wGold.rerolls === 0, 'rerollChoices returns null at 0 tokens');

  const sClean = migrateSave({ goldenHands: 1, rerolls: 4.9 });
  assert(sClean.goldenHands === true && sClean.rerolls === 4, 'migrateSave preserves/sanitizes goldenHands and rerolls');
  const sMeta = migrateSave({ meta: { golden_hands: 1 }, rerolls: -3 });
  assert(sMeta.goldenHands === true && sMeta.rerolls === 0, 'migrateSave syncs meta.golden_hands and clamps negative rerolls');
}

// 10. Phase 6 invariants: all 8 lethal combat-juice pillars
{
  const {
    PILLARS, PILLAR_RADIUS, ARENA_RADIUS, MAX_DECALS, MAX_CORPSES,
    resolveWorldBounds, addDecal, damageEnemy, killEnemy, spawnEnemy,
  } = await import('../web/src/game/world.js');
  const { updateWeapons } = await import('../web/src/game/weapons.js');
  const { updateBullets, updateEffects } = await import('../web/src/game/effects.js');
  const { sfx } = await import('../web/src/core/audio.js');

  // Pillar 1 & 5: Weapon fire kick, muzzle flash, hero recoil pushback, directional camera kick
  const w1 = createWorld({ hero: data.heroes.rostam, waves: { minutes: [{ t: 0, spawnEvery: 999, maxEnemies: 0, mix: {} }], bosses: [] }, upgrades: data.upgrades, meta: {}, seed: 99 });
  addWeapon(w1, 'bow', data.weapons.bow);
  spawnEnemy(w1, data.enemies.div_light, 160, 0);
  const hx0 = w1.hero.x;
  updateWeapons(w1, 1 / 60, data);
  assert(w1.hero.recoilKick > 0 && w1.muzzleFlashes.length === 1, 'fire triggers hero recoilKick and muzzle flash');
  assert(w1.hero.x < hx0 && w1.camKickX > 0, 'bow applies recoil pushback and directional camera kick');

  // Pillar 2: Seeded angular spread (deterministic for identical seeds) + bullet trail history + impact sparks
  const fireAngles = (seed) => {
    const wt = createWorld({ hero: data.heroes.rostam, waves: { minutes: [{ t: 0, spawnEvery: 999, maxEnemies: 0, mix: {} }], bosses: [] }, upgrades: data.upgrades, meta: {}, seed });
    addWeapon(wt, 'bow', data.weapons.bow);
    spawnEnemy(wt, data.enemies.div_light, 200, 0);
    const out = [];
    for (let k = 0; k < 3; k++) {
      wt.hero.weapons[0].timer = 0;
      updateWeapons(wt, 1 / 60, data);
      out.push(wt.bullets.at(-1).angle);
    }
    return out;
  };
  const a1 = fireAngles(1234);
  const a2 = fireAngles(1234);
  assert(JSON.stringify(a1) === JSON.stringify(a2), 'seeded projectile spread is deterministic');
  assert(a1[0] !== a1[1] || a1[1] !== a1[2], 'consecutive shots vary slightly via spread');
  updateBullets(w1, 1 / 60, data);
  assert(w1.bullets[0]?.trail?.length >= 1, 'flying projectile records trail points');

  // Pillar 3: Crisp hit-flash (~0.085s) + mass-scaled knockback (boss resists knockback) + shieldHit event
  const w3 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, seed: 5 });
  const light = spawnEnemy(w3, data.enemies.div_light, 100, 0);
  const boss = spawnEnemy(w3, data.bosses.div_sepid, 100, 50);
  const shield = spawnEnemy(w3, data.enemies.div_shield, 200, 0);
  damageEnemy(w3, light, 5, data, 0, 0, 120, { weight: 1.2 });
  damageEnemy(w3, boss, 5, data, 0, 50, 120, { weight: 1.2 });
  damageEnemy(w3, shield, 10, data, 0, 0, 100, { weight: 1.0 });
  assert(light.flash > 0.05 && light.kbx > boss.kbx * 3, 'light enemy gets crisp hit-flash and heavier knockback than boss');
  assert(w3.particles.some((p) => p.spark), 'hits emit directional spark particles');
  assert(w3.events.some((e) => e.type === 'shieldHit'), 'div_shield frontal block emits shieldHit event');

  // Pillar 4 & 6: Bounded-arena opt-in collision, projectile catch + embedded decal, MAX_DECALS ring cap, debris settles
  const w4 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, seed: 11, bounded: true });
  const pil = PILLARS[0];
  const actor = { x: pil.x + 2, y: pil.y, r: 14 };
  const bRes = resolveWorldBounds(actor, actor.r, w4);
  assert(bRes.hitPillar !== null && Math.hypot(actor.x - pil.x, actor.y - pil.y) >= PILLAR_RADIUS + 14 - 1e-6, 'actor pushed cleanly outside stone pillar');

  w4.bullets.push({ x: pil.x - PILLAR_RADIUS - 4, y: pil.y, vx: 500, vy: 0, r: 4, dmg: 10, life: 1, pierce: 1, hostile: false, shape: 'arrow', angle: 0, trail: [] });
  updateBullets(w4, 0.02, data);
  assert(w4.bullets.length === 0 && w4.events.some((e) => e.type === 'wallHit' && e.surface === 'pillar'), 'arrow stopped by pillar emits wallHit');
  assert(w4.decals.some((d) => d.kind === 'embedded'), 'pillar impact stamps embedded arrow decal');

  w4.bullets.push({ x: ARENA_RADIUS - 3, y: 0, vx: 500, vy: 0, r: 4, dmg: 10, life: 1, pierce: 1, hostile: false, shape: 'arrow', angle: 0, trail: [] });
  updateBullets(w4, 0.02, data);
  assert(w4.events.some((e) => e.type === 'wallHit' && e.surface === 'wall'), 'arrow stopped by arena perimeter wall emits wallHit');

  for (let i = 0; i < MAX_DECALS + 30; i++) addDecal(w4, { kind: 'chip', x: i, y: 0, r: 3, rot: 0, color: '#777', alpha: 0.4 });
  assert(w4.decals.length === MAX_DECALS, `decals ring buffer strictly capped at ${MAX_DECALS}`);

  w4.debris.length = 0;
  w4.debris.push({ x: 10, y: 10, vx: 0, vy: 0, z: 1, vz: -50, rot: 0, vrot: 0, life: 0.05, t: 0.04, bounces: 1, kind: 'shaft', color: '#9a6b38', size: 8 });
  updateEffects(w4, 0.02);
  assert(w4.debris.length === 0 && w4.decals.some((d) => d.kind === 'shaft'), 'tumbling debris settles permanently into decal buffer');

  // Pillar 7: 4-channel audio exports safe in Node (zero throws without AudioContext)
  for (const fn of ['mace', 'bow', 'dagger', 'whiz', 'hit', 'wallHit', 'shieldHit', 'finisher']) {
    assert(typeof sfx[fn] === 'function', `audio channel sfx.${fn} exists`);
    sfx[fn](fn === 'finisher' ? true : undefined);
  }
  assert(true, 'all 4 combat audio channels + finisher execute safely without AudioContext');

  // Pillar 8: Lethal finisher spawns flung corpse sliding & slamming into pillar/wall (bounded opt-in)
  const w8 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, seed: 21, bounded: true });
  const victim = spawnEnemy(w8, data.enemies.div_light, ARENA_RADIUS - 12, 0);
  killEnemy(w8, victim, data, 1, 0, 1.4);
  assert(w8.corpses.length === 1 && w8.events.some((e) => e.type === 'finisher'), 'killEnemy spawns flung corpse and finisher event');
  for (let s = 0; s < 10; s++) updateEffects(w8, 0.02);
  assert(w8.corpses[0].slammed === true && w8.events.some((e) => e.type === 'wallHit'), 'flung corpse slams arena wall and emits wallHit');
  for (let i = 0; i < MAX_CORPSES + 10; i++) {
    killEnemy(w8, spawnEnemy(w8, data.enemies.div_light, 0, 0), data, 1, 0, 1);
  }
  assert(w8.corpses.length === MAX_CORPSES, `corpse pool strictly capped at ${MAX_CORPSES}`);
}

console.log(process.exitCode ? '\nSOME TESTS FAILED' : '\nAll tests passed');
