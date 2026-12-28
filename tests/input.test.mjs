// Regression tests for the touch/thumbstick vector input boundary, pointer lifecycle,
// multi-touch ignoring, layout-independent Persian WASD, and legacy target-point input.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWorld } from '../web/src/game/world.js';
import { moveHero } from '../web/src/game/hero.js';
import { createPointer, keyboard } from '../web/src/core/engine.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: { mace: j('weapons/mace.json') },
  enemies: {},
  bosses: {},
  waves: { duration: 600, bosses: [], minutes: [] },
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
};

function makeWorld() {
  return createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, seed: 1 });
}

function makeFakeCanvas() {
  const listeners = new Map();
  return {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 844 }),
    setPointerCapture() {},
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    emit(type, ev = {}) {
      const e = { preventDefault() {}, ...ev };
      for (const fn of listeners.get(type) || []) fn(e);
    },
  };
}

function makeFakeWindow() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    emit(type, ev = {}) {
      const e = { preventDefault() {}, ...ev };
      for (const fn of listeners.get(type) || []) fn(e);
    },
  };
}

let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed++;
  console.log('ok  -', msg);
}

// 1. Exact bug reproduction: stationary touch vector with CSS screen coords (vx:0, vy:0, x:195, y:422)
{
  const w = makeWorld();
  moveHero(w, 1 / 60, data, { active: true, vx: 0, vy: 0, x: 195, y: 422, keys: null });
  ok(w.hero.x === 0 && w.hero.y === 0 && w.hero.vel === 0, 'stationary touch (vx:0, vy:0, x:195, y:422) does NOT move hero');
}

// 2. Explicit vector mode with zero vector and screen coords
{
  const w = makeWorld();
  moveHero(w, 1 / 60, data, { mode: 'vector', active: true, vx: 0, vy: 0, x: 195, y: 422, keys: null });
  ok(w.hero.x === 0 && w.hero.y === 0 && w.hero.vel === 0, 'explicit mode:vector zero vector does NOT move hero');
}

// 3. createPointer: dead zone (< 6px) produces zero vector and hero stays put
{
  const canvas = makeFakeCanvas();
  const ptr = createPointer(canvas, { radius: 70, dead: 6 });
  canvas.emit('pointerdown', { pointerId: 1, clientX: 195, clientY: 422, pointerType: 'touch' });
  ok(ptr.active === true && ptr.vx === 0 && ptr.vy === 0 && ptr.mag === 0, 'pointerdown starts centered with zero vector');
  canvas.emit('pointermove', { pointerId: 1, clientX: 199, clientY: 425 }); // dist = 5 < 6
  ok(ptr.vx === 0 && ptr.vy === 0 && ptr.mag === 0, 'drag inside dead zone (<6px) keeps vector at zero');
  const w = makeWorld();
  moveHero(w, 1 / 60, data, { active: ptr.active, vx: ptr.vx, vy: ptr.vy, x: ptr.x, y: ptr.y, keys: null });
  ok(w.hero.x === 0 && w.hero.y === 0 && w.hero.vel === 0, 'hero stays still during dead-zone drag');
}

// 4. Proportional drag speed between dead zone (6) and radius (70), clamped at full speed >= 70
{
  const canvas = makeFakeCanvas();
  const ptr = createPointer(canvas, { radius: 70, dead: 6 });
  canvas.emit('pointerdown', { pointerId: 1, clientX: 100, clientY: 200 });
  canvas.emit('pointermove', { pointerId: 1, clientX: 138, clientY: 200 }); // dist=38 -> (38-6)/(70-6)=0.5
  ok(Math.abs(ptr.mag - 0.5) < 1e-6 && Math.abs(ptr.vx - 0.5) < 1e-6 && ptr.vy === 0, 'half drag yields mag=0.5');
  const wHalf = makeWorld();
  moveHero(wHalf, 1 / 60, data, { mode: 'vector', active: ptr.active, vx: ptr.vx, vy: ptr.vy, keys: null });
  const halfSpeed = wHalf.hero.vel;
  canvas.emit('pointermove', { pointerId: 1, clientX: 250, clientY: 200 }); // dist=150 -> clamped to 1
  ok(ptr.mag === 1 && ptr.vx === 1 && ptr.vy === 0, 'drag past radius clamps to mag=1');
  const wFull = makeWorld();
  moveHero(wFull, 1 / 60, data, { mode: 'vector', active: ptr.active, vx: ptr.vx, vy: ptr.vy, keys: null });
  ok(Math.abs(halfSpeed - wFull.hero.vel * 0.5) < 1e-6, 'hero speed scales proportionally with stick drag');
}

// 5. Drag back to center while active: hero stops with zero drift toward screen coords
{
  const canvas = makeFakeCanvas();
  const ptr = createPointer(canvas, { radius: 70, dead: 6 });
  canvas.emit('pointerdown', { pointerId: 1, clientX: 195, clientY: 422 });
  canvas.emit('pointermove', { pointerId: 1, clientX: 265, clientY: 422 });
  ok(ptr.vx === 1, 'dragged right gives vx=1');
  canvas.emit('pointermove', { pointerId: 1, clientX: 196, clientY: 423 }); // back near center (dist ~1.4 < 6)
  ok(ptr.active === true && ptr.vx === 0 && ptr.vy === 0 && ptr.mag === 0, 'drag back to center zeroes vector while active');
  const w = makeWorld();
  moveHero(w, 1 / 60, data, { active: ptr.active, vx: ptr.vx, vy: ptr.vy, x: ptr.x, y: ptr.y, keys: null });
  ok(w.hero.x === 0 && w.hero.y === 0 && w.hero.vel === 0, 'hero stops cleanly on drag back to center');
}

