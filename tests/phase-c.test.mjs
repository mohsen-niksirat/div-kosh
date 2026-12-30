// Phase C test suite: 3-tier visual evolution, 3 cross-weapon Unions,
// Limit Break beyond maxLevel, dynamic front shield reduction, and codex tracking.
// Pure Node, zero extra dependencies.

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createWorld, addWeapon, spawnEnemy } from '../web/src/game/world.js';
import { hurtHero } from '../web/src/game/hero.js';
import { updateWeapons } from '../web/src/game/weapons.js';
import { updateBullets } from '../web/src/game/effects.js';
import { rollChoices, applyChoice } from '../web/src/game/step.js';
import { rollChestReward, applyChestReward } from '../web/src/game/chests.js';
import { migrateSave, recordCodex } from '../web/src/core/save.js';
import { drawHeroSprite } from '../web/src/render/heroes.js';
import { createRenderer } from '../web/src/render/canvas.js';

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
    chests: j('chests.json'),
  };
  if (existsSync(new URL('unions.json', root))) data.unions = j('unions.json');
  return data;
}

function makeCountingCtx() {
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
  return { ctx, getOps: () => ops, resetOps: () => { ops = 0; } };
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

// 1. unions.json has 3 valid Unions and zero em dashes
await test('web/data/unions.json defines 3 valid cross-weapon Unions with zero em dashes', () => {
  const raw = readFileSync(new URL('../web/data/unions.json', import.meta.url), 'utf8');
  assert.ok(!raw.includes('\u2014'), 'unions.json has zero em dashes');
  const unions = JSON.parse(raw);
  assert.ok(unions.length >= 3, `expected at least 3 Unions (got ${unions.length})`);
  const ids = unions.map((u) => u.id);
  for (const id of ['tir_arash_kamangir', 'dezh_rooyin', 'angha_atashin']) {
    assert.ok(ids.includes(id), `contains ${id}`);
  }
  const data = loadData();
  for (const u of unions) {
    assert.equal(u.sources.length, 2);
    for (const s of u.sources) assert.ok(data.weapons[s], `source weapon exists: ${s}`);
  }
});

// 2. heroVisualTier(world) + drawHeroSprite tiers 1/2/3 across all 4 heroes
await test('heroVisualTier transitions 1 -> 2 -> 3 and drawHeroSprite adds detail at tier 3', async () => {
  const worldMod = await import('../web/src/game/world.js');
  assert.equal(typeof worldMod.heroVisualTier, 'function', 'heroVisualTier exported');
  const data = loadData();

  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: { unlock_sohrab: 1, unlock_siavash: 1 }, weapons: data.weapons });
  addWeapon(w, 'mace', data.weapons.mace);
  assert.equal(worldMod.heroVisualTier(w), 1, 'tier 1 at start (unlock_* excluded)');

  w.hero.weapons[0].level = 3;
  assert.equal(worldMod.heroVisualTier(w), 2, 'tier 2 at weapon level 3');

  const wMeta = createWorld({ hero: data.heroes.sohrab, waves: data.waves, upgrades: data.upgrades, meta: { might: 2, armor: 1 }, weapons: data.weapons });
  addWeapon(wMeta, 'spear', data.weapons.spear);
  assert.equal(worldMod.heroVisualTier(wMeta), 2, 'tier 2 at >=3 gameplay meta levels');

  w.hero.weapons[0].evolved = true;
  assert.equal(worldMod.heroVisualTier(w), 3, 'tier 3 when weapon evolved');

  // All 4 heroes render cleanly at tiers 1, 2, 3 and tier 3 emits more draw ops than tier 1
  for (const heroId of ['rostam', 'sohrab', 'gordafarid', 'siavash']) {
    const hw = createWorld({ hero: data.heroes[heroId], waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
    addWeapon(hw, data.heroes[heroId].startWeapon, data.weapons[data.heroes[heroId].startWeapon]);
    const c = makeCountingCtx();
    drawHeroSprite(c.ctx, hw);
    const ops1 = c.getOps();

    hw.hero.weapons[0].level = 3;
    c.resetOps();
    drawHeroSprite(c.ctx, hw);
    const ops2 = c.getOps();

    hw.hero.weapons[0].evolved = true;
    addWeapon(hw, 'bow', data.weapons.bow);
    c.resetOps();
    drawHeroSprite(c.ctx, hw);
    const ops3 = c.getOps();

    assert.ok(ops2 >= ops1 && ops3 > ops1, `${heroId} tier ops grow (${ops1} -> ${ops2} -> ${ops3})`);
  }
});

// 3. Union slot-0 priority, evoPair label, fusion freeing slot, dezh_rooyin shieldFront=0.75 & dynamic hurtHero
await test('Unions prioritize slot 0, attach evoPair label, fuse 2 weapons into 1, and fix hurtHero shieldFront', () => {
  const data = loadData();
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 19 });
  addWeapon(w, 'mace', data.weapons.mace);
  addWeapon(w, 'lanceshield', data.weapons.lanceshield);

  // Pair hint when one source is owned and partner is offered
  const wPair = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 23 });
  addWeapon(wPair, 'bow', data.weapons.bow);
  let sawUnionPair = false;
  for (let i = 0; i < 40 && !sawUnionPair; i++) {
    const offer = rollChoices(wPair, data).find((c) => c.type === 'new-weapon' && c.id === 'spear');
    if (offer?.evoPair?.id === 'tir_arash_kamangir' && offer.evoPair.label === 'جفت ترکیب') sawUnionPair = true;
  }
  assert.ok(sawUnionPair, 'evoPair with label جفت ترکیب attached for Union partner');

  // Both maxed -> Union offered in slot 0
  w.hero.weapons[0].level = 5;
  w.hero.weapons[1].level = 5;
  const offers = rollChoices(w, data);
  assert.equal(offers[0].type, 'union', 'Union prioritized in slot 0');
  assert.equal(offers[0].id, 'dezh_rooyin');

  // Fuse both into 1 Union slot
  w.pendingLevelUps = 1;
  w.events.length = 0;
  applyChoice(w, offers[0], data);
  assert.equal(w.hero.weapons.length, 1, '2 sources fused into 1 Union slot');
  const u = w.hero.weapons[0];
  assert.equal(u.id, 'dezh_rooyin');
  assert.equal(u.union, true);
  assert.equal(u.evolved, true);
  assert.equal(u.evolvedId, 'dezh_rooyin');
  assert.equal(w.hero.shieldFront, 0.75, 'dezh_rooyin raised shieldFront to 0.75');
  assert.ok(w.events.some((ev) => ev.type === 'evolution' && ev.union === true), 'evolution event with union=true');

  // hurtHero honors actual shieldFront (0.75 -> 75% front reduction, NOT hardcoded 50%)
  w.hero.moveX = 1;
  w.hero.moveY = 0;
  w.hero.hp = 100;
  w.hero.maxHp = 100;
  hurtHero(w, 40, data, 100, 0, 'دیو');
  assert.equal(w.hero.hp, 90, '75% front reduction turned 40 dmg into 10 dmg');

  // Codex records Union evolvedId into codex.evolutions
  const save = migrateSave({});
  recordCodex(save, w);
  assert.ok(save.codex.evolutions.includes('dezh_rooyin'), 'codex records union evolvedId');
});

