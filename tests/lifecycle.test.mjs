// Phase 2 lifecycle regression suite: atomic commit, stale-async isolation,
// visibility/blur auto-pause, pointer reset, modal mutual exclusion, and double-tap guards.
// Pure Node, zero extra dependencies.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPointer, keyboard } from '../web/src/core/engine.js';
import { createNav } from '../web/src/core/nav.js';
import { migrateSave } from '../web/src/core/save.js';
import { createUI } from '../web/src/ui/ui.js';
import { createWorld } from '../web/src/game/world.js';
import { activateFury, activateCharge, activateShield } from '../web/src/game/hero.js';

const j = (p) => JSON.parse(readFileSync(new URL('../web/data/' + p, import.meta.url), 'utf8'));
const data = {
  heroes: {
    rostam: j('heroes/rostam.json'),
    sohrab: j('heroes/sohrab.json'),
    gordafarid: j('heroes/gordafarid.json'),
  },
  weapons: Object.fromEntries(
    ['mace', 'bow', 'dagger', 'simorgh', 'spear', 'lanceshield'].map((id) => [id, j(`weapons/${id}.json`)])
  ),
  enemies: Object.fromEntries(
    ['div_light', 'div_heavy', 'div_archer', 'div_bomber', 'div_shield', 'div_stalker'].map((id) => [id, j(`enemies/${id}.json`)])
  ),
  bosses: {
    div_sepid: j('bosses/div_sepid.json'),
    akvan: j('bosses/akvan.json'),
  },
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
  daily: j('daily.json'),
  shop: j('shop.json'),
};

function makeClassList() {
  const s = new Set();
  return {
    add(c) { s.add(c); },
    remove(c) { s.delete(c); },
    contains(c) { return s.has(c); },
    toggle(c, force) {
      const next = force === undefined ? !s.has(c) : Boolean(force);
      if (next) s.add(c);
      else s.delete(c);
      return next;
    },
  };
}

function makeEl(id = '') {
  let html = '';
  const listeners = {};
  const attrs = {};
  const el = {
    id,
    classList: makeClassList(),
    dataset: {},
    style: { setProperty(k, v) { this[k] = v; } },
    textContent: '',
    hidden: false,
    disabled: false,
    tabIndex: 0,
    clientWidth: 390,
    clientHeight: 844,
    children: [],
    onclick: null,
    get innerHTML() { return html; },
    set innerHTML(v) {
      html = String(v);
      if (html === '') el.children.length = 0;
    },
    appendChild(c) { el.children.push(c); return c; },
    append(...cs) { el.children.push(...cs); },
    addEventListener(t, fn) { (listeners[t] ||= []).push(fn); },
    removeEventListener(t, fn) {
      if (!listeners[t]) return;
      listeners[t] = listeners[t].filter((f) => f !== fn);
    },
    dispatch(t, e = {}) {
      for (const fn of [...(listeners[t] || [])]) fn(e);
      if (t === 'click' && typeof el.onclick === 'function') el.onclick(e);
    },
    fire(t, e = {}) { el.dispatch(t, e); },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] ?? null; },
    removeAttribute(k) { delete attrs[k]; },
    querySelector(sel) {
      if (sel === 'button' || sel === 'canvas') return makeEl(sel);
      return null;
    },
    querySelectorAll() { return []; },
    focus() { el._focused = true; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 390, height: 844 }; },
    setPointerCapture() {},
    getContext(kind) {
      if (kind !== '2d') return null;
      return new Proxy({}, {
        get(_, prop) {
          if (prop === 'measureText') return () => ({ width: 10 });
          if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
            return () => ({ addColorStop() {} });
          }
          return () => {};
        },
      });
    },
  };
  return el;
}

