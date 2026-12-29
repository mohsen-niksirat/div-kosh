// Phase 4 evolutions & polish test suite: 6 Shahnameh weapon evolutions,
// evo stat multipliers, evolution audio, irregular painted splatters & golden FX,
// and atomic cache-first Service Worker update contract.
// Pure Node, zero extra dependencies.

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createWorld, addWeapon, spawnEnemy } from '../web/src/game/world.js';
import { rollChoices, applyChoice } from '../web/src/game/step.js';
import { updateWeapons } from '../web/src/game/weapons.js';
import { sfx } from '../web/src/core/audio.js';
import { createRenderer } from '../web/src/render/canvas.js';

const j = (p) => JSON.parse(readFileSync(new URL('../web/data/' + p, import.meta.url), 'utf8'));
const WEAPON_IDS = ['mace', 'bow', 'dagger', 'simorgh', 'spear', 'lanceshield', 'firebrand', 'kamand', 'kaveh_axe', 'wind_whip', 'mirror_shield', 'whirlpool', 'twin_javelins', 'moon_ring', 'damavand_rain', 'war_drum'];
const baseData = {
  heroes: {
    rostam: j('heroes/rostam.json'),
    sohrab: j('heroes/sohrab.json'),
    gordafarid: j('heroes/gordafarid.json'),
  },
  weapons: Object.fromEntries(WEAPON_IDS.map((id) => [id, j(`weapons/${id}.json`)])),
  enemies: Object.fromEntries(
    ['div_light', 'div_heavy', 'div_archer', 'div_bomber', 'div_shield', 'div_stalker'].map((id) => [id, j(`enemies/${id}.json`)])
  ),
  bosses: {
    div_sepid: j('bosses/div_sepid.json'),
    akvan: j('bosses/akvan.json'),
  },
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
};

function makeCanvasMock() {
  const ops = [];
  const ctx = {
    canvas: { width: 390, height: 844 },
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: '',
    shadowBlur: 0,
    setTransform(...args) { ops.push(['setTransform', ...args]); },
    save() { ops.push(['save']); },
    restore() { ops.push(['restore']); },
    translate(...args) { ops.push(['translate', ...args]); },
    rotate(...args) { ops.push(['rotate', ...args]); },
    scale(...args) { ops.push(['scale', ...args]); },
    fillRect(...args) { ops.push(['fillRect', ...args]); },
    strokeRect(...args) { ops.push(['strokeRect', ...args]); },
    rect(...args) { ops.push(['rect', ...args]); },
    clip() {},
    clearRect() {},
    beginPath() { ops.push(['beginPath']); },
    closePath() { ops.push(['closePath']); },
    moveTo(...args) { ops.push(['moveTo', ...args]); },
    lineTo(...args) { ops.push(['lineTo', ...args]); },
    quadraticCurveTo(...args) { ops.push(['quadraticCurveTo', ...args]); },
    bezierCurveTo(...args) { ops.push(['bezierCurveTo', ...args]); },
    arc(...args) { ops.push(['arc', ...args]); },
    ellipse(...args) { ops.push(['ellipse', ...args]); },
    fill() { ops.push(['fill', ctx.fillStyle, ctx.globalAlpha]); },
    stroke() { ops.push(['stroke', ctx.strokeStyle, ctx.globalAlpha]); },
    setLineDash() {},
    fillText() {},
    createPattern() { return null; },
    createRadialGradient() { return { addColorStop() {} }; },
    createLinearGradient() { return { addColorStop() {} }; },
  };
  const canvas = {
    clientWidth: 390,
    clientHeight: 844,
    width: 390,
    height: 844,
    getContext: () => ctx,
  };
  return { canvas, ctx, ops };
}