// 4. All 3 Unions fire cleanly + horizon-arrow shock splash + Phoenix ember pool & pulse
await test('all 3 Unions fire cleanly with unique mechanics and render without NaN', () => {
  const data = loadData();

  // tir_arash_kamangir (horizon arrow + shock splash)
  const w1 = createWorld({ hero: data.heroes.sohrab, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 31 });
  w1.hero.weapons = [{ id: 'tir_arash_kamangir', level: 5, union: true, evolved: true, evolvedId: 'tir_arash_kamangir', evolvedName: 'تیر آرش کمانگیر', timer: 0, limitBreak: 0, lbMods: { damageMult: 1, rangeMult: 1, cooldownMult: 1, extraCount: 0 } }];
  const e1 = spawnEnemy(w1, data.enemies.div_heavy, 120, 0);
  const e2 = spawnEnemy(w1, data.enemies.div_heavy, 135, 25);
  e1.hp = 500;
  e2.hp = 500;
  updateWeapons(w1, 0.016, data);
  assert.ok(w1.bullets.length >= 1 && w1.bullets[0].shape === 'horizon-arrow', 'fired horizon-arrow');
  w1.bullets[0].x = 120;
  w1.bullets[0].y = 0;
  updateBullets(w1, 0.001, data);
  assert.ok(e1.hp < 500 && e2.hp < 500, 'horizon-arrow applied shock splash damage');

  // dezh_rooyin (360-deg swing + heavy knockback)
  const w2 = createWorld({ hero: data.heroes.gordafarid, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 32 });
  w2.hero.weapons = [{ id: 'dezh_rooyin', level: 5, union: true, evolved: true, evolvedId: 'dezh_rooyin', evolvedName: 'دژ رویین', timer: 0, limitBreak: 0, lbMods: { damageMult: 1, rangeMult: 1, cooldownMult: 1, extraCount: 0 } }];
  const behind = spawnEnemy(w2, data.enemies.div_heavy, -80, 0);
  behind.hp = 500;
  updateWeapons(w2, 0.016, data);
  assert.ok(behind.hp < 500, 'dezh_rooyin hit enemy behind hero (360 deg)');

  // angha_atashin (phoenix orbit + firePool + 3s pulse)
  const w3 = createWorld({ hero: data.heroes.siavash, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 33 });
  w3.hero.weapons = [{ id: 'angha_atashin', level: 5, union: true, evolved: true, evolvedId: 'angha_atashin', evolvedName: 'عنقای آتشین', timer: 0, pulseTimer: 0, angle: 0, hitTimes: new Map(), limitBreak: 0, lbMods: { damageMult: 1, rangeMult: 1, cooldownMult: 1, extraCount: 0 } }];
  const pe = spawnEnemy(w3, data.enemies.div_heavy, 90, 0);
  pe.hp = 500;
  updateWeapons(w3, 0.6, data);
  assert.ok(w3.hero.weapons[0].orbit?.phoenix === true, 'phoenix orbit tagged');
  assert.ok(w3.firePools.length >= 1, 'phoenix dropped fire pool');
  assert.ok(pe.hp < 500, 'phoenix pulse damaged nearby enemy');

  // Render smoke test for horizon-arrow + phoenix + Tier 3 ring
  const prevWin = globalThis.window;
  globalThis.window = { devicePixelRatio: 1, addEventListener() {}, matchMedia: () => ({ matches: false }) };
  try {
    const c = makeCountingCtx();
    const renderer = createRenderer({ clientWidth: 1280, clientHeight: 720, width: 1280, height: 720, getContext: () => c.ctx });
    w3.bullets.push({ x: 60, y: 0, vx: 600, vy: 0, r: 8, angle: 0, shape: 'horizon-arrow', len: 48, color: '#ffd460', trail: [{ x: 30, y: 0 }], evolved: true });
    renderer.draw(w3, 0.5, { x: 0, y: 0, zoom: 1 }, { active: false });
    assert.ok(c.getOps() > 40, 'canvas drew union visuals with zero NaN');
  } finally {
    globalThis.window = prevWin;
  }
});

