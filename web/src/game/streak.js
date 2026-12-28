// Daily streak + weekly reward: DOM-free core. Pure logic over a mutable `save` object.
//
// State lives on the save itself (save.streak, schema v2, defaults in core/time.js):
//   { current, best, lastDay, playedToday, claimedAt,
//     week: { weekKey, daysPlayed, claimed, days } }
//
// Weeks reset every Saturday 00:00 UTC (Persian week: sat-YYYY-MM-DD).
// Legacy Monday-based ISO week keys ('YYYY-MM-DD' without 'sat-' prefix) migrate
// cleanly without losing days that belong to the current Saturday week.

import { getDailyKey } from './daily.js';
import {
  shiftDayKey,
  dayDiff,
  satDayIndex,
  weekKeyFor,
  defaultStreak,
  normalizeStreak,
  cleanStreak,
  liveCurrent,
} from '../core/time.js';

export { defaultStreak, cleanStreak, liveCurrent };

/** Coins for reaching a chain length (any other length: 0). */
export const STREAK_REWARDS = Object.freeze({ 3: 20, 5: 40, 7: 80, 14: 150 });
/** Coins for the number of distinct days played in one week (any other count: 0). */
export const WEEKLY_REWARDS = Object.freeze({ 3: 60, 5: 120, 7: 250 });
export const STREAK_TIERS = Object.freeze([3, 5, 7, 14]);
export const WEEKLY_TIERS = Object.freeze([3, 5, 7]);

function num(v) {
  return Math.max(0, Number(v) || 0);
}

/** 'YYYY-MM-DD' (UTC): the streak day. Same scheme as the daily challenge. */
export function streakKey(date = new Date()) {
  return getDailyKey(date);
}

/** `key` moved by whole days (accepts bare 'YYYY-MM-DD' or 'sat-YYYY-MM-DD'). */
export function shiftKey(key, days) {
  return shiftDayKey(key, days);
}

export { dayDiff };

/** Persian Saturday-first weekday index (0=Shanbeh .. 6=Jomeh; -1 when invalid). */
export function weekdayIndex(key) {
  return satDayIndex(key);
}

/** 'sat-YYYY-MM-DD' of the Saturday starting the UTC week containing `key`. */
export function weekKey(key) {
  return weekKeyFor(key);
}

/**
 * Ensure save.streak is valid and describes `key`'s Saturday-anchored week.
 * Legacy non-'sat-' week keys migrate any matching days cleanly into the current week.
 * Chain counters (current/best/claimedAt) are never altered here.
 */
export function streakState(save, key = streakKey()) {
  if (!save || typeof save !== 'object') return null;
  const k = String(key);
  const st = (save.streak = normalizeStreak(
    save.streak && typeof save.streak === 'object' ? save.streak : defaultStreak(),
  ));
  const wk = weekKey(k);
  if (wk && st.week.weekKey !== wk) {
    const oldWk = st.week.weekKey;
    const isLegacy = typeof oldWk === 'string' && !oldWk.startsWith('sat-');
    if (isLegacy) {
      const keptDays = (Array.isArray(st.week.days) ? st.week.days : []).filter((d) => weekKeyFor(d) === wk);
      const count = Math.min(7, keptDays.length);
      st.week = {
        weekKey: wk,
        daysPlayed: count,
        claimed: Boolean(st.week.claimed && count >= 3),
        days: keptDays,
      };
    } else {
      st.week = { weekKey: wk, daysPlayed: 0, claimed: false, days: [] };
    }
  }
  if (st.lastDay !== k) st.playedToday = false;
  return st;
}

/** Apply a finished run to the streak for day `key`. */
export function applyRunToStreak(save, key = streakKey()) {
  const st = streakState(save, key);
  if (!st) return null;
  const k = String(key);
  if (st.lastDay !== k) {
    if (dayDiff(st.lastDay, k) === 1) {
      st.current += 1;
    } else {
      st.current = 1;
      st.claimedAt = 0;
    }
    st.lastDay = k;
    if (!Array.isArray(st.week.days)) st.week.days = [];
    if (!st.week.days.includes(k)) st.week.days.push(k);
    st.week.daysPlayed = Math.min(7, st.week.days.length);
  }
  st.playedToday = true;
  st.best = Math.max(st.best, st.current);
  return st;
}

/** Coins for a chain length (3->20, 5->40, 7->80, 14->150; else 0). */
export function rewardFor(streak) {
  return STREAK_REWARDS[Math.floor(num(streak))] || 0;
}

/** Coins for distinct days played in a week (3->60, 5->120, 7->250; else 0). */
export function weeklyReward(daysPlayed) {
  return WEEKLY_REWARDS[Math.floor(num(daysPlayed))] || 0;
}

/** First reward tier above `n`, or 0 when every tier is at or below it. */
export function nextTier(n, tiers = STREAK_TIERS) {
  const v = Math.floor(num(n));
  for (const t of tiers) if (t > v) return t;
  return 0;
}

function pendingStreakReward(st, key) {
  const cur = liveCurrent(st, key);
  if (cur < 3 || st.claimedAt >= cur) return 0;
  return rewardFor(cur);
}

/** Read-only: coins claimable now for the chain. */
export function streakClaimable(save, key = streakKey()) {
  const st = streakState(save, key);
  return st ? pendingStreakReward(st, key) : 0;
}

/** Read-only: coins claimable now for the week. */
export function weeklyClaimable(save, key = streakKey()) {
  const st = streakState(save, key);
  if (!st || st.week.claimed) return 0;
  return weeklyReward(st.week.daysPlayed);
}

/** Claim the chain's tier reward. */
export function claimStreak(save, key = streakKey()) {
  const st = streakState(save, key);
  if (!st) return 0;
  const reward = pendingStreakReward(st, key);
  if (reward <= 0) return 0;
  st.claimedAt = liveCurrent(st, key);
  save.coins = Math.floor(num(save.coins) + reward);
  return reward;
}

/** Claim this week's reward (3/5/7 distinct days played, Saturday-reset UTC week). */
export function claimWeekly(save, key = streakKey()) {
  const st = streakState(save, key);
  if (!st) return 0;
  const reward = weeklyReward(st.week.daysPlayed);
  if (reward <= 0 || st.week.claimed) return 0;
  st.week.claimed = true;
  save.coins = Math.floor(num(save.coins) + reward);
  return reward;
}
