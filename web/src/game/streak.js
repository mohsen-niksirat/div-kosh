// Daily streak + weekly reward — DOM-free core. Pure logic over a mutable `save` object.
//
// State lives on the save itself (save.streak, schema v2 — defaults in core/save.js):
//   { current, best, lastDay, playedToday, claimedAt,
//     week: { weekKey, daysPlayed, claimed } }
//
//   const key = streakKey();              // 'YYYY-MM-DD' (UTC), same scheme as daily.js
//   applyRunToStreak(save, key);          // after a finished run: marks the day, extends the chain
//   claimStreak(save, key);               // tier reward (3/5/7/14 days), once per chain length
//   claimWeekly(save, key);               // weekly reward (3/5/7 days played), once per week
//
// A chain is "live" while its last day is today or yesterday: the day key is UTC, so the
// chain survives until the UTC day after the last play rolls over.

import { getDailyKey } from './daily.js';

const DAY_MS = 86400000;
const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Coins for reaching a chain length (any other length: 0). */
export const STREAK_REWARDS = Object.freeze({ 3: 20, 5: 40, 7: 80, 14: 150 });
/** Coins for the number of distinct days played in one week (any other count: 0). */
export const WEEKLY_REWARDS = Object.freeze({ 3: 60, 5: 120, 7: 250 });
export const STREAK_TIERS = Object.freeze([3, 5, 7, 14]);
export const WEEKLY_TIERS = Object.freeze([3, 5, 7]);

function num(v) {
  return Math.max(0, Number(v) || 0);
}

/** UTC midnight (ms) of a 'YYYY-MM-DD' key; NaN for anything that is not a day key. */
function utcOf(key) {
  if (typeof key !== 'string' || !KEY_RE.test(key)) return NaN;
  const [y, m, d] = key.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  return Number.isFinite(t) ? t : NaN;
}

function validKey(key) {
  return typeof key === 'string' && KEY_RE.test(key) ? key : null;
}

/** 'YYYY-MM-DD' (UTC) — the streak day. Same scheme as the daily challenge. */
export function streakKey(date = new Date()) {
  return getDailyKey(date);
}

/** `key` moved by whole days (negative allowed). An invalid key is returned unchanged. */
export function shiftKey(key, days) {
  const t = utcOf(key);
  if (!Number.isFinite(t)) return String(key);
  return getDailyKey(new Date(t + Math.trunc(Number(days) || 0) * DAY_MS));
}

/** Whole days from aKey to bKey (b − a). NaN when either key is invalid. */
export function dayDiff(aKey, bKey) {
  const a = utcOf(aKey);
  const b = utcOf(bKey);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / DAY_MS) : NaN;
}

/** 0 = Monday … 6 = Sunday for a day key; -1 when the key is invalid. */
export function weekdayIndex(key) {
  const t = utcOf(key);
  return Number.isFinite(t) ? (new Date(t).getUTCDay() + 6) % 7 : -1;
}

/** 'YYYY-MM-DD' of the Monday that starts the ISO week containing `key` (null when invalid). */
export function weekKey(key) {
  const t = utcOf(key);
  if (!Number.isFinite(t)) return null;
  return getDailyKey(new Date(t - weekdayIndex(key) * DAY_MS));
}

/** Fresh streak state with defaults (a new object every call — never shared between saves). */
export function defaultStreak() {
  return {
    current: 0,
    best: 0,
    lastDay: null,
    playedToday: false,
    // chain length at which the last tier reward was claimed; 0 = nothing claimed.
    // Reset when the chain breaks so a new chain can earn every tier again.
    claimedAt: 0,
    // days: 'YYYY-MM-DD' keys played this week (for the day dots); daysPlayed stays the count
    week: { weekKey: null, daysPlayed: 0, claimed: false, days: [] },
  };
}

/**
 * Normalize a streak object in place (the object identity is kept, so references held by a
 * renderer stay valid). Garbage becomes defaults; numbers are non-negative integers;
 * unknown keys are kept. Mutates and returns `st`.
 */
function normalizeStreak(st) {
  const s = st && typeof st === 'object' ? st : {};
  const current = Math.floor(num(s.current));
  s.current = current;
  s.best = Math.max(current, Math.floor(num(s.best)));
  s.lastDay = validKey(s.lastDay);
  s.playedToday = Boolean(s.playedToday);
  s.claimedAt = Math.floor(num(s.claimedAt));
  const w = s.week && typeof s.week === 'object' ? s.week : {};
  // distinct valid day keys; the stored count is the floor (older saves have no list)
  const days = [...new Set((Array.isArray(w.days) ? w.days : []).filter(validKey))];
  w.weekKey = validKey(w.weekKey);
  w.daysPlayed = Math.min(7, Math.max(Math.floor(num(w.daysPlayed)), days.length));
  w.claimed = Boolean(w.claimed);
  w.days = days;
  s.week = w;
  return s;
}

