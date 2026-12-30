// Phase E test suite: Arcana (متون شاهنامه), Hyper/Hurry/Endless/Curse modifiers,
// save migration parity, fair daily isolation, and run-commit arcanaOpen guards.
// Pure Node, zero extra dependencies.

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createWorld, addWeapon, spawnEnemy, killEnemy, addDropPickup, triggerMagnet, damageEnemy, heroMods, ARENA_RADIUS, PILLARS } from '../web/src/game/world.js';
import { stepWorld, rollChoices } from '../web/src/game/step.js';
import { hurtHero } from '../web/src/game/hero.js';
import { updateEnemies } from '../web/src/game/enemies.js';
import { updateWeapons } from '../web/src/game/weapons.js';
import { updateBullets, updatePickups, gainXp } from '../web/src/game/effects.js';
import { migrateSave } from '../web/src/core/save.js';
import { createRunContext, canActivateSpecial, applyPauseOnHide, buildDailyOptions } from '../web/src/game/run-commit.js';

const root = new URL('../web/data/', import.meta.url);
const readIf = (rel) => {
  const u = new URL(rel, root);
  return existsSync(u) ? JSON.parse(readFileSync(u, 'utf8')) : null;
};

function loadData() {
  const heroes = {};
  for (const id of ['rostam', 'sohrab', 'gordafarid', 'siavash', 'zal', 'arash', 'kaveh']) {
    const h = readIf(`heroes/${id}.json`);
    if (h) heroes[id] = h;
  }
  const weapons = {};
  for (const id of ['mace', 'bow', 'dagger', 'simorgh', 'spear', 'lanceshield', 'firebrand', 'kamand', 'kaveh_axe', 'wind_whip']) {
    const w = readIf(`weapons/${id}.json`);
    if (w) weapons[id] = w;
  }
  const enemies = {};
  for (const id of ['div_light', 'div_heavy', 'div_archer', 'div_bomber', 'div_shield', 'div_stalker', 'div_forest', 'spider_black']) {
    const e = readIf(`enemies/${id}.json`);
    if (e) enemies[id] = e;
  }
  const bosses = {};
  for (const id of ['div_sepid', 'akvan', 'kolah_khod', 'arzhang_div']) {
    const b = readIf(`bosses/${id}.json`);
    if (b) bosses[id] = b;
  }
  return {
    heroes,
    weapons,
    enemies,
    bosses,
    waves: readIf('waves.json'),
    upgrades: readIf('upgrades.json'),
    meta: readIf('meta.json'),
    evolutions: readIf('evolutions.json'),
    unions: readIf('unions.json'),
    drops: readIf('drops.json'),
    chests: readIf('chests.json'),
    achievements: readIf('achievements.json'),
    arcana: readIf('arcana.json'),
  };
}

const EXPECTED_ARCANA = [
  'band_simorgh',
  'atash_siavash',
  'peyk_arash',
  'mehr_div_sepid',
  'kherad_bozorgmehr',
  'kin_iraj',
  'pand_zal',
  'ganj_afrasiab',
];

let passed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('ok  -', name);
  } catch (err) {
    failures.push({ name, message: err?.message || String(err) });
    console.log('FAIL -', name, '::', err?.message || String(err));
  }
}

// 1. arcana.json schema & zero em dashes
await test('arcana.json defines all 8 valid Shahnameh Arcana cards with zero em dashes', () => {
  const u = new URL('arcana.json', root);
  assert.ok(existsSync(u), 'missing web/data/arcana.json');
  const raw = readFileSync(u, 'utf8');
  assert.ok(!raw.includes('\u2014'), 'em dash in arcana.json');
  const list = JSON.parse(raw);
  assert.ok(Array.isArray(list) && list.length >= 8, 'expected at least 8 Arcana cards');
  for (const id of EXPECTED_ARCANA) {
    const c = list.find((it) => it.id === id);
    assert.ok(c && typeof c.name === 'string' && c.name.length > 0 && typeof c.desc === 'string' && c.desc.length > 0, `valid card ${id}`);
  }
});

