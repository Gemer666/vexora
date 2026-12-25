'use strict';
// E2E-тест: поднимает gateway на случайном порту и проходит основной сценарий через HTTP + SSE.
// Запуск: npm test   (или: node --test tests/)
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../../backend/api-gateway/server');

let app;
let base;

async function listen(instance) {
  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${instance.server.address().port}`;
}

async function call(method, path, { token, body, origin = base } = {}) {
  const res = await fetch(origin + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

// Минимальный SSE-клиент для тестов.
async function openEvents(token) {
  const ctrl = new AbortController();
  const res = await fetch(`${base}/api/events?token=${encodeURIComponent(token)}`, { signal: ctrl.signal });
  assert.equal(res.status, 200);
  const events = [];
  const decoder = new TextDecoder();
  let buf = '';
  (async () => {
    try {
      for await (const chunk of res.body) {
        buf += decoder.decode(chunk, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const event = /^event: (.+)$/m.exec(frame)?.[1];
          const data = /^data: (.+)$/m.exec(frame)?.[1];
          if (event && data) events.push({ event, data: JSON.parse(data) });
        }
      }
    } catch {
      /* соединение закрыто */
    }
  })();
  const waitFor = async (event, pred = () => true, timeout = 3000) => {
    const deadline = Date.now() + timeout;
    for (;;) {
      const found = events.find((e) => e.event === event && pred(e.data));
      if (found) return found.data;
      if (Date.now() > deadline) throw new Error(`Не дождались события «${event}»`);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  return { waitFor, close: () => ctrl.abort() };
}

const s = {}; // общее состояние сценария

test.before(async () => {
  app = createApp({ jwtSecret: 'test-secret' });
  base = await listen(app);
});
test.after(() => app.close());

test('health и статика веб-клиента', async () => {
  const health = await call('GET', '/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');

  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<title>/);

  const icon = await fetch(`${base}/icon.png`);
  assert.equal(icon.status, 200);
  assert.equal(icon.headers.get('content-type'), 'image/png');

  const traversal = await fetch(`${base}/..%2f..%2fpackage.json`);
  assert.notEqual(traversal.status, 200);
});

test('регистрация: валидация, дубликаты, вход', async () => {
  assert.equal((await call('POST', '/api/auth/register', { body: { username: 'ab', password: 'password1' } })).status, 400);
  assert.equal((await call('POST', '/api/auth/register', { body: { username: 'alice', password: 'short' } })).status, 400);

  for (const name of ['alice', 'bob', 'carol']) {
    const r = await call('POST', '/api/auth/register', {
      body: { username: name, password: 'password-' + name, displayName: name.toUpperCase() },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    s[name] = { token: r.body.token, id: r.body.user.id };
    assert.equal(r.body.user.passwordHash, undefined, 'хеш пароля не должен утекать');
  }

  assert.equal((await call('POST', '/api/auth/register', { body: { username: 'ALICE', password: 'password-x1' } })).status, 409);
  assert.equal((await call('POST', '/api/auth/login', { body: { username: 'alice', password: 'wrong-password' } })).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { body: { username: 'nobody', password: 'password-x1' } })).status, 401);

  const login = await call('POST', '/api/auth/login', { body: { username: 'alice', password: 'password-alice' } });
  assert.equal(login.status, 200);
  assert.ok(login.body.token);
});

test('авторизация обязательна', async () => {
  assert.equal((await call('GET', '/api/me')).status, 401);
  assert.equal((await call('GET', '/api/chats', { token: 'garbage' })).status, 401);
  const res = await fetch(`${base}/api/events?token=garbage`);
  assert.equal(res.status, 401);
  const me = await call('GET', '/api/me', { token: s.alice.token });
  assert.equal(me.body.user.username, 'alice');
});

test('поиск пользователей', async () => {
  assert.equal((await call('GET', '/api/users?q=b', { token: s.alice.token })).status, 400);
  const r = await call('GET', '/api/users?q=bo', { token: s.alice.token });
  assert.deepEqual(r.body.users.map((u) => u.username), ['bob']);
});

test('личный чат: создание, идемпотентность, realtime-доставка', async () => {
  s.aliceEv = await openEvents(s.alice.token);
  s.bobEv = await openEvents(s.bob.token);

  const created = await call('POST', '/api/chats', { token: s.alice.token, body: { userId: s.bob.id } });
  assert.equal(created.status, 201);
  s.chatId = created.body.chat.id;
  assert.equal(created.body.chat.title, 'BOB');

  const again = await call('POST', '/api/chats', { token: s.alice.token, body: { userId: s.bob.id } });
  assert.equal(again.status, 200);
  assert.equal(again.body.chat.id, s.chatId);

  const bobSees = await s.bobEv.waitFor('chat');
  assert.equal(bobSees.chat.title, 'ALICE', 'у собеседника заголовок — имя другой стороны');

  assert.equal((await call('POST', '/api/chats', { token: s.alice.token, body: { userId: s.alice.id } })).status, 400);

  const sent = await call('POST', `/api/chats/${s.chatId}/messages`, { token: s.alice.token, body: { text: '  Привет, Боб!  ' } });
  assert.equal(sent.status, 201);
  assert.equal(sent.body.message.text, 'Привет, Боб!');
  const got = await s.bobEv.waitFor('message', (d) => d.message.id === sent.body.message.id);
  assert.equal(got.message.senderId, s.alice.id);
  s.firstMessageId = sent.body.message.id;
});

test('валидация сообщений', async () => {
  const path = `/api/chats/${s.chatId}/messages`;
  assert.equal((await call('POST', path, { token: s.alice.token, body: { text: '   ' } })).status, 400);
  assert.equal((await call('POST', path, { token: s.alice.token, body: { text: 'x'.repeat(4001) } })).status, 400);
  assert.equal((await call('POST', path, { token: s.alice.token, body: { text: 123 } })).status, 400);
});

test('непрочитанные, прочтение, typing', async () => {
  let chats = await call('GET', '/api/chats', { token: s.bob.token });
  assert.equal(chats.body.chats[0].unread, 1);
  assert.equal(chats.body.chats[0].lastMessage.text, 'Привет, Боб!');

  const read = await call('POST', `/api/chats/${s.chatId}/read`, { token: s.bob.token });
  assert.equal(read.body.updated, 1);
  const ev = await s.aliceEv.waitFor('read', (d) => d.userId === s.bob.id);
  assert.deepEqual(ev.messageIds, [s.firstMessageId]);

  chats = await call('GET', '/api/chats', { token: s.bob.token });
  assert.equal(chats.body.chats[0].unread, 0);
  assert.equal((await call('POST', `/api/chats/${s.chatId}/read`, { token: s.bob.token })).body.updated, 0);

  await call('POST', `/api/chats/${s.chatId}/typing`, { token: s.bob.token });
  const typing = await s.aliceEv.waitFor('typing', (d) => d.userId === s.bob.id);
  assert.equal(typing.chatId, s.chatId);
});

test('изоляция: посторонний не видит чат и сообщения', async () => {
  const path = `/api/chats/${s.chatId}/messages`;
  assert.equal((await call('GET', path, { token: s.carol.token })).status, 404);
  assert.equal((await call('POST', path, { token: s.carol.token, body: { text: 'я здесь' } })).status, 404);
  assert.equal((await call('POST', `/api/chats/${s.chatId}/read`, { token: s.carol.token })).status, 404);
  const carolChats = await call('GET', '/api/chats', { token: s.carol.token });
  assert.deepEqual(carolChats.body.chats, []);
  const search = await call('GET', '/api/search?q=привет', { token: s.carol.token });
  assert.deepEqual(search.body.results, []);
  assert.equal((await call('GET', `/api/search?q=привет&chatId=${s.chatId}`, { token: s.carol.token })).status, 404);
});

test('история: пагинация и поиск', async () => {
  const path = `/api/chats/${s.chatId}/messages`;
  for (let i = 1; i <= 5; i++) {
    await call('POST', path, { token: s.bob.token, body: { text: `сообщение ${i}` } });
  }
  const page1 = await call('GET', `${path}?limit=2`, { token: s.alice.token });
  assert.deepEqual(page1.body.messages.map((m) => m.text), ['сообщение 4', 'сообщение 5']);
  assert.equal(page1.body.hasMore, true);

  const page2 = await call('GET', `${path}?limit=2&before=${page1.body.messages[0].id}`, { token: s.alice.token });
  assert.deepEqual(page2.body.messages.map((m) => m.text), ['сообщение 2', 'сообщение 3']);

  const all = await call('GET', `${path}?limit=100`, { token: s.alice.token });
  assert.equal(all.body.messages.length, 6);
  assert.equal(all.body.hasMore, false);

  assert.equal((await call('GET', `${path}?before=unknown`, { token: s.alice.token })).status, 400);

  const found = await call('GET', '/api/search?q=СООБЩЕНИЕ 3', { token: s.alice.token });
  assert.equal(found.body.results.length, 1);
  assert.equal(found.body.results[0].text, 'сообщение 3');
});

test('группы', async () => {
  const bad = await call('POST', '/api/chats', { token: s.alice.token, body: { title: 'Команда', memberIds: ['nope'] } });
  assert.equal(bad.status, 400);

  const group = await call('POST', '/api/chats', {
    token: s.alice.token,
    body: { title: 'Команда', memberIds: [s.bob.id, s.carol.id] },
  });
  assert.equal(group.status, 201);
  assert.equal(group.body.chat.type, 'group');
  assert.equal(group.body.chat.members.length, 3);

  await call('POST', `/api/chats/${group.body.chat.id}/messages`, { token: s.carol.token, body: { text: 'Всем привет' } });
  const bobChats = await call('GET', '/api/chats', { token: s.bob.token });
  const g = bobChats.body.chats.find((c) => c.id === group.body.chat.id);
  assert.equal(g.title, 'Команда');
  assert.equal(g.unread, 1);
});

test('presence: онлайн/офлайн собеседника', async () => {
  s.bobEv.close();
  const off = await s.aliceEv.waitFor('presence', (d) => d.userId === s.bob.id && d.online === false);
  assert.equal(off.online, false);

  s.bobEv2 = await openEvents(s.bob.token);
  const on = await s.aliceEv.waitFor('presence', (d) => d.userId === s.bob.id && d.online === true);
  assert.equal(on.online, true);

  const chats = await call('GET', '/api/chats', { token: s.alice.token });
  const direct = chats.body.chats.find((c) => c.id === s.chatId);
  assert.equal(direct.members.find((m) => m.id === s.bob.id).online, true);

  s.aliceEv.close();
  s.bobEv2.close();
});

test('метрики и 404', async () => {
  const metrics = await (await fetch(`${base}/metrics`)).text();
  assert.match(metrics, /vexora_messages_total 7/);
  assert.equal((await call('GET', '/api/unknown', { token: s.alice.token })).status, 404);
});

test('ограничение частоты на вход/регистрацию', async () => {
  const limited = createApp({ jwtSecret: 'x', authRateLimit: { max: 3 } });
  const origin = await listen(limited);
  try {
    const codes = [];
    for (let i = 0; i < 4; i++) {
      const r = await call('POST', '/api/auth/login', { origin, body: { username: 'ghost', password: 'whatever12' } });
      codes.push(r.status);
    }
    assert.deepEqual(codes, [401, 401, 401, 429]);
  } finally {
    await limited.close();
  }
});
