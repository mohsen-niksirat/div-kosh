// Phase B test suite: treasure chests, minibosses, 5 new meta upgrades (armor,
// recovery, luck, growth, revival), full meta refund, evolution-pair hints, and codex.
// Pure Node, zero extra dependencies.

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createWorld, addWeapon, spawnEnemy, addXpPickup, triggerMagnet, MAX_PICKUPS, heroMods } from '../web/src/game/world.js';
import { hurtHero, moveHero } from '../web/src/game/hero.js';
import { gainXp, updatePickups } from '../web/src/game/effects.js';
import { updateWaves } from '../web/src/game/waves.js';
import { rollChoices, applyChoice } from '../web/src/game/step.js';
import { migrateSave } from '../web/src/core/save.js';
import { createRunContext, commitRunResult, buildDailyOptions, canActivateSpecial } from '../web/src/game/run-commit.js';
import { sfx } from '../web/src/core/audio.js';
import { META_UPGRADES } from '../tgcloud/lib/catalog.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));

function loadData() {
  const data = {
    heroes: {
      rostam: j('heroes/rostam.json'),
      sohrab: j('heroes/sohrab.json'),
      gordafarid: j('heroes/gordafarid.json'),
      siavash: j('heroes/siavash.json'),
    },
    weapons: Object.fromEntries(
      ['mace', 'bow', 'dagger', 'simorgh', 'spear', 'lanceshield', 'firebrand'].map((id) => [id, j(`weapons/${id}.json`)])
    ),
    enemies: Object.fromEntries(
      ['div_light', 'div_heavy', 'div_archer', 'div_bomber', 'div_shield', 'div_stalker'].map((id) => [id, j(`enemies/${id}.json`)])
    ),
    bosses: { div_sepid: j('bosses/div_sepid.json'), akvan: j('bosses/akvan.json') },
    waves: j('waves.json'),
    upgrades: j('upgrades.json'),
    meta: j('meta.json'),
    evolutions: j('evolutions.json'),
    drops: j('drops.json'),
  };
  if (existsSync(new URL('chests.json', root))) data.chests = j('chests.json');
  return data;
}

const NEW_META_IDS = ['armor', 'recovery', 'luck', 'growth', 'revival'];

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

// 1. 5 new meta upgrades in meta.json + exact parity in tgcloud/lib/catalog.js + zero em dashes
await test('meta.json and tgcloud/lib/catalog.js share identical parity for 5 new upgrades', () => {
  const metaRaw = readFileSync(new URL('../web/data/meta.json', import.meta.url), 'utf8');
  assert.ok(!metaRaw.includes('\u2014'), 'meta.json has zero em dashes');
  const meta = JSON.parse(metaRaw);
  for (const id of NEW_META_IDS) {
    const m = meta.upgrades.find((u) => u.id === id);
    const c = META_UPGRADES.find((u) => u.id === id);
    assert.ok(m, `meta.json has ${id}`);
    assert.ok(c, `catalog.js has ${id}`);
    for (const k of ['name', 'maxLevel', 'value', 'baseCost', 'costGrowth']) {
      assert.equal(c[k], m[k], `parity mismatch on ${id}.${k}`);
    }
  }
  assert.equal(META_UPGRADES.length, meta.upgrades.length, 'upgrade count parity');
});

