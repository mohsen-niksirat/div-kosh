// A Star payment succeeded: credit the purchase exactly once (idempotent on the
// Telegram charge id). Item is read from the invoice payload.

import { api } from 'sdk';
import { hasPurchase, recordPurchase, getOrCreateUser, updateProfile } from '../lib/db.js';

const ITEM_STARS = { golden_hand: 50, rerolls: 30, hero_sohrab: 150, hero_gordafarid: 250 };

export default async function successful_payment(message) {
  const p = message.successful_payment;
  if (!p) return;
  const chatId = message.chat.id;
  const chargeId = p.telegram_payment_charge_id;
  if (await hasPurchase(chargeId)) return; // already credited

  const [item] = String(p.invoice_payload || '').split(':');
  const stars = ITEM_STARS[item];
  if (!stars) return;

  await recordPurchase({ tgId: chatId, item, stars, chargeId });
  const u = await getOrCreateUser({ id: chatId, first_name: message.from?.first_name });
  const meta = JSON.parse(u.meta || '{}');
  if (item === 'hero_sohrab') meta.unlock_sohrab = 1;
  else if (item === 'hero_gordafarid') meta.unlock_gordafarid = 1;
  else if (item === 'golden_hand') meta.golden_hands = (meta.golden_hands || 0) + 10;
  else if (item === 'rerolls') meta.rerolls = (meta.rerolls || 0) + 5;
  await updateProfile(chatId, { meta: JSON.stringify(meta) });

  await api.sendMessage({
    chat_id: chatId,
    text: '✅ خرید انجام شد. از بخش «ارتقای دائمی» فعالش کن.',
  });
}
