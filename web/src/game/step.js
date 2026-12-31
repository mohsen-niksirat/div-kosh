// The per-step update pipeline. Order matters:
// hero -> waves -> enemies -> weapons -> bullets -> pickups -> effects -> level-up checks.

import { moveHero } from './hero.js';
import { updateWaves, upcomingBoss } from './waves.js';
import { updateEnemies } from './enemies.js';
import { updateWeapons } from './weapons.js';
import { updateBullets, updatePickups, updateEffects, addDust, addEmbers } from './effects.js';
import { emit, addWeapon, burst, damageEnemy, addFirePool, unionDefFor, weaponDefFor, heroMods, ARENA_RADIUS, MAX_WEAPONS, MAX_PASSIVES, resolveWorldBounds } from './world.js';
import { wrapFarEntities } from './world-map.js';
import { updateLandmarks, hasWorldRelic } from './landmarks.js';
import { updateProps } from './props.js';
import { updateHazards } from './hazards.js';
import { updateAffixes } from './affixes.js';
import { updateCampaign } from './dastan.js';
import { hurtHero } from './hero.js';
import { ARCANA_TIMES, MAX_ARCANA, hasArcana } from './arcana.js';
import { MELEE_WEAPONS } from './weekly.js';

export { ARENA_RADIUS };

function pickBossSpawnPoint(world, bossId) {
  const idx = Math.max(0, (world.waves?.bosses || []).findIndex((b) => b.boss === bossId));
  const angle = idx * 2.1 + 0.45;
  const distFromHero = 320;
  let x = world.hero.x + Math.cos(angle) * distFromHero;
  let y = world.hero.y + Math.sin(angle) * distFromHero;
  if (world.bounded) {
    const d = Math.hypot(x, y);
    const maxR = ARENA_RADIUS - 80;
    if (d > maxR) {
      x = (x / d) * maxR;
      y = (y / d) * maxR;
    }
  }
  return { x, y };
}

