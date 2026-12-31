// Red-first regression tests for playtest feedback (2026-12-31):
// 1) Result screen campaign next-khan hierarchy & ghost-click grace guard
// 2) startLoop try/catch + finally rAF scheduling + onError callback
// 3) PostFX hidden until first successful render + gl.getError() disable guard
// 4) Renderer resize() zero-dimension fallback to window.innerWidth/innerHeight

import assert from 'node:assert/strict';
import { startLoop } from '../web/src/core/engine.js';
import { createPostFX } from '../web/src/render/postfx.js';
import { createRenderer } from '../web/src/render/canvas.js';
import { createUI } from '../web/src/ui/ui.js';

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`ok  - ${name}`);
    passed++;
  } catch (err) {
    console.error(`FAIL - ${name}\n  ${err.stack || err.message}`);
    failed++;
  }
}

function makeEl(id = '', tag = 'div') {
  const classes = new Set();
  const listeners = new Map();
  const attrs = new Map();
  const el = {
    id,
    tagName: tag.toUpperCase(),
    hidden: false,
    disabled: false,
    textContent: '',
    innerHTML: '',
    style: { setProperty() {}, removeProperty() {} },
    children: [],
    dataset: {},
    onclick: null,
    onpointerdown: null,
    onpointerup: null,
    onpointerleave: null,
    onpointercancel: null,
    clientWidth: 360,
    clientHeight: 640,
    width: 360,
    height: 640,
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c); return true;
        }
        if (force) classes.add(c); else classes.delete(c);
        return Boolean(force);
      },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    removeAttribute(k) { attrs.delete(k); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatch(type, evt = {}) {
      const arr = listeners.get(type) || [];
      for (const fn of [...arr]) fn({ target: el, currentTarget: el, preventDefault() {}, ...evt });
      if (type === 'click' && typeof el.onclick === 'function') {
        el.onclick({ target: el, currentTarget: el, preventDefault() {}, ...evt });
      }
    },
    appendChild(child) { el.children.push(child); return child; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {},
  };
  return el;
}

