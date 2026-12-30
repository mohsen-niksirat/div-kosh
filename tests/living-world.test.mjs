// Stage 7 tests: Destructible Props, Periodic Stage Environmental Hazards, and Affix Elites.
// Pure Node, zero DOM dependencies.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeRng } from '../web/src/core/engine.js';
import { migrateSave } from '../web/src/core/save.js';
import { sfx } from '../web/src/core/audio.js';
import { createWorld, spawnEnemy, damageEnemy, killEnemy, addXpPickup } from '../web/src/game/world.js';
import { moveHero } from '../web/src/game/hero.js';
import { updateEnemies } from '../web/src/game/enemies.js';
import {
  MAX_ACTIVE_PROPS,
  PROP_KINDS,
  PROP_DROP_TABLE,
  generateChunkDestructibles,
  syncActiveProps,
  breakProp,
  rollPropDrop,
  updateProps,
} from '../web/src/game/props.js';
import {
  HAZARD_MIN_INTERVAL,
  HAZARD_MAX_INTERVAL,
  HAZARD_HERO_DMG_CAP,
  nextHazardInterval,
  startHazard,
  updateHazards,
  isOnIcePatch,
} from '../web/src/game/hazards.js';
import {
  AFFIX_START_SEC,
  AFFIX_IDS,
  affixChances,
  rollAffixes,
  applyAffixesToEnemy,
  updateAffixes,
} from '../web/src/game/affixes.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: { mace: j('weapons/mace.json'), bow: j('weapons/bow.json') },
  enemies: {
    div_light: j('enemies/div_light.json'),
    div_heavy: j('enemies/div_heavy.json'),
  },
  bosses: { div_sepid: j('bosses/div_sepid.json'), akvan: j('bosses/akvan.json') },
  stages: Object.fromEntries(
    ['mazandaran', 'desert', 'glacier', 'damavand', 'damavand_peak'].map((id) => [id, j(`stages/${id}.json`)])
  ),
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
  chests: j('chests.json'),
  drops: j('drops.json'),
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

function makeWorld(opts = {}) {
  return createWorld({
    hero: data.heroes.rostam,
    waves: data.waves,
    upgrades: data.upgrades,
    meta: opts.meta || {},
    weapons: data.weapons,
    seed: opts.seed || 777,
    stage: data.stages[opts.stage || 'mazandaran'],
    difficulty: opts.difficulty || 1,
    settings: opts.settings || { envHazards: true, damageNumbers: true, screenShake: true, lowHpFx: true, minimap: true },
  });
}

test('destructible props are deterministic per chunk, stage-specific, stay broken across revisits, and cap active count', () => {
  const a1 = generateChunkDestructibles('desert', 2, -3, 123);
  const a2 = generateChunkDestructibles('desert', 2, -3, 123);
  assert.deepEqual(a1, a2, 'same stage+chunk+seed gives identical props');

  // Verify stage-specific prop ids appear across chunks
  const expectedStageKind = {
    mazandaran: 'dry_trunk',
    desert: 'desert_amphora',
    glacier: 'ice_crystal',
    damavand: 'lava_rock',
    damavand_peak: 'lava_rock',
  };
  for (const [sid, special] of Object.entries(expectedStageKind)) {
    const seen = new Set();
    for (let cx = -4; cx <= 4; cx++) {
      for (let cy = -4; cy <= 4; cy++) {
        for (const p of generateChunkDestructibles(sid, cx, cy, 42)) seen.add(p.kind);
      }
    }
    assert.ok(seen.has('clay_jar') && seen.has('wood_crate'), `${sid} includes clay_jar & wood_crate`);
    assert.ok(seen.has(special), `${sid} includes ${special}`);
    assert.ok(PROP_KINDS[special], `${special} defined in PROP_KINDS`);
  }

  // Broken props stay broken after walking away and coming back; active cap enforced
  const w = makeWorld({ stage: 'glacier', seed: 99 });
  const list = syncActiveProps(w, 735);
  assert.ok(list.length > 0 && list.length <= MAX_ACTIVE_PROPS);
  const victim = list[0];
  breakProp(w, victim, data, makeRng(1));
  assert.equal(w.brokenProps.has(victim.key), true);

  w.hero.x = 5000; w.hero.y = 5000;
  syncActiveProps(w, 735);
  w.hero.x = 0; w.hero.y = 0;
  const returned = syncActiveProps(w, 735);
  assert.ok(!returned.some((p) => p.key === victim.key), 'broken prop never respawns in same run');
  assert.equal(returned.length <= MAX_ACTIVE_PROPS, true);
  assert.equal(breakProp(w, victim, data, makeRng(2)), null, 'cannot double-break same prop');
});

