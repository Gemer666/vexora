# Архитектура

## Текущее состояние (dev)

Сервисы подключаются **in-process** в `api-gateway`: один процесс Node.js, общий `Store` (JSON-файл) и `Hub` (SSE).

```
 Web-клиент ──HTTP/JSON──▶ api-gateway ──▶ auth-service
      ▲                        │      ├──▶ messaging-service
      └──── SSE (/api/events) ─┘      └──▶ search-service
                                   │
                              libs/js: jwt · password · http · store · hub
```

Границы сервисов уже соблюдены: каждый получает только `ctx` (`store`, `hub`, `requireUser`) и регистрирует свои маршруты,
поэтому вынос в отдельный процесс не меняет их публичный контракт.

## Целевое состояние (прод)

```
 clients ──HTTPS──▶ api-gateway ──gRPC──▶ auth-service ─────┐
    ▲                    │       ├─────▶ messaging-service ─┼──▶ PostgreSQL
    │                    │       ├─────▶ media-service ─────┼──▶ S3-совместимое хранилище
    │                    │       ├─────▶ search-service ────┼──▶ OpenSearch / PG FTS
    │                    │       └─────▶ bot-service        │
    └── WebSocket/SSE ◀──┘                                  │
                 ▲                                          │
                 └──── Redis pub/sub ◀── события ◀──────────┘
 notification-service ◀── события (offline-пользователям) ──▶ APNs / FCM
 admin-service ── модерация, блокировки, аудит
```

### Что меняется при переходе

| Сейчас | В проде |
|---|---|
| JSON-файл (`libs/js/store.js`) | PostgreSQL, схема — `db/migrations/001_init.sql` |
| `Hub` в памяти процесса | Redis pub/sub, чтобы доставлять события между репликами |
| Вызовы функций in-process | gRPC по контрактам `proto/` |
| Линейный поиск | PostgreSQL FTS (индекс уже в миграции) или OpenSearch |
| Токен в query для SSE | Одноразовый ticket или WebSocket с авторизацией при подключении |
| Один HS256-секрет | Короткоживущие access-токены + refresh, ротация ключей |

## Модель данных

- **User** — `id`, `username` (уникален, нижний регистр), `displayName`, `passwordHash`
- **Chat** — `id`, `type` (`direct` | `group`), `title`, `memberIds`; личный чат между двумя людьми создаётся один раз
- **Message** — `id`, `chatId`, `senderId`, `text` (1–4000), `createdAt`, `readBy[]`

## События realtime (SSE)

| Событие | Данные | Кому |
|---|---|---|
| `ready` | `{ userId }` | подключившемуся (клиент делает ресинхронизацию) |
| `message` | `{ message }` | всем участникам чата, включая отправителя |
| `chat` | `{ chat }` | участникам нового чата, кроме создателя |
| `read` | `{ chatId, userId, messageIds }` | всем участникам чата |
| `typing` | `{ chatId, userId }` | остальным участникам |
| `presence` | `{ userId, online }` | всем, с кем есть общие чаты |

## Безопасность (что сделано)

- Пароли — scrypt с солью; JWT проверяется через `timingSafeEqual`; хеш никогда не попадает в ответы.
- Не-участнику чата API отвечает 404, а не 403, чтобы не раскрывать существование чата.
- Rate limit на вход/регистрацию (по IP), лимит размера тела 1 МБ, валидация всех полей.
- Клиент выводит текст только через `textContent`; CSP на статике: `default-src 'self'`.
- Защита от path traversal при раздаче статики (проверено тестом).

## Что не сделано

E2E-шифрование, подтверждение e-mail/телефона, восстановление пароля, отзыв токенов, вложения (media-service),
push-уведомления, редактирование/удаление сообщений, модерация. Для B2C-запуска это обязательный минимум.