// 2. armor, recovery, growth, luck, and revival mechanics
await test('armor, recovery, growth, luck, and revival mechanics work accurately', () => {
  const data = loadData();
  const meta = { armor: 3, recovery: 5, luck: 5, growth: 5, revival: 1 };
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta, weapons: data.weapons, seed: 101 });
  const mods = heroMods(w, data);
  assert.equal(mods.armor, 3, 'armor flat reduction = 3');
  assert.ok(Math.abs(mods.recovery - 0.75) < 1e-6, 'recovery = 0.75 hp/s');
  assert.ok(Math.abs(mods.luck - 1.5) < 1e-6, 'luck mult = 1.5');
  assert.ok(Math.abs(mods.growth - 1.15) < 1e-6, 'growth mult = 1.15');
  assert.equal(w.hero.revivesLeft, 1, 'revival grants 1 revive');

  // armor reduces hit damage flat, min 1
  w.hero.hp = 100;
  w.hero.maxHp = 100;
  hurtHero(w, 10, data, 10, 0, 'تست');
  assert.equal(w.hero.hp, 93, 'armor reduced 10 -> 7 dmg');
  w.hero.invuln = 0;
  hurtHero(w, 2, data, 10, 0, 'تست');
  assert.equal(w.hero.hp, 92, 'armor clamps hit damage to minimum 1');

  // recovery heals over dt capped at maxHp
  w.hero.hp = 90;
  moveHero(w, 4, data, { active: false, keys: null });
  assert.ok(Math.abs(w.hero.hp - 93) < 1e-6, 'recovery healed 3 hp over 4s');
  moveHero(w, 20, data, { active: false, keys: null });
  assert.equal(w.hero.hp, 100, 'recovery capped at maxHp');

  // growth scales XP gain
  w.hero.xp = 0;
  w.hero.xpNext = 100;
  gainXp(w, 20, data);
  assert.ok(Math.abs(w.hero.xp - 23) < 1e-6, `growth scaled 20 xp -> 23 (got ${w.hero.xp})`);

  // revival saves once at 50% HP with knockback + revive event, second lethal hit kills
  const near = spawnEnemy(w, data.enemies.div_light, 40, 0);
  near.kbx = 0;
  w.hero.invuln = 0;
  w.events.length = 0;
  hurtHero(w, 500, data, 10, 0, 'دیو');
  assert.equal(w.over, false, 'first lethal hit prevented by revival');
  assert.equal(w.hero.revivesLeft, 0, 'revivesLeft decremented');
  assert.equal(w.hero.hp, 50, 'restored to 50% maxHp');
  assert.ok(w.hero.invuln >= 1.5, 'invulnerability granted after revive');
  assert.ok(near.kbx > 100, 'nearby enemy knocked back on revive');
  assert.ok(w.events.some((ev) => ev.type === 'revive'), 'revive event emitted');

  w.hero.invuln = 0;
  hurtHero(w, 500, data, 10, 0, 'دیو');
  assert.equal(w.over, true, 'second lethal hit kills hero normally');
  assert.equal(w.hero.hp, 0, 'hp is 0 on second lethal hit');
});

// 3. Daily challenge strips all new meta upgrades
await test('buildDailyOptions strips armor, recovery, luck, growth, and revival', () => {
  const opts = buildDailyOptions({ meta: { armor: 3, recovery: 5, luck: 5, growth: 5, revival: 1, vitality: 5 }, goldenHands: true, rerolls: 5 });
  assert.deepEqual(opts.meta, {}, 'daily meta is empty');
  assert.equal(opts.goldenHands, false);
  assert.equal(opts.rerolls, 0);
  assert.equal(opts.secondWeapon, false);
});

// 4. Full meta refund geometric series preserves unlock_* / goldenHands / rerolls
await test('computeMetaRefund and refundMetaUpgrades match geometric costs and keep hero unlocks', async () => {
  const data = loadData();
  const saveMod = await import('../web/src/core/save.js');
  assert.equal(typeof saveMod.computeMetaRefund, 'function', 'computeMetaRefund exported');
  assert.equal(typeof saveMod.refundMetaUpgrades, 'function', 'refundMetaUpgrades exported');

  // armor Lv2: 80 + round(80*1.8)=144 -> 224; revival Lv1: 500; total = 724
  const expected = 80 + Math.round(80 * 1.8) + 500;
  const save = migrateSave({
    coins: 15,
    goldenHands: true,
    rerolls: 4,
    meta: { armor: 2, revival: 1, unlock_sohrab: 1, unlock_siavash: 1 },
  });
  const preview = saveMod.computeMetaRefund(save, data);
  assert.equal(preview.refunded, expected, `expected refund ${expected}, got ${preview.refunded}`);
  assert.ok(preview.items.includes('armor') && preview.items.includes('revival'));
  assert.ok(!preview.items.includes('unlock_sohrab'), 'unlock_* excluded from refund');

  const res = saveMod.refundMetaUpgrades(save, data);
  assert.equal(res.refunded, expected);
  assert.equal(save.coins, 15 + expected, 'coins refunded accurately');
  assert.equal(save.meta.armor, undefined, 'armor reset');
  assert.equal(save.meta.revival, undefined, 'revival reset');
  assert.equal(save.meta.unlock_sohrab, 1, 'unlock_sohrab preserved');
  assert.equal(save.meta.unlock_siavash, 1, 'unlock_siavash preserved');
  assert.equal(save.goldenHands, true, 'goldenHands preserved');
  assert.equal(save.rerolls, 4, 'rerolls preserved');
  assert.equal(saveMod.computeMetaRefund(save, data).refunded, 0, 'second refund is 0');
});

