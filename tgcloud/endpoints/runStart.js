// Start a run: the server issues a seed + token and records when it began.

import { EndpointError } from 'sdk';
import { openRun } from '../lib/db.js';
import { randomToken, dayKey, seedFor } from '../lib/rules.js';

export default async function runStart(input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('not authorized', { code: 'NO_USER' });
  const mode = input?.mode === 'daily' ? 'daily' : 'normal';
  const heroId = ['rostam', 'sohrab', 'gordafarid'].includes(input?.heroId) ? input.heroId : 'rostam';
  const token = randomToken();
  const seed = mode === 'daily' ? seedFor(dayKey()) : seedFor(token);
  await openRun({ token, tgId: Number(u.id), seed, heroId, mode });
  return { token, seed, mode, heroId };
}