export function stepWorld(world, dt, data, input) {
  if (world.over) return;
  world.events.length = 0;

  // Brief impact hitstop freezes combat/movement ticks only when screen shake is enabled.
  if (world.settings?.screenShake === false) {
    world.hitstop = 0;
    world.shake = 0;
    world.camKickX = 0;
    world.camKickY = 0;
  } else if (world.hitstop > 0) {
    world.hitstop = Math.max(0, Math.min(0.05, world.hitstop) - dt);
    world.shake = Math.max(0, world.shake - dt * 2.8);
    return;
  }

  world.time += dt * (world.modifiers?.hurry ? 2 : 1);

  // Arcana milestone triggers (0s, 220s, 420s; max 3, or 4 with farr_kiani bonus) only when enabled.
  if (world.arcanaEnabled) {
    world.arcanaMarks ||= {};
    const maxA = Number(world.maxArcana) || MAX_ARCANA;
    const ownedCount = Array.isArray(world.arcana) ? world.arcana.length : 0;
    for (let i = 0; i < ARCANA_TIMES.length; i++) {
      const at = ARCANA_TIMES[i];
      if (world.time >= at && !world.arcanaMarks[at] && ownedCount + (world.pendingArcana || 0) < maxA) {
        world.arcanaMarks[at] = true;
        world.pendingArcana = (world.pendingArcana || 0) + 1;
      }
    }
  }

  // Pre-spawn boss telegraph (1.5s countdown at the exact future spawn point).
  const up = upcomingBoss(world.waves, world.time, 1.5, data.bosses);
  if (up && !world.bossWarned?.[up.id] && !world.bossesSpawned.includes(up.id)) {
    world.bossWarned ||= {};
    world.bossWarned[up.id] = true;
    const pt = pickBossSpawnPoint(world, up.id);
    world.bossWarning = { id: up.id, name: up.name, x: pt.x, y: pt.y, timer: up.remaining, maxTimer: 1.5 };
    emit(world, 'bossWarning', { id: up.id, name: up.name, x: pt.x, y: pt.y, remaining: up.remaining });
  } else if (world.bossWarning) {
    world.bossWarning.timer = Math.max(0, world.bossWarning.timer - dt);
    if (world.bossesSpawned.includes(world.bossWarning.id)) world.bossWarning = null;
  }

  moveHero(world, dt, data, input);
  const h = world.hero;
  h.recoilKick = Math.max(0, (h.recoilKick || 0) - dt * 9.5);
  resolveWorldBounds(h, h.r, world);
  if (h.vel > 40 && Math.floor(world.time * 9) !== Math.floor((world.time - dt) * 9)) {
    addDust(world, h.x - (h.moveX || 0) * 6, h.y + 8, 1);
  }
  // Arcana «آتش کاوه»: moving leaves burning forge embers behind the hero.
  if (hasArcana(world, 'atash_kaveh')) {
    h._kavehFireTimer = Math.max(0, (h._kavehFireTimer || 0) - dt);
    if (h.vel > 35 && h._kavehFireTimer <= 0) {
      h._kavehFireTimer = 0.45;
      addFirePool(world, h.x - (h.moveX || 0) * 14, h.y - (h.moveY || 0) * 14, 26, 14, 2.0, false);
    }
  }

  updateWaves(world, dt, data, world.rng || Math.random);
  updateLandmarks(world, dt, data, world._saveRef || null);
  updateHazards(world, dt, data);
  updateCampaign(world, dt, data);
  if (world.over) return;
  updateAffixes(world, dt, data);
  updateEnemies(world, dt, data);
  updateWeapons(world, dt, data);
  updateProps(world, data);
  updateBullets(world, dt, data);
  updateFirePools(world, dt, data);
  updateEnemyFirePools(world, dt, data);
  updatePickups(world, dt, data);
  updateEffects(world, dt, data);
  wrapFarEntities(world, world.viewDiag || 735, world.rng || Math.random);

  world.shake = Math.max(0, world.shake - dt * 2.2);
  world.camKickX = (world.camKickX || 0) * Math.exp(-18 * dt);
  world.camKickY = (world.camKickY || 0) * Math.exp(-18 * dt);
  if (Math.abs(world.camKickX) < 0.05) world.camKickX = 0;
  if (Math.abs(world.camKickY) < 0.05) world.camKickY = 0;
  world.score += dt * 2; // survival time component

  // End of run: survived the full duration and killed the final boss (free play only; campaign resolves inside updateCampaign).
  if (!world.campaign && world.time >= world.waves.duration && world.bossKills >= world.waves.bosses.length) {
    if (world.modifiers?.endless) {
      if ((world.endlessLoop || 0) === 0) {
        world.endlessLoop = 1;
        world.nextEndlessBossAt = world.time + 300;
        emit(world, 'endlessWave', { loop: world.endlessLoop });
      }
    } else {
      world.over = true;
      world.won = true;
      emit(world, 'victory');
    }
  }
}

function updateFirePools(world, dt, data) {
  const pools = world.firePools;
  if (!pools || !pools.length) return;
  const rnd = world.rng || Math.random;
  let wp = 0;
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i];
    p.life -= dt;
    if (p.life <= 0) continue;
    p.tick = (p.tick || 0) - dt;
    if (p.tick <= 0) {
      p.tick = 0.3;
      for (const e of world.enemies) {
        if (e.dead) continue;
        const reach = p.r + e.r;
        if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 <= reach * reach) {
          damageEnemy(world, e, p.dmg, data, p.x, p.y, 18, { weight: 0.45 });
        }
      }
      if (rnd() < 0.65) addEmbers(world, p.x, p.y, 2, p.evolved ? '#f5c15d' : '#f97316');
    }
    pools[wp++] = p;
  }
  pools.length = wp;
}

function updateEnemyFirePools(world, dt, data) {
  const pools = world.enemyFirePools;
  if (!pools || !pools.length) return;
  const h = world.hero;
  let wp = 0;
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i];
    p.life -= dt;
    if (p.life <= 0) continue;
    p.tick = (p.tick || 0) - dt;
    if (p.tick <= 0) {
      p.tick = 0.6;
      const reach = (p.r || 22) + h.r * 0.8;
      if ((h.x - p.x) ** 2 + (h.y - p.y) ** 2 <= reach * reach) {
        hurtHero(world, p.dmg || 6, data, p.x, p.y, 'رد آتشین دیو');
      }
    }
    pools[wp++] = p;
  }
  pools.length = wp;
}

