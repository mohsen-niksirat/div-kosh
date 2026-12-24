// Headless render smoke test: runs every drawer (heroes + demons) against a
// fake canvas context and asserts no exceptions / NaN coordinates.
import assert from 'node:assert/strict';
import { drawHeroSprite } from '../web/src/render/heroes.js';
import { drawDemon } from '../web/src/render/demons.js';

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

console.log(`\n${n} render checks passed`);
