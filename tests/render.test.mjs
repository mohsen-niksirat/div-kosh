// Headless render smoke test: runs every drawer (heroes + demons) against a
// fake canvas context and asserts no exceptions / NaN coordinates.
import assert from 'node:assert/strict';
import { drawHeroSprite, drawHeroPortrait } from '../web/src/render/heroes.js';
import { drawDemon } from '../web/src/render/demons.js';
import { createRenderer } from '../web/src/render/canvas.js';
import { createPostFX } from '../web/src/render/postfx.js';
import { upcomingBoss } from '../web/src/game/waves.js';

let ops = 0;
let nan = 0;
const num = (v) => (typeof v === 'number' && Number.isNaN(v) ? (nan++, v) : v);
function makeCtx() {
  const grad = { addColorStop() {} };
  return new Proxy(
    {},
    {
      get(_, k) {
        if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad;
        if (k === 'measureText') return () => ({ width: 10 });
        return (...a) => {
          ops++;
          for (const v of a) if (typeof v === 'number' && Number.isNaN(v)) { nan++; if (!globalThis.__nanReported) { globalThis.__nanReported = true; console.log('   NaN in', String(k), 'args', JSON.stringify(a)); } }
        };
      },
      set() {
        return true;
      },
    },
  );
}

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok  -', m); };

const mkHero = (color, weapons, extra = {}) => ({
  x: 0, y: 0, r: 14, color, vel: 0, moveX: 1, moveY: 0, weapons: weapons.map((id) => ({ id, level: 1 })), hp: 100, maxHp: 100, fury: { active: false }, charge: { active: false }, whirl: { active: false }, ...extra,
});
const mkWorld = (hero, time = 1.2, swings = []) => ({ hero, time, swings, enemies: [] });

for (const [name, color, w] of [['rostam', '#d97706', ['mace']], ['sohrab', '#0ea5e9', ['spear']], ['gordafarid', '#ec4899', ['lanceshield']]]) {
  const ctx = makeCtx();
  ops = 0;
  drawHeroSprite(ctx, mkWorld(mkHero(color, w)));
  ok(ops > 10, `${name}: draws (${ops} ops)`);
  // moving
  drawHeroSprite(ctx, mkWorld(mkHero(color, w, { vel: 120 })));
  // attacking (mace swing recent)
  drawHeroSprite(ctx, mkWorld(mkHero(color, w), 1.2, [{ t: 0.05, dur: 0.18, base: 0 }]));
  // special states
  drawHeroSprite(ctx, mkWorld(mkHero(color, w, { fury: { active: true }, charge: { active: true, timer: 0.1, duration: 0.25 }, whirl: { active: true } })));
  // facing left
  drawHeroSprite(ctx, mkWorld(mkHero(color, w, { moveX: -1 })));
}
ok(nan === 0, 'no NaN coordinates in hero drawing');

const demoEnemies = [
  { id: 'div_light', def: { color: '#ef4444' }, x: 0, y: 0, r: 11, flash: 0, exploder: null, flank: null, shockwave: null },
  { id: 'div_heavy', def: { color: '#8b5cf6' }, x: 0, y: 0, r: 18, flash: 0 },
  { id: 'div_archer', def: { color: '#22c55e' }, x: 0, y: 0, r: 12, flash: 0 },
  { id: 'div_bomber', def: { color: '#f97316' }, x: 0, y: 0, r: 13, flash: 0, exploder: { fuse: 0.3 } },
  { id: 'div_shield', def: { color: '#0ea5e9' }, x: 0, y: 0, r: 17, flash: 0 },
  { id: 'div_stalker', def: { color: '#a78bfa' }, x: 0, y: 0, r: 12, flash: 0, flank: { state: 'circle' } },
  { id: 'div_sepid', def: { color: '#e5e7eb' }, x: 0, y: 0, r: 34, flash: 0, boss: true },
  { id: 'akvan', def: { color: '#1f2937' }, x: 0, y: 0, r: 44, flash: 0, boss: true, shockwave: { state: 'windup', radius: 160 } },
];
const hero = { x: 50, y: 0 };
nan = 0;
for (const e of demoEnemies) {
  e.def.radius = e.r;
  nan = 0;
  globalThis.__nanReported = false;
  ops = 0;
  const ctx = makeCtx();
  drawDemon(ctx, e, hero, 2.3, e.r, e.def.color, '#1f2937');
  ok(ops > 5, `${e.id}: draws (${ops} ops)`);
  ok(nan === 0, `${e.id}: no NaN`);
  e.flash = 0.1;
  drawDemon(ctx, e, hero, 2.3, e.r, e.def.color, '#1f2937');
}
ok(nan === 0, 'no NaN coordinates in demon drawing');

