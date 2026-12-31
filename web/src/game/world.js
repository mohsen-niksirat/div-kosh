// World state + shared helpers. Pure logic, no DOM: testable in Node.

import { TAU, makeRng } from '../core/engine.js';
import { hasArcana, normalizeModifiers } from './arcana.js';
import { difficultyDef, difficultyEnemyMultAt, emptyFeather } from './economy.js';
import { rollAffixes, applyAffixesToEnemy, onAffixEliteDeath } from './affixes.js';

export const ARENA_RADIUS = 720; // single source of truth for world boundary & renderer
export const PILLAR_RADIUS = 22; // collision radius for the 4 diagonal sandstone pillars
export const INNER_PILLAR_DIST = 330;
export const PILLARS = Object.freeze([
  Object.freeze({ x: Math.cos(Math.PI / 4) * INNER_PILLAR_DIST, y: Math.sin(Math.PI / 4) * INNER_PILLAR_DIST, r: PILLAR_RADIUS }),
  Object.freeze({ x: Math.cos((3 * Math.PI) / 4) * INNER_PILLAR_DIST, y: Math.sin((3 * Math.PI) / 4) * INNER_PILLAR_DIST, r: PILLAR_RADIUS }),
  Object.freeze({ x: Math.cos((5 * Math.PI) / 4) * INNER_PILLAR_DIST, y: Math.sin((5 * Math.PI) / 4) * INNER_PILLAR_DIST, r: PILLAR_RADIUS }),
  Object.freeze({ x: Math.cos((7 * Math.PI) / 4) * INNER_PILLAR_DIST, y: Math.sin((7 * Math.PI) / 4) * INNER_PILLAR_DIST, r: PILLAR_RADIUS }),
]);

export const HARD_ENEMY_CAP = 140; // Stage 1 density ceiling
export const MAX_WEAPONS = 5; // Stage 3 build tension cap (includes meta second_weapon)
export const MAX_PASSIVES = 5; // Stage 3 build tension cap
export const MAX_PICKUPS = 160; // cap XP gems by merging into the nearest orb
export const MAX_PARTICLES = 240; // strict particle cap for smooth 140-enemy peak density
export const MAX_DECALS = 220; // persistent ground/wall scar ring buffer
export const MAX_CORPSES = 24; // flung lethal body pool
export const MAX_DEBRIS = 40; // tumbling splinters/chips before settling into decals
export const MAX_FLASHES = 20; // brief weapon release/muzzle flashes
export const MAX_FIRE_POOLS = 24; // active sacred ember pools from Siavash

function splatterColorFor(enemy) {
  if (!enemy) return 'rgba(110,24,34,0.46)';
  if (enemy.id === 'div_sepid') return 'rgba(130,115,180,0.44)';
  if (enemy.id === 'akvan') return 'rgba(92,70,28,0.5)';
  if (enemy.id === 'div_forest' || enemy.id === 'kolah_khod' || enemy.id === 'arzhang_div') return 'rgba(21,94,58,0.46)';
  if (enemy.id === 'spider_black') return 'rgba(30,41,59,0.5)';
  return 'rgba(112,24,36,0.44)';
}

function massScaleFor(enemy) {
  if (!enemy) return 1;
  if (enemy.boss) return 0.2;
  if (enemy.id === 'div_heavy') return 0.55;
  if (enemy.id === 'div_shield') return 0.5;
  return 1;
}

/**
 * Push an actor/corpse smoothly out of the 4 stone pillars and inside ARENA_RADIUS.
 * Returns collision details so flung bodies can trigger wall-slam dust/decal/audio.
 */
export function resolveWorldBounds(obj, radius = obj?.r || 12, world = null) {
  if (!world || !world.bounded) {
    return { hitPillar: null, hitWall: false, nx: 0, ny: 0 };
  }
  let hitPillar = null;
  let hitWall = false;
  let nx = 0;
  let ny = 0;

  for (let i = 0; i < PILLARS.length; i++) {
    const p = PILLARS[i];
    const dx = obj.x - p.x;
    const dy = obj.y - p.y;
    const minD = p.r + radius;
    const d2 = dx * dx + dy * dy;
    if (d2 < minD * minD) {
      const d = Math.sqrt(d2) || 0.001;
      const ux = dx / d;
      const uy = dy / d;
      obj.x = p.x + ux * minD;
      obj.y = p.y + uy * minD;
      hitPillar = p;
      nx = ux;
      ny = uy;
    }
  }

  const maxR = ARENA_RADIUS;
  const dist = Math.hypot(obj.x, obj.y);
  if (dist > maxR) {
    nx = -obj.x / dist;
    ny = -obj.y / dist;
    obj.x = (obj.x / dist) * maxR;
    obj.y = (obj.y / dist) * maxR;
    hitWall = true;
  }

  return { hitPillar, hitWall, nx, ny };
}

/** Bounded ring-buffer writer for persistent decals (overwrites oldest slot, zero GC churn). */
export function addDecal(world, decal) {
  const list = (world.decals ||= []);
  const cursor = (world.decalCursor || 0) % MAX_DECALS;
  if (list.length < MAX_DECALS) list.push(decal);
  else list[cursor] = decal;
  world.decalCursor = (cursor + 1) % MAX_DECALS;
  return decal;
}

export function addMuzzleFlash(world, { x, y, angle = 0, size = 14, color = '#ffe8a3', dur = 0.085, kind = 'burst' }) {
  const list = (world.muzzleFlashes ||= []);
  if (list.length >= MAX_FLASHES) list.shift();
  list.push({ x, y, angle, size, color, t: 0, dur, kind });
}

