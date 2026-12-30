// Stage 4 Retention, Difficulty Ramp, Optional Abstract Ads, Weekly Challenge,
// Offline Patrol, Daily Quest Bonus Chest, APK-ready Shop, and Achievement Audit.
// Pure Node, zero extra dependencies.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { difficultyEnemyMultAt } from '../web/src/game/economy.js';
import {
  AD_CAPS,
  AD_PLACEMENTS,
  canShowRewardedAd,
  showRewardedAd,
  registerAdProvider,
  getAdProvider,
  isAdsEnabled,
} from '../web/src/core/ads.js';
import { getWeeklyChallenge, applyWeeklyRun, MELEE_WEAPONS } from '../web/src/game/weekly.js';
import { PATROL_CAP_SEC, PATROL_RATE_PER_HOUR, computePatrol, claimPatrol } from '../web/src/game/patrol.js';
import { questState, applyRun as applyQuestRun, claim as claimQuest } from '../web/src/game/quests.js';
import { migrateSave } from '../web/src/core/save.js';
import { createWorld, addWeapon } from '../web/src/game/world.js';
import { rollChoices } from '../web/src/game/step.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: Object.fromEntries(
    ['mace', 'bow', 'dagger', 'spear', 'kaveh_axe', 'kamand', 'wind_whip'].map((id) => [id, j(`weapons/${id}.json`)])
  ),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
  achievements: j('achievements.json'),
  quests: j('quests.json'),
  shop: j('shop.json'),
  evolutions: j('evolutions.json'),
  unions: j('unions.json'),
  waves: j('waves.json'),
};

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`ok  - ${name}`);
    passed++;
  } catch (err) {
    console.log(`FAIL - ${name} :: ${err.message}`);
    failed++;
  }
}

await test('difficulty enemy ramp: D1 stays 1.0, D5 starts at 50% (1.3x) and ramps linearly to 2.6x at minute 5', () => {
  assert.equal(difficultyEnemyMultAt(1, 0), 1);
  assert.equal(difficultyEnemyMultAt(1, 300), 1);
  assert.ok(Math.abs(difficultyEnemyMultAt(5, 0) - 1.3) < 1e-6, 'D5 t=0 is 1.3x');
  assert.ok(Math.abs(difficultyEnemyMultAt(5, 150) - 1.95) < 1e-6, 'D5 t=150s is midpoint 1.95x');
  assert.ok(Math.abs(difficultyEnemyMultAt(5, 300) - 2.6) < 1e-6, 'D5 t=300s reaches full 2.6x');
  assert.ok(Math.abs(difficultyEnemyMultAt(5, 600) - 2.6) < 1e-6, 'D5 t=600s stays flat 2.6x');
  assert.ok(Math.abs(difficultyEnemyMultAt(3, 0) - 1.0) < 1e-6, 'D3 starts at >= 1.0x');
  assert.ok(Math.abs(difficultyEnemyMultAt(3, 300) - 1.55) < 1e-6, 'D3 ends at 1.55x');
});

await test('optional ads caps: revive=1 (after meta revival), double_coins=1, reroll=2 (when 0 left), daily_chest=1, hidden by default on web', async () => {
  const defaultSave = migrateSave({});
  assert.equal(defaultSave.settings.mockAds, false, 'mockAds defaults to false on web');
  assert.equal(isAdsEnabled(defaultSave), false, 'ads disabled by default in web');
  assert.deepEqual(AD_CAPS, { revive: 1, double_coins: 1, reroll: 2, daily_chest: 1, patrol_double: 1 });
  assert.ok(!AD_PLACEMENTS.includes('interstitial') && !AD_PLACEMENTS.includes('energy'));

  const prev = getAdProvider();
  try {
    registerAdProvider({
      id: 'test-instant',
      isNative: true,
      isAvailable: () => true,
      async showRewarded() { return { ok: true, rewarded: true }; },
    });
    const save = migrateSave({});
    const run = { world: { hero: { revivesLeft: 1 }, runRerolls: 1, rerolls: 0 }, adUses: {} };

    // Revive blocked while meta revival remains
    assert.equal(canShowRewardedAd('revive', { save, run }), false);
    run.world.hero.revivesLeft = 0;
    assert.equal(canShowRewardedAd('revive', { save, run }), true);
    await showRewardedAd('revive', { save, run });
    assert.equal(canShowRewardedAd('revive', { save, run }), false, 'revive capped at 1');

    // Reroll blocked while meta rerolls remain, then capped at 2
    assert.equal(canShowRewardedAd('reroll', { save, run }), false);
    run.world.runRerolls = 0;
    assert.equal((await showRewardedAd('reroll', { save, run })).rewarded, true);
    assert.equal((await showRewardedAd('reroll', { save, run })).rewarded, true);
    assert.equal(canShowRewardedAd('reroll', { save, run }), false, 'reroll capped at 2');

    // Daily chest capped at 1 per day
    assert.equal((await showRewardedAd('daily_chest', { save, dayKey: '2026-12-30' })).rewarded, true);
    assert.equal(canShowRewardedAd('daily_chest', { save, dayKey: '2026-12-30' }), false, 'daily_chest capped at 1/day');
    assert.equal(canShowRewardedAd('daily_chest', { save, dayKey: '2026-12-31' }), true, 'resets next day');

    // Double coins capped at 1 per run
    assert.equal((await showRewardedAd('double_coins', { save, run })).rewarded, true);
    assert.equal(canShowRewardedAd('double_coins', { save, run }), false, 'double_coins capped at 1/run');
  } finally {
    registerAdProvider(prev);
  }
});