function installDomEnv() {
  const els = {};
  const winListeners = {};
  const docListeners = {};
  const store = new Map();
  let setItemCalls = 0;
  let historyState = null;
  let historyDepth = 0;
  let nextTimerId = 1;
  const timers = new Map();

  const doc = {
    hidden: false,
    activeElement: null,
    head: makeEl('head'),
    body: makeEl('body'),
    getElementById: (id) => (els[id] ||= makeEl(id)),
    createElement: (tag) => makeEl(tag),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(t, fn) { (docListeners[t] ||= []).push(fn); },
    removeEventListener(t, fn) {
      if (!docListeners[t]) return;
      docListeners[t] = docListeners[t].filter((f) => f !== fn);
    },
    dispatch(t, e = {}) {
      for (const fn of [...(docListeners[t] || [])]) fn(e);
    },
  };

  const win = {
    innerWidth: 390,
    innerHeight: 844,
    devicePixelRatio: 1,
    location: { href: 'http://127.0.0.1:5173/', protocol: 'http:', hostname: '127.0.0.1', hash: '', search: '' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    __game: null,
    addEventListener(t, fn) { (winListeners[t] ||= []).push(fn); },
    removeEventListener(t, fn) {
      if (!winListeners[t]) return;
      winListeners[t] = winListeners[t].filter((f) => f !== fn);
    },
    dispatch(t, e = {}) {
      for (const fn of [...(winListeners[t] || [])]) fn(e);
    },
  };

  const history = {
    pushState(state) { historyState = state; historyDepth++; },
    back() {
      if (historyDepth > 0) {
        historyDepth--;
        win.dispatch('popstate', { state: historyState });
      }
    },
  };

  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem(k, v) { setItemCalls++; store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
  };

  // Pre-create key modals in realistic hidden default state.
  doc.getElementById('modal-pause').hidden = true;
  doc.getElementById('modal-pause').classList.add('hidden');
  doc.getElementById('boss-warning').hidden = true;
  doc.getElementById('boss-warning').classList.add('hidden');
  doc.getElementById('btn-reroll').hidden = true;

  globalThis.document = doc;
  globalThis.window = win;
  globalThis.localStorage = localStorage;
  globalThis.history = history;
  globalThis.location = win.location;

  return {
    els,
    doc,
    win,
    history,
    store,
    get setItemCalls() { return setItemCalls; },
    resetSetItemCalls() { setItemCalls = 0; },
    get historyDepth() { return historyDepth; },
    winListenerCount(t) { return (winListeners[t] || []).length; },
    timers,
    makeFakeTimer() {
      return {
        setTimeout(fn, ms) {
          const id = nextTimerId++;
          timers.set(id, { fn, ms });
          return id;
        },
        clearTimeout(id) { timers.delete(id); },
      };
    },
  };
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

// 1. createPointer: reset() + window blur clear stuck thumbstick input
await test('createPointer exposes reset() and clears stuck input on blur', () => {
  const env = installDomEnv();
  const canvas = env.doc.getElementById('game');
  const ptr = createPointer(canvas, { radius: 70, dead: 6 });

  canvas.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100, preventDefault() {} });
  canvas.dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 180, clientY: 100, preventDefault() {} });
  assert.equal(ptr.active, true, 'pointer active while dragging');
  assert.ok(ptr.mag > 0 && ptr.vx > 0, 'pointer vector non-zero while dragging');

  assert.equal(typeof ptr.reset, 'function', 'createPointer exposes reset() method');
  ptr.reset();
  assert.equal(ptr.active, false, 'reset() clears active');
  assert.equal(ptr.id, null, 'reset() clears id');
  assert.equal(ptr.vx, 0, 'reset() zeroes vx');
  assert.equal(ptr.vy, 0, 'reset() zeroes vy');
  assert.equal(ptr.mag, 0, 'reset() zeroes mag');

  canvas.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 100, clientY: 100, preventDefault() {} });
  canvas.dispatch('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 180, clientY: 100, preventDefault() {} });
  assert.equal(ptr.active, true, 'pointer active before blur');
  env.win.dispatch('blur');
  assert.equal(ptr.active, false, 'window blur clears stuck pointer');
  assert.equal(ptr.vx, 0, 'window blur zeroes vx');
  assert.equal(ptr.vy, 0, 'window blur zeroes vy');
  assert.equal(ptr.mag, 0, 'window blur zeroes mag');

  const keys = keyboard();
  env.win.dispatch('keydown', { code: 'KeyD', repeat: false, preventDefault() {} });
  assert.equal(keys.has('KeyD'), true, 'KeyD held');
  env.win.dispatch('blur');
  assert.equal(keys.has('KeyD'), false, 'window blur clears held keys');
});

