// Music manifest, pure adaptive mixer, settings sanitization & engine safety tests (DOM-free).
// Run: node tests/music.test.mjs

import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  MUSIC_TRACKS,
  MUSIC_LIMITS,
  MUSIC_CONFIG,
  musicMix,
  sanitizeMusicVolume,
  createMusicEngine,
} from '../web/src/core/music.js';
import { migrateSave } from '../web/src/core/save.js';

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') {
      return r.then(
        () => {
          passed++;
          console.log('ok  -', name);
        },
        (err) => {
          failed++;
          console.error('FAIL -', name, '\n ', err.message);
        }
      );
    }
    passed++;
    console.log('ok  -', name);
  } catch (err) {
    failed++;
    console.error('FAIL -', name, '\n ', err.message);
  }
}

const root = new URL('..', import.meta.url);
const musicJson = JSON.parse(readFileSync(new URL('web/data/music.json', root), 'utf8'));

test('manifest covers exact 6 required tracks with valid specs', () => {
  const ids = MUSIC_TRACKS.map((t) => t.id).sort();
  assert.deepEqual(ids, ['battle-base', 'battle-intensity', 'boss', 'defeat', 'menu', 'victory']);
  const files = MUSIC_TRACKS.map((t) => t.file).sort();
  assert.deepEqual(files, [
    'battle-base.m4a',
    'battle-intensity.m4a',
    'boss.m4a',
    'defeat.m4a',
    'menu.m4a',
    'victory.m4a',
  ]);
  for (const t of MUSIC_TRACKS) {
    assert.equal(t.path, `./audio/music/${t.file}`);
    assert.equal(t.loop, t.role !== 'stinger');
  }
  assert.equal(MUSIC_CONFIG.bpm, 100);
  assert.equal(MUSIC_CONFIG.dastgah, 'Shur');
  assert.equal(MUSIC_CONFIG.meter, '6/8');
  assert.ok(Array.isArray(musicJson.available));
});

test('all present web/audio/music files are under per-track and total caps', () => {
  let totalBytes = 0;
  const present = [];
  const missing = [];
  for (const t of MUSIC_TRACKS) {
    const url = new URL(`web/audio/music/${t.file}`, root);
    if (!existsSync(url)) {
      missing.push(t.file);
      continue;
    }
    const st = statSync(url);
    assert.ok(st.size <= t.maxBytes, `${t.file} exceeds ${t.maxBytes} bytes (${st.size})`);
    totalBytes += st.size;
    present.push(`${t.file} (${st.size} B)`);
  }
  assert.ok(totalBytes < MUSIC_LIMITS.totalMaxBytes, `total music ${totalBytes} exceeds ${MUSIC_LIMITS.totalMaxBytes}`);
  console.log(`info - music present: ${present.length}, missing: ${missing.length}, total: ${totalBytes} bytes`);
});

test('musicMix handles screens, elapsed threshold, hysteresis, and boss ducking in [0, 1]', () => {
  for (const scr of ['menu', 'home', 'result']) {
    const m = musicMix({ elapsedSec: 400, enemiesAlive: 90, bossActive: true, screen: scr, prevIntensity: true });
    assert.equal(m.base, 0);
    assert.equal(m.intensity, 0);
    assert.equal(m.boss, 0);
    assert.equal(m.intensityActive, false);
  }

  // Calm battle start
  const calm = musicMix({ elapsedSec: 10, enemiesAlive: 12, bossActive: false, screen: 'battle', prevIntensity: false });
  assert.deepEqual(calm, { base: 1, intensity: 0, boss: 0, intensityActive: false });

  // Enemy threshold turns intensity on (35+)
  const onByCount = musicMix({ elapsedSec: 60, enemiesAlive: 35, bossActive: false, screen: 'battle', prevIntensity: false });
  assert.equal(onByCount.intensity, 1);
  assert.equal(onByCount.intensityActive, true);

  // Hysteresis: stays on at 30 and 25, drops below 25
  assert.equal(musicMix({ elapsedSec: 60, enemiesAlive: 30, screen: 'battle', prevIntensity: true }).intensityActive, true);
  assert.equal(musicMix({ elapsedSec: 60, enemiesAlive: 25, screen: 'battle', prevIntensity: true }).intensityActive, true);
  assert.equal(musicMix({ elapsedSec: 60, enemiesAlive: 24, screen: 'battle', prevIntensity: true }).intensityActive, false);
  assert.equal(musicMix({ elapsedSec: 60, enemiesAlive: 30, screen: 'battle', prevIntensity: false }).intensityActive, false);

  // Time threshold (300s+) keeps intensity on even with few enemies
  const onByTime = musicMix({ elapsedSec: 300, enemiesAlive: 5, screen: 'battle', prevIntensity: false });
  assert.equal(onByTime.intensity, 1);
  assert.equal(onByTime.intensityActive, true);

  // Boss ducking limits base <= 0.7 and intensity <= 0.3 with boss === 1
  const boss = musicMix({ elapsedSec: 310, enemiesAlive: 50, bossActive: true, screen: 'boss', prevIntensity: true });
  assert.equal(boss.boss, 1);
  assert.ok(boss.base > 0 && boss.base <= 0.7);
  assert.ok(boss.intensity >= 0 && boss.intensity <= 0.3);

  // All returned gains stay inside [0, 1]
  for (const m of [calm, onByCount, onByTime, boss]) {
    for (const k of ['base', 'intensity', 'boss']) {
      assert.ok(m[k] >= 0 && m[k] <= 1, `${k} out of range: ${m[k]}`);
    }
  }
});

