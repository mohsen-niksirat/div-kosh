// Stage 6 tests: Secret Shahnameh Landmarks, Collectible Stage Verses, and Permanent World Relics.
// Pure Node, zero DOM dependencies.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeRng } from '../web/src/core/engine.js';
import { migrateSave } from '../web/src/core/save.js';
import { createWorld, addWeapon, spawnEnemy, damageEnemy, heroMods } from '../web/src/game/world.js';
import { hurtHero } from '../web/src/game/hero.js';
import { arcanaChoiceCount } from '../web/src/game/arcana.js';
import { evolutionHintForChoice } from '../web/src/game/step.js';
import { getMinimapPois } from '../web/src/game/world-map.js';
import { applyRun as applyQuestRun, questState } from '../web/src/game/quests.js';
import { commitRunResult } from '../web/src/game/run-commit.js';
import {
  LANDMARK_COUNT,
  LANDMARK_MIN_DIST,
  LANDMARK_MAX_DIST,
  LANDMARK_MIN_SEPARATION,
  DISCOVER_VIEW_MULT,
  COMPASS_VIEW_MULT,
  SHRINE_HOLD_SEC,
  FIRE_TEMPLE_MAX_SEC,
  WORLD_RELIC_IDS,
  hasWorldRelic,
  nextStageVerseIndex,
  spawnLandmarks,
  updateLandmarks,
  nearestUndiscoveredCompass,
} from '../web/src/game/landmarks.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: {
    mace: j('weapons/mace.json'),
    bow: j('weapons/bow.json'),
    dagger: j('weapons/dagger.json'),
  },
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
  evolutions: j('evolutions.json'),
  unions: j('unions.json'),
  quests: j('quests.json'),
  landmarks: j('landmarks.json'),
  arcana: j('arcana.json'),
  achievements: j('achievements.json'),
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
  const w = createWorld({
    hero: data.heroes.rostam,
    waves: data.waves,
    upgrades: data.upgrades,
    meta: opts.meta || {},
    weapons: data.weapons,
    seed: opts.seed || 42,
    stage: data.stages[opts.stage || 'mazandaran'],
    worldRelics: opts.worldRelics || [],
  });
  w.viewDiag = 735;
  return w;
}

test('landmarks.json covers 5 worldRelics, 5 stagePools, and 5 couplets per stage (25 total)', () => {
  const lm = data.landmarks;
  assert.equal(lm.worldRelics.length, 5);
  assert.deepEqual(lm.worldRelics.map((r) => r.id), [...WORLD_RELIC_IDS]);
  for (const r of lm.worldRelics) {
    assert.ok(r.name && r.desc && Array.isArray(r.verse) && r.verse.length === 2, `relic ${r.id} valid`);
  }
  const stages = Object.keys(data.stages);
  for (const sid of stages) {
    assert.ok(Array.isArray(lm.stagePools[sid]) && lm.stagePools[sid].length >= 3, `pool for ${sid}`);
    assert.equal(lm.stageVerses[sid].length, 5, `5 collectible verses for ${sid}`);
    for (const v of lm.stageVerses[sid]) {
      assert.equal(v.length, 2);
      assert.ok(v[0].length > 0 && v[1].length > 0);
    }
  }
});

test('spawnLandmarks places 3 landmarks in 2500..6000px ring with >=1800px spacing and assigns relic to farthest', () => {
  for (const sid of Object.keys(data.stages)) {
    const w = makeWorld({ stage: sid, seed: 101 });
    const list = spawnLandmarks(w, sid, data, migrateSave({}), makeRng(101));
    assert.equal(list.length, LANDMARK_COUNT);
    for (let i = 0; i < list.length; i++) {
      const d = Math.hypot(list[i].x, list[i].y);
      assert.ok(d >= LANDMARK_MIN_DIST - 1 && d <= LANDMARK_MAX_DIST + 1, `${sid}[${i}] dist=${d}`);
      for (let j = i + 1; j < list.length; j++) {
        const sep = Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y);
        assert.ok(sep >= LANDMARK_MIN_SEPARATION - 1, `${sid} sep=${sep} too small`);
      }
    }
    const sorted = [...list].sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
    assert.equal(sorted[sorted.length - 1].type, 'relic', `${sid} farthest is relic when unowned`);

    // When relic is already owned, no duplicate relic slot spawns.
    const relicId = sorted[sorted.length - 1].relicId;
    const wOwned = makeWorld({ stage: sid, seed: 101, worldRelics: [relicId] });
    const listOwned = spawnLandmarks(wOwned, sid, data, migrateSave({ worldRelics: [relicId] }), makeRng(101));
    assert.ok(listOwned.every((it) => it.type !== 'relic'), `${sid} skips owned relic`);
  }
});

