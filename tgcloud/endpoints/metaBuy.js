// Buy a permanent meta upgrade or hero unlock with in-game coins (atomic check + deduction).

import { EndpointError } from 'sdk';
import { getOrCreateUser, atomicMetaBuy, parseMeta } from '../lib/db.js';
import { META_BY_ID, metaCost } from '../lib/catalog.js';

export default async function metaBuy(input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('not authorized', { code: 'NO_USER' });
  const itemId = String(input?.id || '');
  const def = META_BY_ID[itemId];
  if (!def) throw new EndpointError('unknown upgrade', { code: 'BAD_ITEM' });

  const user = await getOrCreateUser(u);
  const currentMeta = parseMeta(user.meta);
  const currentLv = Math.floor(Number(currentMeta[itemId]) || 0);
  if (currentLv >= def.maxLevel) {
    throw new EndpointError('already maxed', { code: 'MAXED' });
  }
  const price = metaCost(def, currentLv);
  const res = await atomicMetaBuy({ tgId: user.tgId, itemId, price, maxLevel: def.maxLevel });
  if (!res.ok) {
    throw new EndpointError(res.reason === 'MAXED' ? 'already maxed' : 'not enough coins', { code: res.reason });
  }
  return { ok: true, id: itemId, level: res.level, price, coins: res.coins, meta: res.meta };
}