// 5. Limit Break offered when weapons & passives maxed, and chests support Unions cleanly
await test('Limit Break grows maxed weapons and chests prioritize eligible Unions without crashing', () => {
  const data = loadData();
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 41 });
  w.hero.weapons = [
    { id: 'dezh_rooyin', level: 5, union: true, evolved: true, evolvedId: 'dezh_rooyin', evolvedName: 'دژ رویین', sources: ['mace', 'lanceshield'], timer: 0, limitBreak: 0, lbMods: { damageMult: 1, rangeMult: 1, cooldownMult: 1, extraCount: 0 } },
    { id: 'tir_arash_kamangir', level: 5, union: true, evolved: true, evolvedId: 'tir_arash_kamangir', evolvedName: 'تیر آرش کمانگیر', sources: ['bow', 'spear'], timer: 0, limitBreak: 0, lbMods: { damageMult: 1, rangeMult: 1, cooldownMult: 1, extraCount: 0 } },
    { id: 'dagger', level: 5, timer: 0, evolved: true, evolvedId: 'tigh_tizpar', evo: { damageMult: 1.35 } },
    { id: 'simorgh', level: 5, timer: 0, evolved: true, evolvedId: 'farr_simorgh', evo: { damageMult: 1.45 } },
  ];
  for (const p of data.upgrades.passives) w.hero.passives[p.id] = p.maxLevel;

  const offers = rollChoices(w, data);
  assert.ok(offers.some((c) => c.type === 'limit-break'), 'offers limit-break when maxed');
  const lb = offers.find((c) => c.type === 'limit-break');
  const targetBefore = w.hero.weapons.find((it) => it.id === lb.weaponId);
  const lbBefore = targetBefore.limitBreak || 0;
  w.pendingLevelUps = 1;
  applyChoice(w, lb, data);
  assert.equal(targetBefore.limitBreak, lbBefore + 1, 'limitBreak incremented');

  // Chest prioritizes eligible Union in slot 0 and handles existing Union safely
  const wc = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 47 });
  addWeapon(wc, 'bow', data.weapons.bow);
  addWeapon(wc, 'spear', data.weapons.spear);
  wc.hero.weapons[0].level = 5;
  wc.hero.weapons[1].level = 5;
  wc.time = 300;
  wc.pendingChests = 1;
  wc.pendingChestQueue = [{ minCount: 3 }];
  const reward = rollChestReward(wc, data, { minCount: 3 });
  assert.equal(reward.items[0].type, 'union', 'chest prioritizes eligible Union in slot 0');
  assert.equal(reward.items[0].id, 'tir_arash_kamangir');
  applyChestReward(wc, reward, data);
  assert.ok(wc.hero.weapons.some((it) => it.id === 'tir_arash_kamangir' && it.union === true), 'chest fused Union');
});

console.log(`\n${passed} phase-c checks passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
