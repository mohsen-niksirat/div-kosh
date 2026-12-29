// Wave director: picks the current minute config, spawns enemies at the arena edge,
// and releases bosses at their scheduled times.

import { spawnAtEdge, spawnEnemy, emit } from './world.js';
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
  const entries = Object.entries(mix);
  let total = 0;
  for (const [, w] of entries) total += w;
  let r = rng() * total;
  for (const [id, w] of entries) {
    r -= w;
    if (r <= 0) return id;
  }
  return entries[entries.length - 1][0];
}

export function updateWaves(world, dt, data, rng = world.rng || Math.random) {
  const { idx, cfg } = waveFor(world.waves, world.time);
  world.waveIdx = idx;

  // Miniboss chest carriers (never counted in bossKills / win check).
  const mbTimes = Array.isArray(data?.chests?.minibossTimes) ? data.chests.minibossTimes : [];
  if (mbTimes.length) {
    world.minibossesSpawned ||= [];
    const baseDef = data?.enemies?.div_heavy || data?.enemies?.div_light;
    if (baseDef) {
      for (let i = 0; i < mbTimes.length; i++) {
        const at = Number(mbTimes[i]);
        if (!Number.isFinite(at) || world.time < at || world.minibossesSpawned.includes(i)) continue;
        world.minibossesSpawned.push(i);
        const c = data.chests;
        const mbHp = (Number(c.minibossHp) || 220) + i * (Number(c.minibossHpStep) || 140);
        const mbDef = {
          ...baseDef,
          id: 'miniboss',
          name: c.minibossName || 'پهلوان دیو',
          hp: mbHp,
          damage: Number(c.minibossDamage) || 18,
          speed: Number(c.minibossSpeed) || 62,
          radius: Number(c.minibossRadius) || 22,
          score: Number(c.minibossScore) || 180,
          xp: Number(c.minibossXp) || 12,
          color: '#b45309',
          stroke: '#f5c15d',
          boss: false,
          miniboss: true,
        };
        const spawned = spawnAtEdge(world, mbDef, rng, 460);
        emit(world, 'minibossSpawn', { name: mbDef.name, x: spawned.x, y: spawned.y });
      }
    }
  }

  // Bosses
  for (const b of world.waves.bosses) {
    if (!world.bossesSpawned.includes(b.boss) && world.time >= b.time) {
      world.bossesSpawned.push(b.boss);
      const warn = world.bossWarning && world.bossWarning.id === b.boss ? world.bossWarning : null;
      if (warn) {
        world.bossWarning = null;
        spawnEnemy(world, data.bosses[b.boss], warn.x, warn.y);
      } else {
        spawnAtEdge(world, data.bosses[b.boss], rng, 520);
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
      spawnAtEdge(world, data.bosses[bossId], rng, 520);
      emit(world, 'endlessWave', { loop: world.endlessLoop, boss: bossId });
    }
  }

  // Regular spawns (pause while the player is choosing an upgrade)
  const curseScale = 1 + 0.1 * (Number(world.modifiers?.curse) || 0);
  const maxEn = Math.ceil(cfg.maxEnemies * curseScale);
  world.spawnTimer -= dt;
  if (world.spawnTimer <= 0 && world.enemies.length < maxEn) {
    world.spawnTimer = cfg.spawnEvery;
    const id = pickWeighted(cfg.mix, rng);
    spawnAtEdge(world, dailySpawnHook(world, data.enemies[id]), rng);
  }
}