test('landmarks stay hidden from minimap until 1.5x viewDiag, then register as permanent POIs', () => {
  const w = makeWorld({ stage: 'mazandaran' });
  const lm = {
    id: 'lm_test_shrine',
    stageId: 'mazandaran',
    type: 'shrine',
    name: 'زیارتگاه سیمرغ',
    x: 2000,
    y: 0,
    radius: 60,
    color: '#38bdf8',
    icon: 'feather',
    discovered: false,
    used: false,
    hold: 0,
    usedSec: 0,
  };
  w.landmarks = [lm];
  w.viewDiag = 700;
  const discoverR = 700 * DISCOVER_VIEW_MULT; // 1050

  w.hero.x = 2000 - (discoverR + 40);
  updateLandmarks(w, 0.1, data, null);
  assert.equal(lm.discovered, false);
  assert.equal(getMinimapPois(w).length, 0);

  w.hero.x = 2000 - (discoverR - 10);
  updateLandmarks(w, 0.1, data, null);
  assert.equal(lm.discovered, true);
  assert.equal(w.landmarksFound, 1);
  assert.equal(getMinimapPois(w).length, 1);
  assert.equal(getMinimapPois(w)[0].id, 'lm_test_shrine');

  // Walk far away: POI remains registered on minimap for the whole run.
  w.hero.x = -5000;
  updateLandmarks(w, 0.1, data, null);
  assert.equal(getMinimapPois(w).length, 1);
});

test('compass only shows when moving inside 2x viewDiag, unless tir_arash relic is owned', () => {
  const w = makeWorld({ stage: 'desert' });
  const lm = { id: 'lm_c', x: 1000, y: 0, type: 'stele', discovered: false, color: '#e2d5bf' };
  w.landmarks = [lm];
  const diag = 700;
  // Stationary inside range -> null
  w.hero.x = 0; w.hero.vel = 0;
  assert.equal(nearestUndiscoveredCompass(w, diag), null);
  // Moving outside 2x diag (1400) -> null
  w.hero.x = -600; w.hero.vel = 150;
  assert.ok(Math.hypot(1000 - (-600), 0) > diag * COMPASS_VIEW_MULT);
  assert.equal(nearestUndiscoveredCompass(w, diag), null);
  // Moving inside 2x diag -> active
  w.hero.x = 0; w.hero.vel = 150;
  const hit = nearestUndiscoveredCompass(w, diag);
  assert.ok(hit && hit.x === 1000 && hit.type === 'stele');
  // With tir_arash: works stationary and beyond 2x diag
  const wRelic = makeWorld({ stage: 'desert', worldRelics: ['tir_arash'] });
  wRelic.landmarks = [{ id: 'lm_far', x: 5500, y: 0, type: 'relic', discovered: false, color: '#facc15' }];
  wRelic.hero.x = 0; wRelic.hero.vel = 0;
  const farHit = nearestUndiscoveredCompass(wRelic, diag);
  assert.ok(farHit && farHit.x === 5500);
});

test('shrine heals full + grants 1 free Simorgh feather once per run after 2.5s hold', () => {
  const w = makeWorld({ stage: 'mazandaran' });
  w.hero.maxHp = 100;
  w.hero.hp = 20;
  const shrine = { id: 'lm_sh', stageId: 'mazandaran', type: 'shrine', name: 'زیارتگاه سیمرغ', x: 100, y: 0, radius: 60, color: '#38bdf8', icon: 'feather', discovered: false, used: false, hold: 0, usedSec: 0 };
  w.landmarks = [shrine];
  w.hero.x = 100; w.hero.y = 0;
  updateLandmarks(w, 1.0, data, null);
  assert.equal(shrine.used, false);
  assert.equal(w.hero.hp, 20);
  updateLandmarks(w, SHRINE_HOLD_SEC, data, null);
  assert.equal(shrine.used, true);
  assert.equal(w.hero.hp, 100);
  assert.equal(w.freeFeathersEarned, 1);

  // Repeating inside circle does nothing
  w.hero.hp = 40;
  updateLandmarks(w, 5.0, data, null);
  assert.equal(w.hero.hp, 40);
  assert.equal(w.freeFeathersEarned, 1);
});

