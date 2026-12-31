// Additive assets bundle tests (2026-12-31):
// Verifies 4 extra posters, 4 store PNGs, 4 narrated voice stingers, 1 extra battle track,
// voice ducking/stop safety, and battleTrack switching WITHOUT removing/overwriting prior assets.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createVoiceEngine } from '../web/src/core/voices.js';
import { createMusicEngine, MUSIC_TRACKS } from '../web/src/core/music.js';
import { migrateSave } from '../web/src/core/save.js';

const root = new URL('..', import.meta.url);
const verses = JSON.parse(readFileSync(new URL('web/data/verses.json', root), 'utf8'));
const musicJson = JSON.parse(readFileSync(new URL('web/data/music.json', root), 'utf8'));

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`ok  - ${name}`);
    passed++;
  } catch (err) {
    console.error(`FAIL - ${name}\n  ${err.message}`);
    failed++;
  }
}

test('all 4 extra posters (WebP) and 4 store PNGs exist alongside untouched hero/boss art', () => {
  for (const id of ['rostam-card', 'gordafarid-card', 'div-sepid-card', 'akvan-card']) {
    assert.ok(existsSync(new URL(`web/art/posters/${id}.webp`, root)), `missing poster ${id}`);
    assert.ok(existsSync(new URL(`marketing/cards/${id}.png`, root)), `missing store png ${id}`);
  }
  // Original hero/boss portraits still exist untouched
  for (const p of ['web/art/heroes/rostam.webp', 'web/art/heroes/gordafarid.webp', 'web/art/bosses/div_sepid.webp', 'web/art/bosses/akvan.webp']) {
    assert.ok(existsSync(new URL(p, root)), `original missing: ${p}`);
  }
});

test('all 4 narrated voice stingers exist and map cleanly in verses.json', () => {
  const keys = ['boss_div_sepid', 'victory', 'defeat', 'hero_select_rostam'];
  for (const k of keys) {
    const entry = verses.voices?.[k];
    assert.ok(entry && typeof entry.file === 'string' && Array.isArray(entry.subtitle) && entry.subtitle.length === 2, `bad voice entry ${k}`);
    const full = new URL(`web/${entry.file.replace(/^\.\//, '')}`, root);
    assert.ok(existsSync(full) && statSync(full).size > 10000, `missing/tiny voice file for ${k}`);
  }
});

test('extra battle-music track sits beside all 6 untouched original .m4a tracks', () => {
  assert.equal(MUSIC_TRACKS.length, 6);
  for (const t of MUSIC_TRACKS) {
    assert.ok(existsSync(new URL(`web/audio/music/${t.file}`, root)), `original track missing: ${t.file}`);
  }
  assert.equal(musicJson.extraTracks?.length, 1);
  assert.ok(existsSync(new URL('web/audio/music/battle-extra.mp3', root)));
});

test('createVoiceEngine ducks music on play, stops prior voice, and restores music on end/stop', () => {
  const duckCalls = [];
  const musicMock = { setDucked: (v) => duckCalls.push(v) };
  const instances = [];
  class FakeAudio {
    constructor(src) {
      this.src = src;
      this.volume = 1;
      this.preload = '';
      this.currentTime = 0;
      this.paused = false;
      this.onended = null;
      this.onerror = null;
      instances.push(this);
    }
    play() { return Promise.resolve(); }
    pause() { this.paused = true; }
  }
  const ve = createVoiceEngine({ music: musicMock, AudioCtor: FakeAudio });
  assert.equal(ve.play('hero_select_rostam', verses, { enabled: false }), false);
  assert.equal(ve.play('hero_select_rostam', verses, { enabled: true, volume: 0.7 }), true);
  assert.equal(instances.length, 1);
  assert.equal(duckCalls.at(-1), true);
  assert.equal(instances[0].volume, 0.7);
  // Playing another voice stops prior one cleanly
  assert.equal(ve.play('boss_div_sepid', verses, { enabled: true }), true);
  assert.equal(instances[0].paused, true);
  instances[1].onended();
  assert.equal(duckCalls.at(-1), false);
});

test('save.js sanitizes voiceStingers & battleTrack, and music engine switches battle track cleanly', () => {
  const def = migrateSave({});
  assert.equal(def.settings.voiceStingers, true);
  assert.equal(def.settings.battleTrack, 'default');
  assert.equal(migrateSave({ settings: { voiceStingers: false, battleTrack: 'extra' } }).settings.voiceStingers, false);
  assert.equal(migrateSave({ settings: { battleTrack: 'extra' } }).settings.battleTrack, 'extra');
  assert.equal(migrateSave({ settings: { battleTrack: 'bogus' } }).settings.battleTrack, 'default');

  const eng = createMusicEngine({ available: ['menu', 'battle-base'], extraBattlePath: './audio/music/battle-extra.mp3', battleTrack: 'default' });
  assert.equal(eng.setBattleTrack('extra'), 'extra');
  assert.equal(eng.setBattleTrack('default'), 'default');
  eng.dispose();
});

console.log(`${passed} extra-assets checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