test('startLoop catches transient throw, reports via onError, and keeps scheduling rAF', () => {
  const prevRaf = globalThis.requestAnimationFrame;
  const scheduled = [];
  globalThis.requestAnimationFrame = (fn) => { scheduled.push(fn); return scheduled.length; };
  try {
    let calls = 0;
    const errors = [];
    const loop = startLoop({
      step: 1 / 60,
      update() {
        calls++;
        if (calls === 1) throw new Error('boom-update');
      },
      render() {},
      onError(err, phase) { errors.push({ msg: err.message, phase }); },
    });
    assert.equal(scheduled.length, 1);
    scheduled.shift()(0);
    assert.equal(scheduled.length, 1, 'rAF must still be scheduled after update frame');
    scheduled.shift()(20); // triggers 1 fixed step -> throws
    assert.equal(errors.length, 1, 'onError must receive thrown update error');
    assert.equal(errors[0].msg, 'boom-update');
    assert.equal(scheduled.length, 1, 'rAF must remain scheduled after exception');
    loop.stop();
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('PostFX stays hidden until first successful render and disables itself on gl.getError()', () => {
  const prevDoc = globalThis.document;
  globalThis.document = {};
  let glErr = 0;
  const fakeGl = {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    COMPILE_STATUS: 3,
    LINK_STATUS: 4,
    ARRAY_BUFFER: 5,
    STATIC_DRAW: 6,
    FLOAT: 7,
    TEXTURE_2D: 8,
    TEXTURE0: 9,
    UNPACK_FLIP_Y_WEBGL: 10,
    TEXTURE_WRAP_S: 11,
    TEXTURE_WRAP_T: 12,
    TEXTURE_MIN_FILTER: 13,
    TEXTURE_MAG_FILTER: 14,
    CLAMP_TO_EDGE: 15,
    LINEAR: 16,
    RGBA: 17,
    UNSIGNED_BYTE: 18,
    TRIANGLE_STRIP: 19,
    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => true,
    deleteShader() {},
    createProgram: () => ({}),
    attachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    deleteProgram() {},
    useProgram() {},
    createBuffer: () => ({}),
    bindBuffer() {},
    bufferData() {},
    getAttribLocation: () => 0,
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    createTexture: () => ({}),
    bindTexture() {},
    pixelStorei() {},
    texParameteri() {},
    getUniformLocation: () => ({}),
    uniform1i() {},
    uniform1f() {},
    uniform2f() {},
    uniform4f() {},
    activeTexture() {},
    texImage2D() {},
    drawArrays() {},
    viewport() {},
    deleteTexture() {},
    deleteBuffer() {},
    getError: () => glErr,
  };
  const overlay = makeEl('postfx', 'canvas');
  overlay.getContext = (kind) => (kind === 'webgl2' ? fakeGl : null);
  try {
    const fx = createPostFX(overlay);
    assert.equal(fx.active, true);
    assert.equal(overlay.hidden, true, 'PostFX overlay must start hidden until first render');
    fx.setEnabled(true);
    assert.equal(overlay.hidden, true, 'setEnabled(true) must not reveal black buffer before first render');
    glErr = 0x0501; // GL_INVALID_VALUE after texImage2D
    const ok = fx.render({}, { time: 0.1 });
    assert.equal(ok, false, 'render must return false on non-zero gl.getError()');
    assert.equal(overlay.hidden, true, 'overlay must stay hidden when gl.getError() fires');
    assert.equal(fx.active, false, 'PostFX must disable itself after gl.getError()');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('createRenderer resize falls back to window.innerWidth/innerHeight when clientWidth/Height are 0', () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  globalThis.window = {
    innerWidth: 360,
    innerHeight: 640,
    devicePixelRatio: 1,
    addEventListener() {},
  };
  globalThis.document = {
    createElement() {
      const c = makeEl('offscreen', 'canvas');
      c.getContext = () => ({
        save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
        fillRect() {}, beginPath() {}, arc() {}, ellipse() {}, fill() {}, stroke() {},
        moveTo() {}, lineTo() {}, closePath() {}, createRadialGradient: () => ({ addColorStop() {} }),
        createPattern: () => ({}), setLineDash() {},
      });
      return c;
    },
  };
  const canvas = makeEl('game', 'canvas');
  canvas.clientWidth = 0;
  canvas.clientHeight = 0;
  canvas.getContext = () => ({
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    fillRect() {}, beginPath() {}, arc() {}, ellipse() {}, fill() {}, stroke() {},
    moveTo() {}, lineTo() {}, closePath() {}, createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({}), setLineDash() {},
  });
  try {
    const r = createRenderer(canvas);
    r.resize();
    assert.equal(canvas.width, 360, 'canvas.width must fall back to window.innerWidth when clientWidth is 0');
    assert.equal(canvas.height, 640, 'canvas.height must fall back to window.innerHeight when clientHeight is 0');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('showResult demotes Repeat button when hasNextKhan and enforces ghost-click grace', () => {
  const prevDoc = globalThis.document;
  const ids = [
    'screen-home', 'screen-game', 'screen-result',
    'res-title', 'res-verse', 'res-sub', 'res-hint', 'res-best', 'res-weapons',
    'res-kills', 'res-time', 'res-score', 'res-coins', 'res-share-status',
    'res-landmarks', 'res-weapon-dmg',
    'btn-double-coins', 'btn-next-khan', 'btn-back-dastan', 'btn-again', 'btn-share', 'btn-home',
    'btn-play', 'btn-daily', 'btn-pause', 'btn-resume', 'btn-pause-restart', 'btn-pause-home',
    'btn-postfx', 'btn-sound', 'btn-music', 'btn-verse-cards', 'coins', 'best', 'runs', 'wins',
  ];
  const els = new Map(ids.map((id) => [id, makeEl(id, id.startsWith('btn-') ? 'button' : 'div')]));
  els.get('btn-again').classList.add('btn', 'primary', 'big');
  els.get('btn-next-khan').classList.add('btn', 'primary', 'big');
  globalThis.document = {
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, makeEl(id, id.startsWith('btn-') ? 'button' : 'div'));
      return els.get(id);
    },
    createElement: (tag) => makeEl('', tag),
    querySelectorAll: () => [],
    head: { appendChild() {} },
    body: makeEl('body', 'body'),
  };
  const realNow = Date.now;
  let nowVal = realNow();
  Date.now = () => nowVal;
  try {
    let repeated = 0;
    let nextCalled = 0;
    const ui = createUI({
      save: { coins: 0, meta: {}, sound: true, settings: {}, codex: {}, history: [], personalBests: {} },
      data: {
        heroes: { rostam: { id: 'rostam', name: 'رستم', title: 'پهلوان', maxHp: 100, speed: 180, startWeapon: 'mace', special: { name: 'خشم' }, stats: {} } },
        weapons: { mace: { id: 'mace', name: 'گرز', maxLevel: 5 } },
        meta: { upgrades: [] },
        upgrades: { passives: [] },
        stages: {},
      },
      onPlay: () => { repeated++; },
    });
    ui.bind();
    ui.showResult(
      { won: true, kills: 120, time: 180, score: 5000, hero: { level: 12, weapons: [] }, stage: { id: 'mazandaran', name: 'مازندران' } },
      250,
      false,
      {
        graceMs: 500,
        campaign: {
          storyId: 'haft_khan',
          storyTitle: 'هفت‌خوان رستم',
          khanTitle: 'خوان ۳: اژدها',
          khanIndex: 2,
          hasNextKhan: true,
          onNextKhan: () => { nextCalled++; },
          onRepeatKhan: () => { repeated++; },
          onBackDastan: () => {},
        },
      }
    );
    const nextBtn = els.get('btn-next-khan');
    const againBtn = els.get('btn-again');
    assert.equal(nextBtn.hidden, false);
    assert.equal(nextBtn.classList.contains('primary'), true, 'next khan must be primary');
    assert.equal(againBtn.classList.contains('primary'), false, 'repeat button must NOT be primary when hasNextKhan');
    assert.equal(againBtn.classList.contains('secondary'), true, 'repeat button should be secondary');
    assert.equal(againBtn.textContent, 'تکرار همین خوان');
    // Click during grace window must be ignored
    againBtn.dispatch('click');
    nextBtn.dispatch('click');
    assert.equal(repeated, 0, 'ghost click on repeat during grace window must be ignored');
    assert.equal(nextCalled, 0, 'ghost click on next khan during grace window must be ignored');
    // Click after grace window works
    nowVal += 550;
    nextBtn.dispatch('click');
    againBtn.dispatch('click');
    assert.equal(nextCalled, 1, 'next khan must fire after grace window');
    assert.equal(repeated, 1, 'repeat khan must fire explicit handler after grace window');
  } finally {
    Date.now = realNow;
    globalThis.document = prevDoc;
  }
});

console.log(`${passed} feedback-bug checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