test('spring grants 1 free revive consumed after meta revival and before death', () => {
  const w = makeWorld({ stage: 'desert' });
  const spring = { id: 'lm_sp', stageId: 'desert', type: 'spring', name: 'چشمه‌ی آب حیات', x: 50, y: 0, radius: 60, color: '#22d3ee', icon: 'drop', discovered: false, used: false, hold: 0, usedSec: 0 };
  w.landmarks = [spring];
  w.hero.x = 50; w.hero.y = 0;
  w.hero.maxHp = 100; w.hero.hp = 10;
  w.hero.revivesLeft = 1;
  updateLandmarks(w, 0.1, data, null);
  assert.equal(spring.used, true);
  assert.equal(w.springRevives, 1);

  // Re-entering does not grant a second spring revive
  updateLandmarks(w, 0.1, data, null);
  assert.equal(w.springRevives, 1);

  // First fatal hit consumes meta revival first (spring untouched)
  hurtHero(w, 50);
  assert.equal(w.hero.revivesLeft, 0);
  assert.equal(w.springRevives, 1);
  assert.equal(w.over, false);

  // Second fatal hit consumes spring revive before game over
  w.hero.invuln = 0;
  w.hero.hp = 10;
  hurtHero(w, 50);
  assert.equal(w.springRevives, 0);
  assert.equal(w.over, false);
  assert.equal(w.hero.hp, 50);
});

test('stele rotates 5 stage verses across runs and grants +80 coins', () => {
  const save = migrateSave({ foundVerses: {} });
  const seen = new Set();
  for (let i = 0; i < 5; i++) {
    const idx = nextStageVerseIndex(save, 'mazandaran', 5, makeRng(i + 1));
    assert.ok(!seen.has(idx), `verse idx ${idx} unique on pass ${i}`);
    seen.add(idx);
    const w = makeWorld({ stage: 'mazandaran' });
    const stele = { id: `lm_st_${i}`, stageId: 'mazandaran', type: 'stele', name: 'سنگ‌نوشته‌ی بیت', x: 0, y: 0, radius: 60, color: '#e2d5bf', icon: 'tablet', discovered: false, used: false, hold: 0, usedSec: 0 };
    w.landmarks = [stele];
    w.coins = 0;
    updateLandmarks(w, 0.1, data, save);
    assert.equal(stele.used, true);
    assert.equal(w.coins, 80);
    const ev = w.events.find((e) => e.type === 'steleFound');
    assert.ok(ev && ev.verseIdx === idx && Array.isArray(ev.verse) && ev.verse.length === 2);
    save.foundVerses.mazandaran = [...(save.foundVerses.mazandaran || []), idx];
  }
  assert.equal(seen.size, 5);
});

test('hidden chest spawns guardian miniboss + 5 adds on approach and drops chest pickup', () => {
  const w = makeWorld({ stage: 'desert' });
  const chest = { id: 'lm_ch', stageId: 'desert', type: 'chest', name: 'صندوق گنج پنهان', x: 160, y: 0, radius: 60, color: '#f5c15d', icon: 'chest', discovered: false, used: false, hold: 0, usedSec: 0, guardianSpawned: false };
  w.landmarks = [chest];
  w.hero.x = 0; w.hero.y = 0;
  updateLandmarks(w, 0.1, data, null);
  assert.equal(chest.guardianSpawned, true);
  assert.ok(w.enemies.some((e) => e.miniboss && e.def?.name === 'نگهبان گنج'));
  assert.ok(w.enemies.length >= 6);

  w.hero.x = 160;
  updateLandmarks(w, 0.1, data, null);
  assert.equal(chest.used, true);
  assert.ok(w.pickups.some((p) => p.kind === 'chest'));
});

test('fire temple buffs hero dmg/speed, slows enemies inside, and caps at 18s', () => {
  const w = makeWorld({ stage: 'damavand' });
  const ft = { id: 'lm_ft', stageId: 'damavand', type: 'fire_temple', name: 'آتشکده', x: 0, y: 0, radius: 96, color: '#fb923c', icon: 'flame', discovered: false, used: false, hold: 0, usedSec: 0 };
  w.landmarks = [ft];
  const baseMods = heroMods(w, data);
  const en = spawnEnemy(w, data.enemies.div_light, 40, 0);
  updateLandmarks(w, 1.0, data, null);
  assert.equal(w.inFireTemple, true);
  assert.ok((en.slowTimer || 0) > 0, 'enemy inside fire temple slowed');
  const buffMods = heroMods(w, data);
  assert.ok(buffMods.damage > baseMods.damage * 1.25, 'fire temple boosts hero damage');
  assert.ok(buffMods.speed > baseMods.speed * 1.18, 'fire temple boosts hero speed');

  updateLandmarks(w, FIRE_TEMPLE_MAX_SEC, data, null);
  assert.equal(ft.used, true);
  assert.equal(w.inFireTemple, false);
});