// 6. pointerup, pointercancel, lostpointercapture all deactivate and zero vector
for (const evName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  const canvas = makeFakeCanvas();
  const ptr = createPointer(canvas);
  canvas.emit('pointerdown', { pointerId: 7, clientX: 50, clientY: 50 });
  canvas.emit('pointermove', { pointerId: 7, clientX: 130, clientY: 50 });
  canvas.emit(evName, { pointerId: 7 });
  ok(ptr.active === false && ptr.id === null && ptr.vx === 0 && ptr.vy === 0 && ptr.mag === 0, `${evName} deactivates and zeroes vector`);
}

// 7. Second finger ignored on pointerdown, pointermove, pointerup, pointercancel
{
  const canvas = makeFakeCanvas();
  const ptr = createPointer(canvas);
  canvas.emit('pointerdown', { pointerId: 1, clientX: 100, clientY: 100 });
  canvas.emit('pointermove', { pointerId: 1, clientX: 170, clientY: 100 });
  const prev = { ox: ptr.ox, oy: ptr.oy, vx: ptr.vx, vy: ptr.vy, id: ptr.id };
  canvas.emit('pointerdown', { pointerId: 2, clientX: 300, clientY: 500 });
  canvas.emit('pointermove', { pointerId: 2, clientX: 300, clientY: 600 });
  canvas.emit('pointerup', { pointerId: 2 });
  canvas.emit('pointercancel', { pointerId: 2 });
  ok(
    ptr.active === true && ptr.id === prev.id && ptr.ox === prev.ox && ptr.oy === prev.oy && ptr.vx === prev.vx && ptr.vy === prev.vy,
    'second finger ignored on pointerdown, pointermove, pointerup, pointercancel',
  );
}

// 8. WASD with Persian keyboard layout (e.key='ص','ش','س','ی', e.code='KeyW'..'KeyD') + window blur
{
  const prevWin = globalThis.window;
  const fakeWin = makeFakeWindow();
  globalThis.window = fakeWin;
  try {
    const keys = keyboard();
    fakeWin.emit('keydown', { key: 'ص', code: 'KeyW' });
    ok(keys.has('keyw'), 'Persian e.key "ص" maps via e.code "KeyW"');
    const wUp = makeWorld();
    moveHero(wUp, 1 / 60, data, { mode: 'vector', active: false, vx: 0, vy: 0, keys });
    ok(wUp.hero.y < 0 && Math.abs(wUp.hero.x) < 1e-9, 'KeyW moves hero up (-y)');

    fakeWin.emit('keyup', { key: 'ص', code: 'KeyW' });
    fakeWin.emit('keydown', { key: 'ش', code: 'KeyA' });
    fakeWin.emit('keydown', { key: 'س', code: 'KeyS' });
    fakeWin.emit('keydown', { key: 'ی', code: 'KeyD' });
    ok(keys.has('keya') && keys.has('keys') && keys.has('keyd'), 'Persian A/S/D keys track by physical e.code');

    // Window blur clears stuck keys
    fakeWin.emit('blur');
    ok(!keys.has('keya') && !keys.has('keys') && !keys.has('keyd'), 'window blur clears held keys');
  } finally {
    globalThis.window = prevWin;
  }
}

// 9. Legacy world target-point input contract preserved ({ active: true, x, y } without vx/vy/vector mode)
{
  const w = makeWorld();
  moveHero(w, 1 / 60, data, { active: true, x: 100, y: 0, keys: null });
  ok(w.hero.x > 0 && w.hero.y === 0 && w.hero.vel === data.heroes.rostam.speed, 'legacy target-point {active:true, x:100, y:0} still walks hero at full speed');
}

// 10. Mixed vector + legacy shape (enemies.test.mjs contract) and active zero-vector vs WASD hold-still rule
{
  const wMix = makeWorld();
  moveHero(wMix, 1 / 60, data, { active: true, x: 0, y: 0, vx: 1, vy: 0, keys: null });
  ok(wMix.hero.x > 0 && wMix.hero.y === 0, 'mixed {active:true, x:0, y:0, vx:1, vy:0} runs vector branch');

  const fakeKeys = { has: (k) => k === 'keyd' };
  const wHold = makeWorld();
  moveHero(wHold, 1 / 60, data, { mode: 'vector', active: true, vx: 0, vy: 0, keys: fakeKeys });
  ok(wHold.hero.x === 0 && wHold.hero.y === 0 && wHold.hero.vel === 0, 'active zero-vector thumbstick holds hero still even when WASD is held');
  moveHero(wHold, 1 / 60, data, { mode: 'vector', active: false, vx: 0, vy: 0, keys: fakeKeys });
  ok(wHold.hero.x > 0 && wHold.hero.y === 0, 'releasing thumbstick restores WASD movement immediately');
}

console.log(`\n${passed} input checks passed`);
