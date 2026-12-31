// Art manifest, WebP size/budget validation & pure fallback logic tests (DOM-free).
// Run: node tests/art.test.mjs

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  HERO_ART_IDS,
  STAGE_ART_IDS,
  BOSS_ART_IDS,
  COMPANION_ART_IDS,
  CARD_ART_IDS,
  POSTER_ART_IDS,
  ART_LIMITS,
  artPath,
  resolveArtSrc,
  clampParallax,
} from '../web/src/ui/art.js';

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('ok  -', name);
  } catch (err) {
    failed++;
    console.error('FAIL -', name, '\n ', err.message);
  }
}

const root = new URL('..', import.meta.url);
const idsIn = (dir) =>
  readdirSync(new URL(dir, root))
    .filter((f) => f.endsWith('.json'))
    .map((f) => basename(f, '.json'))
    .sort();

const isWebP = (buf) =>
  buf.length >= 12 &&
  buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
  buf.subarray(8, 12).toString('ascii') === 'WEBP';

test('art manifest covers exact hero, stage, boss, companion, 54 card, and 4 poster ids with no extras', () => {
  assert.deepEqual([...HERO_ART_IDS].sort(), idsIn('web/data/heroes'));
  assert.deepEqual([...STAGE_ART_IDS].sort(), idsIn('web/data/stages'));
  assert.deepEqual([...BOSS_ART_IDS].sort(), idsIn('web/data/bosses'));
  assert.deepEqual([...COMPANION_ART_IDS].sort(), ['fereydun', 'rakhsh']);
  assert.equal(CARD_ART_IDS.length, 54);
  assert.equal(POSTER_ART_IDS.length, 4);
});

test('all present web/art/*.webp files are valid WebP under individual and total caps', () => {
  const groups = [
    ['heroes', HERO_ART_IDS, ART_LIMITS.portraitMaxBytes],
    ['stages', STAGE_ART_IDS, ART_LIMITS.backgroundMaxBytes],
    ['bosses', BOSS_ART_IDS, ART_LIMITS.portraitMaxBytes],
    ['companions', COMPANION_ART_IDS, ART_LIMITS.portraitMaxBytes],
    ['cards', CARD_ART_IDS, ART_LIMITS.cardMaxBytes],
    ['posters', POSTER_ART_IDS, ART_LIMITS.posterMaxBytes],
  ];
  let totalBytes = 0;
  const present = [];
  const missing = [];
  for (const [kind, ids, cap] of groups) {
    for (const id of ids) {
      const url = new URL(`web/art/${kind}/${id}.webp`, root);
      if (!existsSync(url)) {
        missing.push(`${kind}/${id}.webp`);
        continue;
      }
      const st = statSync(url);
      const buf = readFileSync(url);
      assert.ok(isWebP(buf), `${kind}/${id}.webp must be valid RIFF/WEBP`);
      assert.ok(st.size <= cap, `${kind}/${id}.webp exceeds ${cap} bytes (${st.size})`);
      totalBytes += st.size;
      present.push(`${kind}/${id}.webp (${st.size} B)`);
    }
  }
  assert.equal(missing.length, 0, `missing art assets: ${missing.join(', ')}`);
  assert.ok(totalBytes < ART_LIMITS.totalMaxBytes, `total art ${totalBytes} exceeds ${ART_LIMITS.totalMaxBytes}`);
  console.log(`info - art present: ${present.length}, missing: ${missing.length}, total: ${totalBytes} bytes`);
});

test('resolveArtSrc pure fallback decision works without DOM', () => {
  assert.equal(artPath('heroes', 'rostam'), './art/heroes/rostam.webp');
  assert.equal(artPath('bosses', 'akvan'), './art/bosses/akvan.webp');
  assert.equal(artPath('bosses', 'kolah_khod'), './art/bosses/kolah_khod.webp');
  assert.equal(artPath('cards', 'bow'), './art/cards/bow.webp');
  assert.equal(artPath('companions', 'rakhsh'), './art/companions/rakhsh.webp');
  assert.equal(artPath('heroes', 'unknown'), null);
  assert.equal(resolveArtSrc({ kind: 'heroes', id: 'rostam', available: null }), './art/heroes/rostam.webp');
  assert.equal(resolveArtSrc({ kind: 'heroes', id: 'rostam', available: new Set(['heroes/rostam']) }), './art/heroes/rostam.webp');
  assert.equal(resolveArtSrc({ kind: 'heroes', id: 'rostam', available: new Set() }), null);
  assert.equal(resolveArtSrc({ kind: 'stages', id: 'mazandaran', available: ['stages/mazandaran'] }), './art/stages/mazandaran.webp');
  assert.equal(resolveArtSrc({ kind: 'stages', id: 'desert', available: { 'stages/desert': false } }), null);
});

test('clampParallax keeps offsets subtle and prevents exposing backdrop edges', () => {
  assert.deepEqual(clampParallax(0, 0), { x: 0, y: 0 });
  assert.deepEqual(clampParallax(100, -50, { factor: 0.12, maxShift: 48 }), { x: -12, y: 6 });
  assert.deepEqual(clampParallax(9999, -9999, { factor: 0.12, maxShift: 48 }), { x: -48, y: 48 });
});

console.log(`${passed} art checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
