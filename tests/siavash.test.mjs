// Phase 5 Hero #4 Siavash test suite: data integrity, catalog parity, firewalk
// special, firePools cap & burn ticks, firebrand weapon, atashkadeh_javid
// evolution, challenge URL parsing, and zero-NaN portrait/sprite/pool rendering.
// Pure Node, zero extra dependencies.

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createWorld, addWeapon, spawnEnemy } from '../web/src/game/world.js';
import { stepWorld, rollChoices, applyChoice } from '../web/src/game/step.js';
import { updateWeapons } from '../web/src/game/weapons.js';
import { hurtHero } from '../web/src/game/hero.js';
import { drawHeroSprite, drawHeroPortrait } from '../web/src/render/heroes.js';
import { createRenderer } from '../web/src/render/canvas.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));

function makeCtx() {
  const grad = { addColorStop() {} };
  const ops = [];
  const ctx = new Proxy(
    {},
    {
      get(_, k) {
        if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad;
        if (k === 'measureText') return () => ({ width: 10 });
        if (k === 'createPattern') return () => null;
        return (...args) => {
          ops.push([String(k), ...args]);
          for (const v of args) {
            if (typeof v === 'number') assert.ok(Number.isFinite(v), `non-finite ${String(k)}: ${JSON.stringify(args)}`);
          }
        };
      },
      set() { return true; },
    },
  );
  return { ctx, ops };
}