function loadEvoList() {
  const url = new URL('../web/data/evolutions.json', import.meta.url);
  assert.ok(existsSync(url), 'web/data/evolutions.json must exist');
  const raw = JSON.parse(readFileSync(url, 'utf8'));
  return Array.isArray(raw) ? raw : raw?.evolutions || [];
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

// 1. evolutions.json validates all weapon + passive evolutions.
await test('evolutions.json defines valid weapon + passive evolutions for every weapon', () => {
  const evos = loadEvoList();
  assert.equal(evos.length, WEAPON_IDS.length, `expected ${WEAPON_IDS.length} evolutions`);
  const validPassives = new Set(baseData.upgrades.passives.map((p) => p.id));
  const seenIds = new Set();
  const seenWeapons = new Set();
  for (const evo of evos) {
    assert.ok(evo.id && !seenIds.has(evo.id), `unique evo id: ${evo.id}`);
    assert.ok(baseData.weapons[evo.weapon], `weapon exists: ${evo.weapon}`);
    assert.ok(!seenWeapons.has(evo.weapon), `one evo per weapon: ${evo.weapon}`);
    assert.ok(validPassives.has(evo.passive), `passive exists: ${evo.passive}`);
    assert.ok(typeof evo.name === 'string' && evo.name.length > 0, `name present: ${evo.id}`);
    assert.ok(typeof evo.desc === 'string' && evo.desc.length > 0, `desc present: ${evo.id}`);
    assert.ok(evo.stats && typeof evo.stats === 'object', `stats present: ${evo.id}`);
    seenIds.add(evo.id);
    seenWeapons.add(evo.weapon);
  }
  const shield = evos.find((e) => e.id === 'separ_rooyintan');
  assert.equal(shield?.stats?.frontReduce, 0.7, 'separ_rooyintan sets frontReduce = 0.7');
});

// 2. rollChoices eligibility & slot-0 priority + applyChoice evolution application.
await test('rollChoices gates evolution on maxLevel + passive and applyChoice evolves cleanly', () => {
  const evos = loadEvoList();
  const data = { ...baseData, evolutions: evos };

  // Below maxLevel with passive: NOT offered
  const w1 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 11 });
  addWeapon(w1, 'mace', data.weapons.mace);
  w1.hero.weapons[0].level = 4;
  w1.hero.passives.damage = 1;
  assert.ok(!rollChoices(w1, data).some((c) => c.type === 'evolution'), 'not offered before level 5');

  // At maxLevel without passive: NOT offered
  w1.hero.weapons[0].level = 5;
  w1.hero.passives = {};
  assert.ok(!rollChoices(w1, data).some((c) => c.type === 'evolution'), 'not offered without paired passive');

  // At maxLevel WITH passive: offered in slot 0 with contract fields
  w1.hero.passives.damage = 1;
  w1.pendingLevelUps = 1;
  const offers = rollChoices(w1, data);
  assert.equal(offers[0].type, 'evolution', 'eligible evolution prioritized in slot 0');
  assert.equal(offers[0].id, 'gorz_gawsar', 'mace + damage offers gorz_gawsar');
  assert.equal(offers[0].weaponId, 'mace', 'weaponId field matches contract');
  assert.equal(offers[0].name, 'گرز گاوسر', 'name field matches contract');

  // Apply evolution and verify weapon flags + event + non-evolved weapon intact
  addWeapon(w1, 'bow', data.weapons.bow);
  w1.events.length = 0;
  applyChoice(w1, offers[0], data);
  const mace = w1.hero.weapons.find((w) => w.id === 'mace');
  const bow = w1.hero.weapons.find((w) => w.id === 'bow');
  assert.equal(mace.evolved, true, 'mace marked evolved');
  assert.equal(mace.evolvedName, 'گرز گاوسر', 'mace carries evolvedName');
  assert.equal(mace.evo.damageMult, 1.5, 'mace carries evo stats');
  assert.ok(!bow.evolved, 'other weapons remain non-evolved');
  assert.ok(w1.events.some((ev) => ev.type === 'evolution'), 'evolution event emitted');

  // Not offered again after evolving
  assert.ok(!rollChoices(w1, data).some((c) => c.type === 'evolution'), 'evolved weapon not offered again');

  // separ_rooyintan raises hero.shieldFront to 0.7
  const w2 = createWorld({ hero: data.heroes.gordafarid, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 13 });
  addWeapon(w2, 'lanceshield', data.weapons.lanceshield);
  w2.hero.weapons[0].level = 5;
  w2.hero.passives.max_hp = 1;
  w2.pendingLevelUps = 1;
  const gOffers = rollChoices(w2, data);
  assert.equal(gOffers[0].id, 'separ_rooyintan', 'lanceshield + max_hp offers separ_rooyintan');
  applyChoice(w2, gOffers[0], data);
  assert.equal(w2.hero.shieldFront, 0.7, 'separ_rooyintan raises shieldFront to 0.7');
});

