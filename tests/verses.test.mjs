// Verse cards validation & pure selection logic tests (DOM-free).
// Run: node tests/verses.test.mjs

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { selectRunVerses, selectBossVerse, selectEndingVerse } from '../web/src/ui/verse-card.js';
import { migrateSave } from '../web/src/core/save.js';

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
const readJson = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const idsIn = (dir) =>
  readdirSync(new URL(dir, root))
    .filter((f) => f.endsWith('.json'))
    .map((f) => basename(f, '.json'))
    .sort();

const verses = readJson('web/data/verses.json');

test('every hero/stage/boss id matches web/data/verses.json with no extras', () => {
  assert.deepEqual(Object.keys(verses.heroes).sort(), idsIn('web/data/heroes'));
  assert.deepEqual(Object.keys(verses.stages).sort(), idsIn('web/data/stages'));
  assert.deepEqual(Object.keys(verses.bosses).sort(), idsIn('web/data/bosses'));
});

test('every verse has 2 non-empty strings and heroes/stages have intros', () => {
  for (const [id, entry] of Object.entries(verses.heroes)) {
    assert.equal(Array.isArray(entry.verse) && entry.verse.length, 2, `hero ${id} verse length`);
    assert.ok(entry.verse[0].trim() && entry.verse[1].trim(), `hero ${id} verse text`);
    assert.ok(typeof entry.intro === 'string' && entry.intro.trim().length > 0, `hero ${id} intro`);
  }
  for (const [id, entry] of Object.entries(verses.stages)) {
    assert.equal(Array.isArray(entry.verse) && entry.verse.length, 2, `stage ${id} verse length`);
    assert.ok(entry.verse[0].trim() && entry.verse[1].trim(), `stage ${id} verse text`);
    assert.ok(typeof entry.intro === 'string' && entry.intro.trim().length > 0, `stage ${id} intro`);
  }
  for (const [id, entry] of Object.entries(verses.bosses)) {
    assert.equal(Array.isArray(entry.verse) && entry.verse.length, 2, `boss ${id} verse length`);
    assert.ok(entry.verse[0].trim() && entry.verse[1].trim(), `boss ${id} verse text`);
  }
  assert.equal(verses.endings.victory.length, 2);
  assert.equal(verses.endings.defeat.length, 2);
  assert.ok(verses.endings.victory[0].trim() && verses.endings.defeat[0].trim());
});

test('selectRunVerses: first-entry stage+hero, repeat hero-only, disabled -> none', () => {
  const first = selectRunVerses({
    heroId: 'rostam',
    stageId: 'mazandaran',
    seenStages: [],
    settings: { verseCards: true },
    verses,
    heroName: 'رستم',
    stageName: 'جنگل مازندران',
  });
  assert.equal(first.length, 2);
  assert.equal(first[0].kind, 'stage');
  assert.equal(first[0].durationMs, 3500);
  assert.equal(first[1].kind, 'hero');
  assert.equal(first[1].durationMs, 2500);

  const repeat = selectRunVerses({
    heroId: 'rostam',
    stageId: 'mazandaran',
    seenStages: ['mazandaran'],
    settings: { verseCards: true },
    verses,
  });
  assert.equal(repeat.length, 1);
  assert.equal(repeat[0].kind, 'hero');

  const off = selectRunVerses({
    heroId: 'rostam',
    stageId: 'mazandaran',
    seenStages: [],
    settings: { verseCards: false },
    verses,
  });
  assert.deepEqual(off, []);
});

test('selectBossVerse & selectEndingVerse honor settings', () => {
  assert.deepEqual(selectBossVerse('zahhak', verses, { verseCards: true }), verses.bosses.zahhak.verse);
  assert.equal(selectBossVerse('zahhak', verses, { verseCards: false }), null);
  assert.equal(selectBossVerse('unknown_boss', verses, { verseCards: true }), null);
  assert.deepEqual(selectEndingVerse(true, verses), verses.endings.victory);
  assert.deepEqual(selectEndingVerse(false, verses), verses.endings.defeat);
});

test('save.js sanitizes seenStages and settings.verseCards losslessly', () => {
  const clean = migrateSave({
    seenStages: ['mazandaran', 'mazandaran', 'fake_stage', 42, '__proto__', 'desert'],
    settings: { verseCards: false },
  });
  assert.deepEqual(clean.seenStages, ['mazandaran', 'desert']);
  assert.equal(clean.settings.verseCards, false);

  const old = migrateSave({ coins: 50 });
  assert.deepEqual(old.seenStages, []);
  assert.equal(old.settings.verseCards, true);

  const corrupt = migrateSave({ seenStages: 'oops', settings: 'bad' });
  assert.deepEqual(corrupt.seenStages, []);
  assert.equal(corrupt.settings.verseCards, true);
});

console.log(`${passed} verses checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