// 2. arcana.js roll/apply + ARCANA_TIMES [0, 220, 420] gating & 3->4->4 choice counts
await test('arcana.js rolls 3 unique unowned cards and queues pendingArcana only when arcanaEnabled is true', async () => {
  const data = loadData();
  const mod = await import('../web/src/game/arcana.js');
  assert.deepEqual(mod.ARCANA_TIMES, [0, 220, 420]);

  const wOff = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 101 });
  stepWorld(wOff, 0.016, data, { active: false, keys: null });
  assert.equal(wOff.pendingArcana || 0, 0, 'legacy world without arcanaEnabled skips Arcana');

  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 102, arcanaEnabled: true });
  stepWorld(w, 0.016, data, { active: false, keys: null });
  assert.equal(w.pendingArcana, 1, 't=0 queues first Arcana');
  assert.equal(mod.arcanaChoiceCount(w), 3, 'start Arcana offers 1 of 3');

  const roll1 = mod.rollArcanaChoices(w, data, mod.arcanaChoiceCount(w));
  assert.equal(roll1.length, 3);
  assert.equal(new Set(roll1.map((c) => c.id)).size, 3, '3 unique cards');
  assert.equal(mod.applyArcana(w, roll1[0].id), true);
  assert.equal(mod.hasArcana(w, roll1[0].id), true);
  assert.ok(w.events.some((ev) => ev.type === 'arcana'), 'emits arcana event');
  assert.equal(mod.applyArcana(w, roll1[0].id), false, 'duplicate apply rejected');

  assert.equal(mod.arcanaChoiceCount(w), 4, 'mid/late Arcana offers 1 of 4');
  const roll2 = mod.rollArcanaChoices(w, data, mod.arcanaChoiceCount(w));
  assert.equal(roll2.length, 4);
  assert.ok(!roll2.some((c) => c.id === roll1[0].id), 'owned card excluded from future rolls');

  w.time = 219.95;
  stepWorld(w, 0.1, data, { active: false, keys: null });
  assert.equal(w.pendingArcana, 1, 't=220 queues second Arcana (after first applied)');
  w.time = 419.95;
  stepWorld(w, 0.1, data, { active: false, keys: null });
  assert.equal(w.pendingArcana, 2, 't=420 queues third Arcana');
});

