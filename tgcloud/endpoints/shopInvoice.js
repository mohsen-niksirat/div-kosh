// Star shop: returns a payment link (XTR) for an item. Payment itself is handled
// by Telegram; successful_payment.js credits the purchase.

import { EndpointError } from 'sdk';
import { api } from 'sdk';
import { getOrCreateUser } from '../lib/db.js';

// Prices in Telegram Stars (XTR). Keep in sync with web/data/shop.json.
export const SHOP = {
  golden_hand: { title: 'دست طلایی', desc: '×۲ سکه برای ۱۰ دست', stars: 50 },
  rerolls: { title: 'ری‌رول اضافه', desc: '۵ ری‌رول انتخاب ارتقا', stars: 30 },
  hero_sohrab: { title: 'سهراب', desc: 'قهرمان دوم', stars: 150 },
  hero_gordafarid: { title: 'گردآفرید', desc: 'قهرمان سوم', stars: 250 },
};

export default async function shopInvoice(input, ctx) {
  const u = ctx.initData?.user;
  if (!u) throw new EndpointError('not authorized', { code: 'NO_USER' });
  const item = SHOP[input?.item];
  if (!item) throw new EndpointError('unknown item', { code: 'BAD_ITEM' });
  await getOrCreateUser(u);
  const payload = `${input.item}:${u.id}:${Date.now()}`;
  const link = await api.createInvoiceLink({
    title: item.title,
    description: item.desc,
    payload,
    currency: 'XTR',
    prices: [{ label: item.title, amount: item.stars }],
  });
  return { url: link, item: input.item, stars: item.stars };
}