export function applyPassive(world, id, data = null) {
  if (!world?.hero || !id) return false;
  const passivesList = data?.upgrades?.passives || world?.upgrades?.passives || [];
  const pDef = Array.isArray(passivesList) ? passivesList.find((p) => p && p.id === id) : null;
  const maxLv = Math.max(1, Math.floor(Number(pDef?.maxLevel) || 5));
  const cur = Math.max(0, Math.floor(Number(world.hero.passives[id]) || 0));
  if (cur >= maxLv) return false;
  world.hero.passives[id] = cur + 1;
  if (id === 'max_hp') {
    const base = world.hero.baseMaxHp || world.hero.maxHp;
    const inc = base * (Number(pDef?.value) || 0.15);
    world.hero.maxHp += inc;
    world.hero.hp = Math.min(world.hero.maxHp, world.hero.hp + inc);
  }
  return true;
}

function evolutionList(data) {
  const raw = data?.evolutions;
  return Array.isArray(raw) ? raw : Array.isArray(raw?.evolutions) ? raw.evolutions : [];
}

function unionList(data) {
  const raw = data?.unions;
  return Array.isArray(raw) ? raw : Array.isArray(raw?.unions) ? raw.unions : [];
}

/** Return eligible cross-weapon Unions whose two source weapons are maxed or evolved. */
export function eligibleUnions(world, data) {
  const h = world?.hero;
  if (!h) return [];
  const out = [];
  for (const u of unionList(data)) {
    if (!u || !Array.isArray(u.sources) || u.sources.length !== 2) continue;
    if (h.weapons.some((w) => w.id === u.id)) continue;
    const ok = u.sources.every((srcId) => {
      const w = h.weapons.find((it) => it.id === srcId);
      const def = data?.weapons?.[srcId];
      return Boolean(w && def && (w.level >= def.maxLevel || w.evolved));
    });
    if (ok) out.push(u);
  }
  return out;
}

/** Fuse the two source weapons into one Union weapon slot. */
export function applyUnion(world, u, data) {
  const h = world?.hero;
  if (!h || !u) return false;
  const srcSet = new Set(u.sources || []);
  h.weapons = h.weapons.filter((w) => !srcSet.has(w.id));
  const rnd = world.rng || Math.random;
  h.weapons.push({
    id: u.id,
    level: 5,
    union: true,
    evolved: true,
    evolvedId: u.id,
    evolvedName: u.name,
    sources: [...(u.sources || [])],
    timer: 0,
    pulseTimer: 0,
    poolDropTimer: 0,
    angle: rnd() * Math.PI * 2,
    hitSet: new Set(),
    hitTimes: new Map(),
    limitBreak: 0,
    lbMods: { damageMult: 1, rangeMult: 1, cooldownMult: 1, extraCount: 0 },
  });
  if (Number(u.frontReduce) > 0) {
    h.shieldFront = Math.max(h.shieldFront || 0, Number(u.frontReduce));
  }
  burst(world, h.x, h.y, '#f5c15d', 28, 240);
  if (world.firstEvoTime === null || world.firstEvoTime === undefined) world.firstEvoTime = world.time;
  emit(world, 'evolution', { id: u.id, weaponId: u.id, name: u.name, union: true });
  return true;
}

const LB_LIMITS = Object.freeze({
  damageMax: 2.2,
  damageStep: 0.08,
  rangeMax: 1.6,
  rangeStep: 0.06,
  cooldownMin: 0.65,
  cooldownFactor: 0.96,
  countMax: 2,
});

const COUNT_LB_KINDS = new Set([
  'projectile-nearest',
  'projectile-aimed',
  'orbit',
  'spear-thrust',
  'lance-shield',
  'fire-ring',
  'twin-darts',
  'boomerang',
  'meteor-rain',
  'union-horizon-arrow',
  'union-phoenix',
  'union-turan-rain',
  'union-peyk-farrokh',
]);

function faNum(n) {
  return Number(n || 0).toLocaleString('fa-IR');
}

function faPct(ratio) {
  return `${Math.round(ratio).toLocaleString('fa-IR')}٪`;
}

