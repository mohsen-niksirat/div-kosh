// Stage 2 Economy, 22-line Meta Shop, Locks, Refund, Simorgh Feathers,
// Stage Difficulties 2-5, and Curse Stacking test suite.
// Pure Node, zero extra dependencies.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FEATHER_COST,
  STAGE_DIFFICULTIES,
  metaUpgradeCost,
  metaLineTotalCost,
  computeMetaTotals,
  isMetaUnlocked,
  difficultyDef,
  isDifficultyUnlocked,
  buySimorghFeather,
} from '../web/src/game/economy.js';
import { migrateSave, computeMetaRefund, refundMetaUpgrades } from '../web/src/core/save.js';
import { createWorld, spawnEnemy, heroMods } from '../web/src/game/world.js';
import { rollChoices, skipChoice, banishChoice, rerollChoices } from '../web/src/game/step.js';
import { updateWaves } from '../web/src/game/waves.js';
import { gainXp } from '../web/src/game/effects.js';
import { evaluateAchievements } from '../web/src/game/achievements.js';
import { commitRunResult, createRunContext } from '../web/src/game/run-commit.js';
import { makeRng } from '../web/src/core/engine.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json'), arash: j('heroes/arash.json') },
  weapons: Object.fromEntries(['mace', 'bow', 'dagger', 'spear', 'simorgh'].map((id) => [id, j(`weapons/${id}.json`)])),
  enemies: Object.fromEntries(['div_light', 'div_heavy', 'div_bomber', 'div_archer', 'div_shield', 'div_stalker'].map((id) => [id, j(`enemies/${id}.json`)])),
  bosses: { div_sepid: j('bosses/div_sepid.json'), akvan: j('bosses/akvan.json'), zahhak: j('bosses/zahhak.json') },
  stages: { damavand: j('stages/damavand.json') },
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
  achievements: j('achievements.json'),
  evolutions: j('evolutions.json'),
  unions: j('unions.json'),
  chests: j('chests.json'),
  arcana: j('arcana.json'),
};

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`ok  - ${name}`);
    passed++;
  } catch (err) {
    console.log(`FAIL - ${name} :: ${err.message}`);
    failed++;
  }
}

test('economy totals: 22 gameplay lines, 100k-140k coin sink, heroes 800-12000', () => {
  const totals = computeMetaTotals(data);
  const runsNeeded = totals.gameplayCoins / 1574;
  console.log(`info - gameplayLines=${totals.gameplayLines} gameplayRanks=${totals.gameplayRanks} gameplayCoins=${totals.gameplayCoins} runsAt1574=${runsNeeded.toFixed(1)} unlockLines=${totals.unlockLines} unlockCoins=${totals.unlockCoins}`);
  assert.equal(totals.gameplayLines, 22, 'must have exactly 22 gameplay meta lines');
  assert.ok(totals.gameplayCoins >= 100000 && totals.gameplayCoins <= 140000, `gameplayCoins out of 100k-140k: ${totals.gameplayCoins}`);
  assert.ok(runsNeeded >= 60 && runsNeeded <= 90, `runs needed out of 60-90: ${runsNeeded.toFixed(1)}`);

  for (const u of data.meta.upgrades) {
    const lineTotal = metaLineTotalCost(u);
    if (!u.id.startsWith('unlock_')) {
      console.log(`info - line ${u.id}: max=${u.maxLevel} base=${u.baseCost} total=${lineTotal}`);
    }
  }

  const revival = data.meta.upgrades.find((u) => u.id === 'revival');
  const amount = data.meta.upgrades.find((u) => u.id === 'amount');
  assert.equal(metaUpgradeCost(revival, 0), 8000, 'revival costs 8,000');
  assert.equal(metaUpgradeCost(amount, 0), 12000, 'amount costs 12,000');

  const unlocks = data.meta.upgrades.filter((u) => u.id.startsWith('unlock_'));
  assert.equal(unlocks[0].baseCost, 800, 'first hero unlock is 800');
  assert.equal(unlocks[unlocks.length - 1].baseCost, 12000, 'last hero unlock is 12,000');
  for (let i = 1; i < unlocks.length; i++) {
    assert.ok(unlocks[i].baseCost > unlocks[i - 1].baseCost, `hero prices strictly rising at ${unlocks[i].id}`);
  }
});

test('cost curves match Halls of Torment multipliers (1/3/6/10/15, 1/4/9, 1/5)', () => {
  const byId = Object.fromEntries(data.meta.upgrades.map((u) => [u.id, u]));
  assert.deepEqual([0, 1, 2, 3, 4].map((k) => metaUpgradeCost(byId.might, k)), [300, 900, 1800, 3000, 4500]);
  assert.deepEqual([0, 1, 2].map((k) => metaUpgradeCost(byId.magnet, k)), [250, 1000, 2250]);
  assert.deepEqual([0, 1].map((k) => metaUpgradeCost(byId.cooldown, k)), [400, 2000]);
});

