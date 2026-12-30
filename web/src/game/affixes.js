// Elite affixes starting at minute 4 (240s).
// Compact badges and colored foot rings preserve peak-density readability.
// Pure DOM-free module.

import { TAU } from '../core/engine.js';
import { addDropPickup, addXpPickup, emit, spawnEnemy } from './world.js';
import { difficultyDef } from './economy.js';

export const AFFIX_START_SEC = 240; // minute 4
export const MAX_ENEMY_FIRE_POOLS = 12;

export const AFFIX_IDS = Object.freeze([
  'swift',
  'armored',
  'splitter',
  'fiery',
  'magnetic',
  'commander',
]);

export const AFFIX_DEFS = Object.freeze({
  swift: Object.freeze({ id: 'swift', name: 'تند', color: '#38bdf8' }),
  armored: Object.freeze({ id: 'armored', name: 'زره‌پوش', color: '#94a3b8' }),
  splitter: Object.freeze({ id: 'splitter', name: 'دوقلو', color: '#a78bfa' }),
  fiery: Object.freeze({ id: 'fiery', name: 'آتشین', color: '#fb923c' }),
  magnetic: Object.freeze({ id: 'magnetic', name: 'مغناطیسی', color: '#22d3ee' }),
  commander: Object.freeze({ id: 'commander', name: 'فرمانده', color: '#facc15' }),
});

/** Compute probability of 1 affix and (on Difficulty 4+) 2 simultaneous affixes. */
export function affixChances(timeSec, diffLevel = 1) {
  if (timeSec < AFFIX_START_SEC) return { one: 0, two: 0 };
  const d = Math.max(1, Math.min(5, Math.floor(Number(diffLevel) || 1)));
  const progress = Math.min(1, (timeSec - AFFIX_START_SEC) / 360);
  const one = Math.min(0.95, 0.35 + progress * 0.55 + (d - 1) * 0.08);
  const two = d >= 4 ? Math.min(0.75, 0.25 + (d - 4) * 0.22 + progress * 0.2) : 0;
  return { one, two };
}

/** Roll 0, 1, or 2 distinct affix ids for a newly spawned miniboss/elite. */
export function rollAffixes(timeSec, diffLevel = 1, rng = Math.random) {
  const { one, two } = affixChances(timeSec, diffLevel);
  if (one <= 0 || rng() >= one) return [];
  const count = two > 0 && rng() < two ? 2 : 1;
  const pool = [...AFFIX_IDS];
  const out = [];
  for (let i = 0; i < count && pool.length; i++) {
    const idx = Math.floor(rng() * pool.length);
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}

/** Apply rolled affix stats cleanly onto an elite/miniboss enemy object. */
export function applyAffixesToEnemy(enemy, affixIds) {
  if (!enemy || !Array.isArray(affixIds) || !affixIds.length) return enemy;
  const ids = affixIds.filter((id) => Boolean(AFFIX_DEFS[id])).slice(0, 2);
  if (!ids.length) return enemy;
  enemy.affixes = ids;
  enemy.affixColor = AFFIX_DEFS[ids[0]].color;
  enemy.affixLabel = ids.map((id) => AFFIX_DEFS[id].name).join(' · ');
  for (const id of ids) {
    if (id === 'swift') {
      enemy.speed *= 1.4;
      enemy.hp = Math.round(enemy.hp * 0.78);
      enemy.maxHp = Math.round(enemy.maxHp * 0.78);
    } else if (id === 'armored') {
      enemy.affixKbImmune = true;
      enemy.affixDmgTaken = 0.65;
      enemy.speed *= 0.85;
    } else if (id === 'fiery') {
      enemy.fireTrailTimer = 0.25;
    } else if (id === 'magnetic') {
      enemy.heldXp = 0;
    }
  }
  return enemy;
}

/**
 * Per-tick behavior for fiery trails, magnetic gem theft, and commander aura buffs.
 * Zero allocations when no affixed elites exist.
 */
export function updateAffixes(world, dt, data) {
  const enemies = world?.enemies;
  if (!Array.isArray(enemies) || !enemies.length) return;

  // Reset transient commander aura multipliers each tick.
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e) {
      e.cmdSpd = 1;
      e.cmdDmg = 1;
    }
  }

  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e || e.dead || !Array.isArray(e.affixes) || !e.affixes.length) continue;

    for (let k = 0; k < e.affixes.length; k++) {
      const af = e.affixes[k];
      if (af === 'fiery') {
        e.fireTrailTimer = (e.fireTrailTimer || 0) - dt;
        if (e.fireTrailTimer <= 0) {
          e.fireTrailTimer = 0.65;
          const pools = (world.enemyFirePools ||= []);
          if (pools.length >= MAX_ENEMY_FIRE_POOLS) pools.shift();
          pools.push({ x: e.x, y: e.y, r: 24, life: 2.2, maxLife: 2.2, dmg: 6, tick: 0 });
        }
      } else if (af === 'magnetic') {
        const pickups = world.pickups || [];
        for (let pi = 0; pi < pickups.length; pi++) {
          const p = pickups[pi];
          if (!p || p.taken || p.kind !== 'xp' || p.vacuum) continue;
          const dx = e.x - p.x;
          const dy = e.y - p.y;
          const d = Math.hypot(dx, dy);
          if (d <= 145) {
            if (d <= e.r + 10) {
              p.taken = true;
              e.heldXp = (Number(e.heldXp) || 0) + (Number(p.value) || 1);
            } else {
              const pull = 125 * dt;
              p.x += (dx / d) * pull;
              p.y += (dy / d) * pull;
            }
          }
        }
      } else if (af === 'commander') {
        for (let oi = 0; oi < enemies.length; oi++) {
          const other = enemies[oi];
          if (!other || other === e || other.dead || other.boss) continue;
          if ((other.x - e.x) ** 2 + (other.y - e.y) ** 2 <= 175 * 175) {
            other.cmdSpd = 1.25;
            other.cmdDmg = 1.2;
          }
        }
      }
    }
  }
}