export function levelTransitionText(cur, next, max) {
  const c = Math.max(0, Math.floor(Number(cur) || 0));
  const n = Math.max(1, Math.floor(Number(next) || c + 1));
  const m = Math.max(n, Math.floor(Number(max) || 5));
  if (c <= 0) return `جدید · سطح ${faNum(n)} از ${faNum(m)}`;
  if (n >= m) return `سطح ${faNum(c)} به ${faNum(n)} (کامل)`;
  return `سطح ${faNum(c)} به ${faNum(n)} از ${faNum(m)}`;
}

export function passiveProgressDesc(p, nextLv) {
  const stepVal = Number(p?.value) || 0;
  const baseDesc = p?.desc || '';
  if (stepVal <= 0) return baseDesc;
  const totalPct = Math.round(stepVal * Math.max(1, nextLv) * 100);
  return `${baseDesc} (مجموع: +${faPct(totalPct)})`;
}

export function weaponUpgradeDesc(def, curLv, nextLv) {
  const levels = Array.isArray(def?.levels) ? def.levels : null;
  if (!levels || curLv < 1 || nextLv > levels.length) {
    return `ارتقا به سطح ${faNum(nextLv)}`;
  }
  const a = levels[curLv - 1];
  const b = levels[nextLv - 1];
  if (!a || !b) return `ارتقا به سطح ${faNum(nextLv)}`;
  const parts = [];
  if (Number(b.damage) !== Number(a.damage) && Number.isFinite(Number(b.damage))) {
    parts.push(`آسیب ${faNum(a.damage)} به ${faNum(b.damage)}`);
  }
  if (Number(b.count) !== Number(a.count) && Number.isFinite(Number(b.count))) {
    parts.push(`شمار ${faNum(a.count)} به ${faNum(b.count)}`);
  }
  if (Number(b.pierce) !== Number(a.pierce) && Number.isFinite(Number(b.pierce))) {
    parts.push(`نفوذ ${faNum(a.pierce)} به ${faNum(b.pierce)}`);
  }
  const ar = a.range ?? a.radius;
  const br = b.range ?? b.radius;
  if (Number(br) !== Number(ar) && Number.isFinite(Number(br)) && parts.length < 3) {
    parts.push(`برد ${faNum(ar)} به ${faNum(br)}`);
  }
  if (Number(b.knockback) !== Number(a.knockback) && Number.isFinite(Number(b.knockback)) && parts.length < 2) {
    parts.push(`عقب‌زنی ${faNum(a.knockback)} به ${faNum(b.knockback)}`);
  }
  return parts.length ? parts.join(' · ') : `ارتقا به سطح ${faNum(nextLv)}`;
}

function applyLimitBreak(w, stat) {
  const lb = (w.lbMods ||= { damageMult: 1, rangeMult: 1, cooldownMult: 1, extraCount: 0 });
  if (stat === 'damage') {
    if (lb.damageMult >= LB_LIMITS.damageMax - 1e-6) return false;
    lb.damageMult = Math.min(LB_LIMITS.damageMax, Math.round((lb.damageMult + LB_LIMITS.damageStep) * 100) / 100);
  } else if (stat === 'range') {
    if (lb.rangeMult >= LB_LIMITS.rangeMax - 1e-6) return false;
    lb.rangeMult = Math.min(LB_LIMITS.rangeMax, Math.round((lb.rangeMult + LB_LIMITS.rangeStep) * 100) / 100);
  } else if (stat === 'cooldown') {
    if (lb.cooldownMult <= LB_LIMITS.cooldownMin + 1e-6) return false;
    lb.cooldownMult = Math.max(LB_LIMITS.cooldownMin, Math.round(lb.cooldownMult * LB_LIMITS.cooldownFactor * 1000) / 1000);
  } else if (stat === 'count') {
    if ((lb.extraCount || 0) >= LB_LIMITS.countMax) return false;
    lb.extraCount = Math.min(LB_LIMITS.countMax, (lb.extraCount || 0) + 1);
  } else {
    return false;
  }
  w.limitBreak = (w.limitBreak || 0) + 1;
  return true;
}

/**
 * If `choice` pairs with an already-owned weapon/passive to unlock a not-yet-evolved
 * evolution or cross-weapon Union, return { id, name, partnerName, label? }.
 */
