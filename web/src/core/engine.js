// Core engine: loop, input, fixed-step update, and small math helpers.
// No game rules live here: see game/*.js and data/*.json.

export const TAU = Math.PI * 2;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function rand(a, b) {
  return a + Math.random() * (b - a);
}

export function dist2(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export function dist(ax, ay, bx, by) {
  return Math.sqrt(dist2(ax, ay, bx, by));
}

/** Exponential smoothing that is frame-rate independent: move `a` toward `b`. */
export function damp(a, b, rate, dt) {
  return b + (a - b) * Math.exp(-rate * dt);
}

/** Deterministic PRNG (mulberry32) so a run can be replayed / verified. */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fixed-step loop. update(dt) runs at a stable rate; render(alpha) draws.
 * dt is in seconds. Keeps gameplay consistent across refresh rates.
 */
export function startLoop({ update, render, step = 1 / 60, maxFrame = 0.05, onError = null }) {
  let last = null;
  let acc = 0;
  let running = true;
  let paused = false;

  function frame(now) {
    if (!running) return;
    try {
      const delta = last === null ? 0 : Math.max(0, Math.min((now - last) / 1000, maxFrame));
      last = now;
      if (!paused) {
        acc += delta;
        while (acc >= step) {
          try {
            update(step);
          } catch (err) {
            onError?.(err, 'update');
          }
          acc -= step;
        }
      }
      try {
        render(acc / step);
      } catch (err) {
        onError?.(err, 'render');
      }
    } finally {
      if (running) requestAnimationFrame(frame);
    }
  }
  requestAnimationFrame(frame);

  return {
    stop() {
      running = false;
    },
    pause() {
      paused = true;
    },
    resume() {
      last = null;
      acc = 0;
      paused = false;
    },
  };
}

/**
 * Floating thumbstick input (touch + mouse + pen, unified via Pointer Events).
 *
 *   pointerdown  -> the stick's origin is wherever the finger landed
 *   pointermove  -> drag gives a direction vector (x, y) in [-1, 1]; magnitude
 *                   grows with distance up to `radius`, so the player controls
 *                   both direction and speed with one finger
 *   pointerup    -> stick released, vector goes to zero
 *
 * `state`: { active, ox, oy, x, y, vx, vy, mag, pointerType }
 *   (ox, oy) origin in CSS px; (x, y) current finger; (vx, vy) unit direction * mag.
 *
 * Back-gesture protection: touchmove is cancelled on the canvas (passive:false),
 * so an edge swipe while playing never leaves the game.
 */
export function createPointer(canvas, { radius = 70, dead = 6 } = {}) {
  const state = { active: false, ox: 0, oy: 0, x: 0, y: 0, vx: 0, vy: 0, mag: 0, pointerType: 'mouse', id: null };

  function local(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function update(e) {
    const p = local(e);
    state.x = p.x;
    state.y = p.y;
    let dx = p.x - state.ox;
    let dy = p.y - state.oy;
    const len = Math.hypot(dx, dy);
    if (len < dead) {
      state.vx = 0;
      state.vy = 0;
      state.mag = 0;
      return;
    }
    const m = Math.min(1, (len - dead) / (radius - dead));
    state.vx = (dx / len) * m;
    state.vy = (dy / len) * m;
    state.mag = m;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (state.active) return; // single stick: ignore a second finger
    e.preventDefault();
    state.active = true;
    state.id = e.pointerId;
    state.pointerType = e.pointerType || 'mouse';
    const p = local(e);
    state.ox = p.x;
    state.oy = p.y;
    state.x = p.x;
    state.y = p.y;
    state.vx = 0;
    state.vy = 0;
    state.mag = 0;
    try {
      canvas.setPointerCapture?.(e.pointerId);
    } catch {
      /* synthetic events / browsers without an active pointer: ignore */
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!state.active || e.pointerId !== state.id) return;
    e.preventDefault();
    update(e);
  });
  const reset = () => {
    state.active = false;
    state.id = null;
    state.vx = 0;
    state.vy = 0;
    state.mag = 0;
  };
  state.reset = reset;

  const up = (e) => {
    if (e && e.pointerId !== undefined && e.pointerId !== state.id) return;
    reset();
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('lostpointercapture', up);
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('blur', reset);
  }

  // Block the browser's own gestures (swipe-back, pull-to-refresh) during play.
  const block = (e) => {
    if (state.active) e.preventDefault();
  };
  canvas.addEventListener('touchstart', block, { passive: false });
  canvas.addEventListener('touchmove', block, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  return state;
}

/**
 * Keyboard via physical key codes (KeyW/A/S/D, Arrow*), so it works regardless of
 * the active keyboard layout (Persian layouts send Persian letters in e.key).
 */
export function keyboard() {
  const keys = new Set();
  const code = (e) => (e.code || '').toLowerCase();
  const nav = /^(key(w|a|s|d)|arrow(up|down|left|right)|space)$/;
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const c = code(e);
    if (nav.test(c)) e.preventDefault(); // stop page scroll on arrows/space
    keys.add(c);
  });
  window.addEventListener('keyup', (e) => keys.delete(code(e)));
  window.addEventListener('blur', () => keys.clear());
  return {
    has(k) {
      return keys.has(String(k).toLowerCase());
    },
    clear() {
      keys.clear();
    },
  };
}
