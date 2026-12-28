// Data access for users/runs/purchases/openRuns.
// Uses atomic SQL updates, onConflictDoNothing, and DELETE ... RETURNING so
// concurrent requests cannot double-spend coins, replay run tokens, or double-credit Stars.

import { db } from 'sdk';
import { eq, and, gte, lt, sql } from 'sdk/db';
import { users, runs, purchases, openRuns } from '../schema.js';
import { nowSec, weekKey, safeParseMeta } from './rules.js';

export { safeParseMeta as parseMeta };

export async function getOrCreateUser(u) {
  const tgId = Number(u.id);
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
  await db.insert(users).values(row).onConflictDoNothing({ target: users.tgId }).run();
  return (await db.select().from(users).where(eq(users.tgId, tgId)).get()) || row;
}

export async function updateProfile(tgId, patch) {
  await db.update(users).set({ ...patch, updatedAt: nowSec() }).where(eq(users.tgId, tgId)).run();
}

/** Atomic end-of-run profile increment (zero read-modify-write coin/stat race). */
export async function applyRunResult({ tgId, coinsDelta, score, seconds, kills }) {
  const t = nowSec();
  const rows = await db
    .update(users)
    .set({
      coins: sql`coins + ${coinsDelta}`,
      bestScore: sql`max(best_score, ${score})`,
      bestTime: sql`max(best_time, ${seconds})`,
      totalKills: sql`total_kills + ${kills}`,
      runs: sql`runs + 1`,
      updatedAt: t,
    })
    .where(eq(users.tgId, tgId))
    .returning()
    .run();
  return rows[0] || null;
}

/**
 * Atomic coin deduction for meta upgrades & hero unlocks.
 * Refuses with `{ ok: false, reason }` if insufficient coins or already maxed.
 * If a concurrent purchase raised the level past maxLevel, refunds deducted coins.
 */
export async function atomicMetaBuy({ tgId, itemId, price, maxLevel }) {
  const t = nowSec();
  const deducted = await db
    .update(users)
    .set({ coins: sql`coins - ${price}`, updatedAt: t })
    .where(and(eq(users.tgId, tgId), gte(users.coins, price)))
    .returning({ tgId: users.tgId, coins: users.coins, meta: users.meta })
    .run();
  if (!deducted.length) {
    return { ok: false, reason: 'INSUFFICIENT_COINS' };
  }
  const row = deducted[0];
  const meta = safeParseMeta(row.meta);
  const lv = Math.floor(Number(meta[itemId]) || 0);
  if (lv >= maxLevel) {
    await db
      .update(users)
      .set({ coins: sql`coins + ${price}`, updatedAt: nowSec() })
      .where(eq(users.tgId, tgId))
      .run();
    return { ok: false, reason: 'MAXED' };
  }
  meta[itemId] = lv + 1;
  await db
    .update(users)
    .set({ meta: JSON.stringify(meta), updatedAt: nowSec() })
    .where(eq(users.tgId, tgId))
    .run();
  return { ok: true, level: lv + 1, coins: row.coins, meta };
}

export async function openRun({ token, tgId, seed, heroId, mode }) {
  await db.insert(openRuns).values({ token, tgId, seed, heroId, mode, startedAt: nowSec() }).run();
}

/** Remove expired open runs so abandoned sessions never accumulate unboundedly. */
export async function pruneExpiredOpenRuns(now = nowSec(), ttlSec = 24 * 3600) {
  await db.delete(openRuns).where(lt(openRuns.startedAt, now - ttlSec)).run();
}

/** Atomically consume an open run token (single DELETE ... RETURNING). */
export async function consumeOpenRun(token) {
  if (!token) return null;
  const rows = await db.delete(openRuns).where(eq(openRuns.token, token)).returning().run();
  return rows[0] || null;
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

/** Leaderboard: best run per user for a scope ('weekly' | 'all') and mode ('normal' | 'daily'). */
export async function leaderboard({ scope = 'weekly', mode = 'normal', limit = 50 }) {
  const m = mode === 'daily' ? 'daily' : 'normal';
  const wk = weekKey();
  const cond = scope === 'weekly' ? and(eq(runs.mode, m), eq(runs.weekKey, wk)) : eq(runs.mode, m);
  return bestPerUser(cond).orderBy(sql`score DESC`).limit(limit).all();
}

export async function rankOf(tgId, { scope = 'weekly', mode = 'normal' } = {}) {
  const m = mode === 'daily' ? 'daily' : 'normal';
  const wk = weekKey();
  const cond = scope === 'weekly' ? and(eq(runs.mode, m), eq(runs.weekKey, wk)) : eq(runs.mode, m);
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

/**
 * Idempotent Star payment credit protected by uniqueIndex(uidx_purchases_charge).
 * Returns `{ credited: false }` if this chargeId was already recorded.
 */
export async function creditPurchaseAtomic({ tgId, firstName, item, stars, chargeId, kind, value }) {
  if (!chargeId) return { credited: false };
  await getOrCreateUser({ id: tgId, first_name: firstName });
  const inserted = await db
    .insert(purchases)
    .values({ tgId, item, stars, tgPaymentChargeId: chargeId, createdAt: nowSec() })
    .onConflictDoNothing({ target: purchases.tgPaymentChargeId })
    .returning({ id: purchases.id })
    .run();
  if (!inserted.length) return { credited: false };

  if (kind === 'coins') {
    await db
      .update(users)
      .set({ coins: sql`coins + ${value}`, stars: sql`stars + ${stars}`, updatedAt: nowSec() })
      .where(eq(users.tgId, tgId))
      .run();
    return { credited: true };
  }

  const u = await db.select().from(users).where(eq(users.tgId, tgId)).get();
  const meta = safeParseMeta(u?.meta);
  if (kind === 'golden_hands') {
    meta.golden_hands = 1;
  } else if (kind === 'rerolls') {
    meta.rerolls = (meta.rerolls || 0) + value;
  }
  await db
    .update(users)
    .set({ meta: JSON.stringify(meta), stars: sql`stars + ${stars}`, updatedAt: nowSec() })
    .where(eq(users.tgId, tgId))
    .run();
  return { credited: true, meta };
}