export function evolutionHintForChoice(world, choice, data) {
  if (!world?.hero || !choice) return null;
  const h = world.hero;
  // Cross-weapon Union hint takes precedence when partner source is already owned.
  if (choice.type === 'weapon' || choice.type === 'new-weapon') {
    for (const u of unionList(data)) {
      if (!Array.isArray(u.sources) || !u.sources.includes(choice.id)) continue;
      if (h.weapons.some((w) => w.id === u.id)) continue;
      const partnerId = u.sources.find((s) => s !== choice.id);
      if (partnerId && h.weapons.some((w) => w.id === partnerId)) {
        const partnerDef = data?.weapons?.[partnerId];
        return { id: u.id, name: u.name, partnerName: partnerDef?.name || partnerId, label: 'جفت ترکیب' };
      }
    }
  }
  const evos = evolutionList(data);
  const revealAll = hasWorldRelic(world, 'mohre_rostam');
  for (const evo of evos) {
    const w = h.weapons.find((it) => it.id === evo.weapon);
    if (w?.evolved || w?.union) continue;
    if ((choice.type === 'weapon' || choice.type === 'new-weapon') && choice.id === evo.weapon) {
      if (revealAll || (h.passives?.[evo.passive] || 0) >= 1) {
        const pDef = data?.upgrades?.passives?.find((p) => p.id === evo.passive);
        return { id: evo.id, name: evo.name, partnerName: pDef?.name || evo.passive };
      }
    } else if (choice.type === 'passive' && choice.id === evo.passive) {
      if (revealAll || w) {
        const wDef = data?.weapons?.[evo.weapon];
        return { id: evo.id, name: evo.name, partnerName: wDef?.name || evo.weapon };
      }
    }
  }
  return null;
}

