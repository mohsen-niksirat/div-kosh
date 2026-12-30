// Stage 1 pressure & difficulty redesign tests (DOM-free).
// Run: node tests/stage1-pressure.test.mjs

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWorld, spawnEnemy, damageEnemy, addWeapon, HARD_ENEMY_CAP } from '../web/src/game/world.js';
import { updateWaves } from '../web/src/game/waves.js';
import { updateEnemies } from '../web/src/game/enemies.js';
import { hurtHero } from '../web/src/game/hero.js';
import { rollChestReward, applyChestReward } from '../web/src/game/chests.js';
import { ARCANA_TIMES, MAX_ARCANA, arcanaChoiceCount, applyArcana } from '../web/src/game/arcana.js';
import { makeRun, migrateSave } from '../web/src/core/save.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: { mace: j('weapons/mace.json'), bow: j('weapons/bow.json') },
  enemies: {
    div_light: j('enemies/div_light.json'),
    div_heavy: j('enemies/div_heavy.json'),
    div_archer: j('enemies/div_archer.json'),
    div_bomber: j('enemies/div_bomber.json'),
    div_shield: j('enemies/div_shield.json'),
    div_stalker: j('enemies/div_stalker.json'),
  },
  bosses: { div_sepid: j('bosses/div_sepid.json'), akvan: j('bosses/akvan.json') },
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
  chests: j('chests.json'),
  evolutions: j('evolutions.json'),
  unions: j('unions.json'),
  stages: {
    damavand: j('stages/damavand.json'),
    mazandaran: j('stages/mazandaran.json'),
    desert: j('stages/desert.json'),
    glacier: j('stages/glacier.json'),
    damavand_peak: j('stages/damavand_peak.json'),
  },
};

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('ok  -', name);
  } catch (err) {
    failed++;
    console.error('FAIL -', name, '\n ', err.message);
  }
}

test('waves.json defines exact Stage 1 minEnemies floor table and hardCap 140', () => {
  assert.equal(HARD_ENEMY_CAP, 140);
  assert.equal(data.waves.hardCap, 140);
  const expected = [
    [0, 18, 0.9], [60, 28, 0.7], [120, 40, 0.55], [180, 55, 0.4],
    [210, 85, 0.22], [240, 40, 0.5], [300, 65, 0.35], [360, 80, 0.28],
    [420, 105, 0.18], [480, 90, 0.22], [510, 120, 0.15], [540, 110, 0.18],
    [600, 60, 0.3],
  ];
  const actual = data.waves.minutes.map((m) => [m.t, m.minEnemies, m.spawnEvery]);
  assert.deepEqual(actual, expected);
});

test('batch floor refill rapidly tops enemies up to minEnemies', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 11 });
  w.time = 0;
  updateWaves(w, 0.016, data);
  assert.ok(w.enemies.length >= 10, `expected batch spawn >=10, got ${w.enemies.length}`);
  w.refillTimer = 0;
  updateWaves(w, 0.016, data);
  assert.ok(w.enemies.length >= 18, `expected floor 18 reached, got ${w.enemies.length}`);
});

test('enemy HP, boss level scaling, speed, contact damage, and armor floor work accurately', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: { armor: 3 }, weapons: data.weapons, stage: data.stages.desert, seed: 12 });
  w.time = 300; // minute 5
  const light = spawnEnemy(w, data.enemies.div_light, 200, 0);
  // tier 2 (desert) => 1 + 0.16*5 + 2*0.35 = 2.5
  assert.ok(Math.abs(light.maxHp - data.enemies.div_light.hp * 2.5) < 0.01, `expected ${data.enemies.div_light.hp * 2.5}, got ${light.maxHp}`);
  assert.ok(light.speed >= 120 * 0.90 && light.speed <= 120 * 0.96, `light speed ${light.speed}`);

  w.hero.level = 10;
  const boss = spawnEnemy(w, data.bosses.div_sepid, 300, 0, { finalBoss: true });
  const expectedBossHp = data.bosses.div_sepid.hp * 2.5 * (0.6 + 0.09 * 10);
  assert.ok(Math.abs(boss.maxHp - expectedBossHp) < 0.01, `expected boss HP ${expectedBossHp}, got ${boss.maxHp}`);

  // Armor -3 on tiny hit floors at 1 damage
  const hpBefore = w.hero.hp;
  hurtHero(w, 2, data, 10, 0, 'test');
  assert.equal(hpBefore - w.hero.hp, 1, 'armor reduction floors at 1 damage');
});

