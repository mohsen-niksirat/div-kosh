// Core engine: loop, input, fixed-step update, and small math helpers.
// No game rules live here — see game/systems.js and data/*.json.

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
export function startLoop({ update, render, step = 1 / 60, maxFrame = 0.25 }) {
  let last = performance.now();
  let acc = 0;
  let running = true;
  let paused = false;

  function frame(now) {
    if (!running) return;
    const delta = Math.min((now - last) / 1000, maxFrame);
    last = now;
    if (!paused) {
      acc += delta;
      while (acc >= step) {
        update(step);
        acc -= step;
      }
    }
    render(acc / step);
    requestAnimationFrame(frame);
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
      last = performance.now();
      acc = 0;
      paused = false;
    },
  };
}

/** Pointer input: touch + mouse unified. Gives a target point in canvas CSS pixels. */
export function createPointer(canvas) {
  const state = { active: false, x: 0, y: 0 };
  function pos(e) {
    const r = canvas.getBoundingClientRect();
    const t = e.touches ? e.touches[0] : e;
    state.x = t.clientX - r.left;
    state.y = t.clientY - r.top;
  }
  canvas.addEventListener('pointerdown', (e) => {
    state.active = true;
    pos(e);
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (state.active) pos(e);
  });
  const up = () => {
    state.active = false;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('lostpointercapture', up);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  return state;
}

export function keyboard() {
  const keys = new Set();
  window.addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());
  return {
    has(k) {
      return keys.has(k.toLowerCase());
    },
  };
}