test('roughly half of gameplay lines are locked and every achievement has a named reward', () => {
  const gameplay = data.meta.upgrades.filter((u) => !u.id.startsWith('unlock_'));
  const locked = gameplay.filter((u) => Boolean(u.unlockAchievement));
  assert.equal(locked.length, 11, `expected 11 locked gameplay lines, got ${locked.length}`);

  const achIds = new Set(data.achievements.map((a) => a.id));
  for (const u of locked) {
    assert.ok(achIds.has(u.unlockAchievement), `${u.id} references unknown achievement ${u.unlockAchievement}`);
  }
  for (const a of data.achievements) {
    const hasReward = Boolean(a.rewardHero || a.rewardStage || a.rewardMeta || a.rewardTitle);
    assert.ok(hasReward && a.rewardLabel, `achievement ${a.id} must have reward + rewardLabel`);
  }

  // Existing purchases stay open even without achievement
  const legacySave = migrateSave({ coins: 500, meta: { revival: 1 } });
  const revival = gameplay.find((u) => u.id === 'revival');
  const amount = gameplay.find((u) => u.id === 'amount');
  assert.equal(isMetaUnlocked(legacySave, revival), true, 'owned revival remains unlocked');
  assert.equal(isMetaUnlocked(legacySave, amount), false, 'unowned amount stays locked until zahhak defeated');

  // New milestone achievements unlock cooldown, banish, and curse
  const s = migrateSave({});
  evaluateAchievements(s, { won: true, hero: { id: 'rostam', level: 26 }, kills: 100, defeatedBosses: ['zahhak'] }, data);
  assert.equal(s.achievements.ach_lv15, true);
  assert.equal(s.achievements.ach_lv25, true);
  assert.equal(s.achievements.ach_first_win, true);
  assert.equal(isMetaUnlocked(s, amount), true, 'zahhak unlocks amount');
});

test('save migration preserves old ranks, refund returns exact coins without locking heroes, and feathers stack infinitely', () => {
  const old = migrateSave({ coins: 1000, meta: { vitality: 2, might: 1, unlock_sohrab: 1 } });
  assert.equal(old.meta.vitality, 2);
  assert.equal(old.meta.might, 1);
  assert.equal(old.meta.unlock_sohrab, 1);
  const refundInfo = computeMetaRefund(old, data);
  // vitality: 200+600=800, might: 300 => 1100
  assert.equal(refundInfo.refunded, 1100, `exact multiplier refund expected 1100, got ${refundInfo.refunded}`);
  refundMetaUpgrades(old, data);
  assert.equal(old.coins, 2100);
  assert.equal(old.meta.vitality, undefined);
  assert.equal(old.meta.unlock_sohrab, 1, 'hero unlock preserved on reset');

  old.coins = 5000 + 7500;
  const r1 = buySimorghFeather(old, 'rostam', makeRng(11));
  const r2 = buySimorghFeather(old, 'rostam', makeRng(22));
  assert.ok(r1 && r2, 'two feathers bought with escalating price');
  assert.equal(r1.cost, 5000, 'first feather costs 5000');
  assert.equal(r2.cost, 7500, 'second feather costs 7500');
  assert.equal(old.coins, 0);
  assert.equal(old.feathers.rostam.count, 2);
  const rFail = buySimorghFeather(old, 'rostam', makeRng(33));
  assert.equal(rFail, null, 'cannot buy feather without 10000 coins');

  const reloaded = migrateSave(old);
  assert.equal(reloaded.feathers.rostam.count, 2, 'feathers survive migrateSave');
});

