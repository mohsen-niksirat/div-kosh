// Phase F test suite: stages 3-5 (desert, glacier, damavand_peak), 6 biome enemies + 6 bosses
// (incl. Zahhak 2-phase), 5 new heroes & specials (12 total), 6 new weapons + 6 evos (16 total),
// 2 Unions (turan_rain, peyk_farrokh -> 5 total), Relics (یادگار پهلوان), achievements,
// catalog parity, and render smoke checks. Pure Node, zero extra dependencies.

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createWorld, addWeapon, spawnEnemy, killEnemy, heroMods } from '../web/src/game/world.js';
import { updateEnemies } from '../web/src/game/enemies.js';
import { updateWeapons } from '../web/src/game/weapons.js';
import { updateBullets, updateEffects } from '../web/src/game/effects.js';
import { stepWorld } from '../web/src/game/step.js';
import { migrateSave } from '../web/src/core/save.js';
import { commitRunResult, createRunContext, buildDailyOptions } from '../web/src/game/run-commit.js';
import { drawDemon } from '../web/src/render/demons.js';
import { drawHeroSprite } from '../web/src/render/heroes.js';
import { createRenderer } from '../web/src/render/canvas.js';
import { META_UPGRADES, HERO_UNLOCK_COSTS, DAILY_HEROES } from '../tgcloud/lib/catalog.js';

const root = new URL('../web/data/', import.meta.url);
const readIf = (rel) => {
  const u = new URL(rel, root);
  return existsSync(u) ? JSON.parse(readFileSync(u, 'utf8')) : null;
};

const ALL_HEROES = ['rostam', 'sohrab', 'gordafarid', 'siavash', 'zal', 'arash', 'kaveh', 'esfandiyar', 'tahmineh', 'bijan', 'faramarz', 'bahram'];
const NEW_HEROES = ['esfandiyar', 'tahmineh', 'bijan', 'faramarz', 'bahram'];
const ALL_WEAPONS = ['mace', 'bow', 'dagger', 'simorgh', 'spear', 'lanceshield', 'firebrand', 'kamand', 'kaveh_axe', 'wind_whip', 'mirror_shield', 'whirlpool', 'twin_javelins', 'moon_ring', 'damavand_rain', 'war_drum'];
const NEW_WEAPONS = ['mirror_shield', 'whirlpool', 'twin_javelins', 'moon_ring', 'damavand_rain', 'war_drum'];
const NEW_ENEMIES = ['mirage_div', 'camel_div', 'ice_div', 'stone_thrower', 'snake_mage', 'chain_guard'];
const NEW_BOSSES = ['ifrit_mirage', 'desert_dragon', 'avalanche_maker', 'div_sepid_reborn', 'arnavaz_guard', 'zahhak'];
const ALL_STAGES = ['damavand', 'mazandaran', 'desert', 'glacier', 'damavand_peak'];

