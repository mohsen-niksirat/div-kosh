// Profile + normal/daily leaderboards + day key for the home screen.

import { EndpointError } from 'sdk';
import { getOrCreateUser, leaderboard, rankOf, parseMeta } from '../lib/db.js';
import { dayKey } from '../lib/rules.js';

export default async function me(input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('not authorized', { code: 'NO_USER' });
  const user = await getOrCreateUser(u);
  const meta = parseMeta(user.meta);
  const scope = input?.scope === 'all' ? 'all' : 'weekly';
  const board = await leaderboard({ scope, mode: 'normal' });
  const mine = await rankOf(user.tgId, { scope, mode: 'normal' });
  const dailyRank = await rankOf(user.tgId, { scope, mode: 'daily' });
  return {
    user: {
      coins: user.coins,
      stars: user.stars,
      meta,
      goldenHands: Boolean(meta.golden_hands),
      rerolls: Math.floor(Number(meta.rerolls) || 0),
      heroId: user.heroId,
      bestScore: user.bestScore,
      bestTime: user.bestTime,
      totalKills: user.totalKills,
      runs: user.runs,
    },
    leaderboard: board.map((b) => ({ name: b.name || 'پهلوان', score: b.score, me: b.tgId === user.tgId })),
    rank: mine,
    dailyRank,
    dailyBest: dailyRank.score,
    day: dayKey(),
  };
}
