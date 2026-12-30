// Wave director: enforces per-minute enemy floor (minEnemies) via batch off-screen
// refills, triggers scripted forced-movement events (encircling rings & linear swarms),
// and releases bosses/elites on schedule.

import { TAU } from '../core/engine.js';
import { HARD_ENEMY_CAP, addDropPickup, spawnAtEdge, spawnEnemy, emit, resolveWorldBounds } from './world.js';
import { dailySpawnHook } from './daily.js';

/** Returns info for a boss approaching within `lead` seconds, or null. */
export function upcomingBoss(waves, t, lead = 1.5, bossDefs = null) {
  for (const b of waves?.bosses || []) {
    if (t >= b.time - lead && t < b.time) {
      const def = bossDefs?.[b.boss];
      return {
        id: b.boss,
        at: b.time,
        remaining: b.time - t,
        name: def?.name || b.name || b.boss,
      };
    }
  }
  return null;
}

export function waveFor(waves, time) {
  const list = waves.minutes;
  let idx = 0;
  for (let i = 0; i < list.length; i++) if (time >= list[i].t) idx = i;
  return { idx, cfg: list[idx] };
}

export function pickWeighted(mix, rng) {
  const entries = Object.entries(mix || {});
  if (!entries.length) return null;
  let total = 0;
  for (const [, w] of entries) total += w;
  let r = rng() * total;
  for (const [id, w] of entries) {
    r -= w;
    if (r <= 0) return id;
  }
  return entries[entries.length - 1][0];
}

function resolveEventDef(data, preferred) {
  for (const id of preferred) {
    if (data?.enemies?.[id]) return data.enemies[id];
  }
  const all = Object.values(data?.enemies || {});
  return all[0] || null;
}

function updateScriptedEvents(world, dt, data, rng) {
  const list = Array.isArray(world.waves?.events) ? world.waves.events : [];
  if (!list.length) return;
  world.eventWarned ||= {};
  world.eventTriggered ||= {};
  world.activeWarnings ||= [];

  for (let i = world.activeWarnings.length - 1; i >= 0; i--) {
    world.activeWarnings[i].remaining -= dt;
    if (world.activeWarnings[i].remaining <= 0) world.activeWarnings.splice(i, 1);
  }

  for (let i = 0; i < list.length; i++) {
    const ev = list[i];
    if (!ev || !Number.isFinite(Number(ev.time))) continue;
    const key = `${ev.type}@${ev.time}`;
    const warnLead = Math.max(0.5, Number(ev.warn) || 1.8);

    if (!world.eventWarned[key] && !world.eventTriggered[key] && world.time >= ev.time - warnLead && world.time < ev.time) {
      world.eventWarned[key] = true;
      const dir = i % 2 === 0 ? 1 : -1;
      const warning = {
        key,
        type: ev.type,
        x: world.hero.x,
        y: world.hero.y,
        radius: Number(ev.radius) || 310,
        dir,
        remaining: ev.time - world.time,
        maxTimer: warnLead,
      };
      world.activeWarnings.push(warning);
      emit(world, ev.type === 'ring' ? 'ringWarning' : 'swarmWarning', {
        x: warning.x,
        y: warning.y,
        radius: warning.radius,
        dir,
      });
    }

    if (!world.eventTriggered[key] && world.time >= ev.time) {
      world.eventTriggered[key] = true;
      world.activeWarnings = world.activeWarnings.filter((w) => w.key !== key);
      if (ev.type === 'ring') {
        const def = resolveEventDef(data, ['div_light', 'div_forest', 'mirage_div', 'ice_div']);
        if (!def) continue;
        const count = Math.max(8, Math.floor(Number(ev.count) || 28));
        const rad = Number(ev.radius) || 310;
        for (let k = 0; k < count; k++) {
          const a = (k / count) * TAU;
          const pt = { x: world.hero.x + Math.cos(a) * rad, y: world.hero.y + Math.sin(a) * rad };
          resolveWorldBounds(pt, def.radius || 11, world);
          spawnEnemy(world, dailySpawnHook(world, def), pt.x, pt.y);
        }
        emit(world, 'ringSpawn', { count, radius: rad });
      } else if (ev.type === 'swarm') {
        const def = resolveEventDef(data, ['div_stalker', 'spider_black', 'mirage_div', 'div_light']);
        if (!def) continue;
        const count = Math.max(8, Math.floor(Number(ev.count) || 24));
        const dir = i % 2 === 0 ? 1 : -1;
        const startX = world.hero.x - dir * 560;
        const spacing = 36;
        const baseY = world.hero.y - ((count - 1) * spacing) * 0.5;
        for (let k = 0; k < count; k++) {
          const sx = startX - dir * ((k % 3) * 26 + rng() * 14);
          const sy = baseY + k * spacing;
          spawnEnemy(world, dailySpawnHook(world, def), sx, sy, {
            sweep: { vx: dir * 165, vy: 0, life: 7.5 },
          });
        }
        emit(world, 'swarmSpawn', { count, dir });
      }
    }
  }
}