/** Build the 3 (or 4 with luck/arcana) offered choices for a level-up. */
export function rollChoices(world, data, rng = world.rng || Math.random) {
  const h = world.hero;
  const pool = [];
  const banished = world.banished instanceof Set ? world.banished : new Set();

  // Slot-0 priority: eligible cross-weapon Unions first, then single evolutions.
  const unionOffers = eligibleUnions(world, data)
    .filter((u) => !banished.has(u.id))
    .map((u) => ({
      type: 'union',
      id: u.id,
      name: u.name,
      desc: `${u.desc} (هر دو سلاح سطح ۵ حذف و در یک اسلات ادغام می‌شوند)`,
      sources: u.sources,
      levelText: 'ترکیب افسانه‌ای',
      weight: 120,
    }));

  const eligibleEvos = [];
  for (const evo of evolutionList(data)) {
    if (banished.has(evo.id) || banished.has(evo.weapon)) continue;
    const w = h.weapons.find((it) => it.id === evo.weapon);
    const def = data.weapons?.[evo.weapon];
    if (!w || !def || w.evolved || w.union) continue;
    if (w.level >= def.maxLevel && (h.passives[evo.passive] || 0) >= 1) {
      eligibleEvos.push({
        type: 'evolution',
        id: evo.id,
        weaponId: evo.weapon,
        name: evo.name,
        desc: evo.desc,
        levelText: 'تکامل افسانه‌ای',
        readyEvo: true,
        weight: 99,
      });
    }
  }

  const consumedSources = new Set();
  for (const w of h.weapons) {
    if (w.union && Array.isArray(w.sources)) {
      for (const s of w.sources) consumedSources.add(s);
    }
  }

  for (const w of h.weapons) {
    if (w.union || banished.has(w.id)) continue;
    const def = weaponDefFor(data, w.id);
    const maxLv = def?.maxLevel || 5;
    if (def && w.level < maxLv) {
      const nextLv = w.level + 1;
      pool.push({
        type: 'weapon',
        id: w.id,
        name: def.name,
        desc: weaponUpgradeDesc(def, w.level, nextLv),
        curLevel: w.level,
        nextLevel: nextLv,
        maxLevel: maxLv,
        levelText: levelTransitionText(w.level, nextLv, maxLv),
        weight: 4,
      });
    }
  }
  const owned = new Set(h.weapons.map((w) => w.id));
  const meleeOnly = world.weeklyRule === 'melee_only';
  const meleeSet = meleeOnly ? new Set(MELEE_WEAPONS) : null;
  const newWeapons = [];
  if (h.weapons.length < MAX_WEAPONS) {
    for (const id of Object.keys(data.weapons)) {
      if (meleeSet && !meleeSet.has(id)) continue;
      if (!owned.has(id) && !consumedSources.has(id) && !banished.has(id)) {
        const wDef = data.weapons[id];
        const maxLv = wDef.maxLevel || 5;
        newWeapons.push({
          type: 'new-weapon',
          id,
          name: wDef.name,
          desc: wDef.summary || 'سلاح جدید',
          curLevel: 0,
          nextLevel: 1,
          maxLevel: maxLv,
          levelText: levelTransitionText(0, 1, maxLv),
          weight: 2.5,
        });
      }
    }
    pool.push(...newWeapons);
  }
  const ownedPassiveCount = Object.values(h.passives || {}).filter((v) => Number(v) > 0).length;
  for (const p of data.upgrades.passives) {
    if (banished.has(p.id)) continue;
    const lv = Math.max(0, Math.floor(Number(h.passives[p.id]) || 0));
    const maxLv = Math.max(1, Math.floor(Number(p.maxLevel) || 5));
    if (lv >= maxLv) continue;
    if (lv === 0 && ownedPassiveCount >= MAX_PASSIVES) continue;
    const nextLv = lv + 1;
    pool.push({
      type: 'passive',
      id: p.id,
      name: p.name,
      desc: passiveProgressDesc(p, nextLv),
      curLevel: lv,
      nextLevel: nextLv,
      maxLevel: maxLv,
      levelText: levelTransitionText(lv, nextLv, maxLv),
      weight: lv > 0 ? 2.2 : 1.2,
    });
  }

  const luckBonus = Math.max(0, (heroMods(world, data).luck || 1) - 1);
  const luckFourth = luckBonus > 0 && rng() < Math.min(0.65, luckBonus * 0.75);
  const targetCount = hasArcana(world, 'kherad_bozorgmehr') || luckFourth ? 4 : 3;
  const out = [];
  const seenKeys = new Set();
  const pushUnique = (item) => {
    if (!item) return false;
    const key = `${item.type}:${item.id}`;
    if (seenKeys.has(key)) return false;
    seenKeys.add(key);
    out.push(item);
    return true;
  };
  const copy = pool.slice();
  if (unionOffers.length) {
    pushUnique(unionOffers[0]);
  } else if (eligibleEvos.length) {
    pushUnique(eligibleEvos[0]);
  }
  if (out.length < targetCount && h.weapons.length < 3 && newWeapons.length) {
    const pick = newWeapons[Math.floor(rng() * newWeapons.length)];
    pushUnique(pick);
    const idx = copy.indexOf(pick);
    if (idx >= 0) copy.splice(idx, 1);
  }
  while (out.length < targetCount && copy.length) {
    let total = 0;
    for (const c of copy) total += c.weight;
    let r = rng() * total;
    let pickIdx = 0;
    for (let i = 0; i < copy.length; i++) {
      r -= copy[i].weight;
      if (r <= 0) {
        pickIdx = i;
        break;
      }
    }
    pushUnique(copy.splice(pickIdx, 1)[0]);
  }

  // Limit Break (فرّ بی‌پایان): offer ONLY uncapped, unbanished stats whose text matches the real applied delta.
  if (out.length < targetCount) {
    const lbCandidates = [];
    for (const w of h.weapons) {
      if (banished.has(w.id)) continue;
      const def = weaponDefFor(data, w.id);
      if (!def || (!w.union && w.level < (def.maxLevel || 5))) continue;
      const lb = w.lbMods || { damageMult: 1, rangeMult: 1, cooldownMult: 1, extraCount: 0 };
      const label = w.evolvedName || def.name || w.id;
      const nextLb = (w.limitBreak || 0) + 1;
      const lbBadge = `فرّ +${faNum(nextLb)}`;
      if (lb.damageMult < LB_LIMITS.damageMax - 1e-6 && !banished.has(`${w.id}:damage`)) {
        const curPct = Math.round((lb.damageMult - 1) * 100);
        const nextPct = Math.round((Math.min(LB_LIMITS.damageMax, lb.damageMult + LB_LIMITS.damageStep) - 1) * 100);
        lbCandidates.push({
          type: 'limit-break', id: `${w.id}:damage`, weaponId: w.id, stat: 'damage', name: label,
          levelText: lbBadge,
          desc: `آسیب +۸٪ (+${faPct(curPct)} به +${faPct(nextPct)})`,
        });
      }
      if (lb.rangeMult < LB_LIMITS.rangeMax - 1e-6 && !banished.has(`${w.id}:range`)) {
        const curPct = Math.round((lb.rangeMult - 1) * 100);
        const nextPct = Math.round((Math.min(LB_LIMITS.rangeMax, lb.rangeMult + LB_LIMITS.rangeStep) - 1) * 100);
        lbCandidates.push({
          type: 'limit-break', id: `${w.id}:range`, weaponId: w.id, stat: 'range', name: label,
          levelText: lbBadge,
          desc: `برد +۶٪ (+${faPct(curPct)} به +${faPct(nextPct)})`,
        });
      }
      if (lb.cooldownMult > LB_LIMITS.cooldownMin + 1e-6 && !banished.has(`${w.id}:cooldown`)) {
        const curPct = Math.round((1 - lb.cooldownMult) * 100);
        const nextCd = Math.max(LB_LIMITS.cooldownMin, Math.round(lb.cooldownMult * LB_LIMITS.cooldownFactor * 1000) / 1000);
        const nextPct = Math.round((1 - nextCd) * 100);
        lbCandidates.push({
          type: 'limit-break', id: `${w.id}:cooldown`, weaponId: w.id, stat: 'cooldown', name: label,
          levelText: lbBadge,
          desc: `شتاب +۴٪ (+${faPct(curPct)} به +${faPct(nextPct)})`,
        });
      }
      if (
        COUNT_LB_KINDS.has(def.kind) &&
        (lb.extraCount || 0) < LB_LIMITS.countMax &&
        !banished.has(`${w.id}:count`)
      ) {
        lbCandidates.push({
          type: 'limit-break', id: `${w.id}:count`, weaponId: w.id, stat: 'count', name: label,
          levelText: lbBadge,
          desc: `+۱ پرتابه / پرنده (${faNum((lb.extraCount || 0) + 1)} از ${faNum(LB_LIMITS.countMax)})`,
        });
      }
    }
    while (out.length < targetCount && lbCandidates.length) {
      const idx = Math.floor(rng() * lbCandidates.length);
      const pick = lbCandidates.splice(idx, 1)[0];
      pushUnique(pick);
    }
  }

  // Consolation fallback when all weapons & passives hit their hard caps (never offer dead zero-effect cards).
  const fallbackCards = [
    { type: 'gold-bag', id: 'gold_bag', name: 'گنجینه‌ی سیمرغ', levelText: 'جایزه‌ی فوری', desc: '+۵۰ سکه‌ی فوری برای ارتقای دائمی' },
    { type: 'heal-flask', id: 'heal_flask', name: 'مرهم سیمرغ', levelText: 'جایزه‌ی فوری', desc: 'بازیابی ۳۰٪ از جان پهلوان' },
  ];
  for (const fb of fallbackCards) {
    if (out.length >= targetCount) break;
    pushUnique(fb);
  }

  for (const c of out) {
    if (c.type === 'evolution' || c.type === 'union' || c.type === 'limit-break') continue;
    const pair = evolutionHintForChoice(world, c, data);
    if (pair) {
      c.evoPair = pair;
      if (c.type === 'passive') {
        const evoMatch = evolutionList(data).find((ev) => ev.id === pair.id);
        const wOwned = evoMatch ? h.weapons.find((it) => it.id === evoMatch.weapon && !it.evolved && !it.union) : null;
        const wDef = evoMatch ? data.weapons?.[evoMatch.weapon] : null;
        if (wOwned && wDef && wOwned.level >= wDef.maxLevel) c.readyEvo = true;
      }
    }
  }
  return out;
}

