// Campaign Phase 2 tests («قیام کاوه» + «آرش کمانگیر»).
// Verifies forge protection, Derafsh aura escort, Fereydun companion, Zahhak 20% chaining phase,
// border directional defense, Damavand ascent + rest points + sandstorm, Arash final shot charge,
// story rewards (Derafsh banner, Atash-e Kaveh arcana, Kaman-e Arash relic), free-hero mode, and save migration.
// Pure Node, zero DOM dependencies.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { migrateSave } from '../web/src/core/save.js';
import { createWorld, spawnEnemy, damageEnemy, killEnemy } from '../web/src/game/world.js';
import { stepWorld } from '../web/src/game/step.js';
import { updateWaves } from '../web/src/game/waves.js';
import { rollArcanaChoices } from '../web/src/game/arcana.js';
import {
  GOAL_TYPES,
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
  getUnlockedCampaignRewards,
  hasCampaignReward,
} from '../web/src/game/dastan.js';
import { makeRng } from '../web/src/core/engine.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: {
    rostam: j('heroes/rostam.json'),
    kaveh: j('heroes/kaveh.json'),
    arash: j('heroes/arash.json'),
  },
  weapons: {
    mace: j('weapons/mace.json'),
    bow: j('weapons/bow.json'),
    kaveh_axe: j('weapons/kaveh_axe.json'),
  },
  enemies: {
    div_light: j('enemies/div_light.json'),
    div_heavy: j('enemies/div_heavy.json'),
    div_archer: j('enemies/div_archer.json'),
    div_shield: j('enemies/div_shield.json'),
    div_stalker: j('enemies/div_stalker.json'),
    chain_guard: j('enemies/chain_guard.json'),
    snake_mage: j('enemies/snake_mage.json'),
  },
  bosses: {
    zahhak: j('bosses/zahhak.json'),
    div_sepid: j('bosses/div_sepid.json'),
  },
  stages: {
    damavand: j('stages/damavand.json'),
    damavand_peak: j('stages/damavand_peak.json'),
  },
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
  arcana: j('arcana.json'),
  dastan: j('dastan.json'),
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

function makeStoryWorld(storyId, khanIndex, opts = {}) {
  const story = getStory(data.dastan, storyId);
  const khan = getKhan(data.dastan, storyId, khanIndex);
  const hero = data.heroes[story.hero];
  const stage = data.stages[story.stage];
  const w = createWorld({
    hero,
    waves: buildCampaignWaves(khan),
    upgrades: data.upgrades,
    meta: capCampaignMeta(opts.meta || {}),
    weapons: data.weapons,
    stage,
    seed: opts.seed || 77,
    arcanaEnabled: true,
    unlockedCampaignArcana: opts.unlockedCampaignArcana || [],
    campaignRelics: opts.campaignRelics || [],
  });
  initCampaignWorld(w, story, khan, data);
  return { w, story, khan };
}

test('Kaveh Uprising (4 khans) and Arash Archer (3 khans) schemas, verseVerify flags, and Kasraei exclusion', () => {
  const raw = readFileSync(new URL('dastan.json', root), 'utf8');
  assert.ok(!raw.includes('منم آرش'), 'must never attribute Siavash Kasraei verse to Ferdowsi');

  const ku = getStory(data.dastan, 'kaveh_uprising');
  assert.equal(ku.enabled, true);
  assert.equal(ku.hero, 'kaveh');
  assert.equal(ku.stage, 'damavand');
  assert.equal(ku.khans.length, 4);
  assert.equal(ku.khans[0].startVerse[0], 'خروشید و برجست لرزان ز جای');
  assert.equal(ku.khans[0].startVerse[1], 'بدراند پیراهن از تن به پای');

  const ar = getStory(data.dastan, 'arash_archer');
  assert.equal(ar.enabled, true);
  assert.equal(ar.hero, 'arash');
  assert.equal(ar.stage, 'damavand_peak');
  assert.equal(ar.khans.length, 3);

  for (const st of [ku, ar]) {
    for (const k of st.khans) {
      assert.ok(GOAL_TYPES.includes(k.goalType), `${k.id} valid goalType`);
      assert.equal(k.verseVerify, true, `${k.id} must carry verseVerify: true`);
      assert.equal(k.startVerse.length, 2);
      assert.equal(k.endVerse.length, 2);
    }
  }
});