test('props break from player weapons ONLY (not enemy contact), and drop rates stay secondary income', () => {
  const w = makeWorld({ stage: 'desert', seed: 55 });
  const active = syncActiveProps(w, 735);
  const target = active[0];
  assert.ok(target, 'spawned destructible prop exists');

  // Enemy sitting directly on prop must NOT break it
  spawnEnemy(w, data.enemies.div_light, target.x, target.y);
  const brokeByEnemy = updateProps(w, data);
  assert.equal(brokeByEnemy, 0, 'enemy contact never breaks props');

  // Friendly bullet breaks prop without wasting pierce
  w.bullets.push({ x: target.x, y: target.y, vx: 100, vy: 0, r: 6, life: 1, pierce: 1, hostile: false });
  const brokeByPlayer = updateProps(w, data);
  assert.equal(brokeByPlayer, 1, 'friendly weapon breaks prop');
  assert.equal(w.bullets[0].pierce, 1, 'breaking prop preserves projectile pierce');

  // Drop table statistical check across 5,000 rolls (~48% coin, ~22% xp, ~10% heal, ~4% magnet, ~1% chest, ~15% none)
  assert.ok(PROP_DROP_TABLE.length === 6);
  const rng = makeRng(2026);
  const counts = { coin: 0, xp: 0, heal: 0, magnet: 0, chest: 0, none: 0 };
  const N = 5000;
  for (let i = 0; i < N; i++) counts[rollPropDrop(rng)]++;
  assert.ok(counts.coin / N > 0.42 && counts.coin / N < 0.54, `coin rate ~48%, got ${(counts.coin / N).toFixed(3)}`);
  assert.ok(counts.xp / N > 0.17 && counts.xp / N < 0.27, `xp rate ~22%, got ${(counts.xp / N).toFixed(3)}`);
  assert.ok(counts.heal / N > 0.06 && counts.heal / N < 0.14, `heal rate ~10%, got ${(counts.heal / N).toFixed(3)}`);
  assert.ok(counts.magnet / N > 0.02 && counts.magnet / N < 0.07, `magnet rate ~4%, got ${(counts.magnet / N).toFixed(3)}`);
  assert.ok(counts.chest / N < 0.025, `chest rate rare ~1%, got ${(counts.chest / N).toFixed(3)}`);
  // Expected base coins/run for 20 props broken: ~57.6 coins (~3.7% of 1574 median)
  const expectedPer20 = (counts.coin / N) * 6 * 20;
  console.log(`info - propRates coin=${(counts.coin / N * 100).toFixed(1)}% xp=${(counts.xp / N * 100).toFixed(1)}% heal=${(counts.heal / N * 100).toFixed(1)}% magnet=${(counts.magnet / N * 100).toFixed(1)}% chest=${(counts.chest / N * 100).toFixed(2)}% expectedCoinsPer20Props=${expectedPer20.toFixed(1)}`);
  assert.ok(expectedPer20 < 120, 'prop income stays secondary to demon kills');

  assert.doesNotThrow(() => sfx.propBreak('clay'));
  assert.doesNotThrow(() => sfx.propBreak('wood'));
  assert.doesNotThrow(() => sfx.propBreak('ice'));
  assert.doesNotThrow(() => sfx.propBreak('stone'));
  assert.doesNotThrow(() => sfx.hazardWarn());
});