export function applyChoice(world, choice, data) {
  const h = world.hero;
  if (choice.type === 'union') {
    const u = unionDefFor(data, choice.id);
    if (u) applyUnion(world, u, data);
  } else if (choice.type === 'limit-break') {
    const w = h.weapons.find((it) => it.id === choice.weaponId);
    if (w) applyLimitBreak(w, choice.stat);
  } else if (choice.type === 'evolution') {
    const evo = evolutionList(data).find((it) => it.id === choice.id);
    const w = evo ? h.weapons.find((it) => it.id === evo.weapon) : null;
    if (evo && w && !w.evolved) {
      w.evolved = true;
      w.evolvedId = evo.id;
      w.evolvedName = evo.name;
      w.evo = { ...(evo.stats || {}) };
      if (Number(w.evo.frontReduce) > 0) {
        h.shieldFront = Math.max(h.shieldFront || 0, Number(w.evo.frontReduce));
      }
      burst(world, h.x, h.y, '#f5c15d', 24, 230);
      if (world.firstEvoTime === null || world.firstEvoTime === undefined) world.firstEvoTime = world.time;
      emit(world, 'evolution', { id: evo.id, weaponId: evo.weapon, name: evo.name });
    }
  } else if (choice.type === 'weapon') {
    const w = h.weapons.find((it) => it.id === choice.id);
    const def = weaponDefFor(data, choice.id);
    const maxLv = def?.maxLevel || 5;
    if (w && w.level < maxLv) w.level++;
  } else if (choice.type === 'new-weapon') {
    addWeapon(world, choice.id, data?.weapons?.[choice.id] || null);
  } else if (choice.type === 'passive') {
    applyPassive(world, choice.id, data);
  } else if (choice.type === 'gold-bag') {
    const bonus = world.goldenHands ? 100 : 50;
    world.coins = (Number(world.coins) || 0) + bonus;
    emit(world, 'gold', { amount: bonus });
  } else if (choice.type === 'heal-flask') {
    const healAmt = Math.max(1, Math.round(h.maxHp * 0.3));
    h.hp = Math.min(h.maxHp, h.hp + healAmt);
    emit(world, 'heal', { amount: healAmt });
  }
  world.pendingLevelUps = Math.max(0, world.pendingLevelUps - 1);
}