// 2. ui.showResult() is strictly display-only (zero save mutation, zero writes, idempotent display)
await test('ui.showResult is strictly display-only even when called twice', () => {
  const env = installDomEnv();
  const save = migrateSave({ coins: 10, bestScore: 100, bestTime: 20, totalKills: 5, runs: 1 });
  const before = structuredClone(save);
  const ui = createUI({ save, data, onPlay() {} });
  const world = {
    won: true,
    time: 600,
    kills: 200,
    bossKills: 2,
    score: 1000,
    hero: { level: 10, weapons: [{ id: 'mace', level: 3 }] },
  };
  env.resetSetItemCalls();
  ui.showResult(world, 75, true, { daily: { name: 'چالش تست' }, score: 1500 });
  ui.showResult(world, 75, true, { daily: { name: 'چالش تست' }, score: 1500 });
  assert.deepEqual(save, before, 'showResult must not mutate save fields (history/quests/streak/bests)');
  assert.equal(env.setItemCalls, 0, 'showResult must not call localStorage.setItem');
  assert.ok(env.els['res-score'].textContent.length > 0, 'result score rendered');
  assert.ok(env.els['res-coins'].textContent.includes('+'), 'result coins rendered');
});

// 3. ui.cancelChoose() resolves pending choose() to null and removes key listener
await test('ui.cancelChoose cancels pending choice and removes dangling key handler', async () => {
  const env = installDomEnv();
  const save = migrateSave({});
  const ui = createUI({ save, data, onPlay() {} });
  assert.equal(typeof ui.cancelChoose, 'function', 'ui exposes cancelChoose()');

  const keyCountBefore = env.winListenerCount('keydown');
  const p = ui.choose([
    { type: 'new-weapon', id: 'dagger', name: 'خنجر', desc: '' },
    { type: 'passive', id: 'damage', name: 'قدرت', desc: '' },
  ], { rerolls: 1, onReroll: () => null });
  assert.equal(env.els['modal-levelup'].classList.contains('active'), true, 'modal open');
  assert.equal(env.els['btn-reroll'].hidden, false, 'reroll visible');

  ui.cancelChoose();
  const result = await p;
  assert.equal(result, null, 'cancelled choose() resolves with null');
  assert.equal(env.els['modal-levelup'].classList.contains('active'), false, 'modal closed');
  assert.equal(env.els['btn-reroll'].hidden, true, 'reroll hidden');
  assert.equal(env.winListenerCount('keydown'), keyCountBefore, 'keydown listener removed');
});

// 4. Stale async onReroll cannot overwrite a closed or newer level-up modal
await test('stale async onReroll cannot repaint a newer level-up modal', async () => {
  const env = installDomEnv();
  const save = migrateSave({});
  const ui = createUI({ save, data, onPlay() {} });
  assert.equal(typeof ui.cancelChoose, 'function', 'ui exposes cancelChoose()');

  let resolveReroll = null;
  const p1 = ui.choose([{ type: 'passive', id: 'old', name: 'قدیمی', desc: '' }], {
    rerolls: 2,
    onReroll: () => new Promise((res) => { resolveReroll = res; }),
  });
  // Kick off async reroll on modal 1
  const rerollPromise = env.els['btn-reroll'].onclick();
  ui.cancelChoose();
  assert.equal(await p1, null, 'modal 1 cancelled');

  // Open modal 2
  const p2 = ui.choose([{ type: 'new-weapon', id: 'spear', name: 'نیزه جدید', desc: '' }], {
    rerolls: 1,
    onReroll: () => null,
  });
  // Now resolve modal 1's stale reroll with wrong choices
  resolveReroll({ choices: [{ type: 'passive', id: 'stale', name: 'گزینه کهنه', desc: '' }], rerolls: 1 });
  await rerollPromise;

  const shownHtml = env.els['levelup-choices'].children[0]?.innerHTML || '';
  assert.ok(shownHtml.includes('نیزه جدید'), `expected modal 2 choice intact, got: ${shownHtml}`);
  assert.ok(!shownHtml.includes('گزینه کهنه'), 'stale reroll must not overwrite modal 2');

  env.els['levelup-choices'].children[0].fire('pointerup', { preventDefault() {} });
  const picked = await p2;
  assert.equal(picked.id, 'spear', 'modal 2 resolves its own choice');
});

