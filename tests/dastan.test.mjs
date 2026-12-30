// Campaign Phase 1 tests («داستان‌های شاهنامه» + «هفت‌خوان رستم»).
// Pure Node, zero DOM dependencies.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { migrateSave } from '../web/src/core/save.js';
import { createWorld, spawnEnemy, damageEnemy, heroMods } from '../web/src/game/world.js';
import { rollArcanaChoices } from '../web/src/game/arcana.js';
import { commitRunResult, createRunContext } from '../web/src/game/run-commit.js';
import {
  GOAL_TYPES,
  CAMPAIGN_META_RANK_CAP,
  capCampaignMeta,
  getStory,
  getKhan,
  isKhanUnlocked,
  isStoryCompleted,
  isFreeHeroUnlocked,
  buildCampaignWaves,
  initCampaignWorld,
  updateCampaign,
  recordCampaignOutcome,
  getUnlockedCampaignArcana,
} from '../web/src/game/dastan.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json'), kaveh: j('heroes/kaveh.json') },
  weapons: { mace: j('weapons/mace.json'), bow: j('weapons/bow.json') },
  enemies: {
    div_light: j('enemies/div_light.json'),
    div_heavy: j('enemies/div_heavy.json'),
    div_forest: j('enemies/div_forest.json'),
    div_stalker: j('enemies/div_stalker.json'),
    div_archer: j('enemies/div_archer.json'),
    div_shield: j('enemies/div_shield.json'),
    div_bomber: j('enemies/div_bomber.json'),
    spider_black: j('enemies/spider_black.json'),
  },
  bosses: {
    arzhang_div: j('bosses/arzhang_div.json'),
    div_sepid: j('bosses/div_sepid.json'),
    desert_dragon: j('bosses/desert_dragon.json'),
    ifrit_mirage: j('bosses/ifrit_mirage.json'),
  },
  stages: { mazandaran: j('stages/mazandaran.json') },
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
  arcana: j('arcana.json'),
  dastan: j('dastan.json'),
  achievements: j('achievements.json'),
  quests: j('quests.json'),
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

function makeCampWorld(khanIndex, opts = {}) {
  const story = getStory(data.dastan, 'haft_khan');
  const khan = getKhan(data.dastan, 'haft_khan', khanIndex);
  const w = createWorld({
    hero: data.heroes.rostam,
    waves: buildCampaignWaves(khan),
    upgrades: data.upgrades,
    meta: capCampaignMeta(opts.meta || {}),
    weapons: data.weapons,
    stage: data.stages.mazandaran,
    seed: opts.seed || 101,
    arcanaEnabled: true,
    unlockedCampaignArcana: opts.unlockedCampaignArcana || [],
  });
  initCampaignWorld(w, story, khan, data);
  return { w, story, khan };
}

test('dastan.json has 6 stories (haft_khan enabled with 7 khans, remaining coming soon) and valid verses', () => {
  const stories = data.dastan.stories;
  assert.equal(stories.length, 6);
  const hk = getStory(data.dastan, 'haft_khan');
  assert.equal(hk.enabled, true);
  assert.equal(hk.hero, 'rostam');
  assert.equal(hk.stage, 'mazandaran');
  assert.equal(hk.khans.length, 7);
  assert.equal(stories.filter((s) => !s.enabled && s.comingSoon).length, 3);
  const rawTxt = readFileSync(new URL('dastan.json', root), 'utf8');
  assert.ok(!rawTxt.includes('منم آرش'), 'must not misattribute Siavash Kasraei verse to Ferdowsi');
  for (const k of hk.khans) {
    assert.ok(GOAL_TYPES.includes(k.goalType), `${k.id} valid goalType`);
    assert.ok(k.durationSec >= 300 && k.durationSec <= 480, `${k.id} duration 5..8m`);
    assert.equal(k.startVerse.length, 2);
    assert.equal(k.endVerse.length, 2);
    assert.ok(k.startVerse[0].length > 5 && k.endVerse[1].length > 5);
  }
});