test('environmental hazards schedule every 45..75s, warn first, respect toggle, and cap hero dmg', () => {
  const rng = makeRng(11);
  for (let i = 0; i < 50; i++) {
    const iv = nextHazardInterval(rng);
    assert.ok(iv >= HAZARD_MIN_INTERVAL && iv <= HAZARD_MAX_INTERVAL, `interval ${iv} out of range`);
  }

  // Disabled via pause toggle + save sanitization
  const dirtySave = migrateSave({ settings: { envHazards: false } });
  assert.equal(dirtySave.settings.envHazards, false);
  assert.equal(migrateSave({ settings: { envHazards: 'yes' } }).settings.envHazards, true);
  const wOff = makeWorld({ stage: 'damavand', settings: { envHazards: false } });
  startHazard(wOff, 'damavand', makeRng(1));
  updateHazards(wOff, 0.1, data);
  assert.equal(wOff.hazard, null, 'envHazards=false clears hazard');

  // Mazandaran fog slows enemies during active phase
  const wFog = makeWorld({ stage: 'mazandaran' });
  const hzFog = startHazard(wFog, 'mazandaran', makeRng(1));
  assert.equal(hzFog.phase, 'warning');
  updateHazards(wFog, 3.0, data);
  assert.equal(wFog.hazard.phase, 'active');
  assert.ok(wFog.fogEnemySlow < 0.85, 'fog slows enemies');

  // Desert sandstorm pushes both hero and enemy in wind direction
  const wSand = makeWorld({ stage: 'desert' });
  const enSand = spawnEnemy(wSand, data.enemies.div_light, 80, 0);
  const hzSand = startHazard(wSand, 'desert', makeRng(2));
  hzSand.dirX = 1; hzSand.dirY = 0;
  updateHazards(wSand, 2.6, data);
  const h0 = wSand.hero.x;
  const e0 = enSand.x;
  updateHazards(wSand, 0.5, data);
  assert.ok(wSand.hero.x > h0 + 10, 'sandstorm pushes hero');
  assert.ok(enSand.x > e0 + 10, 'sandstorm pushes enemy');

  // Glacier ice patch lowers acceleration/braking smoothly
  const wIce = makeWorld({ stage: 'glacier' });
  const hzIce = startHazard(wIce, 'glacier', makeRng(3));
  hzIce.patches = [{ x: 0, y: 0, r: 120 }];
  updateHazards(wIce, 2.1, data);
  assert.equal(isOnIcePatch(wIce, 0, 0), true);
  updateHazards(wIce, 0.05, data);
  assert.equal(wIce.hero.onIce, true);
  moveHero(wIce, 0.1, data, { active: false, keys: new Set(['keyd']) });
  const slidingSpeed = wIce.hero.vel;
  assert.ok(slidingSpeed > 0 && slidingSpeed < wIce.hero.speed * 0.7, 'ice lowers initial accel');
  moveHero(wIce, 0.1, data, { active: false, keys: new Set() });
  assert.ok(wIce.hero.vel > 0, 'ice preserves glide momentum after stopping input');

  // Damavand lava fissure warns first, caps hero dmg <= 10, damages lured enemies heavily
  const wLava = makeWorld({ stage: 'damavand' });
  wLava.hero.x = 0; wLava.hero.y = 0; wLava.hero.hp = 100;
  const lured = spawnEnemy(wLava, data.enemies.div_heavy, 5, 5);
  lured.hp = 200;
  const hzLava = startHazard(wLava, 'damavand', makeRng(4));
  hzLava.fissures = [{ x: 0, y: 0, r: 60, erupted: false, enemyHit: false }];
  assert.ok(wLava.events.some((e) => e.type === 'hazardWarning'));
  updateHazards(wLava, 2.6, data);
  assert.ok(100 - wLava.hero.hp <= HAZARD_HERO_DMG_CAP && wLava.hero.hp < 100, 'lava fissure hero dmg capped <= 10');
  assert.ok(lured.hp < 140, 'lava fissure heavily damages enemies lured onto crack');
});

