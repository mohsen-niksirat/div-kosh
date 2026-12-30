// Daily quests — DOM-free core. Pure logic over a mutable `save` object.
//
// State lives on the save itself (save.quests) so core/save.js's JSON round-trip
// keeps it without any change to that module. Templates come from web/data/quests.json;
// this module never fetches them — the caller passes the parsed object.
//
//   const key = questKey();                       // 'YYYY-MM-DD' (UTC), same as daily.js
//   const st = questState(save, key, data);        // creates/resets save.quests for the day
//   applyRun(save, makeRun(world, coinsEarned), key) // progress = best run of the day
//   claim(save, 'kill_150', key)                  // once per quest per day

import { getDailyKey, seedFor } from './daily.js';

export const QUEST_COUNT = 3;
export const QUEST_METRICS = Object.freeze(['kills', 'time', 'level', 'wins', 'bossKills', 'coins', 'landmarks']);

/** 'YYYY-MM-DD' (UTC) — the quest day. Same scheme as the daily challenge. */
export function questKey(date = new Date()) {
  return getDailyKey(date);
}

/** Fallback templates, used only if quests.json is missing or malformed. */
const FALLBACK = Object.freeze([
  { id: 'kill_150', desc: 'کشتن ۱۵۰ دیو', goal: 150, metric: 'kills', reward: 40 },
  { id: 'survive_300', desc: '۵ دقیقه زنده ماندن', goal: 300, metric: 'time', reward: 50 },
  { id: 'reach_level8', desc: 'رسیدن به سطح ۸', goal: 8, metric: 'level', reward: 45 },
  { id: 'win_run', desc: 'پیروزی در یک نبرد', goal: 1, metric: 'wins', reward: 120 },
  { id: 'boss_1', desc: 'کشتن یک باس', goal: 1, metric: 'bossKills', reward: 80 },
  { id: 'coins_200', desc: 'جمع کردن ۲۰۰ سکه', goal: 200, metric: 'coins', reward: 50 },
]);

/** Validated template list in file order; malformed or duplicate entries are dropped. */
export function cleanTemplates(data) {
  const list = Array.isArray(data) ? data : data?.templates;
  const out = [];
  const seen = new Set();
  for (const t of Array.isArray(list) ? list : []) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || seen.has(t.id)) continue;
    if (!QUEST_METRICS.includes(t.metric)) continue;
    const goal = Number(t.goal);
    const reward = Number(t.reward);
    if (!(goal > 0) || !(reward > 0)) continue;
    out.push({
      id: t.id,
      desc: String(t.desc ?? t.id),
      goal: Math.floor(goal),
      metric: t.metric,
      reward: Math.floor(reward),
    });
    seen.add(t.id);
  }
  return out;
}

/**
 * The day's 3 quests, chosen deterministically from the key (seeded by the same
 * FNV hash the daily challenge uses). Same key → same ids, in a stable order.
 * Returns fresh objects with progress/claimed fields so callers can store them directly.
 */
export function pickQuests(key, data) {
  const templates = cleanTemplates(data);
  const list = templates.length ? templates : FALLBACK.map((t) => ({ ...t }));
  const n = list.length;
  const count = Math.min(QUEST_COUNT, n);
  const k = String(key);
  const picked = [];
  const used = new Set();
  // each slot has its own hash of the key; on a collision the slot advances deterministically
  for (let slot = 0; slot < count; slot++) {
    for (let bump = 0; bump < n; bump++) {
      const idx = seedFor(`${k}:${slot}:${bump}`) % n;
      if (used.has(idx)) continue;
      used.add(idx);
      picked.push({ ...list[idx] });
      break;
    }
  }
  return picked;
}

/**
 * Ensure save.quests describes `key`. Resets to a fresh list when the day differs
 * (or the stored state is malformed); otherwise returns the stored state untouched
 * so progress and claims made earlier today survive. Mutates and returns save.quests.
 */
export function questState(save, key, data) {
  if (!save || typeof save !== 'object') return null;
  const k = String(key || questKey());
  const cur = save.quests;
  if (isStateFor(cur, k)) return cur;
  save.quests = {
    key: k,
    list: pickQuests(k, data).map((t) => ({ ...t, progress: 0, claimed: false })),
    claimedToday: 0,
  };
  return save.quests;
}

function isStateFor(st, key) {
  return (
    st &&
    typeof st === 'object' &&
    st.key === key &&
    Array.isArray(st.list) &&
    st.list.length > 0 &&
    st.list.every((q) => q && typeof q.id === 'string' && Number.isFinite(q.progress) && q.goal > 0)
  );
}

function entry(st, id) {
  return st?.list?.find((q) => q.id === id) || null;
}

/** Metric value of a finished run for one quest metric. `run` may be a makeRun() record. */
function runMetric(run, metric) {
  const r = run || {};
  const num = (v) => Math.max(0, Number(v) || 0);
  switch (metric) {
    case 'kills':
      return Math.floor(num(r.kills));
    case 'time':
      return num(r.time);
    case 'level':
      return Math.max(1, Math.floor(num(r.level)));
    case 'wins':
      return r.won ? 1 : 0;
    case 'bossKills':
      return Math.floor(num(r.bossKills));
    case 'coins':
      return Math.floor(num(r.coins));
    case 'landmarks':
      return Math.floor(num(r.landmarksFound));
    default:
      return 0;
  }
}

function runLevel(run) {
  return Math.max(1, Math.floor(Number(run?.hero?.level ?? run?.level) || 1));
}

/**
 * Apply a finished run to today's quests. 'wins' accumulates across runs of the day;
 * every other metric keeps the best (max) value seen today. Progress never exceeds the
 * goal and a claimed quest is left alone. Returns the ids that became complete with
 * this run (were incomplete before, complete now).
 */
export function applyRun(save, run, key, data) {
  const st = questState(save, key, data);
  if (!st) return [];
  const newly = [];
  for (const q of st.list) {
    if (q.claimed || q.progress >= q.goal) continue;
    const value = q.metric === 'level' ? runLevel(run) : runMetric(run, q.metric);
    q.progress = q.metric === 'wins' ? Math.min(q.goal, q.progress + value) : Math.min(q.goal, Math.max(q.progress, value));
    if (q.progress >= q.goal) newly.push(q.id);
  }
  return newly;
}

export const DAILY_BONUS_COINS = 300;

/**
 * Claim a completed, unclaimed quest: adds its reward to save.coins and marks it
 * claimed. When all quests of the day are claimed, also awards a bonus chest +
 * coins once per day. Returns the reward (including bonus when triggered), or 0.
 */
export function claim(save, id, key, data) {
  const st = questState(save, key, data);
  const q = entry(st, id);
  if (!q || q.claimed || q.progress < q.goal) return 0;
  q.claimed = true;
  st.claimedToday = (Number(st.claimedToday) || 0) + 1;
  let total = q.reward;
  if (st.claimedToday >= st.list.length && !st.bonusClaimed) {
    st.bonusClaimed = true;
    const bonus = Math.max(0, Math.floor(Number(data?.allClearBonusCoins) || DAILY_BONUS_COINS));
    total += bonus;
    save.bonusChests = Math.min(100, Math.floor(Number(save.bonusChests) || 0) + 1);
  }
  save.coins = Math.floor((Number(save.coins) || 0) + total);
  return total;
}

/** Read-only helpers for renderers. */
export function isComplete(q) {
  return !!q && q.progress >= q.goal;
}

export function claimable(save, id, key, data) {
  const q = entry(questState(save, key, data), id);
  return !!q && !q.claimed && q.progress >= q.goal;
}
