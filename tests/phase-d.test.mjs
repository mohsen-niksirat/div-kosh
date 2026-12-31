// Phase D test suite: Mazandaran biome stage, biome enemies & bosses, 3 new weapons
// + 3 evolutions, 3 new heroes & specials, achievement unlocks, catalog parity,
// and smoke renders across all new silhouettes and 2.5D cypress trees.
// Pure Node, zero extra dependencies.

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createWorld, addWeapon, spawnEnemy, killEnemy } from '../web/src/game/world.js';
import { moveHero } from '../web/src/game/hero.js';
import { updateEnemies } from '../web/src/game/enemies.js';
import { updateWeapons } from '../web/src/game/weapons.js';
import { updateBullets, updateEffects } from '../web/src/game/effects.js';
import { rollChoices, applyChoice } from '../web/src/game/step.js';
import { migrateSave } from '../web/src/core/save.js';
import { drawDemon } from '../web/src/render/demons.js';
import { drawHeroSprite } from '../web/src/render/heroes.js';
import { createRenderer } from '../web/src/render/canvas.js';
import { META_UPGRADES, HERO_UNLOCK_COSTS, DAILY_HEROES } from '../tgcloud/lib/catalog.js';

const root = new URL('../web/data/', import.meta.url);
const readIf = (rel) => {
  const u = new URL(rel, root);
  return existsSync(u) ? JSON.parse(readFileSync(u, 'utf8')) : null;
};

function loadData() {
  const heroes = {
    rostam: readIf('heroes/rostam.json'),
    sohrab: readIf('heroes/sohrab.json'),
    gordafarid: readIf('heroes/gordafarid.json'),
    siavash: readIf('heroes/siavash.json'),
  };
  for (const id of ['zal', 'arash', 'kaveh']) {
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
  const stages = {};
  for (const id of ['damavand', 'mazandaran']) {
    const s = readIf(`stages/${id}.json`);
    if (s) stages[id] = s;
  }
  return {
    heroes,
    weapons,
    enemies,
    bosses,
    stages,
    waves: readIf('waves.json'),
    upgrades: readIf('upgrades.json'),
    meta: readIf('meta.json'),
    evolutions: readIf('evolutions.json'),
    unions: readIf('unions.json'),
    drops: readIf('drops.json'),
    chests: readIf('chests.json'),
    achievements: readIf('achievements.json'),
  };
}

function makeCtx() {
  let ops = 0;
  const ctx = new Proxy(
    {},
    {
      get(_, k) {
        if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => ({ addColorStop() {} });
        if (k === 'measureText') return () => ({ width: 10 });
        if (k === 'createPattern') return () => null;
        return (...args) => {
          ops++;
          for (const v of args) {
            if (typeof v === 'number') assert.ok(Number.isFinite(v), `non-finite ${String(k)}: ${JSON.stringify(args)}`);
          }
        };
      },
      set() { return true; },
    }
  );
  return { ctx, getOps: () => ops };
}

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

// 1. New JSON files exist with zero em dashes and valid stage/boss structure
await test('stages, biome enemies/bosses, heroes, weapons, evolutions, achievements exist with zero em dashes', () => {
  const newFiles = [
    'stages/damavand.json', 'stages/mazandaran.json',
    'enemies/div_forest.json', 'enemies/spider_black.json',
    'bosses/kolah_khod.json', 'bosses/arzhang_div.json',
    'heroes/zal.json', 'heroes/arash.json', 'heroes/kaveh.json',
    'weapons/kamand.json', 'weapons/kaveh_axe.json', 'weapons/wind_whip.json',
    'achievements.json', 'evolutions.json', 'meta.json',
  ];
  for (const rel of newFiles) {
    const u = new URL(rel, root);
    assert.ok(existsSync(u), `missing web/data/${rel}`);
    const raw = readFileSync(u, 'utf8');
    assert.ok(!raw.includes('\u2014'), `em dash found in ${rel}`);
  }
  const data = loadData();
  assert.equal(data.stages.mazandaran.obstacleKind, 'tree');
  assert.deepEqual(data.stages.mazandaran.bosses, [{ time: 300, boss: 'kolah_khod' }, { time: 600, boss: 'arzhang_div' }]);
  for (const evoId of ['kamand_ezhdahaband', 'derafsh_atashin', 'tondbad_shomal']) {
    assert.ok(data.evolutions.some((e) => e.id === evoId), `evo ${evoId} present`);
  }
});

// 2. Stage 2 hero unlock ladder for zal/arash/kaveh (DAILY_HEROES stays 4; tgcloud/lib/catalog.js pinned until next backend deploy)
await test('meta.json defines Stage 2 costs for unlock_zal/arash/kaveh while DAILY_HEROES stays 4', () => {
  const data = loadData();
  assert.equal(DAILY_HEROES.length, 4, 'DAILY_HEROES stays at original 4');
  for (const [id, webCost, legacyCost] of [['zal', 3000, 1100], ['arash', 4000, 1200], ['kaveh', 5200, 1300]]) {
    assert.equal(HERO_UNLOCK_COSTS[id], legacyCost, `legacy HERO_UNLOCK_COSTS.${id}`);
    const m = data.meta.upgrades.find((u) => u.id === `unlock_${id}`);
    const c = META_UPGRADES.find((u) => u.id === `unlock_${id}`);
    assert.ok(m && m.baseCost === webCost, `unlock_${id} Stage 2 cost=${webCost}`);
    assert.ok(c && c.baseCost === legacyCost, `catalog.js still has legacy unlock_${id}`);
  }
});

// 3. 3 new weapons fire cleanly (kaveh_axe ignores frontal armor, kamand stuns, wind_whip lashes front+back Lv2+)
await test('kamand, kaveh_axe, and wind_whip fire with distinct mechanics', () => {
  const data = loadData();
  assert.ok(data.weapons.kamand && data.weapons.kaveh_axe && data.weapons.wind_whip, '3 weapons required');

  // kaveh_axe lobs parabolically and ignores div_shield frontal reduction on landing
  const wAxe = createWorld({ hero: data.heroes.kaveh, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 11 });
  addWeapon(wAxe, 'kaveh_axe', data.weapons.kaveh_axe);
  const shielded = spawnEnemy(wAxe, data.enemies.div_shield, 55, 0);
  shielded.hp = 500;
  updateWeapons(wAxe, 0.016, data);
  for (let i = 0; i < 20; i++) updateBullets(wAxe, 0.05, data);
  const axeDmg = 500 - shielded.hp;
  assert.ok(Math.abs(axeDmg - data.weapons.kaveh_axe.levels[0].damage) < 1, `kaveh_axe ignored frontal armor (dealt ${axeDmg})`);

  // kamand hooks, pulls & stuns
  const wKam = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 12 });
  addWeapon(wKam, 'kamand', data.weapons.kamand);
  const target = spawnEnemy(wKam, data.enemies.div_heavy, 120, 0);
  target.hp = 500;
  updateWeapons(wKam, 0.016, data);
  for (let i = 0; i < 6; i++) updateEffects(wKam, 0.05, data);
  assert.ok(target.stun > 0 && target.x < 120, `kamand pulled and stunned target (x=${target.x}, stun=${target.stun})`);

  // wind_whip hits front AND back at Lv 2+
  const wWhip = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 13 });
  addWeapon(wWhip, 'wind_whip', data.weapons.wind_whip);
  wWhip.hero.weapons[0].level = 2;
  const front = spawnEnemy(wWhip, data.enemies.div_heavy, 60, 0);
  const back = spawnEnemy(wWhip, data.enemies.div_heavy, -60, 0);
  front.hp = 500;
  back.hp = 500;
  updateWeapons(wWhip, 0.016, data);
  assert.ok(front.hp < 500 && back.hp < 500, 'wind_whip Lv2 lashed both front and back');
});