// 3. All 8 Arcana effects work deterministically
await test('all 8 Arcana cards apply real deterministic gameplay effects', async () => {
  const data = loadData();
  const { applyArcana } = await import('../web/src/game/arcana.js');

  // band_simorgh: bounce once off pillar or arena wall in bounded mode, and off enemies in infinite mode
  const w1 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 1, arcanaEnabled: true, bounded: true });
  applyArcana(w1, 'band_simorgh');
  w1.bullets.push({ x: ARENA_RADIUS - 3, y: 0, vx: 300, vy: 0, r: 4, dmg: 10, hostile: false, life: 2, pierce: 1, color: '#fbbf24', shape: 'arrow', angle: 0 });
  updateBullets(w1, 0.02, data);
  assert.ok(w1.bullets.length === 1 && w1.bullets[0].vx < 0 && w1.bullets[0].bouncesLeft === 0, 'band_simorgh bounced bullet off arena wall');
  const p0 = PILLARS[0];
  w1.bullets.push({ x: p0.x - p0.r - 1, y: p0.y, vx: 260, vy: 0, r: 4, dmg: 10, hostile: false, life: 2, pierce: 1, color: '#fbbf24', shape: 'arrow', angle: 0 });
  updateBullets(w1, 0.02, data);
  assert.ok(w1.bullets.length === 2 && w1.bullets[1].vx < 0 && w1.bullets[1].bouncesLeft === 0, 'band_simorgh bounced bullet off pillar');

  // atash_siavash: heal pickup emits flame pulse damaging nearby enemies
  const w2 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 2, arcanaEnabled: true });
  applyArcana(w2, 'atash_siavash');
  w2.hero.hp = 50;
  const near = spawnEnemy(w2, data.enemies.div_heavy, 60, 0);
  near.hp = 300;
  addDropPickup(w2, 'heal', 0, 0, 0.25, 9);
  updatePickups(w2, 0.016, data);
  assert.ok(near.hp < 300, 'atash_siavash damaged nearby enemy on heal pickup');

  // peyk_arash: +10% speed boosts projectile speed & range by +8%
  const w3 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: { swiftness: 4 }, weapons: data.weapons, seed: 3, arcanaEnabled: true });
  const baseBowMods = heroMods(w3, data);
  assert.ok(baseBowMods.speed > 1.1, 'meta swiftness grants bonus speed');
  applyArcana(w3, 'peyk_arash');
  const boostedMods = heroMods(w3, data);
  assert.ok(boostedMods.rangeMult > 1.05 && boostedMods.projSpeedMult > 1.05, 'peyk_arash boosts rangeMult & projSpeedMult');
  addWeapon(w3, 'bow', data.weapons.bow);
  spawnEnemy(w3, data.enemies.div_heavy, 150, 0);
  updateWeapons(w3, 0.016, data);
  const baseSpeed = data.weapons.bow.levels[0].speed;
  assert.ok(w3.bullets.length >= 1 && Math.hypot(w3.bullets[0].vx, w3.bullets[0].vy) > baseSpeed * 1.05, 'peyk_arash increased arrow speed');

  // mehr_div_sepid: deterministic crit 1.6x + e.slowTimer = 1.5
  const w4 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 4, arcanaEnabled: true });
  applyArcana(w4, 'mehr_div_sepid');
  w4.rng = () => 0.05; // force crit
  const slowTarget = spawnEnemy(w4, data.enemies.div_heavy, 100, 0);
  slowTarget.hp = 500;
  const dealtCrit = damageEnemy(w4, slowTarget, 20, data, 0, 0, 0);
  assert.ok(Math.abs(dealtCrit - 32) < 0.01, `expected 1.6x crit 32, got ${dealtCrit}`);
  assert.equal(slowTarget.slowTimer, 1.5, 'mehr_div_sepid slowed target for 1.5s');
  const xBefore = slowTarget.x;
  updateEnemies(w4, 0.5, data);
  const movedSlow = Math.hypot(slowTarget.x - xBefore, slowTarget.y);
  assert.ok(movedSlow < slowTarget.speed * 0.5 * 0.75, `enemy movement slowed (${movedSlow})`);

  // kherad_bozorgmehr: rollChoices returns 4 choices
  const w5 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 5, arcanaEnabled: true });
  applyArcana(w5, 'kherad_bozorgmehr');
  addWeapon(w5, 'mace', data.weapons.mace);
  assert.equal(rollChoices(w5, data).length, 4, 'kherad_bozorgmehr expands rollChoices to 4 cards');

  // kin_iraj: hurtHero sets kinTimer = 4.0 and reduces cooldown multiplier by 30%
  const w6 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 6, arcanaEnabled: true });
  applyArcana(w6, 'kin_iraj');
  hurtHero(w6, 10, data, 50, 0, 'دیو سبک');
  assert.equal(w6.hero.kinTimer, 4.0, 'kin_iraj sets kinTimer=4.0 on hurt');
  assert.ok(heroMods(w6, data).cooldown <= 0.71, `kin_iraj boosts cooldown speed (${heroMods(w6, data).cooldown})`);

  // pand_zal: every 5 levels grants +4% bonus
  const w7 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 7, arcanaEnabled: true });
  applyArcana(w7, 'pand_zal');
  w7.hero.level = 4;
  w7.hero.xp = w7.hero.xpNext - 1;
  gainXp(w7, 10, data);
  const bonusSum = (w7.pandBonuses.damage || 0) + (w7.pandBonuses.range || 0) + (w7.pandBonuses.cooldown || 0);
  assert.ok(Math.abs(bonusSum - 0.04) < 1e-6, `pand_zal granted +4% bonus at level 5 (sum=${bonusSum})`);

  // ganj_afrasiab: triggerMagnet vacuums xp + coin + gold, and doubles gold drop odds
  const w8 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 8, arcanaEnabled: true });
  applyArcana(w8, 'ganj_afrasiab');
  const goldP = addDropPickup(w8, 'gold', 200, 0, 30, 9);
  const coinP = addDropPickup(w8, 'coin', 210, 0, 2, 6);
  triggerMagnet(w8);
  assert.equal(goldP.vacuum, true, 'ganj_afrasiab vacuums gold pouch');
  assert.equal(coinP.vacuum, true, 'ganj_afrasiab vacuums coins');
  const wNoGanj = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 8 });
  const baseGold = addDropPickup(wNoGanj, 'gold', 200, 0, 30, 9);
  triggerMagnet(wNoGanj);
  assert.ok(!baseGold.vacuum, 'without ganj_afrasiab, gold pouch is not vacuumed');
});