test('all 5 world relics sanitize safely, persist on run commit, and trigger exact passive effects', () => {
  const dirty = migrateSave({
    worldRelics: ['mohre_rostam', 'mohre_rostam', 'bad_id', '__proto__'],
    foundVerses: { mazandaran: [0, 0, 99, -1, 4], bad_stage: [1] },
  });
  assert.deepEqual(dirty.worldRelics, ['mohre_rostam']);
  assert.deepEqual(dirty.foundVerses.mazandaran, [0, 4]);
  assert.equal(dirty.foundVerses.bad_stage, undefined);

  // mohre_rostam reveals evolution hint even without owning partner
  const wMohre = makeWorld({ worldRelics: ['mohre_rostam'] });
  const hintNo = evolutionHintForChoice(makeWorld({ worldRelics: [] }), { type: 'new-weapon', id: 'mace' }, data);
  const hintYes = evolutionHintForChoice(wMohre, { type: 'new-weapon', id: 'mace' }, data);
  assert.equal(hintNo, null);
  assert.ok(hintYes && hintYes.name, 'mohre_rostam reveals evolution recipe hint');

  // derafsh_kaviani adds +1 free runReroll
  assert.equal(makeWorld({ worldRelics: [] }).runRerolls, 0);
  assert.equal(makeWorld({ worldRelics: ['derafsh_kaviani'] }).runRerolls, 1);

  // farr_kiani_bozorg expands opening Arcana choice from 3 to 4 cards
  assert.equal(arcanaChoiceCount(makeWorld({ worldRelics: [] })), 3);
  assert.equal(arcanaChoiceCount(makeWorld({ worldRelics: ['farr_kiani_bozorg'] })), 4);

  // jam_jam weaponDamage attribution accumulates per weaponId
  const wDmg = makeWorld({ worldRelics: ['jam_jam'] });
  addWeapon(wDmg, 'mace', data.weapons.mace);
  const target = spawnEnemy(wDmg, data.enemies.div_heavy, 30, 0);
  target.hp = 500;
  damageEnemy(wDmg, target, 25, data, 0, 0, 0, { weaponId: 'mace' });
  assert.equal(wDmg.weaponDamage.mace, 25);

  // commitRunResult merges worldRelics, foundVerses, freeFeathersEarned, and landmark quest progress
  const save = migrateSave({ coins: 0 });
  const wCommit = makeWorld({ stage: 'glacier' });
  wCommit.time = 120;
  wCommit.kills = 10;
  wCommit.coins = 50;
  wCommit.landmarksFound = 2;
  wCommit.freeFeathersEarned = 1;
  wCommit.unlockedRelicsRun = ['jam_jam'];
  wCommit.foundVersesRun = [{ stageId: 'glacier', idx: 2 }];
  const fakeRun = { id: 1, mode: 'normal', heroId: 'rostam', world: wCommit, ended: false, abandoned: false };
  commitRunResult(save, fakeRun, data);
  assert.ok(hasWorldRelic(save, 'jam_jam'));
  assert.deepEqual(save.foundVerses.glacier, [2]);
  assert.equal(save.feathers.rostam.count, 1);
});

test('discover_landmark daily quest integrates with quests.json and applyRun', () => {
  const qDef = data.quests.templates.find((q) => q.id === 'discover_landmark');
  assert.ok(qDef && qDef.metric === 'landmarks' && qDef.goal === 1);
  const save = { coins: 0 };
  const day = '2026-01-01';
  const st = questState(save, day, data.quests);
  st.list[0] = { ...qDef, progress: 0, claimed: false };
  const done = applyQuestRun(save, { landmarksFound: 1, kills: 0, time: 30 }, day, data.quests);
  assert.ok(done.includes('discover_landmark'));
  assert.equal(st.list[0].progress, 1);
});

console.log(`${passed} landmarks checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