/** Add a bounded glowing ember pool (evicts oldest when MAX_FIRE_POOLS reached). */
export function addFirePool(world, x, y, r = 30, dmg = 10, life = 2.0, evolved = false) {
  const list = (world.firePools ||= []);
  if (list.length >= MAX_FIRE_POOLS) list.shift();
  const maxLife = Math.max(0.2, Number(life) || 2.0);
  const pool = {
    x: Number(x) || 0,
    y: Number(y) || 0,
    r: Math.max(8, Number(r) || 30),
    dmg: Math.max(0, Number(dmg) || 0),
    life: maxLife,
    maxLife,
    tick: 0,
    evolved: Boolean(evolved),
  };
  list.push(pool);
  return pool;
}

export function addSparks(world, x, y, dirAngle, count = 6, color = '#fde68a', spread = 0.9, speed = 175) {
  const rnd = world.rng || Math.random;
  const list = (world.particles ||= []);
  const room = Math.max(0, MAX_PARTICLES - list.length);
  const n = Math.min(count, room);
  for (let i = 0; i < n; i++) {
    const a = dirAngle + (rnd() - 0.5) * spread * 2;
    const s = speed * (0.45 + rnd() * 0.75);
    list.push({
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life: 0.14 + rnd() * 0.14,
      t: 0,
      color,
      r: 1.8 + rnd() * 1.4,
      spark: true,
    });
  }
}

export function addDebris(world, x, y, dirAngle, kind = 'shaft', count = 2, color = '#9a6b38') {
  const rnd = world.rng || Math.random;
  const list = (world.debris ||= []);
  for (let i = 0; i < count; i++) {
    const a = dirAngle + (rnd() - 0.5) * 1.8;
    const sp = 55 + rnd() * 95;
    if (list.length >= MAX_DEBRIS) list.shift();
    list.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      z: 6 + rnd() * 8,
      vz: 45 + rnd() * 65,
      rot: rnd() * TAU,
      vrot: (rnd() - 0.5) * 18,
      life: 0.45 + rnd() * 0.35,
      t: 0,
      bounces: 0,
      kind,
      color,
      size: kind === 'chip' ? 3 + rnd() * 2.5 : kind === 'shard' ? 4 + rnd() * 2 : 9 + rnd() * 4,
    });
  }
}

export function shakeOn(world) {
  return world?.settings?.screenShake !== false;
}

export function addCameraKick(world, dx, dy, amount = 4) {
  if (!shakeOn(world)) return;
  const scaled = Math.max(0, Number(amount) || 0) * 0.55;
  const len = Math.hypot(dx, dy) || 1;
  world.camKickX = Math.max(-10, Math.min(10, (world.camKickX || 0) + (dx / len) * scaled));
  world.camKickY = Math.max(-10, Math.min(10, (world.camKickY || 0) + (dy / len) * scaled));
}

export function applyHeroRecoil(world, aimAngle, dist = 1.6) {
  const h = world.hero;
  h.recoilKick = Math.min(1, Math.max(h.recoilKick || 0, Math.min(1, dist / 3.2)));
  h.recoilAngle = aimAngle;
  if (dist > 0) {
    h.x -= Math.cos(aimAngle) * dist;
    h.y -= Math.sin(aimAngle) * dist;
    resolveWorldBounds(h, h.r, world);
  }
}

