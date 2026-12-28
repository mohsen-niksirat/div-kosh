// Phase 3 clarity regression suite: weapon summaries, lastAttacker tracking,
// fair daily challenge options, share/challenge URL validation, improvement hints,
// primary-button pointerdown guard, and sw.js asset manifest coherence.
// Pure Node, zero extra dependencies.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPointer } from '../web/src/core/engine.js';
import { createWorld, addWeapon, spawnEnemy } from '../web/src/game/world.js';
import { rollChoices } from '../web/src/game/step.js';
import { hurtHero } from '../web/src/game/hero.js';
import { updateEnemies } from '../web/src/game/enemies.js';
import { updateBullets } from '../web/src/game/effects.js';

const WEB_DIR = fileURLToPath(new URL('../web/', import.meta.url));
const j = (p) => JSON.parse(readFileSync(new URL('../web/data/' + p, import.meta.url), 'utf8'));
const WEAPON_IDS = ['mace', 'bow', 'dagger', 'simorgh', 'spear', 'lanceshield'];
const data = {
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
  daily: j('daily.json'),
};

function makeCanvas() {
  const listeners = {};
  return {
    addEventListener(t, fn) { (listeners[t] ||= []).push(fn); },
    dispatch(t, e = {}) { for (const fn of listeners[t] || []) fn(e); },
    getBoundingClientRect() { return { left: 0, top: 0, width: 390, height: 844 }; },
    setPointerCapture() {},
  };
}

function walkFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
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

// 1. All 6 weapon JSONs have distinct, non-empty Persian summaries; rollChoices surfaces them.
await test('all 6 weapons carry distinct Persian summaries surfaced by rollChoices', () => {
  const seen = new Set();
  for (const id of WEAPON_IDS) {
    const s = data.weapons[id].summary;
    assert.equal(typeof s, 'string', `${id} summary is a string`);
    assert.ok(s.trim().length >= 8, `${id} summary is non-empty`);
    assert.ok(!seen.has(s.trim()), `${id} summary is distinct`);
    seen.add(s.trim());
  }
  assert.notEqual(data.weapons.spear.summary, data.weapons.lanceshield.summary, 'spear and lanceshield differ');
  assert.ok(
    data.weapons.lanceshield.summary.includes('۵۰') || data.weapons.lanceshield.summary.includes('سپر') || data.weapons.lanceshield.summary.includes('کاهش'),
    'lanceshield summary explains frontal defense'
  );

  // Check rollChoices across repeated seeds until spear and lanceshield appear as new-weapon cards.
  const world = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 7 });
  addWeapon(world, 'mace', data.weapons.mace);
  const found = new Map();
  for (let i = 0; i < 60 && found.size < 5; i++) {
    for (const c of rollChoices(world, data)) {
      if (c.type === 'new-weapon') {
        assert.notEqual(c.desc, 'سلاح جدید', `${c.id} must not fall back to bare label`);
        assert.equal(c.desc, data.weapons[c.id].summary, `${c.id} card desc matches summary`);
        found.set(c.id, c.desc);
      }
    }
  }
  assert.ok(found.has('spear') && found.has('lanceshield'), 'saw both spear and lanceshield in level-up offers');
});

// 2. lastAttacker recorded across contact, archer projectile, bomber blast, and Akvan shockwave.
await test('hurtHero and enemy sources record lastAttacker accurately', () => {
  // Direct hurtHero call (backward-compatible 6th arg)
  const w0 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  assert.equal(w0.lastAttacker, null, 'world starts with lastAttacker = null');
  hurtHero(w0, 10, data, 10, 0, 'دیو تست');
  assert.equal(w0.lastAttacker, 'دیو تست', 'hurtHero records attackerName');
  // Invulnerable hit must not overwrite lastAttacker
  hurtHero(w0, 10, data, 10, 0, 'نباید ثبت شود');
  assert.equal(w0.lastAttacker, 'دیو تست', 'blocked hit does not overwrite lastAttacker');

  // Contact damage
  const w1 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  spawnEnemy(w1, data.enemies.div_light, w1.hero.x + 2, w1.hero.y);
  updateEnemies(w1, 0.016, data);
  assert.equal(w1.lastAttacker, data.enemies.div_light.name, 'contact hit records enemy name');

  // Archer projectile
  const w2 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  const arch = spawnEnemy(w2, data.enemies.div_archer, w2.hero.x + 120, w2.hero.y);
  arch.ranged.timer = 0;
  updateEnemies(w2, 0.016, data);
  assert.ok(w2.bullets.length >= 1, 'archer spawned hostile arrow');
  assert.equal(w2.bullets[0].attackerName, data.enemies.div_archer.name, 'arrow carries attackerName');
  w2.bullets[0].x = w2.hero.x;
  w2.bullets[0].y = w2.hero.y;
  updateBullets(w2, 0.001, data);
  assert.equal(w2.lastAttacker, data.enemies.div_archer.name, 'arrow hit records archer name');

  // Bomber blast
  const w3 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  const bomb = spawnEnemy(w3, data.enemies.div_bomber, w3.hero.x + 10, w3.hero.y);
  bomb.exploder.fuse = 0.01;
  updateEnemies(w3, 0.02, data);
  assert.equal(w3.lastAttacker, data.enemies.div_bomber.name, 'bomber blast records bomber name');

  // Akvan shockwave
  const w4 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  const akvan = spawnEnemy(w4, data.bosses.akvan, w4.hero.x + 20, w4.hero.y);
  akvan.shockwave.state = 'windup';
  akvan.shockwave.timer = 0.01;
  updateEnemies(w4, 0.02, data);
  assert.equal(w4.lastAttacker, data.bosses.akvan.name, 'Akvan shockwave records boss name');
});

