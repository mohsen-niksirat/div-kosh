// Telegram asks before charging Stars. Answer OK so the payment proceeds.

import { api } from 'sdk';

export default async function pre_checkout_query(query) {
  await api.answerPreCheckoutQuery({ pre_checkout_query_id: query.id, ok: true });
}