test('knockback resistance scales with minute/tier and decays on repeated hits', () => {
  const w0 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 13 });
  w0.time = 0;
  const e0 = spawnEnemy(w0, data.enemies.div_light, 100, 0);
  e0.hp = 9999; e0.maxHp = 9999;
  damageEnemy(w0, e0, 1, data, 0, 0, 200);
  const firstKb = e0.kbx;
  e0.kbx = 0;
  damageEnemy(w0, e0, 1, data, 0, 0, 200);
  assert.ok(e0.kbx < firstKb, 'repeated knockback decays');

  const w5 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 14 });
  w5.time = 300;
  const e5 = spawnEnemy(w5, data.enemies.div_light, 100, 0);
  e5.hp = 9999; e5.maxHp = 9999;
  damageEnemy(w5, e5, 1, data, 0, 0, 200);
  assert.ok(e5.kbx < firstKb * 0.7, `minute 5 KB resist expected < ${firstKb * 0.7}, got ${e5.kbx}`);

  const boss = spawnEnemy(w5, data.bosses.div_sepid, 100, 0);
  boss.hp = 9999; boss.maxHp = 9999;
  damageEnemy(w5, boss, 1, data, 0, 0, 200);
  assert.ok(boss.kbx < firstKb * 0.2, 'boss resists ~70% KB');
});

test('ring (210/510), swarm (300), elite pair (510), and final boss enrage after 60s fire cleanly', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 15 });
  w.time = 209;
  updateWaves(w, 0.016, data);
  assert.ok(w.events.some((e) => e.type === 'ringWarning'), 'ring warning at ~208.2s');
  w.time = 210.1;
  updateWaves(w, 0.016, data);
  assert.ok(w.events.some((e) => e.type === 'ringSpawn'), 'ring spawns at 210s');

  w.events.length = 0;
  w.time = 300.1;
  updateWaves(w, 0.016, data);
  assert.ok(w.events.some((e) => e.type === 'swarmSpawn'), 'linear swarm spawns at 300s');

  w.events.length = 0;
  w.enemies = [];
  w.minibossesSpawned = [0, 1, 2];
  w.time = 510.1;
  updateWaves(w, 0.016, data);
  assert.equal(w.enemies.filter((e) => e.miniboss).length, 2, 'elite pair spawns at 510s');

  w.enemies = [];
  const final = spawnEnemy(w, data.bosses.akvan, 200, 0, { finalBoss: true });
  final.aliveTime = 59.95;
  w.hero.hp = 9999;
  updateEnemies(w, 0.1, data);
  assert.equal(final.enraged, true, 'final boss enrages after 60s');
});

test('chests gate evolution >=200s, arcana uses [0,220,420] (3/4/4 max 3), and save telemetry persists', () => {
  assert.deepEqual(ARCANA_TIMES, [0, 220, 420]);
  assert.equal(MAX_ARCANA, 3);
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, stage: data.stages.mazandaran, seed: 16 });
  assert.equal(arcanaChoiceCount(w), 3);
  applyArcana(w, 'pande_zal');
  assert.equal(arcanaChoiceCount(w), 4);
  applyArcana(w, 'mehr_div_sepid');
  applyArcana(w, 'band_simorgh');
  assert.equal(arcanaChoiceCount(w), 0, 'max 3 arcana enforced');

  addWeapon(w, 'mace', data.weapons.mace);
  w.hero.weapons[0].level = 5;
  w.hero.passives.damage = 1;
  w.time = 150;
  assert.ok(rollChestReward(w, data, { minCount: 3 }).items.every((it) => it.type !== 'evolution'));
  w.time = 210;
  const r = rollChestReward(w, data, { minCount: 3 });
  assert.equal(r.items[0].type, 'evolution');
  applyChestReward(w, r, data);
  assert.equal(w.firstEvoTime, 210);

  w.hero.level = 17;
  w.kills = 420;
  const rec = makeRun(w, 250);
  assert.equal(rec.level, 17);
  assert.equal(rec.firstEvoTime, 210);
  assert.equal(rec.heroId, 'rostam');
  assert.equal(rec.stageId, 'mazandaran');
  const migrated = migrateSave({ history: [rec] });
  assert.equal(migrated.history[0].level, 17);
  assert.equal(migrated.history[0].firstEvoTime, 210);
  assert.equal(migrated.history[0].heroId, 'rostam');
  assert.equal(migrated.history[0].stageId, 'mazandaran');
});

console.log(`${passed} stage1 checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