export function createWorld({ hero, waves, upgrades, meta, weapons = null, goldenHands = false, rerolls = 0, seed = Date.now(), stage = null, arcanaEnabled = false, modifiers = null, relics = 0, difficulty = 1, feather = null, settings = null, bounded = false, worldRelics = [], unlockedCampaignArcana = [], campaignRelics = [] }) {
  const numericSeed = Number.isFinite(Number(seed)) ? (Number(seed) >>> 0) : 1;
  const rng = makeRng(numericSeed);
  const diff = difficultyDef(difficulty);
  const feat = feather && typeof feather === 'object' ? { ...emptyFeather(), ...feather } : emptyFeather();
  const safeMeta = meta && typeof meta === 'object' ? meta : {};
  const startWeaponDef = weapons?.[hero.startWeapon] || null;
  const startFrontReduce = Number(startWeaponDef?.frontReduce) > 0 ? Number(startWeaponDef.frontReduce) : 0;
  const relicCount = Math.max(0, Math.min(25, Math.floor(Number(relics) || 0)));
  const farrLv = Math.max(0, Math.floor(Number(safeMeta.farr_kiani) || 0));
  const farrProc = farrLv > 0 && rng() < Math.min(1, farrLv * 0.25);
  const farrBonusArcana = Boolean(farrProc && arcanaEnabled && rng() >= 0.5);
  const farrBonusChest = Boolean(farrProc && !farrBonusArcana);
  const startMaxHp = hero.maxHp + Math.max(0, Number(feat.maxHp) || 0);
  return {
    time: 0,
    over: false,
    won: false,
    bounded: Boolean(bounded),
    viewDiag: 735,
    minimapPois: [],
    worldRelics: Array.isArray(worldRelics) ? [...worldRelics] : [],
    unlockedCampaignArcana: Array.isArray(unlockedCampaignArcana) ? [...unlockedCampaignArcana] : [],
    campaignRelics: Array.isArray(campaignRelics) ? [...campaignRelics] : [],
    arashBeams: [],
    campaign: null,
    landmarks: [],
    landmarksFound: 0,
    freeFeathersEarned: 0,
    springRevives: 0,
    inFireTemple: false,
    foundVersesRun: [],
    unlockedRelicsRun: [],
    weaponDamage: {},
    _activeWeaponId: null,
    brokenProps: new Set(),
    destructibles: [],
    propBreaks: 0,
    propCoins: 0,
    hazard: null,
    nextHazardAt: NaN,
    fogEnemySlow: 1,
    enemyFirePools: [],
    affixKills: 0,
    stage: stage || null,
    difficulty: diff,
    feather: feat,
    settings: settings && typeof settings === 'object' ? { ...settings } : { damageNumbers: true, screenShake: true, lowHpFx: true, minimap: true, envHazards: true },
    magnetDropsTriggered: {},
    milestonesSeen: new Set(),
    defeatedBosses: [],
    relics: relicCount,
    arcanaEnabled: Boolean(arcanaEnabled),
    arcana: [],
    pendingArcana: farrBonusArcana ? 1 : 0,
    maxArcana: farrBonusArcana ? 4 : 3,
    farrBonusChest,
    farrBonusArcana,
    arcanaMarks: {},
    pandBonuses: { damage: 0, range: 0, cooldown: 0 },
    endlessLoop: 0,
    nextEndlessBossAt: 0,
    modifiers: normalizeModifiers(modifiers),
    hero: {
      id: hero.id || 'rostam',
      x: 0,
      y: 0,
      r: hero.radius,
      hp: startMaxHp,
      maxHp: startMaxHp,
      baseMaxHp: startMaxHp,
      speed: hero.speed,
      color: hero.color || '#d97706',
      moveX: 1,
      moveY: 0,
      recoilKick: 0,
      recoilAngle: 0,
      level: 1,
      xp: 0,
      xpNext: upgrades.xpToLevel[0],
      weapons: [],
      passives: {},
      fury: {
        charges: hero.special.id === 'fury' ? hero.special.charges : 0,
        active: false,
        timer: 0,
        duration: hero.special.id === 'fury' ? hero.special.duration : 0,
        mult: hero.special.id === 'fury' ? hero.special.damageMultiplier : 1,
      },
      charge: hero.special.id === 'charge'
        ? {
            charges: hero.special.charges,
            active: false,
            timer: 0,
            duration: hero.special.duration,
            distance: hero.special.distance,
            dmg: hero.special.damage,
            cooldown: 0,
            cooldownMax: hero.special.cooldown,
            dirX: 0,
            dirY: 0,
            speed: 0,
            hit: new Set(),
          }
        : null,
      whirl: hero.special.id === 'whirl'
        ? {
            charges: hero.special.charges,
            active: false,
            timer: 0,
            duration: hero.special.duration,
            dmg: hero.special.damage,
            mult: hero.special.damageTaken,
            cooldown: 0,
            cooldownMax: hero.special.cooldown,
          }
        : null,
      firewalk: hero.special.id === 'firewalk'
        ? {
            charges: hero.special.charges,
            active: false,
            timer: 0,
            duration: hero.special.duration,
            dmg: hero.special.damage,
            mult: hero.special.damageTaken,
            speedMult: hero.special.speedMult,
            cooldown: 0,
            cooldownMax: hero.special.cooldown,
            poolRadius: hero.special.poolRadius,
            poolLife: hero.special.poolLife,
            dropTimer: 0,
          }
        : null,
      simorghCall: hero.special.id === 'simorgh_call'
        ? {
            charges: hero.special.charges,
            cooldown: 0,
            cooldownMax: hero.special.cooldown,
            healFraction: hero.special.healFraction,
            damage: hero.special.damage,
            radius: hero.special.radius,
          }
        : null,
      borderArrow: hero.special.id === 'border_arrow'
        ? {
            charges: hero.special.charges,
            cooldown: 0,
            cooldownMax: hero.special.cooldown,
            damage: hero.special.damage,
            range: hero.special.range,
            width: hero.special.width,
          }
        : null,
      kavehBanner: hero.special.id === 'kaveh_banner'
        ? {
            charges: hero.special.charges,
            active: false,
            timer: 0,
            duration: hero.special.duration,
            cooldown: 0,
            cooldownMax: hero.special.cooldown,
            radius: hero.special.radius,
            damageMult: hero.special.damageMult,
            pulseDamage: hero.special.pulseDamage,
            x: 0,
            y: 0,
            pulseTimer: 0,
          }
        : null,
      rooyinBody: hero.special.id === 'rooyin_body'
        ? {
            charges: hero.special.charges,
            active: false,
            timer: 0,
            duration: hero.special.duration,
            cooldown: 0,
            cooldownMax: hero.special.cooldown,
            damage: hero.special.damage,
            radius: hero.special.radius,
          }
        : null,
      moonGaze: hero.special.id === 'moon_gaze'
        ? {
            charges: hero.special.charges,
            cooldown: 0,
            cooldownMax: hero.special.cooldown,
            radius: hero.special.radius,
            slowDuration: hero.special.slowDuration,
            damage: hero.special.damage,
          }
        : null,
      battleLeap: hero.special.id === 'battle_leap'
        ? {
            charges: hero.special.charges,
            cooldown: 0,
            cooldownMax: hero.special.cooldown,
            distance: hero.special.distance,
            radius: hero.special.radius,
            damage: hero.special.damage,
          }
        : null,
      doubleVolley: hero.special.id === 'double_volley'
        ? {
            charges: hero.special.charges,
            cooldown: 0,
            cooldownMax: hero.special.cooldown,
            count: hero.special.count,
            damage: hero.special.damage,
            speed: hero.special.speed,
          }
        : null,
      lionRush: hero.special.id === 'lion_rush'
        ? {
            charges: hero.special.charges,
            active: false,
            timer: 0,
            duration: hero.special.duration,
            cooldown: 0,
            cooldownMax: hero.special.cooldown,
            speedMult: hero.special.speedMult,
            cooldownMult: hero.special.cooldownMult,
          }
        : null,
      shieldFront: startFrontReduce,
      shieldCounterTimer: 0,
      drumBuffTimer: 0,
      revivesLeft: Math.max(0, Math.floor(Number(safeMeta?.revival) || 0)),
      slowTimer: 0,
      slowMult: 1,
      kinTimer: 0,
      invuln: 0,
      hurt: 0,
    },
    enemies: [],
    bullets: [],
    pickups: [],
    particles: [],
    floaters: [],
    dust: [],
    slashArcs: [],
    decals: [],
    decalCursor: 0,
    corpses: [],
    debris: [],
    muzzleFlashes: [],
    firePools: [],
    expandingRings: [],
    vortexZones: [],
    meteorTelegraphs: [],
    kamandHooks: [],
    mirrorBeams: [],
    shake: 0,
    camKickX: 0,
    camKickY: 0,
    hitstop: 0,
    lastBossHitstop: -99,
    lastFinisherHitstop: -99,
    bossWarning: null,
    lastAttacker: null,
    bossWarned: {},
    kills: 0,
    score: 0,
    coins: 0,
    goldenHands: Boolean(goldenHands),
    rerolls: Math.max(0, Math.floor(Number(rerolls) || 0)),
    runRerolls: Math.max(0, Math.floor(Number(safeMeta.reroll) || 0)) + (Array.isArray(worldRelics) && worldRelics.includes('derafsh_kaviani') ? 1 : 0),
    skips: Math.max(0, Math.floor(Number(safeMeta.skip) || 0)),
    banishes: Math.max(0, Math.floor(Number(safeMeta.banish) || 0)),
    banished: new Set(),
    bossKills: 0,
    bossesSpawned: [],
    spawnTimer: 0,
    refillTimer: 0,
    waveIdx: 0,
    firstEvoTime: null,
    activeWarnings: [],
    eventWarned: {},
    eventTriggered: {},
    pendingLevelUps: 0,
    pendingChests: farrBonusChest ? 1 : 0,
    pendingChestQueue: farrBonusChest ? [{ minCount: 1 }] : [],
    minibossesSpawned: [],
    killsSinceMagnet: 0,
    dropCooldowns: {},
    stats: { damageDealt: 0, furyUsed: 0 },
    waves,
    upgrades,
    meta: safeMeta,
    seed: numericSeed,
    rng,
    events: [],
  };
}