function loadData() {
  const heroes = Object.fromEntries(ALL_HEROES.map((id) => [id, readIf(`heroes/${id}.json`)]).filter(([, v]) => v));
  const weapons = Object.fromEntries(ALL_WEAPONS.map((id) => [id, readIf(`weapons/${id}.json`)]).filter(([, v]) => v));
  const enemies = Object.fromEntries(
    ['div_light', 'div_heavy', 'div_archer', 'div_bomber', 'div_shield', 'div_stalker', 'div_forest', 'spider_black', ...NEW_ENEMIES]
      .map((id) => [id, readIf(`enemies/${id}.json`)])
      .filter(([, v]) => v)
  );
  const bosses = Object.fromEntries(
    ['div_sepid', 'akvan', 'kolah_khod', 'arzhang_div', ...NEW_BOSSES]
      .map((id) => [id, readIf(`bosses/${id}.json`)])
      .filter(([, v]) => v)
  );
  const stages = Object.fromEntries(ALL_STAGES.map((id) => [id, readIf(`stages/${id}.json`)]).filter(([, v]) => v));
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
    arcana: readIf('arcana.json'),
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

// 1. All 5 stages, 6 new enemies, 6 new bosses (Zahhak 2-phase), zero em dashes
await test('stages 3-5, 6 enemies, and 6 bosses (incl. Zahhak) exist with zero em dashes', () => {
  const rels = [
    ...['desert', 'glacier', 'damavand_peak'].map((id) => `stages/${id}.json`),
    ...NEW_ENEMIES.map((id) => `enemies/${id}.json`),
    ...NEW_BOSSES.map((id) => `bosses/${id}.json`),
    ...NEW_HEROES.map((id) => `heroes/${id}.json`),
    ...NEW_WEAPONS.map((id) => `weapons/${id}.json`),
    'evolutions.json',
    'unions.json',
    'achievements.json',
    'meta.json',
  ];
  for (const rel of rels) {
    const u = new URL(rel, root);
    assert.ok(existsSync(u), `missing web/data/${rel}`);
    assert.ok(!readFileSync(u, 'utf8').includes('\u2014'), `em dash in ${rel}`);
  }
  const data = loadData();
  for (const id of ALL_STAGES) assert.ok(data.stages[id], `stage ${id}`);
  assert.equal(data.stages.desert.obstacleKind, 'arch');
  assert.equal(data.stages.glacier.obstacleKind, 'crystal');
  assert.equal(data.stages.damavand_peak.obstacleKind, 'spire');
  assert.equal(data.stages.damavand_peak.bosses[1].boss, 'zahhak');
  assert.equal(data.stages.damavand_peak.bosses[1].time, 600);

  // Zahhak phase-2 (<50% HP) accelerates cooldowns in updateEnemies
  const wz = createWorld({ hero: data.heroes.rostam, waves: data.stages.damavand_peak, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 99 });
  const z = spawnEnemy(wz, data.bosses.zahhak, 250, 0);
  assert.ok(z.summon && z.shockwave, 'zahhak has summon + shockwave');
  z.hp = z.maxHp * 0.4;
  z.summon.timer = 10;
  z.shockwave.timer = 10;
  updateEnemies(wz, 1.0, data);
  assert.ok(z.summon.timer < 8.9 && z.shockwave.timer < 8.9, `zahhak phase-2 enraged cooldowns ticked faster (summon=${z.summon.timer}, shock=${z.shockwave.timer})`);
});

// 2. All 12 heroes valid, meta/catalog parity, DAILY_HEROES=4, 5 new specials fire cleanly
await test('12 heroes, meta/catalog parity, and 5 new hero specials work', async () => {
  const data = loadData();
  assert.equal(DAILY_HEROES.length, 4, 'DAILY_HEROES stays at original 4');
  for (const id of ALL_HEROES) assert.ok(data.heroes[id], `hero ${id}`);
  for (const [id, webCost, legacyCost] of [['esfandiyar', 6500, 1400], ['tahmineh', 7800, 1500], ['bijan', 9200, 1600], ['faramarz', 10600, 1700], ['bahram', 12000, 1800]]) {
    assert.equal(HERO_UNLOCK_COSTS[id], legacyCost, `legacy HERO_UNLOCK_COSTS.${id}`);
    const m = data.meta.upgrades.find((u) => u.id === `unlock_${id}`);
    const c = META_UPGRADES.find((u) => u.id === `unlock_${id}`);
    assert.ok(m && m.baseCost === webCost, `unlock_${id} Stage 2 cost=${webCost}`);
    assert.ok(c && c.baseCost === legacyCost, `catalog.js still has legacy unlock_${id}`);
  }

  const hm = await import('../web/src/game/hero.js');
  for (const [hid, fnName, field] of [
    ['esfandiyar', 'activateRooyinBody', 'rooyinBody'],
    ['tahmineh', 'activateMoonGaze', 'moonGaze'],
    ['bijan', 'activateBattleLeap', 'battleLeap'],
    ['faramarz', 'activateDoubleVolley', 'doubleVolley'],
    ['bahram', 'activateLionRush', 'lionRush'],
  ]) {
    assert.equal(typeof hm[fnName], 'function', `${fnName} exported`);
    const w = createWorld({ hero: data.heroes[hid], waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 55 });
    spawnEnemy(w, data.enemies.div_heavy, 70, 0);
    const c0 = w.hero[field].charges;
    assert.equal(hm[fnName](w, data), true, `${fnName} activated`);
    assert.equal(w.hero[field].charges, c0 - 1, `${fnName} consumed 1 charge`);
  }
});

// 3. 16 weapons + 16 evolutions + 5 unions fire cleanly with distinct mechanics
await test('16 weapons, 16 evos, and 5 unions (turan_rain, peyk_farrokh) valid and functional', () => {
  const data = loadData();
  assert.equal(Object.keys(data.weapons).length, 16, '16 weapons');
  assert.equal(data.evolutions.length, 16, '16 single evolutions');
  assert.equal(data.unions.length, 5, '5 cross-weapon unions');
  for (const uid of ['turan_rain', 'peyk_farrokh']) {
    assert.ok(data.unions.some((u) => u.id === uid), `union ${uid} present`);
  }

  // mirror_shield orbits shards that reflect hostile bullet
  const wm = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 1 });
  addWeapon(wm, 'mirror_shield', data.weapons.mirror_shield);
  updateWeapons(wm, 0.016, data);
  const mOrb = wm.hero.weapons[0].orbit;
  const mAng = wm.hero.weapons[0].angle;
  wm.bullets.push({ x: Math.cos(mAng) * mOrb.radius, y: Math.sin(mAng) * mOrb.radius, vx: -150, vy: 0, r: 4, dmg: 8, hostile: true, life: 2, pierce: 1, color: '#86efac', angle: Math.PI });
  updateWeapons(wm, 0.016, data);
  assert.equal(wm.bullets[0].hostile, false, 'mirror_shield reflected hostile bullet');

  // whirlpool pulls enemy inward over time
  const ww = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 2 });
  addWeapon(ww, 'whirlpool', data.weapons.whirlpool);
  const pulled = spawnEnemy(ww, data.enemies.div_heavy, 90, 0);
  const pulled2 = spawnEnemy(ww, data.enemies.div_heavy, 15, 0);
  updateWeapons(ww, 0.016, data);
  for (let i = 0; i < 8; i++) updateEffects(ww, 0.05, data);
  assert.ok(pulled.x < 90 || pulled2.hp < pulled2.maxHp, `whirlpool pulled enemy inward (x=${pulled.x})`);

  // twin_javelins fires symmetric left + right darts
  const wt = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 3 });
  addWeapon(wt, 'twin_javelins', data.weapons.twin_javelins);
  spawnEnemy(wt, data.enemies.div_heavy, 120, 0);
  updateWeapons(wt, 0.016, data);
  assert.ok(wt.bullets.length === 2 && wt.bullets[0].vx * wt.bullets[1].vx < 0, 'twin_javelins fired opposite symmetric darts');

  // moon_ring curves back toward hero
  const wr = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 4 });
  addWeapon(wr, 'moon_ring', data.weapons.moon_ring);
  spawnEnemy(wr, data.enemies.div_heavy, 120, 0);
  updateWeapons(wr, 0.016, data);
  assert.ok(wr.bullets.length >= 1 && wr.bullets[0].boomerang === true, 'moon_ring launched boomerang');
  const ring = wr.bullets[0];
  ring.life = 0.2;
  updateBullets(wr, 0.05, data);
  assert.ok(ring.vx < 0, `moon_ring returned toward hero (vx=${ring.vx})`);

  // damavand_rain telegraphs then drops meteor damage
  const wd = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 5 });
  addWeapon(wd, 'damavand_rain', data.weapons.damavand_rain);
  const md = spawnEnemy(wd, data.enemies.div_heavy, 100, 0);
  md.hp = 500;
  updateWeapons(wd, 0.016, data);
  updateEffects(wd, 0.85, data);
  assert.ok(md.hp < 500, 'damavand_rain damaged enemy cluster');

  // war_drum expanding ring knocks enemies back radially
  const wdr = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 6 });
  addWeapon(wdr, 'war_drum', data.weapons.war_drum);
  const drumT = spawnEnemy(wdr, data.enemies.div_light, 60, 0);
  drumT.hp = 500;
  updateWeapons(wdr, 0.016, data);
  for (let i = 0; i < 12; i++) updateEffects(wdr, 0.05, data);
  assert.ok(drumT.kbx > 0 && drumT.hp < 500, 'war_drum pulsed radial damage + knockback');

  // New Unions fire cleanly
  for (const uid of ['turan_rain', 'peyk_farrokh']) {
    const wu = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 7 });
    addWeapon(wu, uid, data.unions.find((u) => u.id === uid));
    spawnEnemy(wu, data.enemies.div_heavy, 100, 0);
    updateWeapons(wu, 0.016, data);
  }
});

