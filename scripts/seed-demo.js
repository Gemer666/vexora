#!/usr/bin/env node
'use strict';
// Создаёт демо-пользователей alice и bob (пароль: demo-password) и личный чат с парой сообщений.
// Запуск при работающем сервере: node scripts/seed-demo.js [http://localhost:3000]
const base = process.argv[2] || process.env.BASE_URL || 'http://localhost:3000';
const PASSWORD = 'demo-password';

async function call(method, path, token, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function ensureUser(username, displayName) {
  let r = await call('POST', '/api/auth/register', null, { username, password: PASSWORD, displayName });
  if (r.status === 409) r = await call('POST', '/api/auth/login', null, { username, password: PASSWORD });
  if (!r.data.token) throw new Error(`${username}: ${r.data.error || r.status}`);
  return { token: r.data.token, id: r.data.user.id };
}

(async () => {
  try {
    const alice = await ensureUser('alice', 'Алиса');
    const bob = await ensureUser('bob', 'Боб');
    const chat = (await call('POST', '/api/chats', alice.token, { userId: bob.id })).data.chat;
    await call('POST', `/api/chats/${chat.id}/messages`, alice.token, { text: 'Привет, Боб! Это демо-чат.' });
    await call('POST', `/api/chats/${chat.id}/messages`, bob.token, { text: 'Привет, Алиса! Всё работает.' });
    console.log(`Готово. Войдите как alice или bob, пароль: ${PASSWORD}  →  ${base}`);
  } catch (err) {
    console.error(`Не удалось: ${err.message}. Сервер запущен (npm start)?`);
    process.exit(1);
  }
})();
