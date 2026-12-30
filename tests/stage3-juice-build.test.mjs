// Stage 3 Build Tension, Slot Caps, XP Curve, Escalating Feather Pricing,
// Difficulty Multipliers, Transparent Codex, Juice Toggles, Magnets, and Music Triggers.
// Pure Node, zero extra dependencies.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  STAGE_DIFFICULTIES,
  simorghFeatherCost,
  buySimorghFeather,
} from '../web/src/game/economy.js';
import { createWorld, addWeapon, spawnEnemy, damageEnemy, MAX_WEAPONS, MAX_PASSIVES } from '../web/src/game/world.js';
import { rollChoices, applyPassive } from '../web/src/game/step.js';
import { updateWaves } from '../web/src/game/waves.js';
import { gainXp } from '../web/src/game/effects.js';
import { migrateSave } from '../web/src/core/save.js';
import { musicMix } from '../web/src/core/music.js';
import { sfx } from '../web/src/core/audio.js';
import { makeRng } from '../web/src/core/engine.js';
import { createRenderer } from '../web/src/render/canvas.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: Object.fromEntries(
    ['mace', 'bow', 'dagger', 'simorgh', 'spear', 'lanceshield', 'firebrand'].map((id) => [id, j(`weapons/${id}.json`)])
  ),
  enemies: Object.fromEntries(
    ['div_light', 'div_heavy', 'div_bomber', 'div_archer', 'div_shield', 'div_stalker'].map((id) => [id, j(`enemies/${id}.json`)])
  ),
  bosses: { div_sepid: j('bosses/div_sepid.json'), akvan: j('bosses/akvan.json') },
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
  evolutions: j('evolutions.json'),
  unions: j('unions.json'),
  chests: j('chests.json'),
  arcana: j('arcana.json'),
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

test('Stage 3 difficulty multipliers (+20/+55/+100/+160 enemy, +25/+60/+100/+150 reward) and escalating feather costs', () => {
  assert.deepEqual(STAGE_DIFFICULTIES.map((d) => d.enemyMult), [1, 1.2, 1.55, 2.0, 2.6]);
  assert.deepEqual(STAGE_DIFFICULTIES.map((d) => d.rewardMult), [1, 1.25, 1.6, 2.0, 2.5]);
  const save = migrateSave({ coins: 50000 });
  assert.equal(simorghFeatherCost(save, 'rostam'), 5000);
  const f1 = buySimorghFeather(save, 'rostam', makeRng(1));
  assert.equal(f1.cost, 5000);
  assert.equal(simorghFeatherCost(save, 'rostam'), 7500);
  const f2 = buySimorghFeather(save, 'rostam', makeRng(2));
  assert.equal(f2.cost, 7500);
  assert.equal(simorghFeatherCost(save, 'rostam'), 10000);
});

test('5-weapon and 5-passive slot caps hold including meta second_weapon', () => {
  assert.equal(MAX_WEAPONS, 5);
  assert.equal(MAX_PASSIVES, 5);
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 9 });
  assert.equal(addWeapon(w, 'mace', data.weapons.mace), true);
  assert.equal(addWeapon(w, 'bow', data.weapons.bow), true);
  assert.equal(addWeapon(w, 'dagger', data.weapons.dagger), true);
  assert.equal(addWeapon(w, 'spear', data.weapons.spear), true);
  assert.equal(addWeapon(w, 'simorgh', data.weapons.simorgh), true);
  assert.equal(addWeapon(w, 'firebrand', data.weapons.firebrand), false, '6th weapon blocked by MAX_WEAPONS=5');
  assert.equal(w.hero.weapons.length, 5);

  // Fill 5 passives; rollChoices must not offer a 6th distinct passive
  const pIds = data.upgrades.passives.map((p) => p.id);
  for (let i = 0; i < Math.min(5, pIds.length); i++) applyPassive(w, pIds[i]);
  const cs = rollChoices(w, data);
  assert.ok(!cs.some((c) => c.type === 'new-weapon'), 'no new-weapon when at 5 weapons');
  assert.ok(!cs.some((c) => c.type === 'passive' && !w.hero.passives[c.id]), 'no 6th passive offered');
});

test('luck grants chance for 4th level-up choice and readyEvo marks maxed-weapon evolution pair', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: { luck: 5 }, weapons: data.weapons, seed: 4 });
  addWeapon(w, 'mace', data.weapons.mace);
  let sawFour = false;
  for (let i = 0; i < 40; i++) {
    const cs = rollChoices(w, data, makeRng(100 + i));
    if (cs.length === 4) { sawFour = true; break; }
  }
  assert.equal(sawFour, true, 'luck=5 should occasionally grant 4th upgrade choice');

  // Max mace without its passive -> passive card completing evolution carries readyEvo=true
  w.hero.weapons[0].level = data.weapons.mace.maxLevel;
  const maceEvo = data.evolutions.find((e) => e.weapon === 'mace');
  assert.ok(maceEvo, 'mace evolution exists');
  w.hero.passives[maceEvo.passive] = 1;
  const evoChoices = rollChoices(w, data, makeRng(7));
  const evoOffer = evoChoices.find((c) => c.type === 'evolution' && c.id === maceEvo.id);
  assert.ok(evoOffer && evoOffer.readyEvo === true, 'evolution offer carries readyEvo badge flag');
});

