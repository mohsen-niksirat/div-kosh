// Pure DOM-free Stage 2 economy, difficulty ladder, unlock gates, and Simorgh feathers.
// Single source of truth shared by save.js, world.js, waves.js, ui.js, main.js, and tests.

export const FEATHER_COST = 5000;

export const FEATHER_BOOSTS = Object.freeze([
  Object.freeze({ stat: 'maxHp', amount: 1, label: '+۱ جان' }),
  Object.freeze({ stat: 'damage', amount: 0.01, label: '+۱٪ آسیب' }),
  Object.freeze({ stat: 'speed', amount: 0.01, label: '+۱٪ سرعت' }),
  Object.freeze({ stat: 'armor', amount: 0.1, label: '+۰٫۱ زره' }),
  Object.freeze({ stat: 'recovery', amount: 0.1, label: '+۰٫۱ بازیابی' }),
]);

export const STAGE_DIFFICULTIES = Object.freeze([
  Object.freeze({ level: 1, label: 'درجه‌ی ۱', enemyMult: 1.0, rewardMult: 1.0, bonusPct: 0 }),
  Object.freeze({ level: 2, label: 'درجه‌ی ۲', enemyMult: 1.2, rewardMult: 1.25, bonusPct: 25 }),
  Object.freeze({ level: 3, label: 'درجه‌ی ۳', enemyMult: 1.55, rewardMult: 1.6, bonusPct: 60 }),
  Object.freeze({ level: 4, label: 'درجه‌ی ۴', enemyMult: 2.0, rewardMult: 2.0, bonusPct: 100 }),
  Object.freeze({ level: 5, label: 'درجه‌ی ۵', enemyMult: 2.6, rewardMult: 2.5, bonusPct: 150 }),
]);

const DEFAULT_MULT_BY_MAX = Object.freeze({
  1: [1],
  2: [1, 5],
  3: [1, 4, 9],
  5: [1, 3, 6, 10, 15],
});

/** Exact coin cost to purchase rank `nextLvIndex` (0-indexed: 0 = first rank). */
export function metaUpgradeCost(u, levelIndex = 0) {
  if (!u || typeof u !== 'object') return 0;
  const lv = Math.max(0, Math.floor(Number(levelIndex) || 0));
  const maxLv = Math.max(1, Math.floor(Number(u.maxLevel) || 1));
  if (lv >= maxLv) return 0;
  const base = Math.max(0, Number(u.baseCost) || 0);
  if (Array.isArray(u.costMultipliers) && u.costMultipliers.length > lv) {
    return Math.round(base * (Number(u.costMultipliers[lv]) || 1));
  }
  const preset = DEFAULT_MULT_BY_MAX[maxLv];
  if (preset && preset.length > lv && (Number(u.costGrowth) || 1) === 1 && !u.fixedCost) {
    return Math.round(base * preset[lv]);
  }
  return Math.round(base * Math.pow(Number(u.costGrowth) || 1, lv));
}

/** Total coin cost across all ranks of one upgrade line. */
export function metaLineTotalCost(u) {
  if (!u || typeof u !== 'object') return 0;
  const maxLv = Math.max(1, Math.floor(Number(u.maxLevel) || 1));
  let sum = 0;
  for (let k = 0; k < maxLv; k++) sum += metaUpgradeCost(u, k);
  return sum;
}

/** Aggregate gameplay shop stats (excluding hero unlocks). */
export function computeMetaTotals(data) {
  const list = Array.isArray(data?.meta?.upgrades) ? data.meta.upgrades : [];
  let gameplayLines = 0;
  let gameplayRanks = 0;
  let gameplayCoins = 0;
  let unlockLines = 0;
  let unlockCoins = 0;
  for (const u of list) {
    if (!u || typeof u.id !== 'string') continue;
    const total = metaLineTotalCost(u);
    if (u.id.startsWith('unlock_')) {
      unlockLines++;
      unlockCoins += total;
    } else {
      gameplayLines++;
      gameplayRanks += Math.max(1, Math.floor(Number(u.maxLevel) || 1));
      gameplayCoins += total;
    }
  }
  return {
    gameplayLines,
    gameplayRanks,
    gameplayCoins,
    unlockLines,
    unlockCoins,
    totalCoins: gameplayCoins + unlockCoins,
  };
}