test('save.js sanitizes settings.music, musicVolume, and sfxVolume losslessly', () => {
  const defaults = migrateSave({ coins: 40 });
  assert.equal(defaults.settings.music, true);
  assert.equal(defaults.settings.musicVolume, 0.35);
  assert.equal(defaults.settings.sfxVolume, 0.9);
  assert.equal(defaults.settings.verseCards, true);

  assert.equal(migrateSave({ settings: { music: false, musicVolume: 0.25, sfxVolume: 0.7 } }).settings.music, false);
  assert.equal(migrateSave({ settings: { music: false, musicVolume: 0.25, sfxVolume: 0.7 } }).settings.musicVolume, 0.25);
  assert.equal(migrateSave({ settings: { music: false, musicVolume: 0.25, sfxVolume: 0.7 } }).settings.sfxVolume, 0.7);

  assert.equal(migrateSave({ settings: { music: 'yes', musicVolume: -1 } }).settings.music, true);
  assert.equal(migrateSave({ settings: { musicVolume: -1 } }).settings.musicVolume, 0);
  assert.equal(migrateSave({ settings: { musicVolume: 2.5 } }).settings.musicVolume, 1);
  assert.equal(migrateSave({ settings: { musicVolume: 'loud' } }).settings.musicVolume, 0.35);
  assert.equal(migrateSave({ settings: { musicVolume: null } }).settings.musicVolume, 0.35);
  assert.equal(migrateSave({ settings: { musicVolume: NaN } }).settings.musicVolume, 0.35);
  assert.equal(migrateSave({ settings: { sfxVolume: 'bad' } }).settings.sfxVolume, 0.9);
  assert.equal(migrateSave({ settings: { sfxVolume: 3 } }).settings.sfxVolume, 1);
  assert.equal(sanitizeMusicVolume(Infinity), 0.35);
  assert.equal(sanitizeMusicVolume(''), 0.35);
});

await test('createMusicEngine guards single source per layer across hide/show and falls back silently', async () => {
  let createdSources = 0;
  class FakeParam {
    constructor(v = 0) { this.value = v; }
    setValueAtTime(v) { this.value = v; }
    linearRampToValueAtTime(v) { this.value = v; }
    cancelScheduledValues() {}
  }
  class FakeNode {
    connect() { return this; }
    disconnect() {}
  }
  class FakeGain extends FakeNode {
    constructor() { super(); this.gain = new FakeParam(0); }
  }
  class FakeSource extends FakeNode {
    constructor() { super(); createdSources++; this.loop = false; this.buffer = null; this.onended = null; }
    start() {}
    stop() { this.onended?.(); }
  }
  class FakeAC {
    constructor() { this.currentTime = 0; this.state = 'running'; this.destination = {}; }
    createGain() { return new FakeGain(); }
    createBufferSource() { return new FakeSource(); }
    async decodeAudioData() { return { duration: 4 }; }
    async suspend() { this.state = 'suspended'; }
    async resume() { this.state = 'running'; }
    async close() { this.state = 'closed'; }
  }

  // Missing file fallback: fetch 404 never throws or spawns sources
  let fetches = 0;
  const fallbackEngine = createMusicEngine({
    available: ['menu'],
    AudioContextCtor: FakeAC,
    fetchImpl: async () => { fetches++; return { ok: false }; },
  });
  fallbackEngine.unlock();
  fallbackEngine.setState('menu');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fetches, 1);
  assert.equal(fallbackEngine.debugState().liveSources.length, 0);
  fallbackEngine.dispose();

  // Single live source guard across repeated state flips + suspend/resume
  createdSources = 0;
  const engine = createMusicEngine({
    available: ['menu', 'battle-base'],
    AudioContextCtor: FakeAC,
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }),
  });
  engine.unlock();
  engine.setState('menu');
  await new Promise((r) => setTimeout(r, 20));
  engine.suspend();
  engine.resume();
  engine.suspend();
  engine.resume();
  engine.setState('menu');
  assert.equal(createdSources, 1);
  assert.deepEqual(engine.debugState().liveSources, ['menu']);

  engine.setDucked(true);
  assert.equal(engine.debugState().ducked, true);
  engine.setDucked(false);
  assert.equal(engine.debugState().ducked, false);
  engine.dispose();
});

console.log(`${passed} music checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