// 3. Fair daily options + challenge URL builder/parser + improvement hints
await test('run-commit provides fair daily options, safe challenge URL parsing, and honest hints', async () => {
  const mod = await import('../web/src/game/run-commit.js');
  assert.equal(typeof mod.buildDailyOptions, 'function', 'buildDailyOptions exported');
  assert.equal(typeof mod.buildChallengeUrl, 'function', 'buildChallengeUrl exported');
  assert.equal(typeof mod.parseChallengeParams, 'function', 'parseChallengeParams exported');
  assert.equal(typeof mod.buildImprovementHint, 'function', 'buildImprovementHint exported');

  const dOpts = mod.buildDailyOptions({ meta: { vitality: 5, second_weapon: 1 }, goldenHands: true, rerolls: 7 });
  assert.deepEqual(dOpts.meta, {}, 'daily strips meta upgrades');
  assert.equal(dOpts.goldenHands, false, 'daily disables goldenHands');
  assert.equal(dOpts.rerolls, 0, 'daily sets rerolls to 0');
  assert.equal(dOpts.secondWeapon, false, 'daily disables secondWeapon');

  // Daily still commits coins with daily multiplier
  const save = { version: 2, coins: 0, bestScore: 0, bestTime: 0, totalKills: 0, runs: 0, meta: {}, history: [], personalBests: { score: 0, kills: 0, time: 0, won: false }, streak: null };
  const run = mod.createRunContext({ id: 1, mode: 'daily', dailyCfg: { name: 'd', modifiers: { scoreMult: 1.5 } }, world: { won: false, over: true, time: 60, kills: 10, bossKills: 0, score: 200, coins: 20, lastAttacker: 'دیو کمان‌دار', hero: { id: 'sohrab', level: 3, weapons: [] } } });
  run.seed = 12345;
  run.heroId = 'sohrab';
  const summary = mod.commitRunResult(save, run, data, { write() {}, questDay: '2026-12-28', streakDay: '2026-12-28' });
  assert.equal(summary.coinsEarned, 30, 'daily awards coins with scoreMult');
  assert.equal(summary.score, 300, 'daily applies scoreMult to score');

  // Challenge URL round-trip and validation
  const url = mod.buildChallengeUrl('https://example.com/div-kosh/', run);
  assert.ok(url.includes('mode=daily') && url.includes('seed=12345') && url.includes('hero=sohrab'), `unexpected url: ${url}`);
  const parsed = mod.parseChallengeParams(new URL(url).search);
  assert.deepEqual(parsed, { mode: 'daily', seed: 12345, hero: 'sohrab' }, 'round-trip parse ok');

  const bad = mod.parseChallengeParams('?mode=evil&seed=-5&hero=<script>');
  assert.deepEqual(bad, { mode: null, seed: null, hero: null }, 'invalid/XSS params rejected cleanly');

  const overflow = mod.parseChallengeParams('?seed=999999999999&hero=__proto__');
  assert.deepEqual(overflow, { mode: null, seed: null, hero: null }, 'overflow seed and prototype hero rejected');

  const hintAff = mod.buildImprovementHint({ coins: 500, meta: {} }, run, data);
  assert.equal(typeof hintAff, 'string');
  assert.ok(hintAff.trim().length >= 8, 'affordable hint is non-empty');

  const hintBroke = mod.buildImprovementHint({ coins: 0, meta: {} }, run, data);
  assert.equal(typeof hintBroke, 'string');
  assert.ok(hintBroke.trim().length >= 8, 'tactical hint is non-empty');
  assert.ok(hintBroke.includes('دیو') || hintBroke.includes('تیر') || hintBroke.includes('ستون') || hintBroke.includes('سکه'), `tactical hint should be grounded: ${hintBroke}`);
});

// 4. createPointer ignores non-primary mouse buttons on pointerdown
await test('createPointer ignores right-click and middle-click on pointerdown', () => {
  const prevWin = globalThis.window;
  globalThis.window = { addEventListener() {} };
  try {
    const canvas = makeCanvas();
    const ptr = createPointer(canvas);
    canvas.dispatch('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 2, clientX: 100, clientY: 100, preventDefault() {} });
    assert.equal(ptr.active, false, 'right-click does not start thumbstick');
    canvas.dispatch('pointerdown', { pointerId: 2, pointerType: 'mouse', button: 1, clientX: 100, clientY: 100, preventDefault() {} });
    assert.equal(ptr.active, false, 'middle-click does not start thumbstick');
    canvas.dispatch('pointerdown', { pointerId: 3, pointerType: 'mouse', button: 0, clientX: 100, clientY: 100, preventDefault() {} });
    assert.equal(ptr.active, true, 'primary left-click starts thumbstick');
    ptr.reset();
    canvas.dispatch('pointerdown', { pointerId: 4, pointerType: 'touch', clientX: 100, clientY: 100, preventDefault() {} });
    assert.equal(ptr.active, true, 'touch starts thumbstick');
  } finally {
    globalThis.window = prevWin;
  }
});

// 5. sw.js ASSETS manifest matches web/ files on disk
await test('sw.js ASSETS manifest matches every asset under web/', () => {
  const swSrc = readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8');
  const m = swSrc.match(/const ASSETS = \[([\s\S]*?)\];/);
  assert.ok(m, 'ASSETS array found in sw.js');
  const swAssets = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).filter((p) => p !== './').sort();
  const diskAssets = walkFiles(WEB_DIR)
    .map((f) => './' + relative(WEB_DIR, f).replace(/\\/g, '/'))
    .filter((p) => p !== './sw.js' && p !== './og-image.png')
    .sort();
  assert.deepEqual(swAssets, diskAssets, 'sw.js ASSETS matches web/ directory');
});

console.log(`\n${passed} clarity checks passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
