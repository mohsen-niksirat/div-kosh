// Treasure chest reward roller and applier (DOM-free).
// Supports 1 / 3 / 5 item tiers weighted by luck, boss tier guarantees,
// slot-0 evolution priority, virtual maxLevel capping, and coin fallbacks.

import { addWeapon, burst, emit, heroMods, unionDefFor, MAX_WEAPONS, MAX_PASSIVES } from './world.js';
import { applyPassive, eligibleUnions, applyUnion, levelTransitionText, passiveProgressDesc, weaponUpgradeDesc } from './step.js';

const DEFAULT_TIERS = [
  { count: 1, weight: 70, coins: 25, label: 'صندوقچه‌ی معمولی' },
  { count: 3, weight: 25, coins: 65, label: 'صندوقچه‌ی سیمین' },
  { count: 5, weight: 5, coins: 120, label: 'صندوقچه‌ی شاهی' },
];

function evolutionList(data) {
  const raw = data?.evolutions;
  return Array.isArray(raw) ? raw : Array.isArray(raw?.evolutions) ? raw.evolutions : [];
}

function pickTier(world, data, minCount = 0, rng = world.rng || Math.random) {
  const cfg = data?.chests;
  const rawTiers = Array.isArray(cfg?.tiers) && cfg.tiers.length ? cfg.tiers : DEFAULT_TIERS;
  const eligible = rawTiers.filter((t) => t.count >= minCount);
  const tiers = eligible.length ? eligible : [rawTiers[rawTiers.length - 1]];
  const luckLv = Math.max(0, (heroMods(world, data).luck - 1) / 0.1);
  const perLv = cfg?.luckWeightPerLevel || { 3: 5, 5: 2.5 };

  let total = 0;
  const weighted = tiers.map((t) => {
    const bonus = Number(perLv[String(t.count)]) || 0;
    const w = Math.max(0.1, (Number(t.weight) || 1) + bonus * luckLv);
    total += w;
    return { tier: t, w };
  });
  let r = rng() * total;
  for (const entry of weighted) {
    r -= entry.w;
    if (r <= 0) return entry.tier;
  }
  return weighted[weighted.length - 1].tier;
}

/**
 * Pure: roll a chest reward without mutating world state.
 * Tracks virtual weapon/passive levels so a 5-item chest never exceeds maxLevel.
 */
