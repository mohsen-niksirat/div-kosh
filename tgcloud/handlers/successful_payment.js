// Credit a verified Telegram Stars payment exactly once (idempotent via uniqueIndex).
// Always credits message.from.id (never message.chat.id) after verifying currency, amount, and owner.

import { api } from 'sdk';
import { creditPurchaseAtomic } from '../lib/db.js';
import { SHOP_BY_ID } from '../lib/catalog.js';
import { starsPayloadDecode } from '../lib/rules.js';

export default async function successful_payment(message) {
  const p = message?.successful_payment;
  if (!p) return;
  const fromId = Number(message.from?.id);
  if (!(fromId > 0)) return;
  if (p.currency !== 'XTR') return;

  const parsed = starsPayloadDecode(p.invoice_payload);
  if (!parsed || parsed.tgId !== fromId) return;

  const item = SHOP_BY_ID[parsed.item];
  if (!item) return;
  if (Number(p.total_amount) !== item.stars) return;

  const chargeId = String(p.telegram_payment_charge_id || '').trim();
  if (!chargeId) return;

  const res = await creditPurchaseAtomic({
    tgId: fromId,
    firstName: message.from?.first_name,
    item: item.id,
    stars: item.stars,
    chargeId,
    kind: item.kind,
    value: item.value,
  });
  if (!res.credited) return;

  await api.sendMessage({
    chat_id: message.chat?.id ?? fromId,
    text: `✅ خرید «${item.title}» انجام شد و به حسابت افزوده شد.`,
  });
}
