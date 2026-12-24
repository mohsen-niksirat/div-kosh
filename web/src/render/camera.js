// Camera: follows the hero with a little lag and zooms out smoothly while the hero
// is moving fast, then eases back in when they slow down. Pure state + update, no DOM.

import { clamp, damp } from '../core/engine.js';

export const ZOOM = Object.freeze({
  idle: 1.0, // at rest
  moving: 0.82, // at full speed
  min: 0.78, // never further out than this (keeps the arena readable)
  max: 1.0, // never further in than this
  followRate: 6, // how quickly the camera trails the hero (per second)
  zoomInRate: 1.8, // ease back to idle zoom (slower = calmer)
  zoomOutRate: 3.2, // ease out when speeding up (a bit snappier)
});

export function createCamera(x = 0, y = 0) {
  return { x, y, zoom: ZOOM.idle, targetZoom: ZOOM.idle };
}

/**
 * @param camera  { x, y, zoom, targetZoom }
 * @param hero    the world hero (uses hero.x/y and hero.vel)
 * @param dt      seconds
 * @param opts    { maxSpeed }  hero's nominal top speed; defaults to 120.
 */
export function updateCamera(camera, hero, dt, opts = {}) {
  const maxSpeed = opts.maxSpeed || 120;
  camera.x = damp(camera.x, hero.x, ZOOM.followRate, dt);
  camera.y = damp(camera.y, hero.y, ZOOM.followRate, dt);

  const speedRatio = clamp((hero.vel || 0) / maxSpeed, 0, 1);
  const wanted = ZOOM.idle - (ZOOM.idle - ZOOM.moving) * speedRatio;
  camera.targetZoom = clamp(wanted, ZOOM.min, ZOOM.max);

  const rate = camera.targetZoom < camera.zoom ? ZOOM.zoomOutRate : ZOOM.zoomInRate;
  camera.zoom = damp(camera.zoom, camera.targetZoom, rate, dt);
  return camera;
}