// 4. Modifiers (hyper, hurry, endless, curse) + save.js migration + daily isolation
await test('modifiers scale simulation accurately, sanitize in save.js, and stay zeroed in daily mode', async () => {
  const data = loadData();
  const migrated = migrateSave({ modifiers: { hyper: true, hurry: 'yes', endless: true, curse: 99 } });
  assert.deepEqual(migrated.modifiers, { hyper: true, hurry: false, endless: true, curse: 5 }, 'modifiers sanitized');

  const neg = migrateSave({ modifiers: { curse: -3 } });
  assert.equal(neg.modifiers.curse, 0, 'negative curse clamped to 0');

  // hyper
  const wh = createWorld({
    hero: data.heroes.rostam,
    waves: data.waves,
    upgrades: data.upgrades,
    meta: {},
    weapons: data.weapons,
    seed: 31,
    modifiers: { hyper: true, hurry: false, endless: false, curse: 0 },
  });
  assert.ok(Math.abs(heroMods(wh, data).speed - 1.25) < 1e-6, 'hyper boosts hero speed 1.25x');
  const wBase = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 31 });
  const eBase = spawnEnemy(wBase, data.enemies.div_light, 100, 0);
  const eh = spawnEnemy(wh, data.enemies.div_light, 100, 0);
  assert.ok(Math.abs(eh.speed - eBase.speed * 1.2) < 1e-6, 'hyper boosts enemy speed 1.2x');
  killEnemy(wh, eh, data);
  assert.equal(wh.coins, 2, 'hyper boosts kill coin reward 1.5x rounded (1 -> 2)');

  // hurry: world.time advances at 2x dt
  const wHurry = createWorld({
    hero: data.heroes.rostam,
    waves: data.waves,
    upgrades: data.upgrades,
    meta: {},
    weapons: data.weapons,
    seed: 32,
    modifiers: { hyper: false, hurry: true, endless: false, curse: 0 },
  });
  stepWorld(wHurry, 1.0, data, { active: false, keys: null });
  assert.ok(Math.abs(wHurry.time - 2.0) < 1e-6, `hurry advances clock 2x (time=${wHurry.time})`);

  // curse: enemy HP/speed +10%/lv, XP/coins +12%/lv
  const wc = createWorld({
    hero: data.heroes.rostam,
    waves: data.waves,
    upgrades: data.upgrades,
    meta: {},
    weapons: data.weapons,
    seed: 33,
    modifiers: { hyper: false, hurry: false, endless: false, curse: 5 },
  });
  const ecBase = spawnEnemy(wBase, data.enemies.div_heavy, 100, 0);
  const ec = spawnEnemy(wc, data.enemies.div_heavy, 100, 0);
  assert.ok(Math.abs(ec.maxHp - data.enemies.div_heavy.hp * 1.5) < 0.01, 'curse 5 scales enemy HP +50%');
  assert.ok(Math.abs(ec.speed - ecBase.speed * 1.5) < 0.01, 'curse 5 scales enemy speed +50%');
  gainXp(wc, 10, data);
  const spentXp = data.upgrades.xpToLevel.slice(0, wc.hero.level - 1).reduce((a, b) => a + b, 0);
  const totalXp = spentXp + wc.hero.xp;
  assert.ok(Math.abs(totalXp - 16) < 0.01, `curse 5 scales XP +60% (totalXp=${totalXp}, lvl=${wc.hero.level}, rem=${wc.hero.xp})`);

  // endless: survives past duration & bossKills without ending, schedules next loop
  const wEnd = createWorld({
    hero: data.heroes.rostam,
    waves: data.waves,
    upgrades: data.upgrades,
    meta: {},
    weapons: data.weapons,
    seed: 34,
    modifiers: { hyper: false, hurry: false, endless: true, curse: 0 },
  });
  wEnd.time = data.waves.duration;
  wEnd.bossKills = data.waves.bosses.length;
  stepWorld(wEnd, 0.016, data, { active: false, keys: null });
  assert.equal(wEnd.over, false, 'endless keeps run alive past duration + boss kills');
  assert.equal(wEnd.endlessLoop, 1, 'endlessLoop incremented');
  assert.ok(wEnd.events.some((ev) => ev.type === 'endlessWave'), 'emits endlessWave event');

  // fair daily options strip modifiers and disable Arcana
  const daily = buildDailyOptions();
  assert.equal(daily.arcanaEnabled, false, 'daily disables Arcana');
  assert.deepEqual(daily.modifiers, { hyper: false, hurry: false, endless: false, curse: 0 }, 'daily strips modifiers');
});

// 5. run-commit arcanaOpen guards
await test('run-commit respects run.arcanaOpen in canActivateSpecial and applyPauseOnHide', () => {
  const data = loadData();
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  const run = createRunContext({ id: 1, mode: 'normal', world: w });
  assert.equal(run.arcanaOpen, false);
  assert.equal(canActivateSpecial(run), true);
  run.arcanaOpen = true;
  assert.equal(canActivateSpecial(run), false, 'arcanaOpen blocks special activation');
  const res = applyPauseOnHide(run);
  assert.equal(res.action, 'pause-after-levelup', 'arcanaOpen defers pause modal');
  assert.equal(run.pauseAfterLevelUp, true);
});

console.log(`\n${passed} phase-e checks passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