// 5. chests.json, miniboss spawns, chest drops exempt from MAX_PICKUPS & magnet vacuum
await test('chests.json, minibosses spawn at schedule, and chest pickups stay exempt from merge and magnet', () => {
  const chestRaw = readFileSync(new URL('../web/data/chests.json', import.meta.url), 'utf8');
  assert.ok(!chestRaw.includes('\u2014'), 'chests.json has zero em dashes');
  const data = loadData();
  assert.deepEqual(data.chests.minibossTimes, [120, 220, 420, 510], 'miniboss schedule');

  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 33 });
  w.time = 121;
  updateWaves(w, 0.016, data);
  const mb = w.enemies.find((e) => e.miniboss);
  assert.ok(mb, 'miniboss spawned at 120s');
  assert.equal(mb.boss, false, 'miniboss is not a final boss');
  assert.ok(w.events.some((ev) => ev.type === 'minibossSpawn'), 'minibossSpawn emitted');
});

// Sync version of miniboss kill + chest immunity + boss chest min tier 3
await test('miniboss/boss deaths spawn chest immune to XP cap and magnet vacuum', async () => {
  const data = loadData();
  const { killEnemy } = await import('../web/src/game/world.js');
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 44 });
  w.time = 121;
  updateWaves(w, 0.016, data);
  const mb = w.enemies.find((e) => e.miniboss);
  assert.ok(mb, 'miniboss spawned');
  for (let i = 0; i < MAX_PICKUPS + 5; i++) addXpPickup(w, i * 2, 100, 1);
  killEnemy(w, mb, data);
  assert.equal(w.bossKills, 0, 'miniboss kill does not increment bossKills');
  const chest = w.pickups.find((p) => p.kind === 'chest');
  assert.ok(chest, 'miniboss dropped chest pickup');

  triggerMagnet(w);
  assert.ok(!chest.vacuum, 'triggerMagnet must NOT vacuum chest pickups');
  // Even if vacuum somehow set, updatePickups refuses to move chest
  chest.x = 300;
  chest.y = 0;
  chest.vacuum = true;
  updatePickups(w, 0.5, data);
  assert.equal(chest.x, 300, 'chest stays stationary on ground even if vacuum flag set');

  // Collecting chest queues pendingChests
  chest.x = 0;
  chest.y = 2;
  updatePickups(w, 0.016, data);
  assert.equal(w.pendingChests, 1, 'collecting chest increments pendingChests');
  assert.equal(w.pendingChestQueue.length, 1);

  // Boss drops tier>=3 chest
  const boss = spawnEnemy(w, data.bosses.div_sepid, 50, 0);
  killEnemy(w, boss, data);
  assert.equal(w.bossKills, 1, 'boss kill increments bossKills');
  const bossChest = w.pickups.find((p) => p.kind === 'chest');
  assert.ok(bossChest && bossChest.value >= 3, 'boss drops guaranteed >=3 tier chest');
});