export function updateWaves(world, dt, data, rng = world.rng || Math.random) {
  const { idx, cfg } = waveFor(world.waves, world.time);
  world.waveIdx = idx;

  // Miniboss / elite chest carriers (never counted in bossKills / win check).
  const mbTimes = Array.isArray(data?.chests?.minibossTimes) ? data.chests.minibossTimes : [];
  const elitePairTimes = new Set(Array.isArray(data?.chests?.elitePairTimes) ? data.chests.elitePairTimes : []);
  if (mbTimes.length) {
    world.minibossesSpawned ||= [];
    const baseDef = data?.enemies?.div_heavy || data?.enemies?.div_light;
    if (baseDef) {
      for (let i = 0; i < mbTimes.length; i++) {
        const at = Number(mbTimes[i]);
        if (!Number.isFinite(at) || world.time < at || world.minibossesSpawned.includes(i)) continue;
        world.minibossesSpawned.push(i);
        const c = data.chests;
        const count = elitePairTimes.has(at) ? 2 : 1;
        const mbHp = (Number(c.minibossHp) || 220) + i * (Number(c.minibossHpStep) || 120);
        const mbDef = {
          ...baseDef,
          id: 'miniboss',
          name: count === 2 ? 'جفت پهلوان دیو' : c.minibossName || 'پهلوان دیو',
          hp: mbHp,
          damage: Number(c.minibossDamage) || 18,
          speed: Number(c.minibossSpeed) || 82,
          radius: Number(c.minibossRadius) || 22,
          score: Number(c.minibossScore) || 180,
          xp: Number(c.minibossXp) || 12,
          color: '#b45309',
          stroke: '#f5c15d',
          boss: false,
          miniboss: true,
        };
        for (let k = 0; k < count; k++) {
          const spawned = spawnAtEdge(world, mbDef, rng, 460 + k * 40);
          emit(world, 'minibossSpawn', { name: mbDef.name, x: spawned.x, y: spawned.y });
        }
      }
    }
  }

  // Scripted forced-movement events (exempt from maxEnemies hard cap)
  updateScriptedEvents(world, dt, data, rng);

  // Guaranteed map-wide magnet drops at ~240s and ~480s (movement rewards XP comeback).
  world.magnetDropsTriggered ||= {};
  for (const at of [240, 480]) {
    if (world.time >= at && !world.magnetDropsTriggered[at]) {
      world.magnetDropsTriggered[at] = true;
      const ang = rng() * TAU;
      const pt = { x: world.hero.x + Math.cos(ang) * 110, y: world.hero.y + Math.sin(ang) * 110 };
      resolveWorldBounds(pt, 12, world);
      addDropPickup(world, 'magnet', pt.x, pt.y, 0, data?.drops?.magnet?.radius || 10);
      (world.floaters ||= []).push({ x: pt.x, y: pt.y - 12, text: 'آهنربا!', t: 0, color: '#38bdf8' });
      emit(world, 'magnetSpawn', { x: pt.x, y: pt.y, at });
    }
  }

  // Main bosses
  const duration = Number(world.waves?.duration) || 600;
  for (const b of world.waves.bosses) {
    if (!world.bossesSpawned.includes(b.boss) && world.time >= b.time) {
      world.bossesSpawned.push(b.boss);
      const isFinal = b.time >= duration;
      const warn = world.bossWarning && world.bossWarning.id === b.boss ? world.bossWarning : null;
      if (warn) {
        world.bossWarning = null;
        spawnEnemy(world, data.bosses[b.boss], warn.x, warn.y, { finalBoss: isFinal });
      } else {
        const a = rng() * TAU;
        spawnEnemy(world, data.bosses[b.boss], world.hero.x + Math.cos(a) * 520, world.hero.y + Math.sin(a) * 520, { finalBoss: isFinal });
      }
    }
  }

  // Endless looping bosses every 300s after initial clear
  if (
    world.modifiers?.endless &&
    (world.endlessLoop || 0) > 0 &&
    world.nextEndlessBossAt > 0 &&
    world.time >= world.nextEndlessBossAt
  ) {
    world.endlessLoop++;
    world.nextEndlessBossAt = world.time + 300;
    const pool = (world.waves.bosses || []).map((b) => b.boss).filter((id) => data.bosses?.[id]);
    if (pool.length) {
      const bossId = pool[(world.endlessLoop - 1) % pool.length];
      const a = rng() * TAU;
      spawnEnemy(world, data.bosses[bossId], world.hero.x + Math.cos(a) * 520, world.hero.y + Math.sin(a) * 520, { finalBoss: true });
      emit(world, 'endlessWave', { loop: world.endlessLoop, boss: bossId });
    }
  }

  // Regular spawns with Stage 1 pressure floor (`minEnemies`) batch refill + Stage 2 curse stacking.
  const totalCurse = Math.max(0, Number(world.modifiers?.curse) || 0) + Math.max(0, Number(world.meta?.curse) || 0);
  const curseScale = 1 + 0.1 * totalCurse;
  const hardCap = Math.ceil((Number(world.waves?.hardCap) || HARD_ENEMY_CAP) * curseScale);
  const maxRaw = Number.isFinite(Number(cfg.maxEnemies)) ? Number(cfg.maxEnemies) : 40;
  const maxEn = Math.min(hardCap, Math.ceil(maxRaw * curseScale));
  const minRaw = Number.isFinite(Number(cfg.minEnemies)) ? Number(cfg.minEnemies) : 0;
  const minEn = Math.min(maxEn, Math.ceil(minRaw * curseScale));
  const edgeRadius = 540;
  const dirCamp = world.campaign?.rules?.directionalWave ? world.campaign : null;
  const spawnOne = (def) => {
    if (dirCamp && rng() < 0.82) {
      const spread = Number(dirCamp.waveSpread) || 0.75;
      const a = (Number(dirCamp.waveAngle) || 0) + (rng() * 2 - 1) * spread;
      return spawnEnemy(world, def, world.hero.x + Math.cos(a) * edgeRadius, world.hero.y + Math.sin(a) * edgeRadius);
    }
    return spawnAtEdge(world, def, rng, edgeRadius);
  };

  // Relentlessly refill in off-screen batches when alive count falls below floor.
  world.refillTimer = Math.max(0, (world.refillTimer || 0) - dt);
  if (minEn > 0 && world.enemies.length < minEn && world.refillTimer <= 0) {
    const deficit = minEn - world.enemies.length;
    const batch = Math.min(10, deficit);
    for (let k = 0; k < batch; k++) {
      const id = pickWeighted(cfg.mix, rng);
      const def = id ? data.enemies[id] : null;
      if (!def) continue;
      spawnOne(dailySpawnHook(world, def));
    }
    world.refillTimer = 0.15;
  }

  // Periodic steady trickle up to maxEnemies.
  world.spawnTimer -= dt;
  if (world.spawnTimer <= 0 && world.enemies.length < maxEn) {
    world.spawnTimer = Number(cfg.spawnEvery) || 0.5;
    const id = pickWeighted(cfg.mix, rng);
    const def = id ? data.enemies[id] : null;
    if (def) spawnOne(dailySpawnHook(world, def));
  }
}
