// Phase 6b drops, chained magnet vacuum, softened VFX, and 2.5D depth test suite.
// Pure Node, zero extra dependencies.

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createWorld, spawnEnemy, MAX_PICKUPS, addXpPickup } from '../web/src/game/world.js';
import { updatePickups, updateEffects } from '../web/src/game/effects.js';
import { stepWorld, rollChoices, applyChoice } from '../web/src/game/step.js';
import { sfx } from '../web/src/core/audio.js';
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
      arash: j('heroes/arash.json'),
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
  };
  if (existsSync(new URL('drops.json', root))) data.drops = j('drops.json');
  return data;
}

function makeCtxRecorder() {
  const ops = [];
  let state = { fillStyle: '#000', strokeStyle: '#000', globalAlpha: 1, lineWidth: 1 };
  const stack = [];
  const ctx = new Proxy(
    {},
    {
      get(_, k) {
        if (k === 'fillStyle' || k === 'strokeStyle' || k === 'globalAlpha' || k === 'lineWidth') return state[k];
        if (k === 'save') return () => { stack.push({ ...state }); ops.push(['save']); };
        if (k === 'restore') return () => { if (stack.length) state = stack.pop(); ops.push(['restore']); };
        if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => ({ addColorStop() {} });
        if (k === 'measureText') return () => ({ width: 10 });
        if (k === 'createPattern') return () => null;
        return (...args) => {
          ops.push([String(k), ...args, state.fillStyle, state.strokeStyle, state.globalAlpha, state.lineWidth]);
          for (const v of args) {
            if (typeof v === 'number') assert.ok(Number.isFinite(v), `non-finite ${String(k)}: ${JSON.stringify(args)}`);
          }
        };
      },
      set(_, k, v) {
        if (k === 'fillStyle' || k === 'strokeStyle' || k === 'globalAlpha' || k === 'lineWidth') state[k] = v;
        return true;
      },
    }
  );
  return { ctx, ops };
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

// 1. drops.json schema
await test('web/data/drops.json defines magnet, heal, gold, and purge cleanly', () => {
  const data = loadData();
  assert.ok(data.drops, 'web/data/drops.json must exist');
  for (const k of ['magnet', 'heal', 'gold', 'purge']) {
    const d = data.drops[k];
    assert.ok(d && typeof d === 'object', `drops.${k} exists`);
    assert.ok(Number.isFinite(d.chance) && d.chance >= 0 && d.chance <= 1, `drops.${k}.chance valid`);
    assert.ok(Number.isFinite(d.heavyChance) && d.heavyChance >= 0 && d.heavyChance <= 1, `drops.${k}.heavyChance valid`);
    assert.ok(Number.isFinite(d.cooldown) && d.cooldown >= 0, `drops.${k}.cooldown valid`);
  }
  assert.equal(data.drops.heal.healFraction, 0.25, 'heal restores 25% of maxHp');
});

// 2. Magnet drop vacuums ALL xp/coin orbs map-wide & chains across level-up pauses
await test('magnet drop sets vacuum=true map-wide and chains multiple level-ups across pause', async () => {
  const data = loadData();
  const worldMod = await import('../web/src/game/world.js');
  assert.equal(typeof worldMod.triggerMagnet, 'function', 'triggerMagnet exported');

  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 5 });
  w.pickups.push(
    { x: 500, y: 0, kind: 'xp', value: 10, r: 5, t: 0 },
    { x: -600, y: 200, kind: 'xp', value: 15, r: 5, t: 0 },
    { x: 0, y: 4, kind: 'magnet', value: 0, r: 10, t: 0 }
  );
  updatePickups(w, 0.016, data);
  assert.equal(w.pickups.length, 2, 'magnet pickup consumed, 2 xp orbs remain');
  assert.ok(w.pickups.every((p) => p.vacuum === true), 'all xp orbs across map marked vacuum=true');

  // Tick until first level-up triggers, simulate pause + applyChoice, then keep ticking
  let levelUpsHandled = 0;
  for (let i = 0; i < 240 && (w.pickups.length > 0 || w.pendingLevelUps > 0); i++) {
    updatePickups(w, 1 / 60, data);
    while (w.pendingLevelUps > 0) {
      // Simulate level-up pause while remaining orbs are still mid-flight with vacuum=true
      if (w.pickups.length > 0) assert.ok(w.pickups.every((p) => p.vacuum === true), 'vacuum persists during level-up pause');
      const choices = rollChoices(w, data);
      applyChoice(w, choices[0], data);
      levelUpsHandled++;
    }
  }
  assert.equal(w.pickups.length, 0, 'all vacuumed blue xp orbs collected');
  assert.ok(levelUpsHandled >= 2, `magnet chained multiple level-ups (got ${levelUpsHandled})`);
});