/** Pure: check whether a meta upgrade line is unlocked (existing purchases always stay open). */
export function isMetaUnlocked(save, u) {
  if (!u || typeof u.id !== 'string') return false;
  if ((Number(save?.meta?.[u.id]) || 0) > 0) return true;
  if (!u.unlockAchievement) return true;
  return Boolean(save?.achievements?.[u.unlockAchievement] === true);
}

/** Pure: difficulty config for 1..5 (clamped). */
export function difficultyDef(level = 1) {
  const n = Math.max(1, Math.min(5, Math.floor(Number(level) || 1)));
  return STAGE_DIFFICULTIES[n - 1];
}

/**
 * Stage 4 linear difficulty ramp: D1 stays 1.0. D2..D5 start at max(1.0, 0.5 * enemyMult)
 * at t=0 and ramp linearly to full enemyMult at minute 5 (300s), then remain flat.
 * Rewards always stay full from t=0.
 */
export function difficultyEnemyMultAt(diffOrLevel = 1, timeSec = 0) {
  const diff = typeof diffOrLevel === 'object' && diffOrLevel ? diffOrLevel : difficultyDef(diffOrLevel);
  const full = Math.max(1, Number(diff.enemyMult) || 1);
  if (full <= 1) return 1;
  const start = Math.max(1, full * 0.5);
  const ramp = Math.min(1, Math.max(0, (Number(timeSec) || 0) / 300));
  return start + (full - start) * ramp;
}

/** Pure: difficulty 1 is always open; d >= 2 opens after clearing d - 1 on that stage. */
export function isDifficultyUnlocked(save, stageId, level = 1) {
  const n = Math.max(1, Math.min(5, Math.floor(Number(level) || 1)));
  if (n <= 1) return true;
  const cleared = Math.max(0, Math.floor(Number(save?.stageClears?.[stageId]) || 0));
  return cleared >= n - 1;
}

/** Pure: default zero feather record for one hero. */
export function emptyFeather() {
  return { count: 0, maxHp: 0, damage: 0, speed: 0, armor: 0, recovery: 0 };
}

/** Pure: roll one permanent Simorgh feather micro-boost. */
export function rollFeatherBoost(rng = Math.random) {
  const idx = Math.min(FEATHER_BOOSTS.length - 1, Math.max(0, Math.floor(rng() * FEATHER_BOOSTS.length)));
  return FEATHER_BOOSTS[idx];
}

/** Escalating Simorgh feather cost: 5000 * (1 + 0.5 * n) where n = feathers already owned by hero. */
export function simorghFeatherCost(save, heroId) {
  const n = Math.max(0, Math.floor(Number(save?.feathers?.[heroId]?.count) || 0));
  return Math.round(FEATHER_COST * (1 + 0.5 * n));
}

/** Spend escalating coins to grant one permanent Simorgh feather boost to `heroId`. */
export function buySimorghFeather(save, heroId, rng = Math.random) {
  if (!save || typeof save !== 'object' || typeof heroId !== 'string' || !heroId) return null;
  const cost = simorghFeatherCost(save, heroId);
  const coins = Math.floor(Number(save.coins) || 0);
  if (coins < cost) return null;
  const boost = rollFeatherBoost(rng);
  save.coins = coins - cost;
  if (!save.feathers || typeof save.feathers !== 'object' || Array.isArray(save.feathers)) {
    save.feathers = {};
  }
  const cur = save.feathers[heroId] && typeof save.feathers[heroId] === 'object'
    ? save.feathers[heroId]
    : emptyFeather();
  const next = {
    count: Math.max(0, Math.floor(Number(cur.count) || 0)) + 1,
    maxHp: Math.round(((Number(cur.maxHp) || 0) + (boost.stat === 'maxHp' ? boost.amount : 0)) * 100) / 100,
    damage: Math.round(((Number(cur.damage) || 0) + (boost.stat === 'damage' ? boost.amount : 0)) * 1000) / 1000,
    speed: Math.round(((Number(cur.speed) || 0) + (boost.stat === 'speed' ? boost.amount : 0)) * 1000) / 1000,
    armor: Math.round(((Number(cur.armor) || 0) + (boost.stat === 'armor' ? boost.amount : 0)) * 100) / 100,
    recovery: Math.round(((Number(cur.recovery) || 0) + (boost.stat === 'recovery' ? boost.amount : 0)) * 100) / 100,
  };
  save.feathers[heroId] = next;
  return { heroId, boost, feather: next, cost };
}