// 4. Relics (یادگار پهلوان) sanitize 0..25, buff heroMods +1%, award on non-daily win only
await test('relics sanitize 0..25, scale heroMods +1%, and award only on non-daily victory', () => {
  const data = loadData();
  const saved = migrateSave({ relics: { rostam: 30, zal: -4, __proto__: 9, bad: 'x' } });
  assert.equal(saved.relics.rostam, 25, 'relics clamped to 25');
  assert.equal(saved.relics.zal, undefined, 'negative/zero relic omitted');
  assert.equal(Object.hasOwn(saved.relics, '__proto__'), false, 'proto stripped');

  const wRel = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, relics: 5 });
  const m = heroMods(wRel, data);
  assert.ok(Math.abs(m.maxHp - 1.05) < 1e-6 && Math.abs(m.damage - 1.05) < 1e-6 && Math.abs(m.speed - 1.05) < 1e-6, '5 relics add +5% maxHp/damage/speed');

  const dailyOpts = buildDailyOptions();
  assert.equal(dailyOpts.relics, 0, 'daily zeroes relics');

  // Non-daily win awards +1 relic
  const winSave = migrateSave({});
  wRel.won = true;
  wRel.over = true;
  const runNorm = createRunContext({ id: 1, mode: 'normal', world: wRel });
  const resNorm = commitRunResult(winSave, runNorm, data, { write: () => {} });
  assert.equal(resNorm.relicAwarded, true);
  assert.equal(winSave.relics.rostam, 1);

  // Daily win does NOT award relic
  const dSave = migrateSave({});
  const wd = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, relics: 0 });
  wd.won = true;
  wd.over = true;
  const runDaily = createRunContext({ id: 2, mode: 'daily', dailyCfg: { seed: 1, hero: 'rostam', modifiers: { scoreMult: 1 } }, world: wd });
  const resDaily = commitRunResult(dSave, runDaily, data, { write: () => {} });
  assert.equal(resDaily.relicAwarded, false);
  assert.equal(dSave.relics.rostam || 0, 0);
});

