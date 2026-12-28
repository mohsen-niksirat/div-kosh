// Database schema for the Telegram Serverless backend (SQLite via sdk/db).
// Keep in sync with docs/DESIGN.md §10. No foreign keys (platform rule).

import { table, integer, text, index, uniqueIndex } from 'sdk/db';

// One row per Telegram user. coins/stars are the player's wallets.
export const users = table('users', {
  tgId: integer('tg_id').primaryKey(), // Telegram user id (verified by init data)
  name: text('name'),
  coins: integer('coins').notNull().default(0),
  stars: integer('stars').notNull().default(0),
  meta: text('meta').notNull().default('{}'), // JSON: permanent upgrade levels + Star perks
  heroId: text('hero_id').notNull().default('rostam'),
  dailyKey: text('daily_key'), // last daily challenge key played
  bestScore: integer('best_score').notNull().default(0),
  bestTime: integer('best_time').notNull().default(0),
  totalKills: integer('total_kills').notNull().default(0),
  runs: integer('runs').notNull().default(0),
  createdAt: integer('created_at').notNull().default(0),
  updatedAt: integer('updated_at').notNull().default(0),
});

// Every finished run. Score is the server's own computed value, never the client's.
export const runs = table('runs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tgId: integer('tg_id').notNull(),
  score: integer('score').notNull(),
  kills: integer('kills').notNull(),
  time: integer('time_sec').notNull(),
  won: integer('won').notNull().default(0),
  bossKills: integer('boss_kills').notNull().default(0),
  coins: integer('coins').notNull().default(0),
  heroId: text('hero_id').notNull(),
  mode: text('mode').notNull().default('normal'), // normal | daily
  seed: integer('seed').notNull(),
  weekKey: text('week_key').notNull(), // Saturday-first Persian week (sat-YYYY-MM-DD)
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  userIdx: index('idx_runs_user').on(t.tgId, t.createdAt),
  scoreIdx: index('idx_runs_score').on(t.mode, t.weekKey, t.score),
  modeUserScoreIdx: index('idx_runs_mode_user_score').on(t.mode, t.tgId, t.score),
}));

// Star purchases that were paid and credited (uniqueIndex prevents concurrent double credit).
export const purchases = table('purchases', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tgId: integer('tg_id').notNull(),
  item: text('item').notNull(), // golden_hands | rerolls_pack | coin_pouch_small | coin_pouch_big
  stars: integer('stars').notNull(),
  tgPaymentChargeId: text('tg_charge_id'), // Telegram's charge id (unique per payment)
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  chargeIdx: uniqueIndex('uidx_purchases_charge').on(t.tgPaymentChargeId),
}));

// A run that has started but not ended yet: lets the server verify the duration
// and reject impossible scores (anti-cheat).
export const openRuns = table('open_runs', {
  token: text('token').primaryKey(), // random token handed to the client
  tgId: integer('tg_id').notNull(),
  seed: integer('seed').notNull(),
  heroId: text('hero_id').notNull(),
  mode: text('mode').notNull(),
  startedAt: integer('started_at').notNull(),
}, (t) => ({
  startedIdx: index('idx_open_runs_started').on(t.startedAt),
}));
