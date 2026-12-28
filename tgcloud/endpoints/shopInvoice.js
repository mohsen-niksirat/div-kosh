// Star shop: returns a payment link (XTR) for an item in tgcloud/lib/catalog.js.
// Payment confirmation runs in pre_checkout_query.js and successful_payment.js.

import { EndpointError, api } from 'sdk';
import { getOrCreateUser } from '../lib/db.js';
import { SHOP_BY_ID } from '../lib/catalog.js';
import { randomToken, starsPayloadEncode } from '../lib/rules.js';

export default async function shopInvoice(input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('not authorized', { code: 'NO_USER' });
  const item = SHOP_BY_ID[input?.item];
  if (!item) throw new EndpointError('unknown item', { code: 'BAD_ITEM' });
  await getOrCreateUser(u);
  const payload = starsPayloadEncode({
    item: item.id,
    tgId: Number(u.id),
    nonce: randomToken().slice(0, 12),
  });
  const link = await api.createInvoiceLink({
    title: item.title,
    description: item.desc,
    payload,
    currency: 'XTR',
    prices: [{ label: item.title, amount: item.stars }],
  });
  return { url: link, item: item.id, stars: item.stars };
}
