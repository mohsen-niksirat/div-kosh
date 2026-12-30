// Pure DOM-free Weekly Challenge (zero server required).
// Seed and rotation come deterministically from the Saturday-first Persian week key.

import { dayKeyFromDate, weekKeyFor } from '../core/time.js';
import { seedFor } from './daily.js';
import { emptyFeather } from './economy.js';

export const WEEKLY_REWARD_COINS = 2500;

export const WEEKLY_RULES = Object.freeze([
  Object.freeze({ id: 'melee_only', name: 'فقط سلاح‌های سرد', desc: 'فقط گرز، نیزه، تبر، کمند و شلاق مجازند' }),
  Object.freeze({ id: 'no_arcana', name: 'بدون آرکانا', desc: 'متون شاهنامه در این دست خاموش است' }),
  Object.freeze({ id: 'fast_foes', name: 'دیوان تندرو', desc: 'سرعت دشمنان ۲۰٪ بیشتر است' }),
  Object.freeze({ id: 'high_stakes', name: 'نبرد پرخطر', desc: 'سکه و آسیب دشمن ۲۵٪ بیشتر است' }),
]);

export const MELEE_WEAPONS = Object.freeze([
  'mace', 'spear', 'lanceshield', 'kamand', 'kaveh_axe', 'wind_whip', 'mirror_shield', 'war_drum',
]);

const WEEKLY_HERO_POOL = Object.freeze([
  'rostam', 'sohrab', 'gordafarid', 'siavash', 'zal', 'arash', 'kaveh', 'esfandiyar', 'tahmineh', 'bijan', 'faramarz', 'bahram',
]);

const WEEKLY_STAGE_POOL = Object.freeze(['damavand', 'mazandaran', 'desert', 'glacier', 'damavand_peak']);

export function weeklyKey(date = new Date()) {
  return weekKeyFor(dayKeyFromDate(date));
}

/** Deterministic weekly challenge config for a given weekKey ('sat-YYYY-MM-DD'). */
export function getWeeklyChallenge(wk = weeklyKey()) {
  const key = String(wk || weeklyKey());
  const seed = seedFor(`weekly:${key}`);
  const hero = WEEKLY_HERO_POOL[seed % WEEKLY_HERO_POOL.length];
  const stage = WEEKLY_STAGE_POOL[(seed >>> 4) % WEEKLY_STAGE_POOL.length];
  const difficulty = 2 + ((seed >>> 8) % 3); // 2, 3, or 4
  const rule = WEEKLY_RULES[(seed >>> 12) % WEEKLY_RULES.length];
  return {
    weekKey: key,
    seed,
    hero,
    stage,
    difficulty,
    rule,
    rewardCoins: WEEKLY_REWARD_COINS,
    rewardFeathers: 1,
  };
}

/** Ensure save.weekly tracks the active week cleanly without losing history. */
export function ensureWeeklyState(save, wk = weeklyKey()) {
  if (!save || typeof save !== 'object') return null;
  const cur = save.weekly;
  if (cur && typeof cur === 'object' && cur.weekKey === wk) return cur;
  save.weekly = {
    weekKey: wk,
    bestTime: 0,
    bestKills: 0,
    cleared: false,
    rewardClaimed: false,
  };
  return save.weekly;
}

/** Apply a finished weekly challenge run; grants one-time coins + 1 feather on first clear. */
export function applyWeeklyRun(save, cfg, runWorld) {
  if (!save || !cfg || !runWorld) return { firstClear: false, rewardCoins: 0, featherGranted: false };
  const st = ensureWeeklyState(save, cfg.weekKey);
  st.bestTime = Math.max(Number(st.bestTime) || 0, Math.floor(Number(runWorld.time) || 0));
  st.bestKills = Math.max(Number(st.bestKills) || 0, Math.floor(Number(runWorld.kills) || 0));
  let firstClear = false;
  let rewardCoins = 0;
  let featherGranted = false;
  if (runWorld.won) {
    st.cleared = true;
    if (!st.rewardClaimed) {
      st.rewardClaimed = true;
      firstClear = true;
      rewardCoins = cfg.rewardCoins || WEEKLY_REWARD_COINS;
      save.coins = Math.floor(Number(save.coins) || 0) + rewardCoins;
      save.feathers = save.feathers && typeof save.feathers === 'object' ? save.feathers : {};
      const f = save.feathers[cfg.hero] && typeof save.feathers[cfg.hero] === 'object'
        ? save.feathers[cfg.hero]
        : emptyFeather();
      save.feathers[cfg.hero] = {
        ...f,
        count: Math.max(0, Math.floor(Number(f.count) || 0)) + 1,
        damage: Math.round(((Number(f.damage) || 0) + 0.01) * 1000) / 1000,
      };
      featherGranted = true;
    }
  }
  return { firstClear, rewardCoins, featherGranted, state: st };
}