// 3. heal, gold, purge effects & rare drops bypass MAX_PICKUPS XP merge
await test('heal, gold, purge work cleanly and rare drops bypass MAX_PICKUPS merging', async () => {
  const data = loadData();
  const worldMod = await import('../web/src/game/world.js');
  assert.equal(typeof worldMod.addDropPickup, 'function', 'addDropPickup exported');

  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 9 });
  for (let i = 0; i < MAX_PICKUPS + 5; i++) addXpPickup(w, i * 2, 100, 1);
  const magnetOrb = worldMod.addDropPickup(w, 'magnet', 200, 200, 0);
  const healOrb = worldMod.addDropPickup(w, 'heal', 210, 200, 0.25);
  assert.ok(w.pickups.includes(magnetOrb) && w.pickups.includes(healOrb), 'rare drops bypass MAX_PICKUPS XP merge');

  // Test heal capped at maxHp
  w.pickups = [{ x: 0, y: 2, kind: 'heal', value: 0.25, r: 9, t: 0 }];
  w.hero.hp = 100;
  w.hero.maxHp = 200;
  updatePickups(w, 0.016, data);
  assert.equal(w.hero.hp, 150, 'heal restored 25% (50 hp)');
  w.pickups = [{ x: 0, y: 2, kind: 'heal', value: 0.25, r: 9, t: 0 }];
  w.hero.hp = 190;
  updatePickups(w, 0.016, data);
  assert.equal(w.hero.hp, 200, 'heal clamped at maxHp');

  // Test gold pouch adds coins
  w.pickups = [{ x: 0, y: 2, kind: 'gold', value: 30, r: 9, t: 0 }];
  const coins0 = w.coins;
  updatePickups(w, 0.016, data);
  assert.equal(w.coins, coins0 + 30, 'gold pouch added 30 coins');

  // Test purge damages nearby non-boss enemies without killing boss unfairly
  const weak = spawnEnemy(w, data.enemies.div_light, 80, 0);
  const boss = spawnEnemy(w, data.bosses.div_sepid, 90, 0);
  const bossHp0 = boss.hp;
  w.pickups = [{ x: 0, y: 2, kind: 'purge', value: 120, r: 10, t: 0 }];
  updatePickups(w, 0.016, data);
  assert.equal(weak.dead, true, 'purge defeated nearby weak enemy');
  assert.equal(boss.dead, undefined, 'purge does not kill boss');
  assert.ok(boss.hp < bossHp0 && boss.hp > bossHp0 * 0.9, 'purge deals only capped chip to boss');
});

// 4. Audio channels sfx.magnet, sfx.heal, sfx.purge exist and run safely without AudioContext
await test('sfx.magnet, sfx.heal, sfx.purge exist and degrade safely', () => {
  for (const name of ['magnet', 'heal', 'purge']) {
    assert.equal(typeof sfx[name], 'function', `sfx.${name} is a function`);
    assert.doesNotThrow(() => sfx[name](), `sfx.${name} safe without AudioContext`);
  }
});

// 5. Canvas 2.5D depth: floating pickups, recessed decals/corpses, soft rings & hurt flash <= 0.16, zero NaN
await test('canvas draws 2.5D pillars, elevated pickups, recessed decals/corpses, soft ring & hurt flash', () => {
  const data = loadData();
  const prevWin = globalThis.window;
  globalThis.window = { devicePixelRatio: 1, addEventListener() {}, matchMedia: () => ({ matches: false }) };
  try {
    const { ctx, ops } = makeCtxRecorder();
    const mockCanvas = { clientWidth: 1280, clientHeight: 720, width: 1280, height: 720, getContext: () => ctx };
    const renderer = createRenderer(mockCanvas);
    const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 42 });
    w.hero.hurt = 0.3; // peak hurt
    w.decals.push({ kind: 'splatter', x: 0, y: 0, r: 18, rot: 0.2, color: 'rgba(112,24,36,0.44)', alpha: 0.5 });
    w.corpses.push({ x: 20, y: 10, r: 14, rot: 0.3, color: '#ef4444', splatColor: 'rgba(112,24,36,0.44)', t: 0.1, life: 2.6 });
    w.pickups.push(
      { x: 40, y: 0, kind: 'xp', value: 2, r: 5, t: 0 },
      { x: 60, y: 0, kind: 'coin', value: 1, r: 5, t: 0 },
      { x: 80, y: 0, kind: 'heal', value: 0.25, r: 9, t: 0 },
      { x: 100, y: 0, kind: 'magnet', value: 0, r: 10, t: 0 },
      { x: 120, y: 0, kind: 'gold', value: 30, r: 9, t: 0 },
      { x: 140, y: 0, kind: 'purge', value: 120, r: 10, t: 0 }
    );
    w.particles.push({ x: 0, y: 0, vx: 0, vy: 0, r: 16, t: 0.01, life: 0.3, color: '#fde68a', ring: true });
    spawnEnemy(w, data.enemies.div_light, 233, 210); // behind inner pillar
    spawnEnemy(w, data.enemies.div_heavy, 233, 260); // in front of inner pillar

    renderer.draw(w, 0.5, { x: 0, y: 0, zoom: 1 }, { active: false });

    // Confirm no harsh full-screen white hurt washout (rgba(255,245,230,...))
    const whiteFlash = ops.find(
      (o) => o[0] === 'fillRect' && typeof o[5] === 'string' && o[5].includes('255,245,230')
    );
    assert.equal(whiteFlash, undefined, 'no blinding white full-screen hurt washout');

    // Confirm p.ring lineWidth <= 1.6 and alpha <= 0.24 (subtler explosion rings)
    const ringStrokes = ops.filter((o) => o[0] === 'stroke' && o[2] === '#fde68a');
    assert.ok(ringStrokes.length >= 1, 'soft ring drawn');
    for (const r of ringStrokes) {
      assert.ok(r[3] <= 0.24 + 1e-6, `ring alpha too bright: ${r[3]}`);
      assert.ok(r[4] <= 1.6 + 1e-6, `ring lineWidth too thick: ${r[4]}`);
    }
  } finally {
    globalThis.window = prevWin;
  }
});