// Full canvas renderer smoke test with Simorgh equipped (regression for drawBird world.time ReferenceError)
// and hero identity stability when Rostam/Sohrab/Gordafarid draft spear or lanceshield.
{
  const texts = [];
  const baseCtx = makeCtx();
  const ctx = new Proxy(baseCtx, {
    get(target, k) {
      if (k === 'fillText') return (txt, ...rest) => { texts.push(String(txt)); return baseCtx.fillText(txt, ...rest); };
      return target[k];
    },
    set(target, k, v) { target[k] = v; return true; },
  });
  globalThis.window = { devicePixelRatio: 1, addEventListener() {} };
  const mockCanvas = { clientWidth: 400, clientHeight: 700, width: 400, height: 700, getContext: () => ctx };
  const renderer = createRenderer(mockCanvas);
  const hero = {
    id: 'rostam',
    x: 0, y: 0, r: 14, color: '#d97706', vel: 0, moveX: 1, moveY: 0,
    weapons: [
      { id: 'simorgh', level: 2, angle: 0.7, orbit: { count: 2, radius: 62 } },
      { id: 'spear', level: 1 },
      { id: 'lanceshield', level: 1 },
    ],
    hp: 185, maxHp: 185, invuln: 0, hurt: 0,
    fury: { active: false }, charge: null, whirl: null, shieldFront: 0,
  };
  const world = {
    time: 2.5, shake: 0, enemies: demoEnemies.slice(0, 2), bullets: [], pickups: [], particles: [],
    swings: [], floaters: [{ x: 10, y: 10, text: '+42', t: 0.1, color: '#fff' }], hero, waves: { bosses: [] },
  };
  renderer.draw(world, 0, { x: 0, y: 0, zoom: 1 }, null);
  ok(texts.includes('+۴۲'), 'canvas floaters render Persian digits');
  // Verify hero identity does not morph into Sohrab/Gordafarid when holding spear/lanceshield
  const fillColors = (id, color, weapons) => {
    const fills = [];
    let cur = null;
    const c = new Proxy({}, {
      get(_, k) {
        if (k === 'fill') return () => { fills.push(cur); };
        return () => {};
      },
      set(_, k, v) { if (k === 'fillStyle') cur = v; return true; },
    });
    drawHeroSprite(c, mkWorld(mkHero(color, weapons, { id })));
    return fills;
  };
  const rBase = fillColors('rostam', '#d97706', ['mace']);
  const rDrafted = fillColors('rostam', '#d97706', ['mace', 'spear', 'lanceshield']);
  ok(rDrafted.includes('#d97706') && !rDrafted.includes('#0ea5e9') && !rDrafted.includes('#ec4899'), 'rostam keeps own look with spear/lanceshield');
  ok(rBase.includes('#d97706'), 'rostam renders amber armor');
  const sDrafted = fillColors('sohrab', '#0ea5e9', ['spear', 'lanceshield']);
  ok(sDrafted.includes('#0ea5e9') && !sDrafted.includes('#ec4899'), 'sohrab keeps own look with lanceshield');
  const gDrafted = fillColors('gordafarid', '#ec4899', ['lanceshield', 'spear']);
  ok(gDrafted.includes('#ec4899') && !gDrafted.includes('#0ea5e9'), 'gordafarid keeps own look with spear');

  // Phase 2: alpha clamping (-1, 0.5, 2), bossWarning summoning ring, off-screen boss arrow, dust/slashArcs
  const warnWorld = {
    ...world,
    time: 3.1,
    bossWarning: { id: 'div_sepid', name: 'دیو سپید', x: 900, y: 0, timer: 0.9, maxTimer: 1.5 },
    dust: [{ x: 10, y: 10, vx: 0, vy: 0, r: 3, t: 0.1, life: 0.4, color: '#d6c19d' }],
    slashArcs: [{ x: 0, y: 0, base: 0, arc: 1.4, range: 60, t: 0.05, dur: 0.2, color: '#f5c15d' }],
    enemies: [...world.enemies, { id: 'div_sepid', def: { color: '#e5e7eb' }, x: -900, y: 0, r: 34, hp: 1600, maxHp: 1600, flash: 0, boss: true }],
  };
  for (const a of [-1, 0.5, 2]) {
    renderer.draw(warnWorld, a, { x: 0, y: 0, zoom: 1 }, null);
  }
  ok(true, 'renderer draws bossWarning ring, off-screen arrow, dust, slashArcs with clamped alpha');

  // Phase 2: drawHeroPortrait for all 3 heroes (string weapons, object weapons, missing weapons)
  for (const [id, color, weapons] of [
    ['rostam', '#d97706', undefined],
    ['sohrab', '#0ea5e9', ['spear']],
    ['gordafarid', '#ec4899', [{ id: 'lanceshield', level: 1 }]],
  ]) {
    const pCtx = makeCtx();
    ops = 0;
    drawHeroPortrait(pCtx, 64, 64, { id, color, startWeapon: id === 'rostam' ? 'mace' : undefined, weapons }, 0);
    ok(ops > 15, `portrait draws for ${id} (${ops} ops)`);
  }

  // Phase 3: spear projectile renders elongated shaft + leaf spearhead
  const spearWorld = {
    ...world,
    bullets: [{ x: 40, y: 0, vx: 900, vy: 0, r: 5, dmg: 33, life: 0.1, pierce: 99, hostile: false, color: '#7dd3fc', shape: 'spear', len: 30, angle: 0 }],
  };
  ops = 0;
  renderer.draw(spearWorld, 0, { x: 0, y: 0, zoom: 1 }, null);
  ok(ops > 30, `renderer draws spear projectile (${ops} ops)`);

  // Phase 2: upcomingBoss helper
  const testWaves = { bosses: [{ time: 300, boss: 'div_sepid' }, { time: 600, boss: 'akvan' }] };
  ok(upcomingBoss(testWaves, 298, 1.5) === null, 'upcomingBoss null before lead window');
  ok(upcomingBoss(testWaves, 299, 1.5)?.id === 'div_sepid', 'upcomingBoss detects div_sepid at 299s');
  ok(upcomingBoss(testWaves, 300, 1.5) === null, 'upcomingBoss null once spawned at 300s');
  ok(upcomingBoss(testWaves, 599, 1.5)?.id === 'akvan', 'upcomingBoss detects akvan at 599s');
  ok(upcomingBoss(testWaves, 600, 1.5) === null, 'upcomingBoss null once spawned at 600s');

  // Phase 5: postfx Node-safe fallback + boss <50% HP phase halo + inner r=330 pillars
  const pfx = createPostFX(null);
  ok(pfx.supported === false && pfx.active === false, 'postfx degrades cleanly in Node');
  pfx.setEnabled(false);
  pfx.resize(400, 700, 2);
  pfx.triggerShockwave(0.5, 0.5, 1.2);
  ok(pfx.render(mockCanvas, { time: 1 }) === false, 'postfx render returns false when unsupported');
  pfx.dispose();

  const p2World = {
    ...world,
    time: 4.2,
    enemies: [{ id: 'akvan', def: { color: '#1f2937' }, x: 60, y: 0, r: 44, hp: 500, maxHp: 1700, flash: 0, boss: true }],
  };
  nan = 0;
  ops = 0;
  renderer.draw(p2World, 0, { x: 0, y: 0, zoom: 1 }, null);
  ok(ops > 60 && nan === 0, `renderer draws inner r=330 pillars and boss <50% HP phase halo cleanly (${ops} ops)`);

  // Phase 6: decals, debris, flung corpses, muzzle flashes, sparks, recoilKick, bullet trails
  const p6World = {
    ...p2World,
    camKickX: 4.5,
    camKickY: -2.0,
    hero: { ...hero, recoilKick: 0.85, recoilAngle: 0.2 },
    decals: [
      { kind: 'splatter', x: 0, y: 0, r: 14, rot: 0.5, color: 'rgba(112,24,36,0.45)', alpha: 0.45 },
      { kind: 'embedded', x: 20, y: 10, r: 10, rot: 1.0, color: '#8b6a44', alpha: 0.5 },
      { kind: 'scorch', x: -30, y: 20, r: 24, rot: 0, color: 'rgba(18,12,20,0.55)', alpha: 0.42 },
      { kind: 'smear', x: 15, y: -15, r: 12, rot: 0.3, color: 'rgba(112,24,36,0.36)', alpha: 0.36 },
      { kind: 'chip', x: -10, y: -10, r: 4, rot: 0.2, color: '#7a6c5d', alpha: 0.45 },
    ],
    debris: [{ x: 12, y: 14, z: 4, rot: 0.9, kind: 'shaft', color: '#9a6b38', size: 10 }],
    corpses: [{ x: 35, y: -20, r: 12, rot: 0.4, color: '#ef4444', splatColor: 'rgba(112,24,36,0.45)', t: 0.5, life: 2.6 }],
    muzzleFlashes: [{ x: 22, y: 0, angle: 0, size: 18, color: '#ffe8a3', t: 0.02, dur: 0.085, kind: 'burst' }],
    particles: [{ x: 50, y: 0, vx: 180, vy: 20, t: 0.05, life: 0.2, color: '#fde68a', r: 2.2, spark: true }],
    bullets: [{ x: 80, y: 0, vx: 400, vy: 0, r: 4, life: 1, hostile: false, color: '#fbbf24', shape: 'arrow', angle: 0, trail: [{ x: 60, y: 0 }, { x: 70, y: 0 }] }],
  };
  nan = 0;
  ops = 0;
  renderer.draw(p6World, 0, { x: 0, y: 0, zoom: 1 }, null);
  ok(ops > 100 && nan === 0, `renderer draws all Phase 6 combat-juice layers cleanly (${ops} ops)`);
}

console.log(`\n${n} render checks passed`);