export function emit(world, type, data = {}) {
  world.events.push({ type, ...data });
}

export function unionDefFor(data, id) {
  const list = Array.isArray(data?.unions) ? data.unions : Array.isArray(data?.unions?.unions) ? data.unions.unions : [];
  return list.find((u) => u && u.id === id) || null;
}

export function weaponDefFor(data, id) {
  return data?.weapons?.[id] || unionDefFor(data, id) || null;
}

/** Visual progression tier: 1 (base), 2 (weapon>=3 or >=3 gameplay meta), 3 (any evolved/union). */
export function heroVisualTier(world) {
  const h = world?.hero;
  if (!h) return 1;
  const weapons = Array.isArray(h.weapons) ? h.weapons : [];
  if (weapons.some((w) => w && (w.evolved || w.union))) return 3;
  if (weapons.some((w) => w && (Number(w.level) || 0) >= 3)) return 2;
  const meta = world?.meta && typeof world.meta === 'object' ? world.meta : {};
  let metaSum = 0;
  for (const k of Object.keys(meta)) {
    if (k.startsWith('unlock_')) continue;
    const v = Number(meta[k]);
    if (Number.isFinite(v) && v > 0) metaSum += Math.floor(v);
  }
  return metaSum >= 3 ? 2 : 1;
}

/** Aggregate multipliers from meta (permanent) and in-run passives. */
export function heroMods(world, data) {
  const p = world.hero.passives;
  const m = world.meta;
  const furyMult = world.hero.fury.active ? world.hero.fury.mult : 1;
  const metaVal = (id) => {
    const def = data?.meta?.upgrades?.find((u) => u.id === id);
    return def ? def.value * (m[id] || 0) : 0;
  };
  const passiveVal = (id, per) => (p[id] || 0) * per;
  const b = world.hero.kavehBanner;
  const bannerMult =
    b?.active && Math.hypot(world.hero.x - b.x, world.hero.y - b.y) <= (Number(b.radius) || 0)
      ? Number(b.damageMult) || 1
      : 1;
  const mods = world.modifiers || { hyper: false, hurry: false, endless: false, curse: 0 };
  const pand = world.pandBonuses || { damage: 0, range: 0, cooldown: 0 };
  const feat = world.feather || emptyFeather();
  const baseSpeedMult = 1 + metaVal('swiftness') + (Number(feat.speed) || 0) + passiveVal('speed', 0.08);
  const peykBonus = hasArcana(world, 'peyk_arash') ? Math.max(0, baseSpeedMult - 1) * 0.8 : 0;
  const kinMult = (world.hero.kinTimer || 0) > 0 ? 0.7 : 1;
  const lion = world.hero.lionRush?.active ? world.hero.lionRush : null;
  const lionSpd = lion ? Number(lion.speedMult) || 1.4 : 1;
  const lionCd = lion ? Number(lion.cooldownMult) || 0.65 : 1;
  const relicMult = 1 + 0.01 * (Number(world.relics) || 0);
  const lowHpRatio = world.hero.hp / Math.max(1, world.hero.maxHp);
  const bloodBonus = lowHpRatio < 0.3 ? metaVal('hero_blood') : 0;
  const ftDmg = world.inFireTemple ? 1.3 : 1;
  const ftSpd = world.inFireTemple ? 1.22 : 1;
  const gorzDmg = hasArcana(world, 'gorz_sam') ? 1.35 : 1;
  const gorzSpd = hasArcana(world, 'gorz_sam') ? 0.88 : 1;
  const drumDmg = (world.hero.drumBuffTimer || 0) > 0 ? 1.1 : 1;
  const drumSpd = (world.hero.drumBuffTimer || 0) > 0 ? 1.12 : 1;
  return {
    maxHp: (1 + metaVal('vitality') + passiveVal('max_hp', 0.15)) * relicMult,
    damage: (1 + metaVal('might') + (Number(feat.damage) || 0) + passiveVal('damage', 0.1) + (pand.damage || 0)) * (1 + bloodBonus) * furyMult * bannerMult * relicMult * ftDmg * gorzDmg * drumDmg,
    speed: baseSpeedMult * (mods.hyper ? 1.25 : 1) * lionSpd * relicMult * ftSpd * gorzSpd * drumSpd,
    magnet: 1 + metaVal('magnet') + passiveVal('magnet', 0.2),
    cooldown: Math.max(0.32, (1 - metaVal('cooldown') - passiveVal('cooldown', 0.08) - (pand.cooldown || 0)) * kinMult * lionCd),
    armor: metaVal('armor') + (Number(feat.armor) || 0),
    recovery: metaVal('recovery') + (Number(feat.recovery) || 0),
    luck: 1 + metaVal('luck'),
    growth: 1 + metaVal('growth'),
    rangeMult: 1 + metaVal('area') + (pand.range || 0) + peykBonus,
    durationMult: 1 + metaVal('duration'),
    projSpeedMult: (mods.hyper ? 1.25 : 1) * (1 + metaVal('proj_speed') + peykBonus),
    extraCount: Math.max(0, Math.floor(metaVal('amount'))),
  };
}