test('new meta stats (greed vs magnet, cooldown, area, duration, proj_speed, amount, hero_blood, farr_kiani, reroll/skip/banish) work in world', () => {
  const wBase = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 5 });
  const wMeta = createWorld({
    hero: data.heroes.rostam,
    waves: data.waves,
    upgrades: data.upgrades,
    meta: { greed: 5, magnet: 3, cooldown: 2, area: 2, duration: 2, proj_speed: 2, amount: 1, hero_blood: 3, farr_kiani: 4, reroll: 2, skip: 2, banish: 2 },
    weapons: data.weapons,
    seed: 5,
    arcanaEnabled: true,
    feather: { count: 5, maxHp: 5, damage: 0.05, speed: 0.05, armor: 0.5, recovery: 0.5 },
  });
  const mBase = heroMods(wBase, data);
  const mMeta = heroMods(wMeta, data);
  assert.equal(heroMods(createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: { greed: 5 }, weapons: data.weapons, seed: 5 }), data).magnet, 1, 'greed no longer boosts magnet radius');
  assert.ok(Math.abs(mMeta.magnet - 1.6) < 1e-6, `magnet +60%, got ${mMeta.magnet}`);
  assert.ok(Math.abs(mMeta.cooldown - 0.9) < 1e-6, `cooldown -10%, got ${mMeta.cooldown}`);
  assert.ok(Math.abs(mMeta.rangeMult - 1.2) < 1e-6, `area +20%, got ${mMeta.rangeMult}`);
  assert.ok(Math.abs(mMeta.durationMult - 1.3) < 1e-6, `duration +30%, got ${mMeta.durationMult}`);
  assert.ok(Math.abs(mMeta.projSpeedMult - 1.24) < 1e-6, `proj_speed +24%, got ${mMeta.projSpeedMult}`);
  assert.equal(mMeta.extraCount, 1, 'amount adds +1 projectile');
  assert.ok(mMeta.damage > mBase.damage, 'feather damage applied');
  assert.equal(wMeta.hero.maxHp, data.heroes.rostam.maxHp + 5, 'feather maxHp applied');
  assert.ok(wMeta.farrBonusChest || wMeta.farrBonusArcana, 'farr_kiani procs starting bonus');

  const highDmg = heroMods(wMeta, data).damage;
  wMeta.hero.hp = Math.floor(wMeta.hero.maxHp * 0.2);
  const lowDmg = heroMods(wMeta, data).damage;
  assert.ok(lowDmg > highDmg * 1.4, 'hero_blood boosts damage below 30% HP');

  // Reroll spends runRerolls before save pack rerolls; skip & banish work cleanly
  wMeta.rerolls = 1;
  wMeta.pendingLevelUps = 3;
  const c0 = rollChoices(wMeta, data);
  assert.ok(rerollChoices(wMeta, data, c0));
  assert.equal(wMeta.runRerolls, 1, 'meta runRerolls decremented first');
  assert.equal(wMeta.rerolls, 1, 'consumable pack rerolls untouched');
  const coins0 = wMeta.coins;
  assert.equal(skipChoice(wMeta), true);
  assert.equal(wMeta.coins, coins0 + 20);
  const targetChoice = rollChoices(wMeta, data)[0];
  assert.equal(banishChoice(wMeta, targetChoice), true);
  assert.ok(wMeta.banished.has(targetChoice.id));
  assert.ok(!rollChoices(wMeta, data).some((c) => c.id === targetChoice.id), 'banished id excluded from future rolls');
});

test('stage difficulties 2-5 unlock sequentially, multiply enemy/rewards, and stack with curse', () => {
  const s = migrateSave({});
  assert.equal(isDifficultyUnlocked(s, 'damavand', 1), true);
  assert.equal(isDifficultyUnlocked(s, 'damavand', 2), false);
  const wWin = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, stage: data.stages.damavand, difficulty: 1, seed: 3 });
  wWin.won = true;
  const run = createRunContext({ id: 1, world: wWin });
  commitRunResult(s, run, data, { write: () => {} });
  assert.equal(s.stageClears.damavand, 1);
  assert.equal(isDifficultyUnlocked(s, 'damavand', 2), true);
  assert.equal(isDifficultyUnlocked(s, 'damavand', 3), false);

  const w1 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, difficulty: 1, seed: 7 });
  const w5 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: { curse: 5 }, weapons: data.weapons, difficulty: 5, seed: 7 });
  // Stage 4 ramps difficulty enemy multiplier linearly from 50% at t=0 to full at minute 5 (300s).
  w1.time = 300;
  w5.time = 300;
  const e1 = spawnEnemy(w1, data.enemies.div_light, 200, 0);
  const e5 = spawnEnemy(w5, data.enemies.div_light, 200, 0);
  assert.ok(Math.abs(e5.hp / e1.hp - STAGE_DIFFICULTIES[4].enemyMult * 1.5) < 0.02, 'difficulty 5 and curse 5 stack multiplicatively');
  gainXp(w1, 10, data);
  gainXp(w5, 10, data);
  const totalXp = (w) => {
    let sum = w.hero.xp;
    for (let lv = 1; lv < w.hero.level; lv++) sum += data.upgrades.xpToLevel[Math.min(lv - 1, data.upgrades.xpToLevel.length - 1)];
    return sum;
  };
  assert.ok(totalXp(w5) > totalXp(w1) * 3, `XP rewards stack difficulty 5 x curse 5 (${totalXp(w5)} vs ${totalXp(w1)})`);
  assert.equal(difficultyDef(5).rewardMult, 2.5);

  // Curse increases wave spawn ceiling/floor
  w5.time = 10;
  updateWaves(w5, 0.2, data, makeRng(1));
  assert.ok(w5.enemies.length >= 10, 'curse wave refill spawns enemies cleanly');
});

console.log(`${passed} stage2 checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
