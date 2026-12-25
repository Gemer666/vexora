'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeServerUrl, parsePort, buildServerUrl, parseBadge } = require('../lib');

test('parsePort: пусто, число, мусор', () => {
  assert.equal(parsePort(''), null);
  assert.equal(parsePort('   '), null);
  assert.equal(parsePort(undefined), null);
  assert.equal(parsePort(' 3000 '), 3000);
  assert.equal(parsePort('65535'), 65535);
  for (const bad of ['0', '65536', '-1', '30a0', '3.5', '999999']) {
    assert.throws(() => parsePort(bad), /Порт/, bad);
  }
});

test('buildServerUrl: адрес + порт', () => {
  assert.equal(buildServerUrl('192.168.1.102', '3000'), 'http://192.168.1.102:3000');
  assert.equal(buildServerUrl('localhost', '8080'), 'http://localhost:8080');
  assert.equal(buildServerUrl('chat.example.com', '8443'), 'https://chat.example.com:8443');
  assert.equal(buildServerUrl('https://x.trycloudflare.com', ''), 'https://x.trycloudflare.com');
  assert.equal(buildServerUrl('https://x.trycloudflare.com/', undefined), 'https://x.trycloudflare.com');
});

test('buildServerUrl: поле порта главнее порта в адресе, стандартные порты опускаются', () => {
  assert.equal(buildServerUrl('192.168.1.102:3000', '4000'), 'http://192.168.1.102:4000');
  assert.equal(buildServerUrl('192.168.1.102:3000', ''), 'http://192.168.1.102:3000');
  assert.equal(buildServerUrl('https://chat.example.com', '443'), 'https://chat.example.com');
  assert.equal(buildServerUrl('http://10.0.0.2', '80'), 'http://10.0.0.2');
});

test('buildServerUrl: ошибки', () => {
  assert.throws(() => buildServerUrl('', '3000'), /Введите адрес/);
  assert.throws(() => buildServerUrl('localhost', '99999'), /Порт/);
  assert.throws(() => buildServerUrl('file:///x', '3000'), /только/);
});

test('normalizeServerUrl: схема по умолчанию', () => {
  assert.equal(normalizeServerUrl('chat.example.com'), 'https://chat.example.com');
  assert.equal(normalizeServerUrl('192.168.1.45:3000'), 'http://192.168.1.45:3000');
  assert.equal(normalizeServerUrl('localhost:3000'), 'http://localhost:3000');
  assert.equal(normalizeServerUrl('  https://gage-atlas.trycloudflare.com/  '), 'https://gage-atlas.trycloudflare.com');
});

test('normalizeServerUrl: путь отбрасывается, схема сохраняется', () => {
  assert.equal(normalizeServerUrl('http://10.0.0.2:8080/some/path?x=1'), 'http://10.0.0.2:8080');
});

test('normalizeServerUrl: отклоняет пустое и чужие схемы', () => {
  assert.throws(() => normalizeServerUrl(''), /Введите адрес/);
  assert.throws(() => normalizeServerUrl('   '), /Введите адрес/);
  assert.throws(() => normalizeServerUrl('file:///etc/passwd'), /только/);
  assert.throws(() => normalizeServerUrl('javascript://x'), /только/);
  assert.throws(() => normalizeServerUrl('http://'), /Некорректный/);
});

test('parseBadge: число непрочитанных из заголовка', () => {
  assert.equal(parseBadge('(3) VEXORA'), 3);
  assert.equal(parseBadge('(120) VEXORA'), 120);
  assert.equal(parseBadge('VEXORA'), 0);
  assert.equal(parseBadge(undefined), 0);
});