export function stageTierOf(world) {
  const t = Number(world?.stage?.tier);
  if (Number.isFinite(t) && t >= 0) return Math.floor(t);
  return 0;
}

/** Spawn just outside the visible area, around the hero's current position. */
export function spawnAtEdge(world, def, rng = world.rng || Math.random, radius = 560) {
  const a = rng() * TAU;
  return spawnEnemy(world, def, world.hero.x + Math.cos(a) * radius, world.hero.y + Math.sin(a) * radius);
}

export function spawnEnemy(world, def, x, y, opts = null) {
  const modCurse = Math.max(0, Number(world.modifiers?.curse) || 0);
  const metaCurse = Math.max(0, Number(world.meta?.curse) || 0);
  const totalCurse = modCurse + metaCurse;
  const diff = difficultyDef(world.difficulty?.level ?? world.difficulty);
  const diffEnemyMult = difficultyEnemyMultAt(diff, world.time);
  const loop = Number(world.endlessLoop) || 0;
  const minute = Math.max(0, (Number(world.time) || 0) / 60);
  const tier = stageTierOf(world);
  const isEliteOrBoss = Boolean(def.boss || def.miniboss);
  const heroLv = Math.max(1, Number(world.hero?.level) || 1);
  // Stage 1 HP scaling (locked at spawn) stacked with Stage 2/4 ramped difficulty + curse:
  const levelScale = isEliteOrBoss ? (0.6 + 0.09 * heroLv) : 1;
  const campScale = Number(world.campaign?.difficultyScale) > 0 ? Number(world.campaign.difficultyScale) : 1;
  const hpScale = (1 + 0.16 * minute + tier * 0.35) * levelScale * (1 + 0.1 * totalCurse) * diffEnemyMult * (1 + 0.35 * loop) * campScale;

  // Stage 1 speed scaling: 0.82x hero early -> 0.95x min 6 -> fast types up to 1.02x late.
  const heroBaseSpd = Math.max(60, Number(world.hero?.speed) || 120);
  const curveRatio = 0.82 + 0.13 * Math.min(1, minute / 6);
  const archFactor = Math.max(0.72, Math.min(1.08, (Number(def.speed) || 70) / 70));
  const speedCap = def.flank || (Number(def.speed) || 0) >= 100 ? 1.02 : 0.95;
  const scaledTargetSpd = Math.min(heroBaseSpd * speedCap, heroBaseSpd * curveRatio * archFactor);
  const baseSpd = def.boss ? Number(def.speed) || 60 : Math.max(Number(def.speed) || 50, scaledTargetSpd);
  const speedScale = (1 + 0.1 * totalCurse) * diffEnemyMult * (world.modifiers?.hyper ? 1.2 : 1) * (1 + 0.05 * loop);

  // Stage 1 contact damage scaling stacked with Stage 2/4 ramped difficulty + modifier curse:
  const prog = Math.pow(Math.min(1, minute / 9), 1.35);
  const baseFrac = 0.05 + 0.09 * prog;
  const dmgArch = Math.max(1.0, Math.min(1.55, (Number(def.damage) || 5) / 5));
  const rawDmg = def.boss
    ? (Number(def.damage) || 16) * (1 + 0.08 * tier)
    : Math.max(Number(def.damage) || 1, 100 * baseFrac * dmgArch);
  const hsDmgMult = world.weeklyRule === 'high_stakes' ? 1.25 : 1;
  const contactDmg = Math.max(1, Math.round(rawDmg * diffEnemyMult * (1 + 0.08 * modCurse) * hsDmgMult * campScale));

  const e = {
    id: def.id,
    def,
    x,
    y,
    r: def.radius,
    hp: def.hp * hpScale,
    maxHp: def.hp * hpScale,
    speed: baseSpd * speedScale,
    damage: contactDmg,
    kbHits: 0,
    lastKbAt: -99,
    aliveTime: 0,
    finalBoss: Boolean(opts?.finalBoss),
    enraged: false,
    sweep: opts?.sweep ? { ...opts.sweep } : null,
    flash: 0,
    kbx: 0,
    kby: 0,
    stun: 0,
    slowTimer: 0,
    boss: !!def.boss,
    miniboss: !!def.miniboss,
    ranged: def.ranged ? { ...def.ranged, timer: def.ranged.cooldown * 0.5 } : null,
    exploder: def.exploder ? { ...def.exploder, armed: true, fuse: -1 } : null,
    charge: def.charge ? { ...def.charge, state: 'idle', timer: def.charge.cooldown, vx: 0, vy: 0, dirX: 0, dirY: 0 } : null,
    summon: def.summon ? { ...def.summon, timer: def.summon.cooldown } : null,
    shockwave: def.shockwave ? { ...def.shockwave, state: 'idle', timer: def.shockwave.cooldown, r: 0 } : null,
    frontal: def.frontal ? { ...def.frontal } : null,
    flank: def.flank
      ? { orbit: def.flank.orbit, speed: def.flank.speed, state: 'circle', timer: 2, angle: Math.atan2(y - world.hero.y, x - world.hero.x) }
      : null,
  };
  if (def.miniboss && !opts?.noAffix) {
    const rolled = Array.isArray(opts?.affixes)
      ? opts.affixes
      : rollAffixes(world.time, diff.level, world.rng || Math.random);
    if (rolled.length) applyAffixesToEnemy(e, rolled);
  }
  world.enemies.push(e);
  if (def.boss) emit(world, 'bossSpawn', { name: def.name, x: e.x, y: e.y });
  return e;
}