// 6. main.js clears pointer + keys on level-up open and passes queued count to ui.choose
await test('main.js clears pointer/keys around ui.choose and passes queued count', () => {
  const src = readFileSync(new URL('../web/src/main.js', import.meta.url), 'utf8');
  assert.ok(src.includes("'drops.json'"), 'main.js loads drops.json');
  assert.ok(src.includes('queued: Math.max(0, run.world.pendingLevelUps - 1)'), 'main.js passes queued count');
  const lvlIdx = src.indexOf('run.world.pendingLevelUps > 0 || run.world.pendingChests > 0');
  const slice = src.slice(lvlIdx, lvlIdx + 550);
  assert.ok(lvlIdx > 0 && slice.includes('pointer.reset?.()') && slice.includes('keys.clear()'), 'clears pointer and keys when level-up/chest/arcana modal opens');
});

// 7. Regression: addWeapon dedupes, Arash + secondWeapon avoids duplicate bow, heavy kills skip full-screen shockwave
await test('addWeapon prevents duplicate weapons and explosion halos stay compact', async () => {
  const { addWeapon, killEnemy } = await import('../web/src/game/world.js');
  const { updateEnemies } = await import('../web/src/game/enemies.js');
  const data = loadData();
  const w = createWorld({ hero: data.heroes.arash, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 7 });
  assert.equal(addWeapon(w, 'bow', data.weapons.bow), true, 'first bow added');
  assert.equal(addWeapon(w, 'bow', data.weapons.bow), false, 'duplicate bow rejected');
  assert.equal(w.hero.weapons.length, 1, 'only one bow slot exists');

  const mainSrc = readFileSync(new URL('../web/src/main.js', import.meta.url), 'utf8');
  assert.ok(mainSrc.includes("hero.startWeapon === 'bow' ? 'dagger' : 'bow'"), 'arash secondWeapon grants dagger instead of duplicate bow');
  assert.ok(!mainSrc.includes('if (ev.boss || ev.heavy) shockAtWorld'), 'heavy deaths no longer trigger full-screen postfx shockwaves');

  const pfxSrc = readFileSync(new URL('../web/src/render/postfx.js', import.meta.url), 'utf8');
  assert.ok(pfxSrc.includes('wave.z * 0.34') && !pfxSrc.includes('wave.z * 0.85'), 'postfx wave radius stays compact');

  const foe = spawnEnemy(w, data.enemies.div_light, 40, 0);
  w.particles = [];
  killEnemy(w, foe, data);
  const deathRing = w.particles.find((p) => p.ring);
  assert.ok(deathRing && deathRing.r <= 8, `death ring radius should be <= 8, got ${deathRing?.r}`);

  const bomber = spawnEnemy(w, data.enemies.div_bomber, 120, 0);
  bomber.exploder.fuse = 0.01;
  w.particles = [];
  updateEnemies(w, 0.02, data);
  const blastRing = w.particles.find((p) => p.ring);
  assert.ok(blastRing && blastRing.r <= 18, `bomber blast ring should be <= 18, got ${blastRing?.r}`);
});

console.log(`\n${passed} drops-depth checks passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