// 5. Modal mutual exclusion: #modal-pause never stacks on top of #modal-levelup
await test('showPause and showLevelUp never display simultaneously', () => {
  const env = installDomEnv();
  const ui = createUI({ save: migrateSave({}), data, onPlay() {} });
  ui.showLevelUp([{ type: 'passive', id: 'a', name: 'A', desc: '' }]);
  assert.equal(env.els['modal-levelup'].classList.contains('active'), true, 'levelup active');
  ui.showPause(true);
  assert.equal(env.els['modal-pause'].hidden, true, 'pause must stay hidden while levelup modal is active');
  assert.equal(env.els['modal-pause'].classList.contains('hidden'), true, 'pause retains hidden class');

  // Closing levelup and opening pause, then opening levelup hides pause
  ui.cancelChoose?.();
  ui.showPause(true);
  assert.equal(env.els['modal-pause'].hidden, false, 'pause opens when levelup is closed');
  ui.showLevelUp([{ type: 'passive', id: 'b', name: 'B', desc: '' }]);
  assert.equal(env.els['modal-pause'].hidden, true, 'levelup hides pause so two modals never stack');
  ui.cancelChoose?.();
});

// 6. Double-tap guard on #hud-fury and #btn-play
await test('rapid double-tap on #hud-fury invokes activateSpecial at most once', () => {
  const env = installDomEnv();
  let specialCalls = 0;
  let playCalls = 0;
  let screen = 'home';
  const nav = {
    current: () => screen,
    go: (s) => { screen = s; },
    home: () => { screen = 'home'; },
  };
  env.win.__game = { activateSpecial: () => { specialCalls++; return true; } };
  const ui = createUI({
    save: migrateSave({}),
    data,
    nav,
    onPlay: () => { playCalls++; screen = 'game'; },
  });
  ui.bind();

  const furyBtn = env.els['hud-fury'];
  furyBtn.dispatch('pointerup', { pointerType: 'touch', button: 0, preventDefault() {} });
  furyBtn.dispatch('pointerup', { pointerType: 'touch', button: 0, preventDefault() {} });
  furyBtn.dispatch('click', {});
  assert.equal(specialCalls, 1, 'rapid double-tap on #hud-fury triggers activateSpecial once');

  const playBtn = env.els['btn-play'];
  playBtn.dispatch('pointerup', { pointerType: 'touch', button: 0, preventDefault() {} });
  playBtn.dispatch('pointerup', { pointerType: 'touch', button: 0, preventDefault() {} });
  playBtn.dispatch('click', {});
  assert.equal(playCalls, 1, 'rapid double-tap on #btn-play starts one run');
});

