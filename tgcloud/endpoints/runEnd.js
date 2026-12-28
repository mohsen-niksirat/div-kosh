// End a run: atomically consumes the run token, validates duration, caps kills/bossKills/score,
// applies server-authoritative golden_hands 2x coin bonus, and atomically updates profile stats.

import { EndpointError } from 'sdk';
import { consumeOpenRun, insertRun, applyRunResult, getOrCreateUser, parseMeta } from '../lib/db.js';
import { maxPlausibleScore, maxPlausibleKills, maxPlausibleBossKills, coinsForRun, nowSec } from '../lib/rules.js';

// Wave schedule mirrored from web/data/waves.json (edit both together).
const WAVES = {
  duration: 600,
  bosses: [{ time: 300 }, { time: 600 }],
  summon: { start: 600, cooldown: 14, count: 4 },
  minutes: [
    { t: 0, spawnEvery: 1.15, maxEnemies: 30 },
    { t: 45, spawnEvery: 0.85, maxEnemies: 55 },
    { t: 120, spawnEvery: 0.74, maxEnemies: 75 },
    { t: 180, spawnEvery: 0.68, maxEnemies: 80 },
    { t: 240, spawnEvery: 0.63, maxEnemies: 90 },
    { t: 330, spawnEvery: 0.6, maxEnemies: 100 },
    { t: 420, spawnEvery: 0.57, maxEnemies: 100 },
    { t: 510, spawnEvery: 0.54, maxEnemies: 100 },
  ],
};

export default async function runEnd(input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('not authorized', { code: 'NO_USER' });
  const open = await consumeOpenRun(String(input?.token || ''));
  if (!open || open.tgId !== Number(u.id)) throw new EndpointError('run not found', { code: 'NO_RUN' });

  const elapsed = nowSec() - open.startedAt;
  const claimed = Math.min(Math.max(0, Number(input?.seconds) || 0), 660);
  const seconds = Math.min(claimed, elapsed + 5);
  const rawKills = Math.max(0, Math.floor(Number(input?.kills) || 0));
  const rawBossKills = Math.max(0, Math.floor(Number(input?.bossKills) || 0));
  const maxKills = maxPlausibleKills({ seconds, waves: WAVES, mode: open.mode });
  const maxBosses = seconds >= 595 ? 2 : seconds >= 295 ? 1 : 0;
  const maxBossesFromWaves = maxPlausibleBossKills({ seconds, waves: WAVES });
  const bossCap = Math.min(maxBosses, maxBossesFromWaves);
  const kills = Math.min(rawKills, maxKills);
  const bossKills = Math.min(rawBossKills, bossCap);
  const won = seconds >= WAVES.duration && bossKills >= 2;

  const cap = maxPlausibleScore({ seconds, waves: WAVES, mode: open.mode });
  const claimedScore = Math.max(0, Math.floor(Number(input?.score) || 0));
  const score = Math.min(claimedScore, cap);
  const capped = claimedScore > cap || rawKills > maxKills || rawBossKills > bossCap;

  const user = await getOrCreateUser(u);
  const meta = parseMeta(user.meta);
  const goldenHands = Boolean(meta.golden_hands);
  const coins = coinsForRun({ kills, bossKills, won, goldenHands });

  await insertRun({
    tgId: open.tgId,
    score,
    kills,
    time: Math.floor(seconds),
    won: won ? 1 : 0,
    bossKills,
    coins,
    heroId: open.heroId,
    mode: open.mode,
    seed: open.seed,
  });
  await applyRunResult({
    tgId: open.tgId,
    coinsDelta: coins,
    score,
    seconds: Math.floor(seconds),
    kills,
  });

  return { ok: true, score, kills, bossKills, coins, capped, seconds, won, goldenHands };
}
