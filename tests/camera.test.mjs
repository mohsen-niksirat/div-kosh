// Camera: smooth follow + speed-driven zoom. Pure functions, no DOM.
import assert from 'node:assert/strict';
import { createCamera, updateCamera, ZOOM } from '../web/src/render/camera.js';
import { createPointer, keyboard } from '../web/src/core/engine.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok  -', m); };

// Zoom eases out while moving, eases back in when idle, never leaves [min, max]
{
  const cam = createCamera(0, 0);
  const hero = { x: 0, y: 0, vel: 0 };
  for (let i = 0; i < 120; i++) updateCamera(cam, hero, 1 / 60, { maxSpeed: 120 });
  ok(Math.abs(cam.zoom - ZOOM.idle) < 1e-6, 'idle camera settles at idle zoom');

  hero.vel = 120;
  const trace = [];
  for (let i = 0; i < 120; i++) { updateCamera(cam, hero, 1 / 60, { maxSpeed: 120 }); trace.push(cam.zoom); }
  ok(Math.abs(cam.zoom - ZOOM.moving) < 0.005, 'moving camera eases to moving zoom');
  ok(trace.every((z, i) => i === 0 || z <= trace[i - 1] + 1e-9), 'zoom-out is monotonic (no jitter)');
  const maxStep = Math.max(...trace.map((z, i) => (i ? Math.abs(z - trace[i - 1]) : 0)));
  ok(maxStep < 0.02, `zoom steps are small and smooth (max ${maxStep.toFixed(4)}/frame)`);

  hero.vel = 0;
  let t = 0;
  while (cam.zoom < ZOOM.idle - 0.005 && t < 10) { updateCamera(cam, hero, 1 / 60, { maxSpeed: 120 }); t += 1 / 60; }
  ok(t < 3, `zoom eases back in within ${t.toFixed(2)}s`);
  for (let i = 0; i < 600; i++) { hero.vel = (i % 2) * 999; updateCamera(cam, hero, 1 / 60, { maxSpeed: 120 }); }
  ok(cam.zoom >= ZOOM.min - 1e-9 && cam.zoom <= ZOOM.max + 1e-9, 'zoom always clamped to [min, max]');
}

// Camera trails the hero instead of snapping
{
  const cam = createCamera(0, 0);
  const hero = { x: 300, y: 0, vel: 0 };
  updateCamera(cam, hero, 1 / 60);
  ok(cam.x > 0 && cam.x < 300, 'camera lags behind a teleporting hero');
  for (let i = 0; i < 300; i++) updateCamera(cam, hero, 1 / 60);
  ok(Math.abs(cam.x - 300) < 0.5, 'camera converges on the hero');
}

console.log(`\n${n} camera checks passed`);