function loadBaseData() {
  const heroes = {
    rostam: j('heroes/rostam.json'),
    sohrab: j('heroes/sohrab.json'),
    gordafarid: j('heroes/gordafarid.json'),
  };
  if (existsSync(new URL('heroes/siavash.json', root))) heroes.siavash = j('heroes/siavash.json');
  const weapons = Object.fromEntries(
    ['mace', 'bow', 'dagger', 'simorgh', 'spear', 'lanceshield'].map((id) => [id, j(`weapons/${id}.json`)])
  );
  if (existsSync(new URL('weapons/firebrand.json', root))) weapons.firebrand = j('weapons/firebrand.json');
  return {
    heroes,
    weapons,
    enemies: Object.fromEntries(
      ['div_light', 'div_heavy', 'div_archer', 'div_bomber', 'div_shield', 'div_stalker'].map((id) => [id, j(`enemies/${id}.json`)])
    ),
    bosses: { div_sepid: j('bosses/div_sepid.json'), akvan: j('bosses/akvan.json') },
    waves: j('waves.json'),
    upgrades: j('upgrades.json'),
    meta: j('meta.json'),
    daily: j('daily.json'),
    evolutions: j('evolutions.json'),
  };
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

// 1. Data files: siavash.json, firebrand.json, evolutions.json, meta.json, daily.json
await test('Siavash data files, evolution, meta unlock, and daily pool are complete', () => {
  const data = loadBaseData();
  assert.ok(data.heroes.siavash, 'web/data/heroes/siavash.json must exist');
  assert.equal(data.heroes.siavash.id, 'siavash');
  assert.equal(data.heroes.siavash.startWeapon, 'firebrand');
  assert.equal(data.heroes.siavash.special.id, 'firewalk');
  assert.equal(data.heroes.siavash.special.charges, 3);
  assert.equal(data.heroes.siavash.special.damageTaken, 0.4);
  assert.equal(data.heroes.siavash.special.speedMult, 1.25);

  assert.ok(data.weapons.firebrand, 'web/data/weapons/firebrand.json must exist');
  assert.equal(data.weapons.firebrand.kind, 'fire-ring');
  assert.equal(data.weapons.firebrand.levels.length, 5);
  assert.ok(typeof data.weapons.firebrand.summary === 'string' && data.weapons.firebrand.summary.length >= 8);

  const evo = data.evolutions.find((e) => e.id === 'atashkadeh_javid');
  assert.ok(evo, 'atashkadeh_javid evolution must exist');
  assert.equal(evo.weapon, 'firebrand');
  assert.equal(evo.passive, 'damage');

  const unlock = data.meta.upgrades.find((u) => u.id === 'unlock_siavash');
  assert.ok(unlock && unlock.baseCost === 2200 && unlock.maxLevel === 1, 'unlock_siavash in meta.json');
  assert.ok(data.daily.heroes.includes('siavash'), 'siavash included in daily.json heroes');
});

// 2. activateFirewalk special: speed surge, 40% incoming damage, capped firePools, enemy burn, cooldown/re-entry
await test('activateFirewalk grants surge, 40% damage intake, capped firePools, and blocks re-entry', async () => {
  const data = loadBaseData();
  assert.ok(data.heroes.siavash, 'siavash.json required');
  const heroMod = await import('../web/src/game/hero.js');
  const worldMod = await import('../web/src/game/world.js');
  const rcMod = await import('../web/src/game/run-commit.js');
  assert.equal(typeof heroMod.activateFirewalk, 'function', 'activateFirewalk exported');
  assert.equal(typeof worldMod.addFirePool, 'function', 'addFirePool exported');
  assert.equal(worldMod.MAX_FIRE_POOLS, 24, 'MAX_FIRE_POOLS = 24');

  const w = createWorld({ hero: data.heroes.siavash, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 77 });
  assert.ok(w.hero.firewalk, 'hero.firewalk initialized');
  assert.equal(w.hero.firewalk.charges, 3);
  assert.equal(heroMod.activateFirewalk(w), true, 'firewalk activates');
  assert.equal(w.hero.firewalk.charges, 2, 'consumed 1 charge');
  assert.equal(heroMod.activateFirewalk(w), false, 'blocked while active');
  assert.ok(w.firePools.length >= 1, 'spawned initial fire pool');

  // Incoming damage reduced to 40% while active
  const hpBefore = w.hero.hp;
  hurtHero(w, 50, data, 10, 0, 'تست');
  assert.ok(Math.abs(hpBefore - w.hero.hp - 20) < 0.01, `expected 20 dmg (40% of 50), got ${hpBefore - w.hero.hp}`);

  // Speed surge while moving + firePool burn damages enemy
  const x0 = w.hero.x;
  const target = spawnEnemy(w, data.enemies.div_heavy, 0, 0);
  target.speed = 0;
  target.hp = 500;
  for (let i = 0; i < 60; i++) {
    stepWorld(w, 1 / 60, data, { mode: 'vector', active: true, vx: 1, vy: 0, keys: null });
  }
  assert.ok(w.hero.x - x0 > data.heroes.siavash.speed * 1.15, `speed surge active (moved ${w.hero.x - x0})`);
  assert.ok(target.hp < 500, 'enemy inside firePool took burn damage');

  // Respect MAX_FIRE_POOLS = 24 cap
  for (let i = 0; i < 40; i++) worldMod.addFirePool(w, i * 5, 0, 30, 10, 2, false);
  assert.equal(w.firePools.length, 24, 'firePools strictly capped at 24');

  // Respect canActivateSpecial when paused/levelingUp
  const run = rcMod.createRunContext({ id: 1, world: w });
  run.paused = true;
  assert.equal(rcMod.canActivateSpecial(run), false, 'blocked while paused');
  run.paused = false;
  run.levelingUp = true;
  assert.equal(rcMod.canActivateSpecial(run), false, 'blocked while levelingUp');
});

// 3. firebrand fire-ring weapon + atashkadeh_javid evolution
await test('firebrand emits flame ring + pool and atashkadeh_javid boosts dmg, range, twin pulse', () => {
  const data = loadBaseData();
  assert.ok(data.heroes.siavash && data.weapons.firebrand, 'siavash and firebrand required');

  const w = createWorld({ hero: data.heroes.siavash, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 88 });
  addWeapon(w, 'firebrand', data.weapons.firebrand);
  const e = spawnEnemy(w, data.enemies.div_heavy, 50, 0);
  e.speed = 0;
  e.hp = 500;
  const hpBeforeBase = e.hp;
  updateWeapons(w, 0.016, data);
  const baseTickDmg = hpBeforeBase - e.hp;
  assert.ok(baseTickDmg > 0, 'firebrand damaged nearby enemy');
  assert.ok(w.firePools.length >= 1, 'firebrand spawned ember pool');

  // Evolve firebrand Lv5 + damage -> atashkadeh_javid
  const fb = w.hero.weapons[0];
  fb.level = 5;
  w.hero.passives.damage = 1;
  const offers = rollChoices(w, data);
  assert.equal(offers[0].id, 'atashkadeh_javid', 'offers atashkadeh_javid in slot 0');
  applyChoice(w, offers[0], data);
  assert.equal(fb.evolved, true);
  assert.equal(fb.evolvedName, 'آتشکده‌ی جاوید');

  w.swings.length = 0;
  fb.auraTick = 0;
  const hpBeforeEvo = e.hp;
  updateWeapons(w, 0.016, data);
  assert.equal(w.swings.length, 2, 'evolved firebrand spawns twin ring pulse');
  assert.equal(w.swings[0].evolved, true, 'ring tagged evolved');
  assert.ok(w.swings[0].range > data.weapons.firebrand.levels[4].radius * 1.2, 'range boosted +30%');
  assert.ok(hpBeforeEvo - e.hp > data.weapons.firebrand.levels[4].damage * 0.45 * 1.35, 'damage boosted x1.45');
});

// 4. Challenge URL accepts siavash
await test('parseChallengeParams accepts hero=siavash', async () => {
  const { parseChallengeParams } = await import('../web/src/game/run-commit.js');
  assert.deepEqual(
    parseChallengeParams('?seed=77&hero=siavash'),
    { mode: null, seed: 77, hero: 'siavash' },
    'siavash accepted in challenge params'
  );
});

// 5. Render sprite, portrait, and firePools with zero NaN
await test('drawHeroSprite, drawHeroPortrait, and canvas draw siavash and firePools without NaN', () => {
  const data = loadBaseData();
  assert.ok(data.heroes.siavash && data.weapons.firebrand, 'siavash data required');
  const prevWin = globalThis.window;
  globalThis.window = { devicePixelRatio: 1, addEventListener() {}, matchMedia: () => ({ matches: false }) };
  try {
    const s = makeCtx();
    const w = createWorld({ hero: data.heroes.siavash, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 99 });
    addWeapon(w, 'firebrand', data.weapons.firebrand);
    w.hero.firewalk.active = true;
    w.firePools.push(
      { x: -20, y: 0, r: 34, dmg: 20, life: 2, maxLife: 2, tick: 0.1, evolved: false },
      { x: 25, y: 12, r: 42, dmg: 30, life: 1.5, maxLife: 2, tick: 0.1, evolved: true }
    );
    drawHeroSprite(s.ctx, w);
    assert.ok(s.ops.length > 20, 'sprite drew Siavash');

    const p = makeCtx();
    drawHeroPortrait(p.ctx, 64, 64, data.heroes.siavash, 0.5);
    assert.ok(p.ops.length > 20, 'portrait drew Siavash');

    const c = makeCtx();
    const mockCanvas = { clientWidth: 390, clientHeight: 844, width: 390, height: 844, getContext: () => c.ctx };
    const renderer = createRenderer(mockCanvas);
    renderer.draw(w, 0.5, { x: 0, y: 0, zoom: 1 }, { active: false });
    assert.ok(c.ops.length > 50, 'canvas drew Siavash with firePools and firewalk aura');
  } finally {
    globalThis.window = prevWin;
  }
});

console.log(`\n${passed} siavash checks passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