test('progression, defeat retry preservation, sequential locks, free-hero unlock, gorz_sam arcana, and save migration', () => {
  const dirty = migrateSave({
    coins: 200,
    campaign: {
      clearedKhans: { haft_khan: ['hk_1', 'hk_1'], bad_story: ['x'] },
      completedStories: ['bad'],
      unlockedArcana: ['gorz_sam', 'fake_arcana'],
      verses: { __proto__: {}, hk_1: { title: 't', startVerse: ['a', 'b'], endVerse: ['c', 'd'] } },
    },
  });
  assert.deepEqual(dirty.campaign.clearedKhans.haft_khan, ['hk_1']);
  assert.equal(dirty.campaign.clearedKhans.bad_story, undefined);
  assert.deepEqual(dirty.campaign.unlockedArcana, ['gorz_sam']);

  // Fresh save: only Khan 0 open; defeat on Khan 1 keeps Khan 0 cleared
  const save = migrateSave({ coins: 100 });
  assert.equal(isKhanUnlocked(save, data.dastan, 'haft_khan', 0), true);
  assert.equal(isKhanUnlocked(save, data.dastan, 'haft_khan', 1), false);
  assert.equal(isFreeHeroUnlocked(save, data.dastan, 'haft_khan'), false);

  // gorz_sam locked in Arcana roll before Haft Khan completion
  const wLocked = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, unlockedCampaignArcana: getUnlockedCampaignArcana(save) });
  assert.ok(!rollArcanaChoices(wLocked, data, 20).some((c) => c.id === 'gorz_sam'), 'gorz_sam excluded before story completion');

  // Clear Khan 0 -> Khan 1 unlocks; fail Khan 1 -> Khan 0 stays cleared, Khan 2 stays locked
  const { w: w0 } = makeCampWorld(0);
  w0.won = true;
  commitRunResult(save, createRunContext({ id: 1, world: w0 }), data, { write: () => {} });
  assert.equal(isKhanUnlocked(save, data.dastan, 'haft_khan', 1), true);
  assert.equal(isKhanUnlocked(save, data.dastan, 'haft_khan', 2), false);
  assert.ok(save.campaign.verses.hk_1, 'Khan 1 verse recorded in codex');

  const { w: w1Lose } = makeCampWorld(1);
  w1Lose.won = false;
  recordCampaignOutcome(save, w1Lose, data.dastan);
  assert.equal(isKhanUnlocked(save, data.dastan, 'haft_khan', 1), true, 'failed khan stays retryable');
  assert.equal(isKhanUnlocked(save, data.dastan, 'haft_khan', 2), false);

  // Clear remaining Khans 1..6 -> completes story, unlocks free hero + gorz_sam + 1500 coins
  const coinsBefore = save.coins;
  for (let i = 1; i < 7; i++) {
    const { w } = makeCampWorld(i);
    w.won = true;
    recordCampaignOutcome(save, w, data.dastan);
  }
  assert.equal(isStoryCompleted(save, data.dastan, 'haft_khan'), true);
  assert.equal(isFreeHeroUnlocked(save, data.dastan, 'haft_khan'), true);
  assert.ok(getUnlockedCampaignArcana(save).includes('gorz_sam'));
  assert.equal(save.coins, coinsBefore + 1500);

  // gorz_sam now rolls in Arcana pool and grants +35% dmg, +50% KB, -12% speed
  const wUnlocked = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, unlockedCampaignArcana: getUnlockedCampaignArcana(save) });
  assert.ok(rollArcanaChoices(wUnlocked, data, 20).some((c) => c.id === 'gorz_sam'), 'gorz_sam unlocked in Arcana pool');
  const mBase = heroMods(wUnlocked, data);
  wUnlocked.arcana = ['gorz_sam'];
  const mGorz = heroMods(wUnlocked, data);
  assert.ok(Math.abs(mGorz.damage / mBase.damage - 1.35) < 0.01);
  assert.ok(Math.abs(mGorz.speed / mBase.speed - 0.88) < 0.01);

  // Meta rank cap in campaign
  const capped = capCampaignMeta({ might: 5, vitality: 5, curse: 5, second_weapon: 1, unlock_kaveh: 1 });
  assert.equal(capped.might, CAMPAIGN_META_RANK_CAP);
  assert.equal(capped.curse, undefined);
  assert.equal(capped.second_weapon, 1);
  assert.equal(capped.unlock_kaveh, undefined);
});