// 7. Pure run-commit module: atomic synchronous commit, idempotency, abandon, daily score parity, async guards
await test('run-commit executes atomic synchronous commit once with daily score parity and stale guards', async () => {
  const mod = await import('../web/src/game/run-commit.js');
  const {
    createRunContext,
    commitRunResult,
    canActivateSpecial,
    canApplyRunStart,
    canRefreshHomeAfterRunEnd,
    canShowRunResult,
    applyPauseOnHide,
  } = mod;

  const save = migrateSave({ coins: 50, bestScore: 100, bestTime: 30, totalKills: 10, runs: 2 });
  const writes = [];
  const fakeWorld = {
    won: false,
    over: true,
    time: 120,
    kills: 45,
    bossKills: 1,
    score: 1000,
    coins: 20,
    hero: { level: 5, weapons: [{ id: 'mace', level: 2 }] },
  };
  const dailyCfg = { name: 'daily', modifiers: { scoreMult: 1.5 } };
  const run = createRunContext({ id: 1, mode: 'daily', dailyCfg, world: fakeWorld });

  const out1 = commitRunResult(save, run, data, {
    write: (s) => writes.push(structuredClone(s)),
    questDay: '2026-12-28',
    streakDay: '2026-12-28',
  });
  assert.ok(out1, 'first commit returns result summary');
  assert.equal(writes.length, 1, 'single synchronous writeSave call');
  assert.equal(out1.score, 1500, 'daily multiplier applied consistently');
  assert.equal(save.bestScore, 1500, 'save.bestScore uses daily-multiplied score');
  assert.equal(save.personalBests.score, 1500, 'personalBests.score matches bestScore');
  assert.equal(save.history.length, 1, 'history pushed synchronously before any 900ms timer');
  assert.equal(save.history[0].score, 1500, 'history[0].score matches daily-multiplied bestScore');
  assert.equal(save.runs, 3, 'runs incremented once');
  assert.equal(save.totalKills, 55, 'totalKills updated once');
  assert.equal(save.coins, 80, 'coins include daily mult 1.5 * 20 = 30');
  assert.ok(save.quests && save.quests.key === '2026-12-28', 'quests updated synchronously');
  assert.equal(save.streak.playedToday, true, 'streak updated synchronously');

  // Duplicate commit on same run must be a no-op
  const out2 = commitRunResult(save, run, data, {
    write: (s) => writes.push(structuredClone(s)),
    questDay: '2026-12-28',
    streakDay: '2026-12-28',
  });
  assert.equal(out2, null, 'duplicate commit returns null');
  assert.equal(writes.length, 1, 'no second writeSave on duplicate commit');
  assert.equal(save.history.length, 1, 'no duplicate history entry');
  assert.equal(save.runs, 3, 'runs not double-incremented');
  assert.equal(save.coins, 80, 'coins not double-awarded');

  // Abandoned run commits zero writes/rewards/history/quests/streak
  const beforeAbandon = structuredClone(save);
  const abandonedRun = createRunContext({ id: 2, mode: 'normal', world: { ...fakeWorld, over: false } });
  abandonedRun.abandoned = true;
  const outAbandoned = commitRunResult(save, abandonedRun, data, {
    write: (s) => writes.push(structuredClone(s)),
    questDay: '2026-12-28',
    streakDay: '2026-12-28',
  });
  assert.equal(outAbandoned, null, 'abandoned run commit returns null');
  assert.equal(writes.length, 1, 'abandoned run performs zero writes');
  assert.deepEqual(save, beforeAbandon, 'abandoned run leaves save untouched');

  // Stale async isolation helpers
  const run2 = createRunContext({ id: 3, mode: 'normal', world: { ...fakeWorld, over: false } });
  assert.equal(canApplyRunStart(run2, run), false, 'late runStart for run 1 ignored during run 2');
  assert.equal(canApplyRunStart(run2, run2), true, 'runStart for active run 2 allowed');
  assert.equal(canRefreshHomeAfterRunEnd({ activeRun: run2, lastEndedRunId: 1, currentScreen: 'home' }, run), false, 'late runEnd blocked when run 2 active');
  assert.equal(canRefreshHomeAfterRunEnd({ activeRun: null, lastEndedRunId: 1, currentScreen: 'game' }, run), false, 'late runEnd blocked off home screen');
  assert.equal(canRefreshHomeAfterRunEnd({ activeRun: null, lastEndedRunId: 1, currentScreen: 'home' }, run), true, 'runEnd refreshes home only when idle on home');
  assert.equal(canShowRunResult(run, 1), true, 'result allowed once for latest ended run');
  assert.equal(canShowRunResult(abandonedRun, 2), false, 'abandoned run never shows result');

  // canActivateSpecial guards
  assert.equal(canActivateSpecial(run2), true, 'special allowed during active run');
  run2.paused = true;
  assert.equal(canActivateSpecial(run2), false, 'special blocked while paused');
  run2.paused = false;
  run2.levelingUp = true;
  assert.equal(canActivateSpecial(run2), false, 'special blocked during level-up');
  run2.levelingUp = false;
  run2.ended = true;
  assert.equal(canActivateSpecial(run2), false, 'special blocked after run end');

  // applyPauseOnHide: normal vs level-up (no stacking)
  const playRun = createRunContext({ id: 4, mode: 'normal', world: { ...fakeWorld, over: false } });
  assert.equal(applyPauseOnHide(playRun).action, 'pause-modal', 'normal hide opens pause modal');
  assert.equal(playRun.paused, true, 'normal hide sets paused');
  const lvlRun = createRunContext({ id: 5, mode: 'normal', world: { ...fakeWorld, over: false } });
  lvlRun.levelingUp = true;
  assert.equal(applyPauseOnHide(lvlRun).action, 'pause-after-levelup', 'level-up hide defers pause modal');
  assert.equal(lvlRun.paused, true, 'level-up hide marks paused');
  assert.equal(lvlRun.pauseAfterLevelUp, true, 'level-up hide sets pauseAfterLevelUp');
});