test('Kaveh Khan 1 (protect_forge): enemy attacks damage forge, 0 HP loses, timer survival wins', () => {
  const { w: wLose } = makeStoryWorld('kaveh_uprising', 0);
  assert.ok(wLose.campaign.forge && wLose.campaign.forge.hp > 0);
  wLose.campaign.forge.hp = 5;
  spawnEnemy(wLose, data.enemies.chain_guard, wLose.campaign.forge.x, wLose.campaign.forge.y);
  updateCampaign(wLose, 0.1, data);
  assert.equal(wLose.over, true);
  assert.equal(wLose.won, false, 'forge destruction fails Khan 1');

  const { w: wWin } = makeStoryWorld('kaveh_uprising', 0);
  wWin.time = wWin.campaign.durationSec + 0.1;
  updateCampaign(wWin, 0.1, data);
  assert.equal(wWin.over, true);
  assert.equal(wWin.won, true, 'surviving full duration with forge intact wins Khan 1');
});

test('Kaveh Khan 2 (Derafsh aura escort) and Khan 3 (Fereydun companion + commander waves + climb)', () => {
  const { w: w2 } = makeStoryWorld('kaveh_uprising', 1);
  assert.equal(w2.campaign.escort.bannerAura, true);
  const nearFoe = spawnEnemy(w2, data.enemies.div_light, w2.campaign.escort.x + 60, w2.campaign.escort.y);
  updateCampaign(w2, 0.1, data);
  assert.ok(nearFoe.slowTimer > 0, 'Derafsh golden aura slows nearby demons');
  assert.ok(w2.minimapPois.some((p) => p.id === 'camp_escort' && p.color === '#f5c15d'), 'Derafsh banner shows golden POI on minimap');
  w2.campaign.escort.x = w2.campaign.camp.x;
  w2.campaign.escort.y = w2.campaign.camp.y;
  updateCampaign(w2, 0.1, data);
  assert.equal(w2.won, true, 'escorting banner-bearer to city square wins Khan 2');

  const { w: w3 } = makeStoryWorld('kaveh_uprising', 2);
  assert.ok(w3.campaign.companion && w3.campaign.companion.name === 'فریدون');
  const foe3 = spawnEnemy(w3, data.enemies.chain_guard, w3.campaign.companion.x, w3.campaign.companion.y);
  const hpBefore = foe3.hp;
  w3.campaign.companion.hp = 4;
  updateCampaign(w3, 0.1, data);
  assert.ok(foe3.hp < hpBefore, 'Fereydun deals damage to nearby foes');
  assert.equal(w3.campaign.companion.down, true, 'Fereydun retreats at 0 HP');
  assert.equal(w3.over, false, 'Fereydun retreat does not fail Khan 3');
  w3.campaign.commanderWaveTimer = 0.05;
  updateCampaign(w3, 0.1, data);
  assert.ok(w3.enemies.some((e) => Array.isArray(e.affixes) && e.affixes.includes('commander')), 'Khan 3 spawns commander elite wave');
  w3.hero.x = w3.campaign.camp.x;
  w3.hero.y = w3.campaign.camp.y;
  updateCampaign(w3, 0.1, data);
  assert.equal(w3.won, true, 'reaching Damavand foothills wins Khan 3');
});

test('Kaveh Khan 4 (Zahhak chaining): clamps at 20% HP (not killed), 20s in chain circle binds Zahhak', () => {
  const { w } = makeStoryWorld('kaveh_uprising', 3);
  w.time = 82;
  updateCampaign(w, 0.1, data);
  assert.equal(w.campaign.bossSpawned, true);
  const z = w.campaign.bossEntity;
  assert.equal(z.id, 'zahhak');
  assert.equal(z.chainable, true);

  // Huge hit must clamp Zahhak at 20% HP instead of killing him
  damageEnemy(w, z, z.maxHp * 10, data, w.hero.x, w.hero.y, 0);
  assert.equal(z.dead, undefined, 'Zahhak is not killed in Khan 4');
  assert.equal(z.hp, z.chainHpFloor, 'Zahhak HP clamps at 20% chain threshold');

  updateCampaign(w, 0.1, data);
  assert.ok(w.campaign.chainPhase && w.campaign.chainPhase.active, 'chaining phase starts at 20% HP');
  assert.equal(z.chainLocked, true, 'Zahhak is pinned in place during chaining');

  // Outside circle does not advance timer; inside circle advances to 20s and wins
  w.hero.x = w.campaign.chainPhase.x + 400;
  w.hero.y = w.campaign.chainPhase.y;
  updateCampaign(w, 5.0, data);
  assert.equal(w.campaign.chainPhase.timer, 0, 'leaving chain circle pauses progress');
  assert.equal(w.won, false);

  w.hero.x = w.campaign.chainPhase.x;
  w.hero.y = w.campaign.chainPhase.y;
  updateCampaign(w, 10.0, data);
  assert.equal(w.campaign.chainPhase.timer, 10);
  assert.equal(w.won, false);
  updateCampaign(w, 10.5, data);
  assert.equal(w.won, true, 'holding chain circle 20s chains Zahhak and wins');
});