// 6. chests.js rollChestReward & applyChestReward
await test('rollChestReward respects luck, minCount, evolution priority, maxLevel cap, and applyChestReward', async () => {
  const data = loadData();
  const chestMod = await import('../web/src/game/chests.js');
  assert.equal(typeof chestMod.rollChestReward, 'function', 'rollChestReward exported');
  assert.equal(typeof chestMod.applyChestReward, 'function', 'applyChestReward exported');

  // Luck increases 3/5 chest frequency across deterministic sample
  const sampleHighRate = (luckLv) => {
    let high = 0;
    for (let s = 1; s <= 200; s++) {
      const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: { luck: luckLv }, weapons: data.weapons, seed: s * 31 });
      const r = chestMod.rollChestReward(w, data);
      if (r.count >= 3) high++;
    }
    return high;
  };
  assert.ok(sampleHighRate(5) > sampleHighRate(0), 'luck raises 3/5 chest odds');

  // Boss minCount 3 + evolution prioritized in slot 0 + goldenHands doubles coins + evolvedId set
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, goldenHands: true, seed: 55 });
  addWeapon(w, 'mace', data.weapons.mace);
  w.hero.weapons[0].level = 5;
  w.hero.passives.damage = 1;
  w.pendingChests = 1;
  w.pendingChestQueue = [{ minCount: 3 }];
  // Before 200s chests must NOT offer evolutions; at >=200s evolution goes in slot 0.
  w.time = 120;
  const earlyReward = chestMod.rollChestReward(w, data, { minCount: 3 });
  assert.ok(earlyReward.items.every((it) => it.type !== 'evolution' && it.type !== 'union'), 'no evolution before 200s');
  w.time = 300;
  const reward = chestMod.rollChestReward(w, data, { minCount: 3 });
  assert.ok([3, 5].includes(reward.count), `expected 3 or 5 tier, got ${reward.count}`);
  assert.equal(reward.items[0].type, 'evolution', 'eligible evolution placed in slot 0');
  assert.equal(reward.items[0].id, 'gorz_gawsar');

  const coinsBefore = w.coins;
  chestMod.applyChestReward(w, reward, data);
  const mace = w.hero.weapons.find((it) => it.id === 'mace');
  assert.equal(mace.evolved, true, 'chest applied evolution');
  assert.equal(mace.evolvedId, 'gorz_gawsar', 'chest recorded w.evolvedId');
  assert.equal(w.coins, coinsBefore + reward.coins * 2, 'goldenHands doubled chest coins');
  assert.equal(w.pendingChests, 0, 'pendingChests decremented');
  assert.equal(w.pendingChestQueue.length, 0, 'pendingChestQueue shifted');
  assert.ok(w.events.some((ev) => ev.type === 'evolution'), 'evolution event emitted');

  // 5-item chest never over-levels weapons or passives past maxLevel
  const wMax = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 77 });
  addWeapon(wMax, 'mace', data.weapons.mace);
  wMax.hero.weapons[0].level = 4;
  wMax.hero.weapons[0].evolved = false;
  wMax.hero.passives.damage = 5;
  const r5 = chestMod.rollChestReward(wMax, data, { minCount: 5 });
  assert.equal(r5.items.length, 5);
  chestMod.applyChestReward(wMax, r5, data);
  for (const wp of wMax.hero.weapons) {
    assert.ok(wp.level <= data.weapons[wp.id].maxLevel, `${wp.id} stayed <= maxLevel`);
  }
  for (const p of data.upgrades.passives) {
    assert.ok((wMax.hero.passives[p.id] || 0) <= p.maxLevel, `${p.id} stayed <= maxLevel`);
  }

  // canActivateSpecial blocked while chestOpen is true
  const run = createRunContext({ id: 9, world: wMax });
  run.chestOpen = true;
  assert.equal(canActivateSpecial(run), false, 'special blocked while chest modal open');
});

