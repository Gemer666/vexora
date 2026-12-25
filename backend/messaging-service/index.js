'use strict';
// messaging-service: чаты (личные и групповые), сообщения, статусы прочтения, «печатает…», presence.
const crypto = require('node:crypto');
const { HttpError } = require('../../libs/js/http');

const MAX_TEXT = 4000;
const publicUser = (u) => ({ id: u.id, username: u.username, displayName: u.displayName });
const messageView = (m) => ({
  id: m.id,
  chatId: m.chatId,
  senderId: m.senderId,
  text: m.text,
  createdAt: m.createdAt,
  readBy: m.readBy,
});

function register(router, ctx) {
  const { store, hub } = ctx;

  // Индекс сообщений по чатам (порядок = порядок добавления).
  const byChat = new Map();
  const list = (chatId) => {
    let arr = byChat.get(chatId);
    if (!arr) {
      arr = [];
      byChat.set(chatId, arr);
    }
    return arr;
  };
  for (const m of store.messages) list(m.chatId).push(m);

  const userById = (id) => store.users.find((u) => u.id === id);

  function requireChat(chatId, me) {
    const chat = store.chats.find((ch) => ch.id === chatId);
    // Для не-участника отвечаем 404, чтобы не раскрывать существование чата.
    if (!chat || !chat.memberIds.includes(me)) throw new HttpError(404, 'Чат не найден');
    return chat;
  }

  // Представление чата «глазами» конкретного пользователя.
  function chatView(chat, me) {
    const members = chat.memberIds
      .map(userById)
      .filter(Boolean)
      .map((u) => ({ ...publicUser(u), online: hub.isOnline(u.id) }));
    let title = chat.title;
    if (chat.type === 'direct') {
      const peer = members.find((m) => m.id !== me);
      title = peer ? peer.displayName : 'Чат';
    }
    const msgs = list(chat.id);
    const last = msgs[msgs.length - 1] || null;
    const unread = msgs.reduce((n, m) => n + (m.senderId !== me && !m.readBy.includes(me) ? 1 : 0), 0);
    return {
      id: chat.id,
      type: chat.type,
      title,
      members,
      lastMessage: last ? messageView(last) : null,
      unread,
      createdAt: chat.createdAt,
    };
  }

  router.get('/api/chats', (c) => {
    const me = ctx.requireUser(c).id;
    const chats = store.chats.filter((ch) => ch.memberIds.includes(me)).map((ch) => chatView(ch, me));
    chats.sort((a, b) => (b.lastMessage?.createdAt ?? b.createdAt) - (a.lastMessage?.createdAt ?? a.createdAt));
    return { chats };
  });

  // Личный чат: { userId }. Группа: { title, memberIds: [...] }.
  router.post('/api/chats', (c) => {
    const me = ctx.requireUser(c).id;
    const { userId, title, memberIds } = c.body;
    let chat;
    let created = true;

    if (userId !== undefined) {
      if (typeof userId !== 'string' || userId === me || !userById(userId)) {
        throw new HttpError(400, 'Некорректный собеседник');
      }
      chat = store.chats.find(
        (ch) => ch.type === 'direct' && ch.memberIds.includes(me) && ch.memberIds.includes(userId),
      );
      if (chat) created = false;
      else chat = { id: crypto.randomUUID(), type: 'direct', title: null, memberIds: [me, userId], createdAt: Date.now() };
    } else {
      const name = typeof title === 'string' ? title.trim() : '';
      if (!name || name.length > 64) throw new HttpError(400, 'Название группы: от 1 до 64 символов');
      if (!Array.isArray(memberIds)) throw new HttpError(400, 'Укажите участников группы');
      const ids = [...new Set([me, ...memberIds])];
      if (ids.length < 2 || ids.length > 200) throw new HttpError(400, 'В группе должно быть от 2 до 200 участников');
      if (!ids.every((id) => typeof id === 'string' && userById(id))) {
        throw new HttpError(400, 'Некорректный список участников');
      }
      chat = { id: crypto.randomUUID(), type: 'group', title: name, memberIds: ids, createdAt: Date.now() };
    }

    if (created) {
      store.chats.push(chat);
      store.save();
      for (const id of chat.memberIds) {
        if (id !== me) hub.publish([id], 'chat', { chat: chatView(chat, id) });
      }
      c.status = 201;
    }
    return { chat: chatView(chat, me) };
  });

  router.get('/api/chats/:id/messages', (c) => {
    const me = ctx.requireUser(c).id;
    requireChat(c.params.id, me);
    const limit = Math.min(Math.max(parseInt(c.query.limit, 10) || 50, 1), 100);
    const arr = list(c.params.id);
    let end = arr.length;
    if (c.query.before) {
      const idx = arr.findIndex((m) => m.id === c.query.before);
      if (idx < 0) throw new HttpError(400, 'Неизвестное сообщение в параметре before');
      end = idx;
    }
    const start = Math.max(0, end - limit);
    return { messages: arr.slice(start, end).map(messageView), hasMore: start > 0 };
  });

  router.post('/api/chats/:id/messages', (c) => {
    const me = ctx.requireUser(c).id;
    const chat = requireChat(c.params.id, me);
    const text = typeof c.body.text === 'string' ? c.body.text.trim() : '';
    if (!text) throw new HttpError(400, 'Сообщение не может быть пустым');
    if (text.length > MAX_TEXT) throw new HttpError(400, `Сообщение длиннее ${MAX_TEXT} символов`);

    const message = {
      id: crypto.randomUUID(),
      chatId: chat.id,
      senderId: me,
      text,
      createdAt: Date.now(),
      readBy: [me],
    };
    store.messages.push(message);
    list(chat.id).push(message);
    store.save();

    hub.publish(chat.memberIds, 'message', { message: messageView(message) });
    c.status = 201;
    return { message: messageView(message) };
  });

  router.post('/api/chats/:id/read', (c) => {
    const me = ctx.requireUser(c).id;
    const chat = requireChat(c.params.id, me);
    const messageIds = [];
    for (const m of list(chat.id)) {
      if (m.senderId !== me && !m.readBy.includes(me)) {
        m.readBy.push(me);
        messageIds.push(m.id);
      }
    }
    if (messageIds.length) {
      store.save();
      hub.publish(chat.memberIds, 'read', { chatId: chat.id, userId: me, messageIds });
    }
    return { updated: messageIds.length };
  });

  router.post('/api/chats/:id/typing', (c) => {
    const me = ctx.requireUser(c).id;
    const chat = requireChat(c.params.id, me);
    hub.publish(chat.memberIds.filter((id) => id !== me), 'typing', { chatId: chat.id, userId: me });
    return { ok: true };
  });

  // Рассылка presence тем, с кем у пользователя есть общие чаты.
  function onPresence(userId, online) {
    const peers = new Set();
    for (const ch of store.chats) {
      if (ch.memberIds.includes(userId)) ch.memberIds.forEach((id) => id !== userId && peers.add(id));
    }
    if (peers.size) hub.publish([...peers], 'presence', { userId, online });
  }

  return { onPresence };
}

module.exports = { register };
