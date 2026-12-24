// Data access for users/runs. Kept separate from endpoints so tests can drive it
// against a local SQLite adapter with the same queries. Columns are always
// qualified with their table because users and runs both have tg_id.

import { db } from 'sdk';
import { eq, and, sql } from 'sdk/db';
import { users, runs, purchases, openRuns } from '../schema.js';
import { nowSec, weekKey } from './rules.js';

export async function getOrCreateUser(u) {
  const tgId = Number(u.id);
  const existing = await db.select().from(users).where(eq(users.tgId, tgId)).get();
  if (existing) return existing;
  const t = nowSec();
  const row = {
    tgId,
    name: [u.first_name, u.last_name].filter(Boolean).join(' ').slice(0, 64) || null,
    coins: 0,
    stars: 0,
    meta: '{}',
    heroId: 'rostam',
    dailyKey: null,
    bestScore: 0,
    bestTime: 0,
    totalKills: 0,
    runs: 0,
    createdAt: t,
    updatedAt: t,
  };
  await db.insert(users).values(row).run();
  return row;
}

export async function updateProfile(tgId, patch) {
  await db.update(users).set({ ...patch, updatedAt: nowSec() }).where(eq(users.tgId, tgId)).run();
}

export async function openRun({ token, tgId, seed, heroId, mode }) {
  await db.insert(openRuns).values({ token, tgId, seed, heroId, mode, startedAt: nowSec() }).run();
}

export async function consumeOpenRun(token) {
  const row = await db.select().from(openRuns).where(eq(openRuns.token, token)).get();
  if (row) await db.delete(openRuns).where(eq(openRuns.token, token)).run();
  return row || null;
}

export async function insertRun(r) {
  await db.insert(runs).values({ ...r, weekKey: weekKey(), createdAt: nowSec() }).run();
}

const bestPerUser = (cond) =>
  db
    .select({ tgId: sql`runs.tg_id`.as('tgId'), score: sql`max(runs.score)`.as('score'), name: sql`users.name`.as('name') })
    .from(runs)
    .leftJoin(users, sql`users.tg_id = runs.tg_id`)
    .where(cond)
    .groupBy(sql`runs.tg_id`);

/** Leaderboard: best run per user for a scope ('weekly' | 'all') and mode. */
export async function leaderboard({ scope = 'weekly', mode = 'normal', limit = 50 }) {
  const wk = weekKey();
  const cond = scope === 'weekly' ? and(eq(runs.mode, mode), eq(runs.weekKey, wk)) : eq(runs.mode, mode);
  return bestPerUser(cond).orderBy(sql`score DESC`).limit(limit).all();
}

export async function rankOf(tgId, { scope = 'weekly', mode = 'normal' } = {}) {
  const wk = weekKey();
  const cond = scope === 'weekly' ? and(eq(runs.mode, mode), eq(runs.weekKey, wk)) : eq(runs.mode, mode);
  const best = await db.select({ s: sql`max(runs.score)`.as('s') }).from(runs).where(and(cond, eq(runs.tgId, tgId))).get();
  if (!best || best.s == null) return { rank: null, score: 0 };
  const higher = await db
    .select({ c: sql`count(*)`.as('c') })
    .from(bestPerUser(cond).as('bests'))
    .where(sql`bests.score > ${best.s}`)
    .get();
  return { rank: Number(higher.c) + 1, score: best.s };
}

export async function hasPurchase(chargeId) {
  if (!chargeId) return false;
  const r = await db.select({ id: purchases.id }).from(purchases).where(eq(purchases.tgPaymentChargeId, chargeId)).get();
  return !!r;
}

export async function recordPurchase({ tgId, item, stars, chargeId }) {
  await db.insert(purchases).values({ tgId, item, stars, tgPaymentChargeId: chargeId || null, createdAt: nowSec() }).run();
}