// 4. spider_black web bolt slows hero
await test('spider_black web bolt applies hero.slowTimer and slows moveHero', () => {
  const data = loadData();
  assert.ok(data.enemies.spider_black, 'spider_black required');
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 21 });
  const sp = spawnEnemy(w, data.enemies.spider_black, 140, 0);
  sp.ranged.timer = 0;
  updateEnemies(w, 0.016, data);
  assert.ok(w.bullets.length >= 1, 'spider fired web bolt');
  assert.ok(w.bullets[0].slowDuration > 0, 'web bolt carries slowDuration');
  w.bullets[0].x = w.hero.x;
  w.bullets[0].y = w.hero.y;
  updateBullets(w, 0.001, data);
  assert.ok(w.hero.slowTimer > 0, 'hero slowed after web bolt hit');

  const x0 = w.hero.x;
  moveHero(w, 1.0, data, { mode: 'vector', active: true, vx: 1, vy: 0, keys: null });
  const slowedDist = w.hero.x - x0;
  assert.ok(slowedDist < data.heroes.rostam.speed * 0.75, `hero movement slowed (${slowedDist})`);
});

// 5. 3 new heroes & specials (activateSimorghCall, activateBorderArrow, activateKavehBanner)
await test('zal, arash, and kaveh specials consume charges and apply real effects', async () => {
  const data = loadData();
  assert.ok(data.heroes.zal && data.heroes.arash && data.heroes.kaveh, '3 heroes required');
  const heroMod = await import('../web/src/game/hero.js');
  assert.equal(typeof heroMod.activateSimorghCall, 'function');
  assert.equal(typeof heroMod.activateBorderArrow, 'function');
  assert.equal(typeof heroMod.activateKavehBanner, 'function');

  // Zal: heal 25% + radial damage
  const wz = createWorld({ hero: data.heroes.zal, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  wz.hero.hp = 60;
  const ez = spawnEnemy(wz, data.enemies.div_heavy, 80, 0);
  ez.hp = 500;
  assert.equal(heroMod.activateSimorghCall(wz, data), true);
  assert.equal(wz.hero.simorghCall.charges, 2);
  assert.ok(wz.hero.hp > 60 && ez.hp < 500, 'simorgh_call healed hero and damaged nearby enemy');

  // Arash: blazing piercing border arrow
  const wa = createWorld({ hero: data.heroes.arash, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  assert.equal(heroMod.activateBorderArrow(wa, data), true);
  assert.equal(wa.hero.borderArrow.charges, 2);
  assert.ok(wa.bullets.length >= 1 && wa.bullets[0].shape === 'horizon-arrow', 'border_arrow spawned horizon-arrow');

  // Kaveh: banner boosts damage inside radius
  const wk = createWorld({ hero: data.heroes.kaveh, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  const { heroMods } = await import('../web/src/game/world.js');
  const baseDmg = heroMods(wk, data).damage;
  assert.equal(heroMod.activateKavehBanner(wk, data), true);
  assert.equal(wk.hero.kavehBanner.charges, 1);
  assert.ok(wk.hero.kavehBanner.active, 'banner placed');
  assert.ok(heroMods(wk, data).damage > baseDmg, 'kaveh banner boosts damage inside radius');
});

// 6. achievements.json, evaluateAchievements, isHeroUnlocked, isStageUnlocked, save.js migration
await test('achievements evaluate cleanly, unlock heroes & mazandaran, and persist in save.js', async () => {
  const data = loadData();
  const achMod = await import('../web/src/game/achievements.js');
  assert.equal(typeof achMod.evaluateAchievements, 'function');
  assert.equal(typeof achMod.isHeroUnlocked, 'function');
  assert.equal(typeof achMod.isStageUnlocked, 'function');

  const save = migrateSave({ bestTime: 310, totalKills: 510, codex: { weapons: [], evolutions: ['kaman_arash'] } });
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  w.hero.level = 10;
  w.time = 305;
  const sepid = spawnEnemy(w, data.bosses.div_sepid, 20, 0);
  killEnemy(w, sepid, data);

  achMod.evaluateAchievements(save, w, data);
  assert.equal(save.achievements.stage_mazandaran, true);
  assert.equal(save.achievements.defeat_sepid, true);
  assert.equal(save.achievements.unlock_zal_ach, true);
  assert.equal(save.achievements.unlock_arash_ach, true);
  assert.equal(save.achievements.unlock_kaveh_ach, true);
  assert.equal(achMod.isStageUnlocked(save, 'mazandaran', data), true);
  assert.equal(achMod.isHeroUnlocked(save, 'zal', data), true);
  assert.equal(achMod.isHeroUnlocked(save, 'arash', data), true);
  assert.equal(achMod.isHeroUnlocked(save, 'kaveh', data), true);

  const locked = migrateSave({});
  assert.equal(achMod.isStageUnlocked(locked, 'mazandaran', data), false);
  assert.equal(achMod.isHeroUnlocked(locked, 'zal', data), false);
});

// 7. Render smoke: 4 new demons/bosses, 3 new heroes across tiers 1-3, mazandaran cypress stage
await test('renderers draw all 4 new enemies/bosses, 3 new heroes (tiers 1-3), and mazandaran stage cleanly', () => {
  const data = loadData();
  const prevWin = globalThis.window;
  globalThis.window = { devicePixelRatio: 1, addEventListener() {}, matchMedia: () => ({ matches: false }) };
  try {
    for (const id of ['div_forest', 'spider_black', 'kolah_khod', 'arzhang_div']) {
      const def = data.enemies[id] || data.bosses[id];
      assert.ok(def, `def exists for ${id}`);
      const c = makeCtx();
      drawDemon(c.ctx, { id, def, x: 0, y: 0, r: def.radius, flash: 0 }, { x: 40, y: 0 }, 1.5, def.radius, def.color, '#111');
      assert.ok(c.getOps() > 5, `${id} drew cleanly`);
    }
    for (const hid of ['zal', 'arash', 'kaveh']) {
      const w = createWorld({ hero: data.heroes[hid], waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
      addWeapon(w, data.heroes[hid].startWeapon, data.weapons[data.heroes[hid].startWeapon]);
      const c = makeCtx();
      drawHeroSprite(c.ctx, w);
      w.hero.weapons[0].level = 3;
      drawHeroSprite(c.ctx, w);
      w.hero.weapons[0].evolved = true;
      drawHeroSprite(c.ctx, w);
      assert.ok(c.getOps() > 30, `${hid} drew across tiers 1-3`);
    }
    const wm = createWorld({ hero: data.heroes.kaveh, waves: data.stages.mazandaran, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
    wm.stage = data.stages.mazandaran;
    wm.hero.slowTimer = 1.0;
    const cm = makeCtx();
    const renderer = createRenderer({ clientWidth: 1280, clientHeight: 720, width: 1280, height: 720, getContext: () => cm.ctx });
    renderer.draw(wm, 0.5, { x: 0, y: 0, zoom: 1 }, { active: false });
    assert.ok(cm.getOps() > 40, 'mazandaran cypress stage rendered with zero NaN');
  } finally {
    globalThis.window = prevWin;
  }
});

console.log(`\n${passed} phase-d checks passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