test('all 5 goal types work: kill_boss_timed, reach_and_defend, escort, survive_timer, kill_target', () => {
  // 1) kill_boss_timed (Khan 1 Lion)
  const { w: w1 } = makeCampWorld(0);
  w1.time = 80;
  updateCampaign(w1, 0.1, data);
  assert.equal(w1.campaign.bossSpawned, true);
  assert.equal(w1.campaign.bossEntity.def.name, 'شیر ژیان');
  w1.campaign.bossEntity.dead = true; w1.campaign.bossEntity.hp = 0;
  updateCampaign(w1, 0.1, data);
  assert.equal(w1.over, true);
  assert.equal(w1.won, true);

  // 2) reach_and_defend (Khan 2 thirst drain + 30s spring defense)
  const { w: w2 } = makeCampWorld(1);
  const hp0 = w2.hero.hp;
  updateCampaign(w2, 2.0, data);
  assert.ok(w2.hero.hp < hp0, 'thirst drains HP outside spring');
  w2.hero.x = w2.campaign.spring.x;
  w2.hero.y = w2.campaign.spring.y;
  updateCampaign(w2, 31.0, data);
  assert.equal(w2.won, true, 'defending spring for 30s wins Khan 2');

  // 3) escort (Khan 5 Olad arrival wins; Olad death fails)
  const { w: w5Win } = makeCampWorld(4);
  w5Win.hero.x = w5Win.campaign.camp.x; w5Win.hero.y = w5Win.campaign.camp.y;
  w5Win.campaign.escort.x = w5Win.campaign.camp.x; w5Win.campaign.escort.y = w5Win.campaign.camp.y;
  updateCampaign(w5Win, 0.1, data);
  assert.equal(w5Win.won, true, 'Olad reaching camp wins Khan 5');

  const { w: w5Lose } = makeCampWorld(4);
  w5Lose.campaign.escort.hp = 5;
  spawnEnemy(w5Lose, data.enemies.div_heavy, w5Lose.campaign.escort.x, w5Lose.campaign.escort.y);
  updateCampaign(w5Lose, 0.1, data);
  assert.equal(w5Lose.over, true);
  assert.equal(w5Lose.won, false, 'Olad dying fails Khan 5');

  // 4) survive_timer
  const wSurv = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  initCampaignWorld(wSurv, { id: 'haft_khan', title: 't' }, { id: 'surv_t', index: 1, title: 'بقا', goalType: 'survive_timer', durationSec: 120 }, data);
  wSurv.time = 121;
  updateCampaign(wSurv, 0.1, data);
  assert.equal(wSurv.won, true, 'survive_timer wins at durationSec');

  // 5) kill_target (Khan 4 Witch with stealth enemies + permanent fog)
  const { w: w4 } = makeCampWorld(3);
  const farE = spawnEnemy(w4, data.enemies.div_forest, 500, 0);
  const nearE = spawnEnemy(w4, data.enemies.div_forest, 40, 0);
  w4.time = 90;
  updateCampaign(w4, 0.1, data);
  assert.ok(farE.stealthAlpha < 0.2 && nearE.stealthAlpha === 1, 'stealthEnemies cloaks far foes and reveals near foes');
  assert.equal(w4.hazard?.kind, 'fog', 'Khan 4 keeps fog active');
  assert.equal(w4.campaign.bossSpawned, true);
  w4.campaign.bossEntity.dead = true;
  updateCampaign(w4, 0.1, data);
  assert.equal(w4.won, true, 'killing target Witch wins Khan 4');
});

test('Khan 3 Rakhsh & Dragon breath, Khan 6 Commander waves, and Khan 7 Div Sepid Phase 2 (<30% HP)', () => {
  // Khan 3: Rakhsh fights & retreats on 0 HP without ending run; Dragon leaves fire & telegraphs breath
  const { w: w3 } = makeCampWorld(2);
  assert.ok(w3.campaign.rakhsh && !w3.campaign.rakhsh.down);
  const e3 = spawnEnemy(w3, data.enemies.div_heavy, w3.campaign.rakhsh.x, w3.campaign.rakhsh.y);
  e3.hp = 500;
  w3.campaign.rakhsh.hp = 4;
  updateCampaign(w3, 0.1, data);
  assert.equal(w3.campaign.rakhsh.down, true, 'Rakhsh retreats when HP hits 0');
  assert.equal(w3.over, false, 'Rakhsh retreat does not fail Khan 3');
  w3.time = 90;
  updateCampaign(w3, 0.1, data);
  updateCampaign(w3, 6.0, data);
  assert.ok(w3.enemyFirePools.length > 0, 'Dragon drops fire trail');
  assert.ok(w3.campaign.dragonBreathTelegraph !== null, 'Dragon triggers telegraphed directional breath');

  // Khan 6: Commander wave spawns affixed elite
  const { w: w6 } = makeCampWorld(5);
  w6.campaign.commanderWaveTimer = 0.05;
  updateCampaign(w6, 0.1, data);
  assert.ok(w6.enemies.some((e) => Array.isArray(e.affixes) && e.affixes.includes('commander')), 'Khan 6 spawns commander elite');

  // Khan 7: Div Sepid Phase 2 triggers below 30% HP with higher speed and summons
  const { w: w7 } = makeCampWorld(6);
  w7.time = 105;
  updateCampaign(w7, 0.1, data);
  const ds = w7.campaign.bossEntity;
  const spdBefore = ds.speed;
  ds.hp = Math.floor(ds.maxHp * 0.25);
  updateCampaign(w7, 0.1, data);
  assert.equal(w7.campaign.bossPhase2Done, true, 'Div Sepid enters Phase 2 below 30% HP');
  assert.ok(ds.speed > spdBefore * 1.25 && ds.summon, 'Phase 2 boosts speed and adds summons');
});

console.log(`${passed} dastan checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