/**
 * Spend one skip token to dismiss level-up choices for +20 consolation coins.
 */
export function skipChoice(world, coinBonus = 20) {
  if (!world || !((world.skips || 0) > 0)) return false;
  world.skips = Math.max(0, world.skips - 1);
  world.coins = (Number(world.coins) || 0) + Math.max(0, Math.floor(Number(coinBonus) || 0));
  world.pendingLevelUps = Math.max(0, (Number(world.pendingLevelUps) || 0) - 1);
  emit(world, 'skip', { coins: coinBonus });
  return true;
}

/**
 * Spend one banish token to exclude a choice id from future level-up & chest pools this run.
 */
export function banishChoice(world, choice) {
  if (!world || !choice?.id || choice.type === 'gold-bag' || choice.type === 'heal-flask' || !((world.banishes || 0) > 0)) return false;
  world.banishes = Math.max(0, world.banishes - 1);
  if (!(world.banished instanceof Set)) world.banished = new Set();
  world.banished.add(choice.id);
  world.pendingLevelUps = Math.max(0, (Number(world.pendingLevelUps) || 0) - 1);
  emit(world, 'banish', { id: choice.id });
  return true;
}

/**
 * Spend one reroll token (free meta runRerolls first, then consumable save rerolls)
 * to roll fresh level-up choices via world.rng. Returns null when none remain.
 */
export function rerollChoices(world, data, currentChoices = [], rng = world.rng || Math.random) {
  if (!world) return null;
  const metaLeft = Math.max(0, Number(world.runRerolls) || 0);
  const packLeft = Math.max(0, Number(world.rerolls) || 0);
  if (metaLeft <= 0 && packLeft <= 0) return null;
  if (metaLeft > 0) world.runRerolls = metaLeft - 1;
  else world.rerolls = packLeft - 1;
  const sig = (list) =>
    (Array.isArray(list) ? list : [])
      .map((c) => `${c.type}:${c.id}`)
      .sort()
      .join('|');
  const prevSig = sig(currentChoices);
  let next = rollChoices(world, data, rng);
  for (let attempt = 0; attempt < 5 && prevSig && sig(next) === prevSig; attempt++) {
    next = rollChoices(world, data, rng);
  }
  return next;
}