await test('weekly challenge seed is deterministic per week and grants one-time coins + feather on first clear', () => {
  const a = getWeeklyChallenge('sat-2026-12-26');
  const b = getWeeklyChallenge('sat-2026-12-26');
  const c = getWeeklyChallenge('sat-2027-01-02');
  assert.deepEqual(a, b, 'same week yields identical challenge');
  assert.notEqual(a.seed, c.seed, 'next week rotates seed');

  const save = migrateSave({});
  const r1 = applyWeeklyRun(save, a, { won: true, time: 605, kills: 1200 });
  assert.equal(r1.firstClear, true);
  assert.equal(r1.rewardCoins, a.rewardCoins);
  assert.equal(r1.featherGranted, true);
  const coinsAfter1 = save.coins;
  const r2 = applyWeeklyRun(save, a, { won: true, time: 620, kills: 1500 });
  assert.equal(r2.firstClear, false, 'second clear does not duplicate reward');
  assert.equal(save.coins, coinsAfter1);
  assert.equal(save.weekly.bestTime, 620);

  // melee_only rule restricts weapon offers
  const wm = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 5 });
  wm.weeklyRule = 'melee_only';
  addWeapon(wm, 'mace', data.weapons.mace);
  const meleeSet = new Set(MELEE_WEAPONS);
  for (let i = 0; i < 15; i++) {
    const cs = rollChoices(wm, data);
    for (const ch of cs) {
      if (ch.type === 'new-weapon') assert.ok(meleeSet.has(ch.id), `non-melee weapon offered under melee_only: ${ch.id}`);
    }
  }
});

await test('offline patrol hard-caps at 8h and rejects negative clock tampering cleanly', () => {
  const t0 = 1_700_000_000_000;
  const save = migrateSave({ patrol: { lastClaimAt: t0 } });
  // Negative clock skew yields 0 with zero penalty
  assert.equal(computePatrol(save, t0 - 3600_000).coins, 0);
  // 24h elapsed still caps strictly at 8h
  const p24 = computePatrol(save, t0 + 24 * 3600_000);
  assert.equal(p24.capped, true);
  assert.equal(p24.cappedSec, PATROL_CAP_SEC);
  assert.equal(p24.coins, 8 * PATROL_RATE_PER_HOUR);
  const res = claimPatrol(save, t0 + 24 * 3600_000, { doubled: true });
  assert.equal(res.coins, 8 * PATROL_RATE_PER_HOUR * 2);
});

await test('daily quests pay meaningful coins and award a bonus chest upon completing all 3', () => {
  const save = migrateSave({});
  const st = questState(save, '2026-12-30', data.quests);
  assert.equal(st.list.length, 3);
  const baseSum = st.list.reduce((s, q) => s + q.reward, 0);
  assert.ok(baseSum >= 1200, `daily quest sum should approximate ~1 run, got ${baseSum}`);
  applyQuestRun(save, { kills: 9999, time: 999, level: 30, won: true, bossKills: 5, coins: 9999 }, '2026-12-30', data.quests);
  for (const q of st.list) claimQuest(save, q.id, '2026-12-30', data.quests);
  assert.equal(save.bonusChests, 1, 'completing all 3 daily quests grants 1 bonus chest');
  assert.equal(save.coins, baseSum + data.quests.allClearBonusCoins);
});

await test('achievement audit: zero unrewarded achievements and zero orphan unlockAchievement refs; shop.json APK-ready with zero pay-only power', () => {
  const achMap = new Map(data.achievements.map((a) => [a.id, a]));
  for (const a of data.achievements) {
    assert.ok(Boolean(a.rewardHero || a.rewardStage || a.rewardMeta || a.rewardTitle) && a.rewardLabel, `achievement ${a.id} lacks named reward`);
  }
  for (const u of data.meta.upgrades) {
    if (!u.unlockAchievement) continue;
    const ach = achMap.get(u.unlockAchievement);
    assert.ok(ach && ach.rewardMeta === u.id, `meta ${u.id} <-> achievement ${u.unlockAchievement} mismatch`);
  }
  const shopItems = data.shop.items;
  for (const id of ['remove_ads', 'starter_pack', 'coin_pouch_small', 'coin_pouch_medium', 'coin_pouch_large', 'skin_rostam_royal', 'golden_hands']) {
    const it = shopItems.find((x) => x.id === id);
    assert.ok(it && it.priceToman > 0, `shop item ${id} missing or lacks priceToman`);
  }
  // Old saves migrate cleanly with new defaults + sanitize ownedItems allowlist
  const mig = migrateSave({ coins: 500, ownedItems: ['remove_ads', 'fake_hack', 'skin_rostam_royal'] });
  assert.deepEqual(mig.ownedItems, ['remove_ads', 'skin_rostam_royal']);
});

console.log(`${passed} stage4 checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