// 3. weapons.js honors evo multipliers and tags evolved: true on swings, bullets, and orbits.
await test('weapons.js applies w.evo multipliers and tags evolved projectiles/swings/orbits', () => {
  const evos = loadEvoList();
  const data = { ...baseData, evolutions: evos };

  // Melee (mace -> gorz_gawsar)
  const wm = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 21 });
  addWeapon(wm, 'mace', data.weapons.mace);
  const mace = wm.hero.weapons[0];
  mace.level = 5;
  mace.evolved = true;
  mace.evo = evos.find((e) => e.id === 'gorz_gawsar').stats;
  const mTarget = spawnEnemy(wm, data.enemies.div_heavy, wm.hero.x + 120, wm.hero.y);
  const mHpBefore = mTarget.hp;
  updateWeapons(wm, 0.016, data);
  assert.equal(wm.swings.length, 1, 'evolved mace swung at extended range');
  assert.equal(wm.swings[0].evolved, true, 'swing tagged evolved');
  assert.ok(wm.swings[0].range > data.weapons.mace.levels[4].range, 'range multiplied');
  assert.ok(mTarget.hp < mHpBefore - 90, `damage multiplied (dealt ${mHpBefore - mTarget.hp})`);
  assert.ok(mace.timer < data.weapons.mace.cooldown, 'cooldown multiplied');

  // Bow (kaman_arash: extraPierce + cooldownMult + damageMult)
  const wb = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 22 });
  addWeapon(wb, 'bow', data.weapons.bow);
  const bow = wb.hero.weapons[0];
  bow.level = 5;
  bow.evolved = true;
  bow.evo = evos.find((e) => e.id === 'kaman_arash').stats;
  spawnEnemy(wb, data.enemies.div_light, wb.hero.x + 160, wb.hero.y);
  updateWeapons(wb, 0.016, data);
  assert.ok(wb.bullets.length >= 4, 'bow fired full volley');
  assert.equal(wb.bullets[0].evolved, true, 'arrow tagged evolved');
  assert.equal(wb.bullets[0].pierce, data.weapons.bow.levels[4].pierce + 2, 'extraPierce applied');
  assert.ok(Math.abs(wb.bullets[0].dmg - data.weapons.bow.levels[4].damage * 1.4) < 0.01, 'damageMult applied');

  // Dagger (tigh_tizpar: extraCount)
  const wd = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 23 });
  addWeapon(wd, 'dagger', data.weapons.dagger);
  const dag = wd.hero.weapons[0];
  dag.level = 5;
  dag.evolved = true;
  dag.evo = evos.find((e) => e.id === 'tigh_tizpar').stats;
  spawnEnemy(wd, data.enemies.div_light, wd.hero.x + 150, wd.hero.y);
  updateWeapons(wd, 0.016, data);
  assert.equal(wd.bullets.length, data.weapons.dagger.levels[4].count + 2, 'extraCount applied on dagger');
  assert.equal(wd.bullets[0].evolved, true, 'dagger tagged evolved');

  // Orbit (simorgh -> farr_simorgh: extraCount + spinMult + evolved)
  const ws = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 24 });
  addWeapon(ws, 'simorgh', data.weapons.simorgh);
  const sim = ws.hero.weapons[0];
  sim.level = 5;
  sim.evolved = true;
  sim.evo = evos.find((e) => e.id === 'farr_simorgh').stats;
  const startAngle = sim.angle;
  updateWeapons(ws, 0.1, data);
  assert.equal(sim.orbit.count, data.weapons.simorgh.levels[4].count + 2, 'extraCount applied on simorgh');
  assert.equal(sim.orbit.evolved, true, 'orbit tagged evolved');
  assert.ok(sim.angle - startAngle > data.weapons.simorgh.levels[4].spin * 0.1 * 1.1, 'spinMult applied');
});

