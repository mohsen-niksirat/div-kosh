// /start and the menu button: open the Mini App.

import { api } from 'sdk';

const APP_URL = 'https://app.tgcloud.ai/'; // replaced by tgcloud push output (see AGENT_GUIDE)

export default async function message(msg) {
  if (!msg?.text) return;
  const chatId = msg.chat.id;
  if (msg.text === '/start' || msg.text.startsWith('/start')) {
    await api.sendMessage({
      chat_id: chatId,
      text: '⚔️ دیوکُش — نبرد رستم، سهراب و گردآفرید با دیوان.\nهر دست ۱۰ دقیقه؛ لیدربورد هفتگی؛ ارتقای دائمی.',
      reply_markup: {
        inline_keyboard: [[{ text: '⚔️ شروع نبرد', web_app: { url: APP_URL } }]],
      },
    });
  }
}