// 8. Full hero special charge consumption guard (all 3 heroes)
await test('hero specials consume at most 1 charge on rapid repeated calls', () => {
  for (const [id, fn] of [['rostam', activateFury], ['sohrab', activateCharge], ['gordafarid', activateShield]]) {
    const w = createWorld({ hero: data.heroes[id], waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
    const spec = w.hero.whirl || w.hero.charge || w.hero.fury;
    const startCharges = spec.charges;
    assert.equal(fn(w), true, `${id} first activation succeeds`);
    assert.equal(fn(w), false, `${id} immediate second activation blocked`);
    assert.equal(spec.charges, startCharges - 1, `${id} consumed exactly 1 charge`);
  }
});

// 9. Legacy compatibility: nav.js Back button & save.js v1->v2 migration
await test('legacy nav.js Back and save.js v1->v2 migration remain intact', () => {
  const env = installDomEnv();
  const seen = [];
  const nav = createNav({ onScreen: (s) => seen.push(s) });
  nav.go('game');
  assert.equal(nav.current(), 'game', 'nav enters game');
  assert.equal(env.historyDepth, 1, 'nav pushes single sentinel entry');
  env.history.back();
  assert.equal(nav.current(), 'home', 'Back returns to home');
  assert.deepEqual(seen, ['game', 'home'], 'onScreen fired for game then home');

  const migrated = migrateSave({ coins: 42, bestScore: 300, bestTime: 75, totalKills: 9, runs: 2, meta: { vitality: 1 } });
  assert.equal(migrated.version, 2, 'migrated to schema v2');
  assert.equal(migrated.coins, 42, 'coins preserved');
  assert.equal(migrated.bestScore, 300, 'bestScore preserved');
  assert.deepEqual(migrated.history, [], 'history initialized empty');
  assert.ok(migrated.streak && typeof migrated.streak === 'object', 'streak initialized');
});

// 10. Real main.js booted in headless Node: visibilitychange/blur auto-pause, no auto-resume, special guard while paused
await test('main.js auto-pauses on visibilitychange/blur, never auto-resumes, and guards activateSpecial while paused', async () => {
  const env = installDomEnv();
  const rafQueue = [];
  const prevFetch = globalThis.fetch;
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.fetch = async (url) => {
    const rel = String(url).replace(/^data\//, '');
    const text = readFileSync(new URL('../web/data/' + rel, import.meta.url), 'utf8');
    return { ok: true, json: async () => JSON.parse(text) };
  };
  globalThis.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };
  globalThis.setInterval = () => 1;
  globalThis.clearInterval = () => {};

  // Provide mock Telegram Serverless to ensure late responses cannot crash offline/online flows.
  env.win.Telegram = undefined;

  try {
    await import(`../web/src/main.js?t=${Date.now()}`);
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(env.els['screen-home'].classList.contains('active'), true, 'home active on boot');
    env.els['btn-play'].dispatch('click', {});
    assert.equal(env.els['screen-game'].classList.contains('active'), true, 'game active after Play');
    // Skip pre-run stage/hero verse cards after guard using full pointerdown + pointerup.
    assert.equal(env.win.__game.activateSpecial(), false, 'activateSpecial blocked during verse card');
    await new Promise((r) => setTimeout(r, 270));
    env.els['modal-verse']?.dispatch?.('pointerdown', { pointerType: 'touch', button: 0, preventDefault() {} });
    env.els['modal-verse']?.dispatch?.('pointerup', { pointerType: 'touch', button: 0, preventDefault() {} });
    await new Promise((r) => setTimeout(r, 270));
    env.els['modal-verse']?.dispatch?.('pointerdown', { pointerType: 'touch', button: 0, preventDefault() {} });
    env.els['modal-verse']?.dispatch?.('pointerup', { pointerType: 'touch', button: 0, preventDefault() {} });
    await new Promise((r) => setTimeout(r, 15));

    // Simulate held key and hidden tab
    env.win.dispatch('keydown', { code: 'KeyD', repeat: false, preventDefault() {} });
    env.doc.hidden = true;
    env.doc.dispatch('visibilitychange');

    assert.equal(env.els['modal-pause'].hidden, false, 'visibilitychange(hidden) opens #modal-pause');
    assert.equal(env.win.__game.activateSpecial(), false, 'activateSpecial blocked while paused');

    // Returning to visible tab + focus must NOT auto-resume
    env.doc.hidden = false;
    env.doc.dispatch('visibilitychange');
    env.win.dispatch('focus');
    assert.equal(env.els['modal-pause'].hidden, false, 'returning to tab stays explicitly paused');

    // Explicit Resume clears pause and allows activateSpecial once
    env.els['btn-resume'].dispatch('click', {});
    assert.equal(env.els['modal-pause'].hidden, true, 'explicit Resume closes #modal-pause');
    assert.equal(env.win.__game.activateSpecial(), true, 'first activateSpecial succeeds after Resume');
    assert.equal(env.win.__game.activateSpecial(), false, 'second activateSpecial blocked during active special');

    // Abandon mid-run via Back/Home commits zero rewards/history/quests/streak
    const saveAfterPlay = env.store.get('divkosh.save.v2') || null;
    env.els['btn-home'].dispatch('click', {});
    assert.equal(env.els['screen-home'].classList.contains('active'), true, 'returns to home');
    assert.equal(env.store.get('divkosh.save.v2') || null, saveAfterPlay, 'abandoning active run writes zero rewards/history');

    // Window blur during new run also opens pause
    env.els['btn-play'].dispatch('click', {});
    env.win.dispatch('blur');
    assert.equal(env.els['modal-pause'].hidden, false, 'window blur opens #modal-pause');
    env.els['btn-home'].dispatch('click', {});
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

// 11. Main source contract: commitRunResult happens synchronously before 900ms resultTimer, ui.js holds zero commit calls
await test('main.js calls commitRunResult synchronously before setTimeout and ui.js has zero save-commit calls', () => {
  const mainSrc = readFileSync(new URL('../web/src/main.js', import.meta.url), 'utf8');
  const uiSrc = readFileSync(new URL('../web/src/ui/ui.js', import.meta.url), 'utf8');
  const commitIdx = mainSrc.indexOf('commitRunResult(');
  const timerIdx = mainSrc.indexOf('resultTimer = setTimeout(');
  assert.ok(commitIdx > 0, 'main.js calls commitRunResult(');
  assert.ok(timerIdx > commitIdx, 'commitRunResult runs synchronously before resultTimer');
  assert.ok(mainSrc.includes('if (returnToMenu && hasProgress)'), 'main.js banks collected coins/score/kills when returning to menu');
  assert.ok(mainSrc.includes('run.world.won = false;'), 'mid-run exit marks run as not won');
  assert.ok(!uiSrc.includes('recordRun('), 'ui.js must not call recordRun');
  assert.ok(!uiSrc.includes('applyQuestRun('), 'ui.js must not call applyQuestRun');
  assert.ok(!uiSrc.includes('applyRunToStreak('), 'ui.js must not call applyRunToStreak');
});

console.log(`\n${passed} lifecycle checks passed, ${failures.length} failed`);
if (failures.length > 0) {
  process.exit(1);
}
