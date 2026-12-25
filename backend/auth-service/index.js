'use strict';
// auth-service: регистрация, вход, профиль, поиск пользователей.
const crypto = require('node:crypto');
const { HttpError } = require('../../libs/js/http');
const jwt = require('../../libs/js/jwt');
const passwords = require('../../libs/js/password');

const USERNAME_RE = /^[a-z0-9_]{3,32}$/;
const publicUser = (u) => ({ id: u.id, username: u.username, displayName: u.displayName });

// Хеш-пустышка: выравнивает время ответа, когда пользователь не найден.
let dummyHash = null;

function register(router, ctx) {
  const { store, secret, authLimiter } = ctx;

  const limit = (c) => {
    if (!authLimiter.check(c.req.socket.remoteAddress || 'unknown')) {
      throw new HttpError(429, 'Слишком много попыток. Повторите позже.');
    }
  };

  router.post('/api/auth/register', (c) => {
    limit(c);
    const username = String(c.body.username ?? '').trim().toLowerCase();
    const password = c.body.password;
    const displayName = String(c.body.displayName ?? '').trim() || username;

    if (!USERNAME_RE.test(username)) {
      throw new HttpError(400, 'Логин: 3–32 символа, латиница, цифры и «_»');
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      throw new HttpError(400, 'Пароль: от 8 до 128 символов');
    }
    if (displayName.length > 64) {
      throw new HttpError(400, 'Имя: не длиннее 64 символов');
    }
    if (store.users.some((u) => u.username === username)) {
      throw new HttpError(409, 'Этот логин уже занят');
    }

    const user = {
      id: crypto.randomUUID(),
      username,
      displayName,
      passwordHash: passwords.hash(password),
      createdAt: Date.now(),
    };
    store.users.push(user);
    store.save();

    c.status = 201;
    return { token: jwt.sign({ sub: user.id }, secret), user: publicUser(user) };
  });

  router.post('/api/auth/login', (c) => {
    limit(c);
    const username = String(c.body.username ?? '').trim().toLowerCase();
    const password = typeof c.body.password === 'string' ? c.body.password : '';
    const user = store.users.find((u) => u.username === username);

    if (!user) {
      dummyHash ??= passwords.hash('dummy-password');
      passwords.verify(password, dummyHash);
      throw new HttpError(401, 'Неверный логин или пароль');
    }
    if (!passwords.verify(password, user.passwordHash)) {
      throw new HttpError(401, 'Неверный логин или пароль');
    }
    return { token: jwt.sign({ sub: user.id }, secret), user: publicUser(user) };
  });

  router.get('/api/me', (c) => ({ user: publicUser(ctx.requireUser(c)) }));

  // Поиск пользователей по логину / имени (минимум 2 символа, чтобы не отдавать весь список).
  router.get('/api/users', (c) => {
    const me = ctx.requireUser(c);
    const q = String(c.query.q ?? '').trim().toLowerCase();
    if (q.length < 2) throw new HttpError(400, 'Запрос должен содержать минимум 2 символа');
    const users = store.users
      .filter((u) => u.id !== me.id && (u.username.includes(q) || u.displayName.toLowerCase().includes(q)))
      .slice(0, 20)
      .map(publicUser);
    return { users };
  });
}

module.exports = { register, publicUser };
