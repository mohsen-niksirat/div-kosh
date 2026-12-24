// Leaderboard for a scope. The client sends 'weekly' | 'all'.

import { EndpointError } from 'sdk';
import { getOrCreateUser, leaderboard as queryBoard, rankOf } from '../lib/db.js';

export default async function leaderboard(input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('not authorized', { code: 'NO_USER' });
  const user = await getOrCreateUser(u);
  const scope = input?.scope === 'all' ? 'all' : 'weekly';
  const board = await queryBoard({ scope, mode: 'normal', limit: 50 });
  const mine = await rankOf(user.tgId, { scope, mode: 'normal' });
  return { scope, rows: board.map((b) => ({ name: b.name || 'پهلوان', score: b.score, me: b.tgId === user.tgId })), rank: mine };
}
