// GET-equivalent: profile + leaderboards + daily config for the home screen.

import { EndpointError } from 'sdk';
import { getOrCreateUser, leaderboard, rankOf } from '../lib/db.js';
import { dayKey } from '../lib/rules.js';

export default async function me(input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('not authorized', { code: 'NO_USER' });
  const user = await getOrCreateUser(u);
  const scope = input?.scope === 'all' ? 'all' : 'weekly';
  const board = await leaderboard({ scope, mode: 'normal' });
  const mine = await rankOf(user.tgId, { scope, mode: 'normal' });
  return {
    user: {
      coins: user.coins,
      stars: user.stars,
      meta: JSON.parse(user.meta || '{}'),
      heroId: user.heroId,
      bestScore: user.bestScore,
      bestTime: user.bestTime,
      totalKills: user.totalKills,
      runs: user.runs,
    },
    leaderboard: board.map((b) => ({ name: b.name || 'پهلوان', score: b.score, me: b.tgId === user.tgId })),
    rank: mine,
    day: dayKey(),
  };
}