// 7. evolutionHintForChoice & evoPair badge metadata in rollChoices
await test('rollChoices attaches evoPair when partner owned and weapon not yet evolved', async () => {
  const data = loadData();
  const stepMod = await import('../web/src/game/step.js');
  assert.equal(typeof stepMod.evolutionHintForChoice, 'function', 'evolutionHintForChoice exported');

  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 88 });
  addWeapon(w, 'mace', data.weapons.mace);
  w.hero.weapons[0].level = 2;
  w.hero.passives.damage = 1;
  const hint = stepMod.evolutionHintForChoice(w, { type: 'weapon', id: 'mace' }, data);
  assert.ok(hint && hint.id === 'gorz_gawsar' && hint.name === 'گرز گاوسر', 'hint identifies gorz_gawsar');
  assert.equal(hint.partnerName, 'بازوی آهنین');

  // Verify rollChoices attaches evoPair onto the offered mace upgrade
  let sawPair = false;
  for (let i = 0; i < 30 && !sawPair; i++) {
    const offers = rollChoices(w, data);
    const mOffer = offers.find((c) => c.type === 'weapon' && c.id === 'mace');
    if (mOffer?.evoPair?.id === 'gorz_gawsar') sawPair = true;
  }
  assert.ok(sawPair, 'rollChoices attaches evoPair on mace when damage passive is owned');
});

// 8. save.js codex migration, recordCodex, atomic commitRunResult, abandoned run isolation
await test('save.js migrates codex from history, sanitizes entries, and commits atomically on run end only', async () => {
  const data = loadData();
  const saveMod = await import('../web/src/core/save.js');
  assert.equal(typeof saveMod.recordCodex, 'function', 'recordCodex exported');

  const v1 = migrateSave({
    coins: 100,
    history: [{ ts: 1, score: 500, kills: 20, time: 90, won: false, coins: 20, weapons: [{ id: 'mace', level: 3 }, { id: 'bow', level: 1 }] }],
  });
  assert.ok(v1.codex.weapons.includes('mace') && v1.codex.weapons.includes('bow'), 'codex derived from legacy history');
  assert.deepEqual(v1.codex.evolutions, []);

  // Sanitize hostile prototype keys and dedupe
  const dirty = migrateSave({ codex: { weapons: ['mace', 'mace', '__proto__', 'constructor', ''], evolutions: ['gorz_gawsar', 'gorz_gawsar', 'prototype'] } });
  assert.deepEqual(dirty.codex.weapons, ['mace']);
  assert.deepEqual(dirty.codex.evolutions, ['gorz_gawsar']);

  // commitRunResult records codex atomically before timer; abandoned run does not pollute codex
  const fresh = migrateSave({});
  const wEnd = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 9 });
  addWeapon(wEnd, 'spear', data.weapons.spear);
  wEnd.hero.weapons[0].evolved = true;
  wEnd.hero.weapons[0].evolvedId = 'neyzeh_tahamtan';
  let writes = 0;
  const runEnd = createRunContext({ id: 1, world: wEnd });
  commitRunResult(fresh, runEnd, data, { write: () => writes++, questDay: '2026-12-29', streakDay: '2026-12-29' });
  assert.equal(writes, 1);
  assert.ok(fresh.codex.weapons.includes('spear'), 'weapon added to codex atomically');
  assert.ok(fresh.codex.evolutions.includes('neyzeh_tahamtan'), 'evolution added to codex atomically');

  const wAb = createWorld({ hero: data.heroes.siavash, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 10 });
  addWeapon(wAb, 'firebrand', data.weapons.firebrand);
  const runAb = createRunContext({ id: 2, world: wAb });
  runAb.abandoned = true;
  commitRunResult(fresh, runAb, data, { write: () => writes++, questDay: '2026-12-29', streakDay: '2026-12-29' });
  assert.equal(writes, 1);
  assert.ok(!fresh.codex.weapons.includes('firebrand'), 'abandoned run does not pollute codex');
});

// 9. sfx.chestOpen and sfx.revive degrade safely without AudioContext
await test('sfx.chestOpen and sfx.revive exist and run safely without AudioContext', () => {
  assert.equal(typeof sfx.chestOpen, 'function', 'sfx.chestOpen exported');
  assert.equal(typeof sfx.revive, 'function', 'sfx.revive exported');
  assert.doesNotThrow(() => {
    sfx.chestOpen(1);
    sfx.chestOpen(3);
    sfx.chestOpen(5);
    sfx.revive();
  });
});

console.log(`\n${passed} phase-b checks passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
