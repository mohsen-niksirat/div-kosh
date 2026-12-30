// Tests for Infinite World, Deterministic Chunk Props, Far-Entity Wrapping,
// Ring/Swarm Events in World Coords, Minimap Projection & Rim Clamping, and POI API.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHUNK_SIZE,
  MINIMAP_SIZE_PX,
  createChunkCache,
  generateChunkProps,
  wrapFarEntities,
  projectToMinimap,
  registerMinimapPoi,
  removeMinimapPoi,
  getMinimapPois,
} from '../web/src/game/world-map.js';
import { createWorld, spawnEnemy, addDropPickup, triggerMagnet } from '../web/src/game/world.js';
import { stepWorld } from '../web/src/game/step.js';
import { updateBullets } from '../web/src/game/effects.js';
import { applyArcana } from '../web/src/game/arcana.js';
import { migrateSave } from '../web/src/core/save.js';
import { makeRng } from '../web/src/core/engine.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: { mace: j('weapons/mace.json'), bow: j('weapons/bow.json') },
  enemies: {
    div_light: j('enemies/div_light.json'),
    div_heavy: j('enemies/div_heavy.json'),
    div_stalker: j('enemies/div_stalker.json'),
  },
  bosses: { div_sepid: j('bosses/div_sepid.json') },
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
  drops: j('drops.json'),
  chests: j('chests.json'),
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

test('hero can run continuously far past legacy ARENA_RADIUS (720) with no wall clamping', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: { duration: 9999, minutes: [{ t: 0, spawnEvery: 999, maxEnemies: 0, mix: {} }], bosses: [] }, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 7 });
  w.hero.hp = 99999; w.hero.maxHp = 99999;
  const input = { mode: 'vector', active: true, vx: 1, vy: 0, keys: new Set() };
  for (let i = 0; i < 600; i++) stepWorld(w, 0.05, data, input); // 30s running right
  assert.ok(w.hero.x > 2500, `expected hero well beyond 2500px in infinite world, got ${w.hero.x}`);
  assert.equal(w.bounded, false);
});

test('chunk props are deterministic per stage+chunk+seed and cache evicts distant chunks', () => {
  const a = generateChunkProps('desert', 12, -7, 42);
  const b = generateChunkProps('desert', 12, -7, 42);
  const c = generateChunkProps('desert', 13, -7, 42);
  assert.deepEqual(a, b, 'same chunk yields identical props on revisit');
  assert.notDeepEqual(a, c, 'neighbor chunk differs');
  assert.ok(a.every((p) => ['bones', 'cactus', 'ruin'].includes(p.kind)), 'desert props match theme');
  assert.ok(generateChunkProps('mazandaran', 0, 0, 1).every((p) => ['tree', 'rock'].includes(p.kind)));
  assert.ok(generateChunkProps('glacier', 0, 0, 1).every((p) => ['ice', 'crag'].includes(p.kind)));
  assert.ok(generateChunkProps('damavand', 0, 0, 1).every((p) => ['basalt', 'broken_pillar'].includes(p.kind)));
  assert.ok(generateChunkProps('damavand_peak', 0, 0, 1).every((p) => ['banner', 'cairn'].includes(p.kind)));

  const cache = createChunkCache(16);
  for (let x = 0; x < 30; x++) cache.get('damavand', x, 0, 1);
  assert.ok(cache.size <= 16, `chunk cache bounded at 16, got ${cache.size}`);
  cache.prune(100, 100, 4);
  assert.equal(cache.size, 0, 'prune evicts distant chunks');
  assert.equal(CHUNK_SIZE, 320);
});