// 5. Stage 3-5 & Zahhak achievements evaluate accurately
await test('achievements unlock desert, glacier, damavand_peak, zahhak badge, and 5 new heroes', async () => {
  const data = loadData();
  const ach = await import('../web/src/game/achievements.js');
  const save = migrateSave({});
  const w = createWorld({ hero: data.heroes.gordafarid, waves: data.stages.damavand_peak, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  w.won = true;
  w.stage = data.stages.mazandaran;
  w.time = 305;
  w.kills = 1000;
  w.defeatedBosses = ['kolah_khod', 'ifrit_mirage', 'avalanche_maker', 'div_sepid', 'zahhak'];
  save.streak = { current: 3, best: 3, lastDay: '2026-12-30' };
  save.codex = { weapons: [], evolutions: ['kaman_arash'] };
  ach.evaluateAchievements(save, w, data);
  for (const id of ['stage_desert', 'stage_glacier', 'stage_peak', 'defeat_zahhak', 'unlock_esfandiyar_ach', 'unlock_tahmineh_ach', 'unlock_bijan_ach', 'unlock_faramarz_ach', 'unlock_bahram_ach']) {
    assert.equal(save.achievements[id], true, `achievement ${id} unlocked`);
  }
  assert.equal(ach.isStageUnlocked(save, 'desert', data), true);
  assert.equal(ach.isStageUnlocked(save, 'glacier', data), true);
  assert.equal(ach.isStageUnlocked(save, 'damavand_peak', data), true);
  assert.equal(ach.isHeroUnlocked(save, 'esfandiyar', data), true);
  assert.equal(ach.isHeroUnlocked(save, 'bahram', data), true);
});

// 6. Render smoke: 12 new enemies/bosses, 5 new heroes + 6 new weapons, stages 3-5
await test('renderers draw all 12 new enemies/bosses, 5 heroes, 6 weapons, and stages 3-5 without NaN', () => {
  const data = loadData();
  const prevWin = globalThis.window;
  globalThis.window = { devicePixelRatio: 1, addEventListener() {}, matchMedia: () => ({ matches: false }) };
  try {
    for (const id of [...NEW_ENEMIES, ...NEW_BOSSES]) {
      const def = data.enemies[id] || data.bosses[id];
      const c = makeCtx();
      drawDemon(c.ctx, { id, def, x: 0, y: 0, r: def.radius, flash: 0 }, { x: 40, y: 0 }, 1.2, def.radius, def.color, '#111');
      assert.ok(c.getOps() > 5, `${id} drew`);
    }
    for (const hid of NEW_HEROES) {
      const w = createWorld({ hero: data.heroes[hid], waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
      addWeapon(w, data.heroes[hid].startWeapon, data.weapons[data.heroes[hid].startWeapon]);
      const c = makeCtx();
      drawHeroSprite(c.ctx, w);
      assert.ok(c.getOps() > 15, `${hid} drew`);
    }
    for (const sid of ['desert', 'glacier', 'damavand_peak']) {
      const ws = createWorld({ hero: data.heroes.esfandiyar, waves: data.stages[sid], upgrades: data.upgrades, meta: {}, weapons: data.weapons });
      ws.stage = data.stages[sid];
      const c = makeCtx();
      const r = createRenderer({ clientWidth: 1280, clientHeight: 720, width: 1280, height: 720, getContext: () => c.ctx });
      r.draw(ws, 0.5, { x: 0, y: 0, zoom: 1 }, { active: false });
      assert.ok(c.getOps() > 40, `stage ${sid} drew`);
    }
  } finally {
    globalThis.window = prevWin;
  }
});

console.log(`\n${passed} phase-f checks passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