/** Pure: validated copy of stored streak data without losing fields (unknown keys are kept). */
export function cleanStreak(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return normalizeStreak({ ...s, week: { ...(s.week && typeof s.week === 'object' ? s.week : {}) } });
}

/**
 * Ensure save.streak is valid and describes `key`'s week. A new ISO week resets the
 * weekly counter; a day other than `key` means "not played today" until a run is applied.
 * Chain counters (current/best/claimedAt) are never touched here — only a run can change
 * them. Mutates and returns save.streak.
 */
export function streakState(save, key = streakKey()) {
  if (!save || typeof save !== 'object') return null;
  const k = String(key);
  // normalize in place so the object a renderer holds stays the live state
  const st = (save.streak = normalizeStreak(
    save.streak && typeof save.streak === 'object' ? save.streak : defaultStreak(),
  ));
  const wk = weekKey(k);
  if (wk && st.week.weekKey !== wk) {
    st.week = { weekKey: wk, daysPlayed: 0, claimed: false, days: [] };
  }
  if (st.lastDay !== k) st.playedToday = false;
  return st;
}

/**
 * Chain length as of `key`: the stored value when the last played day is today or yesterday
 * (the chain can still be extended), otherwise 0 (broken, or never started).
 */
export function liveCurrent(streak, key = streakKey()) {
  const st = streak && typeof streak === 'object' ? streak : {};
  const d = dayDiff(st.lastDay, key);
  return d === 0 || d === 1 ? Math.floor(num(st.current)) : 0;
}

/**
 * Apply a finished run to the streak for day `key`.
 *  - lastDay === yesterday → current += 1;  lastDay === today → chain unchanged;
 *    anything else (first day or a gap) → current = 1 and claimedAt resets.
 *  - best keeps the longest chain; lastDay becomes the day; the day counts as played.
 *  - daysPlayed counts distinct days of the week (a second run on the same day adds nothing).
 * Mutates save.streak and returns it.
 */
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

/** Coins for a chain length (3→20, 5→40, 7→80, 14→150; else 0). */
export function rewardFor(streak) {
  return STREAK_REWARDS[Math.floor(num(streak))] || 0;
}

/** Coins for distinct days played in a week (3→60, 5→120, 7→250; else 0). */
export function weeklyReward(daysPlayed) {
  return WEEKLY_REWARDS[Math.floor(num(daysPlayed))] || 0;
}

/** First reward tier above `n`, or 0 when every tier is at or below it. */
export function nextTier(n, tiers = STREAK_TIERS) {
  const v = Math.floor(num(n));
  for (const t of tiers) if (t > v) return t;
  return 0;
}

/** Reward the live chain could still claim; 0 when there is nothing to claim. */
function pendingStreakReward(st, key) {
  const cur = liveCurrent(st, key);
  if (cur < 3 || st.claimedAt >= cur) return 0;
  return rewardFor(cur);
}

/** Read-only: coins claimable now for the chain (0 = not eligible or already claimed). */
export function streakClaimable(save, key = streakKey()) {
  const st = streakState(save, key);
  return st ? pendingStreakReward(st, key) : 0;
}

/** Read-only: coins claimable now for the week (0 = not eligible or already claimed). */
export function weeklyClaimable(save, key = streakKey()) {
  const st = streakState(save, key);
  if (!st || st.week.claimed) return 0;
  return weeklyReward(st.week.daysPlayed);
}

/**
 * Claim the chain's tier reward: only for a live chain of 3+ days whose current length
 * has not been paid yet (save.streak.claimedAt remembers the paid length). Adds the coins
 * and returns the reward, or 0 when there is nothing to claim.
 */
export function claimStreak(save, key = streakKey()) {
  const st = streakState(save, key);
  if (!st) return 0;
  const reward = pendingStreakReward(st, key);
  if (reward <= 0) return 0;
  st.claimedAt = liveCurrent(st, key);
  save.coins = Math.floor(num(save.coins) + reward);
  return reward;
}

/**
 * Claim this week's reward (3/5/7 distinct days played). Paid at most once per week
 * (save.streak.week.claimed). Adds the coins and returns the reward, or 0.
 */
export function claimWeekly(save, key = streakKey()) {
  const st = streakState(save, key);
  if (!st) return 0;
  const reward = weeklyReward(st.week.daysPlayed);
  if (reward <= 0 || st.week.claimed) return 0;
  st.week.claimed = true;
  save.coins = Math.floor(num(save.coins) + reward);
  return reward;
}
