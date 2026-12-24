// Hero movement, fury (special) and damage intake.

import { heroMods, emit, burst } from './world.js';

export function moveHero(world, dt, data, input) {
  const h = world.hero;
  const mods = heroMods(world, data);

  let mx = 0;
  let my = 0;
  if (input.active) {
    const dx = input.x - h.x;
    const dy = input.y - h.y;
    const len = Math.hypot(dx, dy);
    if (len > 8) {
      mx = dx / len;
      my = dy / len;
    }
  } else if (input.keys) {
    const kx = (input.keys.has('d') || input.keys.has('arrowright') ? 1 : 0) - (input.keys.has('a') || input.keys.has('arrowleft') ? 1 : 0);
    const ky = (input.keys.has('s') || input.keys.has('arrowdown') ? 1 : 0) - (input.keys.has('w') || input.keys.has('arrowup') ? 1 : 0);
    const len = Math.hypot(kx, ky);
    if (len > 0) {
      mx = kx / len;
      my = ky / len;
    }
  }

  if (mx || my) {
    const speed = h.speed * mods.speed;
    h.x += mx * speed * dt;
    h.y += my * speed * dt;
    h.moveX = mx;
    h.moveY = my;
  }

  // Fury
  if (h.fury.active) {
    h.fury.timer -= dt;
    if (h.fury.timer <= 0) h.fury.active = false;
  }
  h.invuln = Math.max(0, h.invuln - dt);
  h.hurt = Math.max(0, h.hurt - dt);
}

export function activateFury(world) {
  const f = world.hero.fury;
  if (f.active || f.charges <= 0 || world.over) return false;
  f.charges--;
  f.active = true;
  f.timer = f.duration;
  world.stats.furyUsed++;
  world.shake = 0.3;
  burst(world, world.hero.x, world.hero.y, '#f59e0b', 18, 220);
  emit(world, 'fury');
  return true;
}

export function hurtHero(world, amount, data) {
  const h = world.hero;
  if (h.invuln > 0 || h.fury.active || world.over) return false;
  h.hp -= amount;
  h.invuln = 0.5;
  h.hurt = 0.3;
  world.shake = 0.35;
  burst(world, h.x, h.y, '#dc2626', 8, 140);
  emit(world, 'hurt');
  if (h.hp <= 0) {
    h.hp = 0;
    world.over = true;
    emit(world, 'death');
  }
  return true;
}