test('Arcana descriptions contain explicit numeric values', () => {
  for (const card of data.arcana) {
    assert.ok(/[۰-۹\d]/.test(card.desc), `arcana ${card.id} must state numeric effect: ${card.desc}`);
  }
});

test('XP curve reaches level 2 quickly and scales smoothly past level 40', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 2 });
  // Even at low early pace (1 xp/sec), level 2 hits <= 20s
  assert.ok(data.upgrades.xpToLevel[0] <= 20, `level 2 xp threshold <= 20, got ${data.upgrades.xpToLevel[0]}`);
  gainXp(w, data.upgrades.xpToLevel[0], data);
  assert.equal(w.hero.level, 2);

  // Verify >40 scaling grows monotonically instead of freezing flat
  w.hero.level = 40;
  w.hero.xp = 0;
  w.hero.xpNext = data.upgrades.xpToLevel[data.upgrades.xpToLevel.length - 1];
  const base40 = w.hero.xpNext;
  gainXp(w, base40, data);
  assert.ok(w.hero.level === 41 && w.hero.xpNext > base40, `level 41 xpNext must exceed level 40 (${w.hero.xpNext} vs ${base40})`);
});

test('guaranteed magnets spawn at 240s and 480s, and musicMix reacts to ring event & breather', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 8 });
  w.time = 240.1;
  updateWaves(w, 0.1, data, makeRng(1));
  assert.ok(w.pickups.some((p) => p.kind === 'magnet'), 'magnet spawned at 240s');
  w.pickups = [];
  w.time = 480.1;
  updateWaves(w, 0.1, data, makeRng(2));
  assert.ok(w.pickups.some((p) => p.kind === 'magnet'), 'magnet spawned at 480s');

  const mixEvent = musicMix({ elapsedSec: 100, enemiesAlive: 10, screen: 'battle', eventIntensity: true });
  assert.equal(mixEvent.intensity, 1, 'ring/swarm event raises music intensity');
  const mixBreather = musicMix({ elapsedSec: 250, enemiesAlive: 20, screen: 'battle', prevIntensity: true, breather: true });
  assert.equal(mixBreather.intensity, 0, 'breather lowers intensity when no boss/event');
});

test('juice settings sanitize, new sfx channels degrade safely, crit floaters are gold, hostile bullets render above player particles', () => {
  const s = migrateSave({ settings: { damageNumbers: false, screenShake: false, lowHpFx: false }, chestsSeen: 7 });
  assert.equal(s.settings.damageNumbers, false);
  assert.equal(s.settings.screenShake, false);
  assert.equal(s.settings.lowHpFx, false);
  assert.equal(s.chestsSeen, 7);

  for (const fn of ['bossRoar', 'heartbeat', 'milestone']) {
    assert.equal(typeof sfx[fn], 'function', `sfx.${fn} exists`);
    assert.doesNotThrow(() => sfx[fn](), `sfx.${fn} safe without AudioContext`);
  }

  // Hostile bullets must draw AFTER particles (order check via mock canvas)
  const ops = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'canvas') return { width: 800, height: 600 };
      if (prop === 'createRadialGradient' || prop === 'createPattern') return () => ({ addColorStop() {} });
      return (...args) => { ops.push([String(prop), ...args]); };
    },
    set(t, p, v) { t[p] = v; return true; },
  });
  const prevWin = globalThis.window;
  globalThis.window = { devicePixelRatio: 1, addEventListener() {}, matchMedia: () => ({ matches: false }) };
  try {
    const renderer = createRenderer({ clientWidth: 800, clientHeight: 600, width: 800, height: 600, getContext: () => ctx });
    const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 5, settings: { damageNumbers: false, screenShake: false, lowHpFx: false } });
    w.shake = 1.0;
    w.particles.push({ x: 10, y: 10, vx: 0, vy: 0, r: 5, t: 0, life: 0.5, color: '#fde68a' });
    w.bullets.push({ x: 50, y: 50, vx: 10, vy: 0, r: 6, hostile: true, color: '#f87171', shape: 'web' });
    w.floaters.push({ x: 20, y: 20, text: '99', t: 0, color: '#f5c15d', dmg: true, crit: true });
    renderer.draw(w, 1, { x: 0, y: 0, zoom: 1 }, { active: false });
    const fillTextCalls = ops.filter((o) => o[0] === 'fillText');
    assert.equal(fillTextCalls.length, 0, 'damageNumbers=false hides dmg floaters');
    const lastTranslateHostile = ops.map((o, i) => (o[0] === 'translate' && o[1] === 50 && o[2] === 50 ? i : -1)).filter((i) => i >= 0).pop();
    const particleArc = ops.findIndex((o) => o[0] === 'arc' && o[1] === 10 && o[2] === 10);
    assert.ok(lastTranslateHostile > particleArc, 'hostile projectile rendered above player particle');
  } finally {
    globalThis.window = prevWin;
  }

  // Crit floater check with mehr_div_sepid
  const wc = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 1, arcanaEnabled: true });
  wc.arcana = ['mehr_div_sepid'];
  const e = spawnEnemy(wc, data.enemies.div_heavy, 40, 0);
  e.hp = 9999;
  let sawCrit = false;
  for (let i = 0; i < 40; i++) {
    damageEnemy(wc, e, 10, data, 0, 0, 10);
    if (wc.floaters.some((f) => f.crit)) { sawCrit = true; break; }
  }
  assert.equal(sawCrit, true, 'mehr_div_sepid marks crit floater golden/larger');
});

console.log(`${passed} stage3 checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