export function rollChestReward(world, data, opts = {}) {
  const rng = opts.rng || world.rng || Math.random;
  const minCount = Math.max(0, Math.floor(Number(opts.minCount) || 0));
  const tier = pickTier(world, data, minCount, rng);
  const h = world.hero;

  const vWeaponLv = new Map();
  const vEvolved = new Set();
  const vUnions = new Set();
  const vConsumed = new Set();
  for (const w of h.weapons || []) {
    if (w.union) {
      vUnions.add(w.id);
      for (const s of w.sources || []) vConsumed.add(s);
      continue;
    }
    vWeaponLv.set(w.id, w.level);
    if (w.evolved) vEvolved.add(w.id);
  }
  const vPassiveLv = { ...(h.passives || {}) };

  const items = [];
  const evos = evolutionList(data);

  // Slot 0: prioritize Union/Evolution ONLY at or after evolutionMinTime (default 200s).
  const evoMinTime = Number(data?.chests?.evolutionMinTime ?? 200);
  const allowEvo = opts.forceEvolution === true || (Number(world.time) || 0) >= evoMinTime;
  const uReady = allowEvo ? eligibleUnions(world, data) : [];
  if (uReady.length) {
    const u = uReady[0];
    items.push({ type: 'union', id: u.id, name: u.name, desc: u.desc, sources: u.sources });
    vUnions.add(u.id);
    for (const s of u.sources || []) {
      vWeaponLv.delete(s);
      vConsumed.add(s);
    }
  } else if (allowEvo) {
    for (const evo of evos) {
      const wDef = data?.weapons?.[evo.weapon];
      if (!wDef || !vWeaponLv.has(evo.weapon) || vEvolved.has(evo.weapon)) continue;
      if (vWeaponLv.get(evo.weapon) >= wDef.maxLevel && (vPassiveLv[evo.passive] || 0) >= 1) {
        vEvolved.add(evo.weapon);
        items.push({
          type: 'evolution',
          id: evo.id,
          weaponId: evo.weapon,
          name: evo.name,
          desc: evo.desc,
        });
        break;
      }
    }
  }

  const banished = world.banished instanceof Set ? world.banished : new Set();
  while (items.length < tier.count) {
    const pool = [];
    for (const [id, lv] of vWeaponLv.entries()) {
      if (banished.has(id)) continue;
      const def = data?.weapons?.[id];
      if (def && lv < def.maxLevel) {
        const nextLv = lv + 1;
        pool.push({
          type: 'weapon',
          id,
          name: def.name,
          desc: `${levelTransitionText(lv, nextLv, def.maxLevel)} · ${weaponUpgradeDesc(def, lv, nextLv)}`,
          weight: 3,
        });
      }
    }
    if (vWeaponLv.size + vUnions.size < MAX_WEAPONS) {
      for (const [id, def] of Object.entries(data?.weapons || {})) {
        if (!vWeaponLv.has(id) && !vConsumed.has(id) && !banished.has(id)) {
          pool.push({
            type: 'new-weapon',
            id,
            name: def.name,
            desc: `${levelTransitionText(0, 1, def.maxLevel || 5)} · ${def.summary || 'سلاح جدید'}`,
            weight: 2.5,
          });
        }
      }
    }
    const ownedPassives = Object.values(vPassiveLv).filter((v) => Number(v) > 0).length;
    for (const p of data?.upgrades?.passives || []) {
      if (banished.has(p.id)) continue;
      const lv = vPassiveLv[p.id] || 0;
      if (lv >= p.maxLevel) continue;
      if (lv === 0 && ownedPassives >= MAX_PASSIVES) continue;
      const nextLv = lv + 1;
      pool.push({
        type: 'passive',
        id: p.id,
        name: p.name,
        desc: `${levelTransitionText(lv, nextLv, p.maxLevel)} · ${passiveProgressDesc(p, nextLv)}`,
        weight: lv > 0 ? 2.2 : 1.2,
      });
    }

    if (!pool.length) {
      items.push({ type: 'coins', id: 'coins_bonus', amount: 25, name: 'کیسه‌ی سکه', desc: '+۲۵ سکه' });
      continue;
    }

    let total = 0;
    for (const c of pool) total += c.weight;
    let r = rng() * total;
    let chosen = pool[pool.length - 1];
    for (const c of pool) {
      r -= c.weight;
      if (r <= 0) {
        chosen = c;
        break;
      }
    }
    items.push({ type: chosen.type, id: chosen.id, name: chosen.name, desc: chosen.desc });
    if (chosen.type === 'weapon') vWeaponLv.set(chosen.id, vWeaponLv.get(chosen.id) + 1);
    else if (chosen.type === 'new-weapon') vWeaponLv.set(chosen.id, 1);
    else if (chosen.type === 'passive') vPassiveLv[chosen.id] = (vPassiveLv[chosen.id] || 0) + 1;
  }

  return {
    count: tier.count,
    tierLabel: tier.label,
    coins: Math.max(0, Math.floor(Number(tier.coins) || 25)),
    items,
  };
}

/** Apply a rolled chest reward onto `world`, consuming one queued chest entry. */
export function applyChestReward(world, reward, data) {
  if (!world || !reward) return;
  const h = world.hero;
  const coinMult = world.goldenHands ? 2 : 1;
  let totalCoins = (Number(reward.coins) || 0) * coinMult;

  for (const item of reward.items || []) {
    if (item.type === 'union') {
      const u = unionDefFor(data, item.id);
      if (u) applyUnion(world, u, data);
    } else if (item.type === 'evolution') {
      const evo = evolutionList(data).find((it) => it.id === item.id);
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
    } else if (item.type === 'weapon') {
      const def = data?.weapons?.[item.id];
      const w = h.weapons.find((it) => it.id === item.id);
      if (w && def && w.level < def.maxLevel) w.level++;
    } else if (item.type === 'new-weapon') {
      if (h.weapons.length < MAX_WEAPONS && !h.weapons.some((it) => it.id === item.id)) {
        addWeapon(world, item.id, data?.weapons?.[item.id] || null);
      }
    } else if (item.type === 'passive') {
      const pDef = data?.upgrades?.passives?.find((p) => p.id === item.id);
      const curLv = h.passives[item.id] || 0;
      if (pDef && curLv < pDef.maxLevel) applyPassive(world, item.id);
    } else if (item.type === 'coins') {
      totalCoins += (Number(item.amount) || 25) * coinMult;
    }
  }

  world.coins = (Number(world.coins) || 0) + totalCoins;
  world.pendingChests = Math.max(0, (Number(world.pendingChests) || 0) - 1);
  if (Array.isArray(world.pendingChestQueue) && world.pendingChestQueue.length) {
    world.pendingChestQueue.shift();
  }
}