test('far enemies wrap back onto spawn ring, far gems warp to viewport edge, bosses and vacuuming gems stay untouched', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 5 });
  w.hero.x = 5000;
  w.hero.y = -3000;
  const farEnemy = spawnEnemy(w, data.enemies.div_light, 5000 + 3000, -3000);
  const farBoss = spawnEnemy(w, data.bosses.div_sepid, 5000 + 3000, -3000);
  const farGem = addDropPickup(w, 'xp', 5000, -3000 + 3000, 5, 5);
  const vacGem = addDropPickup(w, 'xp', 5000 + 3000, -3000, 5, 5);
  triggerMagnet(w);
  assert.equal(vacGem.vacuum, true);
  // Reset non-vac gem to test edge warp separately
  farGem.vacuum = false;

  const res = wrapFarEntities(w, 735, makeRng(11));
  assert.equal(res.wrappedEnemies, 1, 'only regular enemy wrapped');
  assert.equal(res.wrappedPickups, 1, 'only non-vacuuming far gem warped');
  const ed = Math.hypot(farEnemy.x - w.hero.x, farEnemy.y - w.hero.y);
  assert.ok(ed >= 400 && ed <= 700, `wrapped enemy placed on spawn ring (dist=${ed})`);
  const bd = Math.hypot(farBoss.x - w.hero.x, farBoss.y - w.hero.y);
  assert.ok(bd > 2500, 'boss never despawned/wrapped randomly');
  const gd = Math.hypot(farGem.x - w.hero.x, farGem.y - w.hero.y);
  assert.ok(gd < 450, `far gem warped to viewport edge (dist=${gd})`);
  assert.ok(Math.hypot(vacGem.x - w.hero.x, vacGem.y - w.hero.y) > 2500, 'global magnet vacuum gem untouched');
});

test('minimap projection scales cleanly, clamps far targets to rim, POI API starts empty, and minimap setting defaults true', () => {
  assert.ok(MINIMAP_SIZE_PX >= 90 && MINIMAP_SIZE_PX <= 110);
  const out = { sx: 0, sy: 0, clamped: false, dist: 0 };
  projectToMinimap(500, 0, 0, 0, 1000, 43, out);
  assert.equal(out.clamped, false);
  assert.ok(Math.abs(out.sx - 21.5) < 1e-6 && Math.abs(out.sy) < 1e-6);

  projectToMinimap(5000, 0, 0, 0, 1000, 43, out);
  assert.equal(out.clamped, true);
  assert.ok(Math.abs(out.sx - 43) < 1e-6 && Math.abs(out.sy) < 1e-6, 'far target clamped to circular edge');

  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 1 });
  assert.equal(getMinimapPois(w).length, 0, 'no POIs registered in this stage');
  assert.equal(registerMinimapPoi(w, { id: 'secret_1', x: 1200, y: -800, color: '#38bdf8' }), true);
  assert.equal(getMinimapPois(w).length, 1);
  assert.equal(removeMinimapPoi(w, 'secret_1'), true);
  assert.equal(getMinimapPois(w).length, 0);

  const sDef = migrateSave({});
  assert.equal(sDef.settings.minimap, true);
  const sOff = migrateSave({ settings: { minimap: false } });
  assert.equal(sOff.settings.minimap, false);
});

test('infinite mode band_simorgh bounces off enemy cleanly and bullets cull relative to hero', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 2, arcanaEnabled: true });
  w.hero.x = 4000; w.hero.y = 4000;
  applyArcana(w, 'band_simorgh');
  const e1 = spawnEnemy(w, data.enemies.div_heavy, 4050, 4000);
  e1.hp = 500;
  w.bullets.push({ x: 4045, y: 4000, vx: 300, vy: 0, r: 5, dmg: 10, hostile: false, life: 2, pierce: 1, color: '#fbbf24', shape: 'arrow', angle: 0 });
  updateBullets(w, 0.02, data);
  assert.ok(w.bullets.length === 1 && w.bullets[0].bouncesLeft === 0, 'band_simorgh bounced off enemy in infinite world');

  // Far bullet relative to hero gets culled; bullet near hero at (4000, 4000) survives
  w.bullets.push({ x: 0, y: 0, vx: 0, vy: 0, r: 4, dmg: 1, hostile: false, life: 5, pierce: 1, color: '#fff', shape: 'arrow', angle: 0 });
  updateBullets(w, 0.016, data);
  assert.equal(w.bullets.length, 1, 'bullet far from hero culled while local bullet survives');
});

console.log(`${passed} infinite-map checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
