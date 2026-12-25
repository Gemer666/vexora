'use strict';
// search-service: поиск по сообщениям в чатах пользователя.
// Dev-реализация: линейный проход по хранилищу. В проде — OpenSearch/Elasticsearch или PostgreSQL FTS.
const { HttpError } = require('../../libs/js/http');

function register(router, ctx) {
  const { store } = ctx;

  router.get('/api/search', (c) => {
    const me = ctx.requireUser(c).id;
    const q = String(c.query.q ?? '').trim().toLowerCase();
    if (q.length < 2) throw new HttpError(400, 'Запрос должен содержать минимум 2 символа');

    const myChats = new Set(store.chats.filter((ch) => ch.memberIds.includes(me)).map((ch) => ch.id));
    const onlyChat = c.query.chatId;
    if (onlyChat && !myChats.has(onlyChat)) throw new HttpError(404, 'Чат не найден');

    const results = [];
    for (let i = store.messages.length - 1; i >= 0 && results.length < 50; i--) {
      const m = store.messages[i];
      if (!myChats.has(m.chatId) || (onlyChat && m.chatId !== onlyChat)) continue;
      if (m.text.toLowerCase().includes(q)) {
        results.push({ id: m.id, chatId: m.chatId, senderId: m.senderId, text: m.text, createdAt: m.createdAt });
      }
    }
    return { results };
  });
}

module.exports = { register };
