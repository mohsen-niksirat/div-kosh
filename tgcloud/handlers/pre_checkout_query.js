// Validate Telegram Stars pre-checkout queries before Telegram charges the buyer.

import { api } from 'sdk';
import { SHOP_BY_ID } from '../lib/catalog.js';
import { starsPayloadDecode } from '../lib/rules.js';

export default async function pre_checkout_query(query) {
  const refuse = (error_message) =>
    api.answerPreCheckoutQuery({
      pre_checkout_query_id: query.id,
      ok: false,
      error_message,
    });

  if (query?.currency !== 'XTR') {
    await refuse('ارز پرداخت نامعتبر است.');
    return;
  }
  const parsed = starsPayloadDecode(query.invoice_payload);
  if (!parsed) {
    await refuse('شناسه خرید نامعتبر است.');
    return;
  }
  const item = SHOP_BY_ID[parsed.item];
  if (!item) {
    await refuse('این آیتم در فروشگاه موجود نیست.');
    return;
  }
  if (Number(query.total_amount) !== item.stars) {
    await refuse('مبلغ پرداخت با قیمت آیتم مطابقت ندارد.');
    return;
  }
  if (parsed.tgId !== Number(query.from?.id)) {
    await refuse('کاربر پرداخت‌کننده مطابقت ندارد.');
    return;
  }
  await api.answerPreCheckoutQuery({ pre_checkout_query_id: query.id, ok: true });
}