/**
 * Trigger death effects & bonus rewards for an affixed elite.
 * Called from killEnemy when `e.affixes?.length > 0`.
 */
export function onAffixEliteDeath(world, e, data, rng = world?.rng || Math.random) {
  if (!e || !Array.isArray(e.affixes) || !e.affixes.length) return;
  const count = e.affixes.length;
  world.affixKills = (Number(world.affixKills) || 0) + 1;

  // Extra coins & bonus chest chance scaled by affix count
  const baseBonus = 35 * count;
  const coinMult =
    (world.modifiers?.hyper ? 1.5 : 1) *
    (1 + 0.12 * (Number(world.modifiers?.curse) || 0)) *
    (1 + 0.1 * Math.max(0, Number(world.meta?.curse) || 0)) *
    difficultyDef(world.difficulty?.level ?? world.difficulty).rewardMult *
    (world.weeklyRule === 'high_stakes' ? 1.25 : 1);
  const bonusCoins = Math.round(baseBonus * coinMult);
  world.coins = (Number(world.coins) || 0) + bonusCoins;
  world.floaters?.push?.({ x: e.x, y: e.y - e.r - 12, text: `+${bonusCoins} سکه`, t: 0, color: '#facc15' });

  const extraChestChance = Math.min(0.6, 0.12 * count);
  if (rng() < extraChestChance) {
    addDropPickup(world, 'chest', e.x + 18, e.y, 1, Number(data?.chests?.chestRadius) || 12);
  }

  for (let i = 0; i < count; i++) {
    const af = e.affixes[i];
    if (af === 'splitter' && !e.noSplit) {
      const def = data?.enemies?.div_light;
      if (def) {
        for (let k = 0; k < 2; k++) {
          const ang = rng() * TAU;
          const child = spawnEnemy(world, def, e.x + Math.cos(ang) * 26, e.y + Math.sin(ang) * 26, { noAffix: true });
          child.noSplit = true;
        }
      }
    } else if (af === 'magnetic' && (Number(e.heldXp) || 0) > 0) {
      const orb = addXpPickup(world, e.x, e.y, e.heldXp);
      if (orb) orb.r = Math.min(10, 6 + Math.log2(Math.max(1, e.heldXp)));
      e.heldXp = 0;
    }
  }

  emit(world, 'affixKill', { label: e.affixLabel, count, bonusCoins, x: e.x, y: e.y });
}
