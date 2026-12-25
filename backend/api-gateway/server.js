'use strict';
// api-gateway: единая точка входа. В dev-режиме сервисы (auth, messaging, search)
// подключаются in-process; в проде каждый выносится в отдельный процесс (см. /docs/architecture).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Router, HttpError, readJson, sendJson, RateLimiter } = require('../../libs/js/http');
const { Store } = require('../../libs/js/store');
const { Hub } = require('../../libs/js/hub');
const jwt = require('../../libs/js/jwt');
const authService = require('../auth-service');
const messagingService = require('../messaging-service');
const searchService = require('../search-service');

const WEB_ROOT = path.resolve(__dirname, '..', '..', 'clients', 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function createApp({ dataFile = null, jwtSecret = process.env.JWT_SECRET, authRateLimit = { max: 30 } } = {}) {
  if (!jwtSecret) {
    jwtSecret = crypto.randomBytes(32).toString('hex');
    console.warn('[gateway] JWT_SECRET не задан: использован временный секрет, токены сбросятся после перезапуска');
  }

  const store = new Store(dataFile);
  const hub = new Hub();
  const router = new Router();
  const metrics = { requests: 0, errors: 0 };

  const ctx = {
    store,
    hub,
    secret: jwtSecret,
    authLimiter: new RateLimiter({ windowMs: 60_000, ...authRateLimit }),
    userFromToken(token) {
      const payload = jwt.verify(token, jwtSecret);
      return payload ? store.users.find((u) => u.id === payload.sub) || null : null;
    },
    requireUser(c) {
      const header = c.req.headers.authorization || '';
      const user = header.startsWith('Bearer ') ? ctx.userFromToken(header.slice(7)) : null;
      if (!user) throw new HttpError(401, 'Требуется авторизация');
      return user;
    },
  };

  authService.register(router, ctx);
  const messaging = messagingService.register(router, ctx);
  searchService.register(router, ctx);
  hub.onPresence = messaging.onPresence;

  // --- SSE: GET /api/events?token=... (EventSource не умеет задавать заголовки) ---
  function handleEvents(req, res, url) {
    const user = ctx.userFromToken(url.searchParams.get('token'));
    if (!user) throw new HttpError(401, 'Требуется авторизация');
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(`retry: 3000\nevent: ready\ndata: ${JSON.stringify({ userId: user.id })}\n\n`);
    const unsubscribe = hub.subscribe(user.id, res);
    req.on('close', unsubscribe);
  }

  function serveStatic(pathname, res) {
    let rel = decodeURIComponent(pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    let file = path.resolve(WEB_ROOT, `.${path.sep}${rel}`);
    if (file !== WEB_ROOT && !file.startsWith(WEB_ROOT + path.sep)) throw new HttpError(403, 'Доступ запрещён');
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      // SPA-фолбэк только для путей без расширения.
      if (path.extname(rel)) throw new HttpError(404, 'Не найдено');
      file = path.join(WEB_ROOT, 'index.html');
    }
    const data = fs.readFileSync(file);
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'content-length': data.length,
      'cache-control': 'no-cache',
      'content-security-policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
    });
    res.end(data);
  }

  function metricsText() {
    return [
      '# TYPE vexora_http_requests_total counter',
      `vexora_http_requests_total ${metrics.requests}`,
      '# TYPE vexora_http_errors_total counter',
      `vexora_http_errors_total ${metrics.errors}`,
      '# TYPE vexora_sse_connections gauge',
      `vexora_sse_connections ${hub.connections}`,
      '# TYPE vexora_users_total gauge',
      `vexora_users_total ${store.users.length}`,
      '# TYPE vexora_messages_total gauge',
      `vexora_messages_total ${store.messages.length}`,
      '',
    ].join('\n');
  }

  const corsOrigin = process.env.CORS_ORIGIN || '';

  const server = http.createServer(async (req, res) => {
    metrics.requests++;
    res.setHeader('x-content-type-options', 'nosniff');
    try {
      const url = new URL(req.url, 'http://localhost');
      const { pathname } = url;

      if (corsOrigin && pathname.startsWith('/api/')) {
        res.setHeader('access-control-allow-origin', corsOrigin);
        res.setHeader('access-control-allow-headers', 'content-type, authorization');
        res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
        if (req.method === 'OPTIONS') {
          res.writeHead(204);
          return res.end();
        }
      }

      if (pathname === '/health') return sendJson(res, 200, { status: 'ok', uptime: Math.round(process.uptime()) });
      if (pathname === '/metrics') {
        res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' });
        return res.end(metricsText());
      }
      if (pathname === '/api/events' && req.method === 'GET') return handleEvents(req, res, url);

      if (pathname.startsWith('/api/')) {
        const match = router.match(req.method, pathname);
        if (!match) throw new HttpError(404, 'Метод API не найден');
        const c = {
          req,
          res,
          params: match.params,
          query: Object.fromEntries(url.searchParams),
          body: req.method === 'POST' ? await readJson(req) : {},
          status: 200,
        };
        const result = await match.handler(c);
        return sendJson(res, c.status, result ?? {});
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Метод не поддерживается');
      return serveStatic(pathname, res);
    } catch (err) {
      metrics.errors++;
      if (res.headersSent) return res.end();
      if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
      console.error('[gateway]', err);
      return sendJson(res, 500, { error: 'Внутренняя ошибка сервера' });
    }
  });

  const heartbeat = setInterval(() => hub.heartbeat(), 25_000);
  heartbeat.unref();

  function close() {
    clearInterval(heartbeat);
    store.flush();
    return new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }

  return { server, store, hub, close };
}

module.exports = { createApp };

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  const dataFile = process.env.DATA_FILE || path.resolve(process.cwd(), 'data', 'db.json');
  const app = createApp({ dataFile });
  app.server.listen(port, host, () => {
    console.log(`[gateway] http://${host === '0.0.0.0' ? 'localhost' : host}:${port}  (данные: ${dataFile})`);
  });
  const shutdown = () => app.close().then(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
