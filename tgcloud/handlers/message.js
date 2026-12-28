// /start and the menu button: open the Mini App.

import { api } from 'sdk';

// Placeholder: replace with the URL printed by `npx tgcloud push` once Serverless is enabled.
const APP_URL = 'https://app.tgcloud.ai/';
const START_RE = /^\/start(?:@\w+)?(?:\s|$)/;

export default async function message(msg) {
  if (!msg?.text) return;
  if (!START_RE.test(msg.text.trim())) return;
  await api.sendMessage({
    chat_id: msg.chat.id,
    text: '⚔️ دیوکُش: نبرد رستم، سهراب و گردآفرید با دیوان.\nهر دست ۱۰ دقیقه؛ لیدربورد هفتگی؛ ارتقای دائمی.',
    reply_markup: {
      inline_keyboard: [[{ text: '⚔️ شروع نبرد', web_app: { url: APP_URL } }]],
    },
  });
}
