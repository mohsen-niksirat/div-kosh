// Start a run: validates hero ownership (with daily featured hero loan), prunes expired
// open runs, issues a seed + token, and records start time.

import { EndpointError } from 'sdk';
import { openRun, pruneExpiredOpenRuns, getOrCreateUser, parseMeta } from '../lib/db.js';
import { randomToken, dayKey, seedFor } from '../lib/rules.js';
import { HERO_UNLOCK_COSTS, dailyHeroFor } from '../lib/catalog.js';

export default async function runStart(input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('not authorized', { code: 'NO_USER' });
  await pruneExpiredOpenRuns();

  const mode = input?.mode === 'daily' ? 'daily' : 'normal';
  const today = dayKey();
  const featuredHero = dailyHeroFor(today);
  const requested = typeof input?.heroId === 'string' && input.heroId in HERO_UNLOCK_COSTS ? input.heroId : 'rostam';
  const heroId = mode === 'daily' ? featuredHero : requested;

  const user = await getOrCreateUser(u);
  const meta = parseMeta(user.meta);
  const isFree = HERO_UNLOCK_COSTS[heroId] === 0;
  const isDailyLoan = mode === 'daily' && heroId === featuredHero;
  const ownsHero = isFree || isDailyLoan || Boolean(meta[`unlock_${heroId}`]);
  if (!ownsHero) {
    throw new EndpointError('hero locked', { code: 'HERO_LOCKED' });
  }

  const token = randomToken();
  const seed = mode === 'daily' ? seedFor(today) : seedFor(token);
  await openRun({ token, tgId: user.tgId, seed, heroId, mode });
  return { token, seed, mode, heroId };
}