test('all 6 elite affixes gate at min 4, double-affix unlocks at D4+, apply effects, and grant bonus reward', () => {
  assert.equal(AFFIX_IDS.length, 6);
  assert.equal(affixChances(100, 5).one, 0, 'no affixes before minute 4');
  assert.ok(affixChances(AFFIX_START_SEC, 1).one > 0.3);
  assert.equal(affixChances(400, 3).two, 0, 'no double affix below D4');
  assert.ok(affixChances(400, 4).two > 0.2, 'double affix enabled at D4+');
  assert.deepEqual(rollAffixes(120, 5, makeRng(1)), []);

  const mbBase = { ...data.enemies.div_heavy, id: 'miniboss', name: 'پهلوان دیو', miniboss: true, boss: false, hp: 200, speed: 80 };

  // Swift: +40% speed, lower HP
  const w = makeWorld({ stage: 'damavand' });
  w.time = 300;
  const baseE = spawnEnemy(w, mbBase, 0, 0, { noAffix: true });
  const swiftE = spawnEnemy(w, mbBase, 50, 0, { affixes: ['swift'] });
  assert.ok(Math.abs(swiftE.speed / baseE.speed - 1.4) < 0.02, 'swift +40% speed');
  assert.ok(swiftE.maxHp < baseE.maxHp, 'swift lower hp');

  // Armored: full KB immunity + -35% damage + slower
  const armE = spawnEnemy(w, mbBase, 100, 0, { affixes: ['armored'] });
  armE.hp = 500;
  const dealtArm = damageEnemy(w, armE, 100, data, 0, 0, 200, { skipCrit: true });
  assert.equal(armE.kbx, 0, 'armored immune to knockback');
  assert.ok(dealtArm < 75, `armored reduces damage (${dealtArm})`);

  // Splitter: splits into 2 div_light on death + bonus coins + affixKills
  const wSp = makeWorld({ stage: 'damavand' });
  wSp.time = 300;
  wSp.coins = 0;
  const spE = spawnEnemy(wSp, mbBase, 0, 0, { affixes: ['splitter'] });
  killEnemy(wSp, spE, data);
  assert.equal(wSp.affixKills, 1);
  assert.ok(wSp.coins >= 35, `splitter bonus coins awarded (${wSp.coins})`);
  assert.equal(wSp.enemies.filter((e) => e.id === 'div_light').length, 2, 'splitter spawns 2 div_light');

  // Fiery: leaves bounded enemyFirePools
  const wFi = makeWorld({ stage: 'damavand' });
  wFi.time = 300;
  spawnEnemy(wFi, mbBase, 100, 0, { affixes: ['fiery'] });
  updateAffixes(wFi, 0.5, data);
  assert.ok(wFi.enemyFirePools.length >= 1, 'fiery leaves fire trail pool');

  // Magnetic: pulls XP gem and releases it on death
  const wMag = makeWorld({ stage: 'damavand' });
  wMag.time = 300;
  const magE = spawnEnemy(wMag, mbBase, 0, 0, { affixes: ['magnetic'] });
  const gem = addXpPickup(wMag, 10, 0, 15);
  updateAffixes(wMag, 0.1, data);
  assert.equal(gem.taken, true, 'magnetic elite captures nearby gem');
  assert.equal(magE.heldXp, 15);
  killEnemy(wMag, magE, data);
  assert.ok(wMag.pickups.some((p) => !p.taken && p.kind === 'xp' && p.value >= 15), 'magnetic elite releases held xp on death');

  // Commander: speeds up & buffs nearby regular enemies while alive
  const wCmd = makeWorld({ stage: 'damavand' });
  wCmd.time = 300;
  const cmdE = spawnEnemy(wCmd, mbBase, 0, 0, { affixes: ['commander'] });
  const ally = spawnEnemy(wCmd, data.enemies.div_light, 80, 0);
  updateAffixes(wCmd, 0.05, data);
  assert.ok(ally.cmdSpd > 1.2 && ally.cmdDmg > 1.15, 'commander buffs nearby ally');
  cmdE.dead = true;
  updateAffixes(wCmd, 0.05, data);
  assert.equal(ally.cmdSpd, 1, 'commander aura ends on death');
});

console.log(`${passed} living-world checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