test('Arash Khan 1 (border defense), Khan 2 (climb + sandstorm + rest points), and Khan 3 (charge pauses, never resets)', () => {
  // Khan 1: directional waves + hold position pause on extended exit
  const { w: w1 } = makeStoryWorld('arash_archer', 0);
  const rng = makeRng(11);
  updateWaves(w1, 0.2, data, rng);
  const eastCount = w1.enemies.filter((e) => e.x > w1.hero.x + 120).length;
  assert.ok(eastCount >= Math.floor(w1.enemies.length * 0.5), `directional waves predominantly spawn from assault side (${eastCount}/${w1.enemies.length})`);

  // Inside post advances defense timer
  w1.hero.x = 0; w1.hero.y = 0;
  updateCampaign(w1, 10.0, data);
  const tAfterIn = w1.campaign.post.defendTimer;
  assert.equal(tAfterIn, 10.0);
  // Stepping out longer than outGraceSec pauses defense timer
  w1.hero.x = 400; w1.hero.y = 0;
  updateCampaign(w1, 3.0, data);
  assert.equal(w1.campaign.post.paused, true, 'extended exit pauses border defense timer');
  const tPaused = w1.campaign.post.defendTimer;
  updateCampaign(w1, 5.0, data);
  assert.equal(w1.campaign.post.defendTimer, tPaused, 'timer stays paused while outside post');
  // Returning resumes and finishes victory
  w1.hero.x = 0; w1.hero.y = 0;
  updateCampaign(w1, 110.0, data);
  assert.equal(w1.won, true, 'holding border post for full duration wins Arash Khan 1');

  // Khan 2: periodic sandstorm + rest sanctuaries heal + summit reach wins
  const { w: w2 } = makeStoryWorld('arash_archer', 1);
  assert.equal(w2.campaign.restPoints.length, 3, 'Khan 2 places 3 rest sanctuaries along ascent');
  w2.campaign.sandstormTimer = 0.05;
  updateCampaign(w2, 0.1, data);
  assert.equal(w2.hazard?.kind, 'sandstorm', 'Khan 2 triggers periodic mountain sandstorm');
  const rp = w2.campaign.restPoints[0];
  w2.hero.hp = 40;
  w2.hero.x = rp.x; w2.hero.y = rp.y;
  updateCampaign(w2, rp.holdGoal + 0.1, data);
  assert.equal(rp.used, true);
  assert.ok(w2.hero.hp > 40, 'rest point restores hero HP');
  w2.hero.x = w2.campaign.camp.x; w2.hero.y = w2.campaign.camp.y;
  updateCampaign(w2, 0.1, data);
  assert.equal(w2.won, true, 'reaching summit wins Arash Khan 2');

  // Khan 3: summit arrow charge pauses outside circle without resetting; fires final shot at 100%
  const { w: w3 } = makeStoryWorld('arash_archer', 2);
  w3.hero.x = 0; w3.hero.y = 0;
  updateCampaign(w3, 30.0, data);
  assert.equal(w3.campaign.chargeCircle.chargeTimer, 30);
  w3.hero.x = 400; w3.hero.y = 0;
  updateCampaign(w3, 10.0, data);
  assert.equal(w3.campaign.chargeCircle.paused, true);
  assert.equal(w3.campaign.chargeCircle.chargeTimer, 30, 'exiting summit circle pauses charge without resetting');
  w3.hero.x = 0; w3.hero.y = 0;
  updateCampaign(w3, 55.0, data);
  assert.equal(w3.campaign.chargeCircle.fired, true);
  assert.ok(w3.arashBeams.length > 0, 'final arrow launches Arash beam');
  assert.equal(w3.won, true, '100% charge fires final arrow and wins Arash Khan 3');
});