export function addWeapon(world, id, def = null) {
  if (!id || world.hero.weapons.length >= MAX_WEAPONS || world.hero.weapons.some((w) => w && w.id === id)) return false;
  const rnd = world.rng || Math.random;
  world.hero.weapons.push({ id, level: 1, timer: 0, angle: rnd() * TAU, hitSet: new Set(), hitTimes: new Map() });
  if (def && Number(def.frontReduce) > 0) {
    world.hero.shieldFront = Math.max(world.hero.shieldFront || 0, Number(def.frontReduce));
  }
  return true;
}

export function nearestEnemy(world, x, y, maxDist = Infinity) {
  let best = null;
  let bestD = maxDist * maxDist;
  for (const e of world.enemies) {
    if (e.dead) continue;
    const dx = e.x - x;
    const dy = e.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

export function addXpPickup(world, x, y, value) {
  let xpCount = 0;
  for (let i = 0; i < world.pickups.length; i++) {
    const p = world.pickups[i];
    if (p.kind === 'xp' && !p.taken) xpCount++;
  }
  if (xpCount >= MAX_PICKUPS) {
    let best = null;
    let bestD = Infinity;
    for (const p of world.pickups) {
      if (p.kind !== 'xp' || p.taken) continue;
      const dx = p.x - x;
      const dy = p.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD) {
        bestD = d2;
        best = p;
      }
    }
    if (best) {
      best.value += value;
      best.r = Math.min(9, 5 + Math.log2(Math.max(1, best.value)));
      return best;
    }
  }
  const orb = { x, y, kind: 'xp', value, r: 5, t: 0 };
  world.pickups.push(orb);
  return orb;
}

/** Add a rare world drop (magnet, heal, gold, purge); never merged with XP caps. */
export function addDropPickup(world, kind, x, y, value = 0, radius = 9) {
  const drop = { x: Number(x) || 0, y: Number(y) || 0, kind, value, r: radius, t: 0 };
  world.pickups.push(drop);
  return drop;
}

/** Mark every living xp and coin orb across the entire map to vacuum into the hero. */
export function triggerMagnet(world) {
  const vacGold = hasArcana(world, 'ganj_afrasiab');
  let count = 0;
  for (let i = 0; i < world.pickups.length; i++) {
    const p = world.pickups[i];
    if (!p.taken && (p.kind === 'xp' || p.kind === 'coin' || (vacGold && p.kind === 'gold'))) {
      p.vacuum = true;
      p.vacSpeed = Math.max(Number(p.vacSpeed) || 0, 220);
      count++;
    }
  }
  world.particles.push({
    x: world.hero.x,
    y: world.hero.y,
    vx: 0,
    vy: 0,
    life: 0.34,
    t: 0,
    color: '#38bdf8',
    r: 20,
    ring: true,
  });
  emit(world, 'magnet', { count });
  return count;
}

function maybeSpawnDrop(world, e, data) {
  const cfg = data?.drops;
  if (!cfg || typeof cfg !== 'object') return null;
  const rnd = world.rng || Math.random;
  const cds = (world.dropCooldowns ||= {});
  const isHeavy = (e.def?.xp || 0) >= 4;
  world.killsSinceMagnet = (world.killsSinceMagnet || 0) + 1;

  if (e.boss) {
    if (cfg.magnet?.bossGuarantee) {
      world.killsSinceMagnet = 0;
      cds.magnet = world.time;
      addDropPickup(world, 'magnet', e.x + 22, e.y - 8, 0, cfg.magnet.radius || 10);
    }
    if (cfg.heal?.bossGuarantee) {
      cds.heal = world.time;
      addDropPickup(world, 'heal', e.x - 22, e.y - 8, cfg.heal.healFraction || 0.25, cfg.heal.radius || 9);
    }
    return 'boss';
  }

  const pity = Number(cfg.magnet?.killPity) || 0;
  if (pity > 0 && world.killsSinceMagnet >= pity && world.time - (cds.magnet ?? -999) >= (cfg.magnet?.cooldown || 0)) {
    world.killsSinceMagnet = 0;
    cds.magnet = world.time;
    return addDropPickup(world, 'magnet', e.x, e.y, 0, cfg.magnet?.radius || 10);
  }

  const rollOrder = [
    ['purge', cfg.purge, cfg.purge?.damage || 120],
    ['magnet', cfg.magnet, 0],
    ['heal', cfg.heal, cfg.heal?.healFraction || 0.25],
    ['gold', cfg.gold, cfg.gold?.coins || 30],
  ];
  const luckMult = heroMods(world, data).luck || 1;
  for (const [kind, def, val] of rollOrder) {
    if (!def) continue;
    const cd = Number(def.cooldown) || 0;
    if (world.time - (cds[kind] ?? -999) < cd) continue;
    const baseChance = isHeavy ? Number(def.heavyChance) || 0 : Number(def.chance) || 0;
    const arcMult = kind === 'gold' && hasArcana(world, 'ganj_afrasiab') ? 2 : 1;
    const chance = Math.min(0.6, baseChance * luckMult * arcMult);
    if (chance > 0 && rnd() < chance) {
      cds[kind] = world.time;
      if (kind === 'magnet') world.killsSinceMagnet = 0;
      return addDropPickup(world, kind, e.x, e.y, val, def.radius || 9);
    }
  }
  return null;
}

export function damageEnemy(world, e, amount, data, srcX, srcY, knockback = 0, opts = null) {
  if (!e || e.dead) return 0;
  let mult = 1;
  let blocked = false;
  if (!opts?.ignoreFrontal && e.frontal && Number.isFinite(srcX) && Number.isFinite(srcY)) {
    const h = world.hero;
    const fd = Math.hypot(h.x - e.x, h.y - e.y) || 1;
    const dot = ((h.x - e.x) / fd) * (srcX - e.x) + ((h.y - e.y) / fd) * (srcY - e.y);
    if (dot > 0) {
      mult = 1 - e.frontal.reduction;
      blocked = true;
    }
  }
  const isCrit =
    !opts?.skipCrit &&
    hasArcana(world, 'mehr_div_sepid') &&
    (world.rng || Math.random)() < 0.18;
  const dmg = amount * mult * heroMods(world, data).damage * (e.affixDmgTaken || 1) * (isCrit ? 1.6 : 1);
  if (isCrit) e.slowTimer = Math.max(e.slowTimer || 0, 1.5);
  e.hp -= dmg;
  e.flash = 0.085;
  world.stats.damageDealt += dmg;
  const attrW = opts?.weaponId || world._activeWeaponId;
  if (attrW) {
    world.weaponDamage ||= {};
    world.weaponDamage[attrW] = (world.weaponDamage[attrW] || 0) + dmg;
  }

  const hasSrc = Number.isFinite(srcX) && Number.isFinite(srcY);
  const hxRaw = hasSrc ? e.x - srcX : 1;
  const hyRaw = hasSrc ? e.y - srcY : 0;
  const hLen = Math.hypot(hxRaw, hyRaw) || 1;
  const hx = hxRaw / hLen;
  const hy = hyRaw / hLen;
  const hitAngle = Math.atan2(hy, hx);
  const weight = opts?.weight ?? 1;

  // Directional impact sparks (metallic cyan/silver on frontal shield block).
  if (blocked) {
    addSparks(world, e.x - hx * e.r * 0.6, e.y - hy * e.r * 0.6, hitAngle + Math.PI, 5, '#bae6fd', 0.9, 190);
    emit(world, 'shieldHit', { x: e.x, y: e.y });
  } else {
    addSparks(world, e.x - hx * e.r * 0.4, e.y - hy * e.r * 0.4, hitAngle, Math.min(8, 3 + Math.round(weight * 2)), '#fde68a', 0.75, 165);
    // Light grounded droplet decal on strong hits.
    if (weight >= 0.8) {
      const rnd = world.rng || Math.random;
      addDecal(world, {
        kind: 'droplet',
        x: e.x + hx * (e.r * 0.6 + rnd() * 14),
        y: e.y + hy * (e.r * 0.6 + rnd() * 14),
        r: 2.5 + rnd() * 3.5,
        rot: hitAngle,
        color: splatterColorFor(e),
        alpha: 0.34,
      });
    }
  }

  if (world.settings?.damageNumbers !== false) {
    const prev = e.floater;
    if (prev && !isCrit && !prev.crit && world.time - prev.t0 < 0.15) {
      prev.text = String(Math.round((Number(prev.text) || 0) + dmg));
      prev.t = 0;
      prev.t0 = world.time;
    } else {
      e.floater = {
        x: e.x,
        y: e.y - e.r,
        text: String(Math.round(dmg)),
        t: 0,
        t0: world.time,
        color: isCrit ? '#f5c15d' : blocked ? '#93c5fd' : '#f8fafc',
        dmg: true,
        crit: isCrit,
      };
      world.floaters.push(e.floater);
    }
  }

  if (knockback && !e.affixKbImmune) {
    const gorzKb = hasArcana(world, 'gorz_sam') ? 1.5 : 1;
    // Stage 1 knockback resistance & repeated-hit decay (prevents permanent safe bubble).
    const minute = Math.max(0, (Number(world.time) || 0) / 60);
    const kbResist = e.boss || e.miniboss ? 0.7 : Math.min(0.4, (minute / 5) * 0.4);
    if (world.time - (e.lastKbAt ?? -99) > 2.2) e.kbHits = 0;
    const repeatDecay = Math.max(0.15, 1 / (1 + 0.35 * (e.kbHits || 0)));
    e.kbHits = (e.kbHits || 0) + 1;
    e.lastKbAt = world.time;
    const scaled = Math.min(
      340,
      knockback * gorzKb * massScaleFor(e) * (1 - kbResist) * repeatDecay * (blocked ? 0.55 : 1)
    );
    e.kbx = e.kbx * 0.35 + hx * scaled;
    e.kby = e.kby * 0.35 + hy * scaled;
  }

  if (e.chainable) {
    const floor = Math.max(1, Number(e.chainHpFloor) || 1);
    if (e.hp <= floor) e.hp = floor;
  }
  if (e.hp <= 0 && !e.dead && !e.chainable) killEnemy(world, e, data, hx, hy, weight);
  else if (e.boss && !e.dead && shakeOn(world) && world.time - (world.lastBossHitstop ?? -99) > 1.4) {
    world.lastBossHitstop = world.time;
    world.hitstop = Math.max(world.hitstop || 0, 0.025);
    addCameraKick(world, hx, hy, 3);
  }
  return dmg;
}

export function killEnemy(world, e, data, hitDx = 1, hitDy = 0, weight = 1) {
  if (e.dead) return;
  const rnd = world.rng || Math.random;
  e.dead = true;
  world.kills++;
  world.score += e.def.score;
  const baseCoins = e.boss ? 25 : e.def.xp >= 4 ? 2 : 1;
  const doubled = world.goldenHands ? baseCoins * 2 : baseCoins;
  const hyperMult = world.modifiers?.hyper ? 1.5 : 1;
  const modCurseMult = 1 + 0.12 * (Number(world.modifiers?.curse) || 0);
  const metaCurseMult = 1 + 0.1 * Math.max(0, Number(world.meta?.curse) || 0);
  const diffRewardMult = difficultyDef(world.difficulty?.level ?? world.difficulty).rewardMult;
  const hsCoinMult = world.weeklyRule === 'high_stakes' ? 1.25 : 1;
  const coins = Math.round(doubled * hyperMult * modCurseMult * metaCurseMult * diffRewardMult * hsCoinMult);
  world.coins += coins;

  const hLen = Math.hypot(hitDx, hitDy) || 1;
  const dx = hitDx / hLen;
  const dy = hitDy / hLen;
  const killAngle = Math.atan2(dy, dx);
  const splatColor = splatterColorFor(e);

  // Persistent demon splatter puddle + scattered debris
  addDecal(world, {
    kind: 'splatter',
    x: e.x + dx * 6,
    y: e.y + dy * 6,
    r: e.boss ? e.r * 1.15 : e.r * (0.95 + rnd() * 0.45),
    rot: killAngle,
    color: splatColor,
    alpha: e.boss ? 0.52 : 0.4,
  });
  addDebris(
    world,
    e.x,
    e.y,
    killAngle,
    e.id === 'div_shield' ? 'shard' : 'splinter',
    e.boss ? 7 : 2,
    e.boss ? '#e5a43a' : e.id === 'div_shield' ? '#cbd5e1' : e.def.color,
  );

  // Flung corpse slide (pool capped at MAX_CORPSES)
  const corpses = (world.corpses ||= []);
  if (corpses.length >= MAX_CORPSES) corpses.shift();
  const launch = e.boss ? 210 : Math.min(420, 230 + 115 * weight);
  corpses.push({
    id: e.id,
    x: e.x,
    y: e.y,
    r: e.r,
    vx: dx * launch,
    vy: dy * launch,
    rot: killAngle,
    vrot: (rnd() - 0.5) * 10,
    color: e.def.color,
    splatColor,
    boss: !!e.boss,
    slammed: false,
    smeared: false,
    t: 0,
    life: e.boss ? 4.0 : 2.6,
  });

  // Heavy finisher spark + ember burst
  addSparks(world, e.x, e.y, killAngle, e.boss ? 16 : 6, e.boss ? '#f5c15d' : '#fde68a', 1.15, e.boss ? 250 : 190);
  for (let i = 0; i < (e.boss ? 12 : Math.min(4, e.def.xp)); i++) {
    const a = rnd() * TAU;
    const s = 40 + rnd() * 120;
    world.particles.push({ x: e.x, y: e.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5 + rnd() * 0.4, t: 0, color: e.def.color, r: 2 + rnd() * 3 });
  }
  world.floaters.push({ x: e.x, y: e.y - e.r, text: `+${e.def.score}`, t: 0, color: '#fbbf24' });
  world.particles.push({ x: e.x, y: e.y, vx: 0, vy: 0, life: e.boss ? 0.26 : 0.16, t: 0, color: '#fde68a', r: e.boss ? Math.min(15, e.r * 0.42) : Math.min(7, e.r * 0.42), ring: true });
  addXpPickup(world, e.x, e.y, e.def.xp);
  if (e.miniboss || e.boss) {
    const chestMin = e.boss ? Number(data?.chests?.bossGuaranteedTier) || 3 : 0;
    const chestR = Number(data?.chests?.chestRadius) || 12;
    addDropPickup(world, 'chest', e.x, e.y, chestMin, chestR);
  }
  if (e.affixes?.length) onAffixEliteDeath(world, e, data, rnd);
  maybeSpawnDrop(world, e, data);

  const isHeavy = e.def.xp >= 4;
  if (e.boss) {
    world.bossKills++;
    const defeated = (world.defeatedBosses ||= []);
    if (e.id && !defeated.includes(e.id)) defeated.push(e.id);
    if (shakeOn(world)) {
      world.shake = Math.max(world.shake, 0.45);
      addCameraKick(world, dx, dy, 8);
      world.hitstop = Math.max(world.hitstop || 0, 0.04);
    }
    emit(world, 'bossKill', { name: e.def.name, x: e.x, y: e.y });
    if (!world.campaign && Array.isArray(world.campaignRelics) && world.campaignRelics.includes('kaman_arash_relic')) {
      (world.arashBeams ||= []).push({
        x1: world.hero.x,
        y1: world.hero.y,
        x2: e.x + dx * 280,
        y2: e.y + dy * 280,
        t: 0,
        dur: 0.95,
      });
      burst(world, e.x, e.y, '#38bdf8', 20, 240);
      emit(world, 'arashFinisher', { x: e.x, y: e.y, boss: e.def.name });
    }
    emit(world, 'finisher', { x: e.x, y: e.y, boss: true, heavy: true });
  } else {
    if (isHeavy && shakeOn(world)) {
      world.shake = Math.max(world.shake, 0.08);
      addCameraKick(world, dx, dy, 2.0);
    }
    emit(world, 'kill', { x: e.x, y: e.y, boss: false });
    emit(world, 'finisher', { x: e.x, y: e.y, boss: false, heavy: isHeavy });
  }
}

export function burst(world, x, y, color, count = 8, speed = 160) {
  const rnd = world.rng || Math.random;
  const list = (world.particles ||= []);
  const room = Math.max(0, MAX_PARTICLES - list.length);
  const n = Math.min(count, room);
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU;
    const s = speed * (0.4 + rnd() * 0.6);
    list.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.35 + rnd() * 0.35, t: 0, color, r: 1.5 + rnd() * 2.5 });
  }
}
