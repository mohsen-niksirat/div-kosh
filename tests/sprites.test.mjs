// Tests for transparent WebP character sprites (36/36 manifest, RIFF/WEBP headers,
// facing/scale math, zero-rotation flip, hit-flash canvas, fallback) and weekly high_stakes rule.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import {
  HERO_SPRITE_IDS,
  ENEMY_SPRITE_IDS,
  BOSS_SPRITE_IDS,
  spritePath,
  spriteFacing,
  targetSpriteHeight,
  fitSpriteBox,
  drawCachedSprite,
} from '../web/src/render/sprites.js';
import { createWorld, spawnEnemy, killEnemy } from '../web/src/game/world.js';
import { updateEnemies } from '../web/src/game/enemies.js';
import { updatePickups } from '../web/src/game/effects.js';

const root = new URL('../', import.meta.url);
const readJson = (rel) => JSON.parse(readFileSync(new URL(rel, root), 'utf8'));
const idsIn = (rel) =>
  readdirSync(new URL(rel, root))
    .filter((f) => f.endsWith('.json'))
    .map((f) => basename(f, '.json'))
    .sort();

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

test('sprite manifest matches all 12 heroes, 14 enemies, and 10 bosses in web/data/ and web/sprites/', () => {
  assert.deepEqual([...HERO_SPRITE_IDS].sort(), idsIn('web/data/heroes'));
  assert.deepEqual([...ENEMY_SPRITE_IDS].sort(), idsIn('web/data/enemies'));
  assert.deepEqual([...BOSS_SPRITE_IDS].sort(), idsIn('web/data/bosses'));
  assert.equal(HERO_SPRITE_IDS.length + ENEMY_SPRITE_IDS.length + BOSS_SPRITE_IDS.length, 36);

  let totalBytes = 0;
  for (const [kind, ids] of [
    ['heroes', HERO_SPRITE_IDS],
    ['enemies', ENEMY_SPRITE_IDS],
    ['bosses', BOSS_SPRITE_IDS],
  ]) {
    for (const id of ids) {
      const rel = spritePath(kind, id).replace(/^\.\//, 'web/');
      const full = new URL(rel, root);
      assert.ok(existsSync(full), `missing sprite file ${rel}`);
      const buf = readFileSync(full);
      assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `${rel} not RIFF`);
      assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP', `${rel} not WEBP`);
      totalBytes += statSync(full).size;
    }
  }
  console.log(`info - spritesCount=36 totalBytes=${totalBytes} (${(totalBytes / 1024).toFixed(1)} KB)`);
  assert.ok(totalBytes > 100_000 && totalBytes < 2_500_000, `unexpected sprite total bytes: ${totalBytes}`);
});

test('sprite facing, scaling ratios (~1.2x hero, ~2.5x boss), and aspect clamping work accurately', () => {
  assert.equal(spriteFacing('heroes', 'rostam'), 1);
  assert.equal(spriteFacing('heroes', 'arash'), 1);
  assert.equal(spriteFacing('heroes', 'kaveh'), -1);
  for (const id of ENEMY_SPRITE_IDS) assert.equal(spriteFacing('enemies', id), -1, `enemy ${id} faces left`);
  for (const id of BOSS_SPRITE_IDS) assert.equal(spriteFacing('bosses', id), -1, `boss ${id} faces left`);

  const enemyH = targetSpriteHeight('enemies', 11);
  const heroH = targetSpriteHeight('heroes', 14);
  const bossH = targetSpriteHeight('bosses', 34);
  assert.ok(heroH / enemyH >= 1.15 && heroH / enemyH <= 1.3, `hero ratio ${heroH / enemyH}`);
  assert.ok(bossH / enemyH >= 2.35 && bossH / enemyH <= 2.7, `boss ratio ${bossH / enemyH}`);

  const wide = fitSpriteBox(256, 128, 'enemies', 13);
  assert.ok(wide.w <= targetSpriteHeight('enemies', 13) * 1.49, 'wide sprite clamped');
});

