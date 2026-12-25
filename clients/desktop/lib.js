'use strict';
// Чистая логика без зависимости от Electron (покрыта тестом в test/lib.test.js).

// Приводит ввод пользователя к адресу сервера вида https://host[:port].
// Без схемы: localhost и IPv4-адреса получают http://, остальное — https://.
function normalizeServerUrl(input) {
  let s = String(input ?? '').trim();
  if (!s) throw new Error('Введите адрес сервера');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    const local = /^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(s);
    s = `${local ? 'http' : 'https'}://${s}`;
  }
  let url;
  try {
    url = new URL(s);
  } catch {
    throw new Error('Некорректный адрес сервера');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Допустимы только адреса http:// и https://');
  }
  return url.origin;
}

// Порт: пусто = не задан (null); иначе целое 1–65535.
function parsePort(input) {
  const s = String(input ?? '').trim();
  if (!s) return null;
  if (!/^\d{1,5}$/.test(s) || Number(s) < 1 || Number(s) > 65535) {
    throw new Error('Порт: число от 1 до 65535');
  }
  return Number(s);
}

// Собирает адрес из отдельных полей «адрес» и «порт».
// Заполненное поле порта главнее порта, вписанного в адрес.
// Стандартный порт схемы (80 для http, 443 для https) URL опускает сам.
function buildServerUrl(address, port) {
  const base = normalizeServerUrl(address);
  const p = parsePort(port);
  if (p === null) return base;
  const url = new URL(base);
  url.port = String(p);
  return url.origin;
}

// Заголовок страницы веб-клиента: «(3) VEXORA» → 3.
function parseBadge(title) {
  const m = /^\((\d+)\)/.exec(String(title ?? ''));
  return m ? Number(m[1]) : 0;
}

module.exports = { normalizeServerUrl, parsePort, buildServerUrl, parseBadge };