// 4. sfx.evolution() exists and runs cleanly without AudioContext.
await test('sfx.evolution exists and degrades safely without AudioContext', () => {
  assert.equal(typeof sfx.evolution, 'function', 'sfx.evolution is a function');
  assert.doesNotThrow(() => sfx.evolution(), 'safe when no AudioContext');
});

// 5. canvas.js draws evolved gold effects and irregular multi-lobe painted splatters safely.
await test('canvas.js draws evolved gold FX and irregular multi-lobe painted splatters without NaN', () => {
  const prevWin = globalThis.window;
  globalThis.window = {
    devicePixelRatio: 1,
    addEventListener() {},
    matchMedia: () => ({ matches: false }),
  };
  try {
    const { canvas, ops } = makeCanvasMock();
    const renderer = createRenderer(canvas);
    const w = createWorld({ hero: baseData.heroes.rostam, waves: baseData.waves, upgrades: baseData.upgrades, meta: {}, weapons: baseData.weapons });
    addWeapon(w, 'simorgh', baseData.weapons.simorgh);
    w.hero.weapons[0].evolved = true;
    w.hero.weapons[0].orbit = { count: 2, radius: 64, evolved: true };
    w.decals.push(
      { kind: 'splatter', x: 10, y: 20, r: 18, rot: 0.4, color: 'rgba(130,115,180,0.44)', alpha: 0.5 },
      { kind: 'splatter', x: -30, y: 15, r: 14, rot: 1.7, color: 'rgba(112,24,36,0.44)', alpha: 0.45 }
    );
    (w.swings ||= []).push({ x: 0, y: 0, base: 0, arc: 1.8, range: 95, t: 0.05, dur: 0.18, color: '#fde68a', evolved: true });
    w.bullets.push(
      { x: 30, y: 0, vx: 300, vy: 0, r: 4, angle: 0, shape: 'arrow', color: '#fbbf24', trail: [{ x: 15, y: 0 }], evolved: true },
      { x: 50, y: 10, vx: 400, vy: 0, r: 5, angle: 0.2, shape: 'spear', len: 30, color: '#f5c15d', trail: [], evolved: true }
    );
    renderer.draw(w, 0.5, { x: 0, y: 0, zoom: 1 }, { active: false });

    const curves = ops.filter((o) => o[0] === 'quadraticCurveTo' || o[0] === 'bezierCurveTo');
    assert.ok(curves.length >= 6, `expected multi-lobe splatter curves, got ${curves.length}`);

    for (const op of ops) {
      for (const v of op) {
        if (typeof v === 'number') assert.ok(Number.isFinite(v), `non-finite canvas op: ${JSON.stringify(op)}`);
      }
    }
  } finally {
    globalThis.window = prevWin;
  }
});

// 6. web/sw.js atomic cache-first contract + SKIP_WAITING message (no unconditional skipWaiting).
await test('web/sw.js serves HTML and assets atomically cache-first and waits for SKIP_WAITING', () => {
  const swSrc = readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8');
  assert.ok(swSrc.includes("SKIP_WAITING"), 'sw.js handles SKIP_WAITING message');
  assert.ok(swSrc.includes("addEventListener('message'"), 'sw.js registers message listener');
  const installMatch = swSrc.match(/addEventListener\('install'[\s\S]*?\}\);/);
  assert.ok(installMatch, 'install handler found');
  assert.ok(!installMatch[0].includes('skipWaiting'), 'install handler must NOT call skipWaiting unconditionally');
  assert.ok(!swSrc.includes('HTML navigations: network-first'), 'HTML navigations must NOT be network-first');
  assert.ok(swSrc.includes('caches.open(CACHE_NAME)') && swSrc.includes('cache.match('), 'uses cache.match scoped to CACHE_NAME for atomic cache-first serving');
});

console.log(`\n${passed} evolution checks passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