test('drawCachedSprite flips horizontally without rotation, uses flash silhouette, and returns 0 when unloaded', () => {
  const ops = [];
  const ctx = {
    save: () => ops.push(['save']),
    restore: () => ops.push(['restore']),
    translate: (x, y) => ops.push(['translate', x, y]),
    scale: (x, y) => ops.push(['scale', x, y]),
    rotate: (a) => ops.push(['rotate', a]),
    drawImage: (img, x, y, w, h) => ops.push(['drawImage', img.tag, x, y, w, h]),
  };
  assert.equal(drawCachedSprite(ctx, null, 'enemies', 'div_light', 11, 1, 1, 0, 9, false), 0, 'null falls back');
  const rec = { img: { tag: 'base', naturalWidth: 200, naturalHeight: 256 }, flash: { tag: 'flash' }, ready: true, rCache: -1 };

  // div_light native facing is -1: moving right (dirX=+1) flips sx negative; moving left keeps sx positive.
  ops.length = 0;
  drawCachedSprite(ctx, rec, 'enemies', 'div_light', 11, 1, 1, 0, 9, false);
  assert.ok(!ops.some((o) => o[0] === 'rotate'), 'sprite never rotates');
  assert.ok(ops.find((o) => o[0] === 'scale')[1] < 0, 'left-facing enemy flips when moving right');
  assert.equal(ops.find((o) => o[0] === 'drawImage')[1], 'base');

  ops.length = 0;
  drawCachedSprite(ctx, rec, 'enemies', 'div_light', 11, -1, 1, 0, 9, true);
  assert.ok(ops.find((o) => o[0] === 'scale')[1] > 0, 'left-facing enemy unflipped when moving left');
  assert.equal(ops.find((o) => o[0] === 'drawImage')[1], 'flash', 'hit flash draws cached white silhouette');

  // Procedural rig fallback modules remain intact
  assert.ok(existsSync(new URL('web/src/render/demons.js', root)));
  assert.ok(existsSync(new URL('web/src/render/heroes.js', root)));
});

test('weekly high_stakes rule raises enemy contact/ranged damage and kill/coin pickup rewards by +25%', () => {
  const data = {
    heroes: { rostam: readJson('web/data/heroes/rostam.json') },
    weapons: { mace: readJson('web/data/weapons/mace.json') },
    enemies: {
      div_heavy: readJson('web/data/enemies/div_heavy.json'),
      div_archer: readJson('web/data/enemies/div_archer.json'),
    },
    waves: readJson('web/data/waves.json'),
    upgrades: readJson('web/data/upgrades.json'),
    meta: readJson('web/data/meta.json'),
    drops: readJson('web/data/drops.json'),
  };
  const wBase = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 3 });
  const wHigh = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 3 });
  wHigh.weeklyRule = 'high_stakes';

  const eb = spawnEnemy(wBase, data.enemies.div_heavy, 120, 0);
  const eh = spawnEnemy(wHigh, data.enemies.div_heavy, 120, 0);
  assert.ok(eh.damage >= Math.round(eb.damage * 1.2), `contact dmg +25% (${eb.damage} -> ${eh.damage})`);

  killEnemy(wBase, eb, data);
  killEnemy(wHigh, eh, data);
  assert.ok(wHigh.coins > wBase.coins, `kill coins boosted (${wBase.coins} -> ${wHigh.coins})`);

  // Ranged arrow damage boosted
  const ab = spawnEnemy(wBase, data.enemies.div_archer, 180, 0);
  const ah = spawnEnemy(wHigh, data.enemies.div_archer, 180, 0);
  ab.ranged.timer = 0;
  ah.ranged.timer = 0;
  updateEnemies(wBase, 0.05, data);
  updateEnemies(wHigh, 0.05, data);
  assert.ok(wHigh.bullets[0].dmg === wBase.bullets[0].dmg * 1.25, `ranged dmg +25% (${wBase.bullets[0].dmg} -> ${wHigh.bullets[0].dmg})`);

  // Gold pickup boosted
  wBase.coins = 0; wHigh.coins = 0;
  wBase.pickups = [{ kind: 'gold', x: 0, y: 0, value: 40, r: 9 }];
  wHigh.pickups = [{ kind: 'gold', x: 0, y: 0, value: 40, r: 9 }];
  updatePickups(wBase, 0.016, data);
  updatePickups(wHigh, 0.016, data);
  assert.equal(wHigh.coins, Math.round(wBase.coins * 1.25), 'gold pickup +25%');
});

console.log(`${passed} sprite checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