test('Story rewards (Derafsh banner, Atash-e Kaveh fire trail, Kaman-e Arash boss beam), free hero, and save migration', () => {
  const save = migrateSave({
    coins: 100,
    campaign: {
      clearedKhans: { haft_khan: ['hk_1'] },
      unlockedRewards: ['derafsh_home_banner', 'bogus_reward'],
    },
  });
  assert.deepEqual(save.campaign.clearedKhans.haft_khan, ['hk_1'], 'existing Haft Khan progress preserved');
  assert.deepEqual(save.campaign.unlockedRewards, ['derafsh_home_banner'], 'invalid rewards stripped on migration');

  // Fresh save completes Kaveh Uprising -> unlocks derafsh_home_banner, atash_kaveh, free hero, 1500 coins, codex verses
  const fresh = migrateSave({ coins: 50 });
  assert.equal(hasCampaignReward(fresh, 'derafsh_home_banner'), false);
  assert.equal(isFreeHeroUnlocked(fresh, data.dastan, 'kaveh_uprising'), false);
  for (let i = 0; i < 4; i++) {
    assert.equal(isKhanUnlocked(fresh, data.dastan, 'kaveh_uprising', i), true);
    const { w } = makeStoryWorld('kaveh_uprising', i);
    w.won = true;
    recordCampaignOutcome(fresh, w, data.dastan);
  }
  assert.equal(isStoryCompleted(fresh, data.dastan, 'kaveh_uprising'), true);
  assert.equal(isFreeHeroUnlocked(fresh, data.dastan, 'kaveh_uprising'), true);
  assert.equal(hasCampaignReward(fresh, 'derafsh_home_banner'), true);
  assert.ok(getUnlockedCampaignArcana(fresh).includes('atash_kaveh'));
  assert.equal(fresh.coins, 1550);
  assert.ok(fresh.campaign.verses.ku_1 && fresh.campaign.verses.ku_4, 'Kaveh verses recorded in codex');

  // Atash-e Kaveh Arcana rolls when unlocked and drops burning pools while hero moves
  const wArc = createWorld({
    hero: data.heroes.kaveh,
    waves: data.waves,
    upgrades: data.upgrades,
    meta: {},
    weapons: data.weapons,
    unlockedCampaignArcana: getUnlockedCampaignArcana(fresh),
  });
  assert.ok(rollArcanaChoices(wArc, data, 30).some((c) => c.id === 'atash_kaveh'), 'atash_kaveh rolls once unlocked');
  wArc.arcana = ['atash_kaveh'];
  for (let i = 0; i < 15; i++) {
    stepWorld(wArc, 0.05, data, { active: true, x: wArc.hero.x + 120, y: wArc.hero.y, keys: null });
  }
  assert.ok(wArc.firePools.length > 0, 'atash_kaveh leaves fire trail behind moving hero');

  // Completing Arash Archer unlocks kaman_arash_relic, free hero, 1500 coins, codex verses
  const coinsMid = fresh.coins;
  for (let i = 0; i < 3; i++) {
    const { w } = makeStoryWorld('arash_archer', i);
    w.won = true;
    recordCampaignOutcome(fresh, w, data.dastan);
  }
  assert.equal(isStoryCompleted(fresh, data.dastan, 'arash_archer'), true);
  assert.equal(isFreeHeroUnlocked(fresh, data.dastan, 'arash_archer'), true);
  assert.equal(hasCampaignReward(fresh, 'kaman_arash_relic'), true);
  assert.equal(fresh.coins, coinsMid + 1500);
  assert.ok(fresh.campaign.verses.ar_1 && fresh.campaign.verses.ar_3, 'Arash verses recorded in codex');

  // Kaman-e Arash relic fires celebratory beam on Free Play boss kills (visual only)
  const wFree = createWorld({
    hero: data.heroes.rostam,
    waves: data.waves,
    upgrades: data.upgrades,
    meta: {},
    weapons: data.weapons,
    campaignRelics: getUnlockedCampaignRewards(fresh),
  });
  const boss = spawnEnemy(wFree, data.bosses.div_sepid, 160, 0);
  killEnemy(wFree, boss, data, 1, 0, 1.5);
  assert.ok(wFree.arashBeams.length > 0, 'kaman_arash_relic spawns visual Arash beam on Free Play boss kill');
  assert.ok(wFree.events.some((ev) => ev.type === 'arashFinisher'), 'emits arashFinisher event');
});

console.log(`${passed} dastan-phase2 checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
