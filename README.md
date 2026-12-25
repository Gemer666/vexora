# VEXORA — цифровая связь будущего

Репозиторий `vexora-b2c`.

Монорепозиторий B2C-мессенджера. Структура каталогов соответствует заданной схеме;
**рабочий вертикальный срез** (регистрация, вход, личные и групповые чаты, сообщения в реальном времени,
статусы прочтения, «печатает…», онлайн-статус, поиск) реализован на Node.js **без внешних зависимостей**
и запускается одной командой.

## Быстрый старт

Нужен Node.js 20+ (проверено на 22).

```bash
npm start                 # http://localhost:3000
node scripts/seed-demo.js # (в другом терминале) создаёт alice / bob с паролем demo-password
npm test                  # e2e-тесты (13 сценариев: HTTP + SSE)
```

Откройте <http://localhost:3000> в двух разных браузерах (или обычном окне и инкогнито),
войдите под `alice` и `bob` и переписывайтесь.

Данные в dev-режиме хранятся в `./data/db.json`. Без `JWT_SECRET` секрет генерируется при каждом запуске
(токены сбрасываются после перезапуска) — для постоянного значения скопируйте `configs/.env.example`.

## Что реализовано, а что нет

| Компонент | Статус |
|---|---|
| `backend/api-gateway` | ✅ HTTP-вход, роутинг, раздача веб-клиента, SSE, `/health`, `/metrics`, rate limit на вход |
| `backend/auth-service` | ✅ регистрация, вход (JWT HS256, пароли scrypt), профиль, поиск людей |
| `backend/messaging-service` | ✅ личные/групповые чаты, сообщения, пагинация, прочтение, typing, presence |
| `backend/search-service` | ✅ поиск по сообщениям (линейный, для dev) |
| `clients/web` | ✅ SPA на чистом JS (светлая/тёмная тема, мобильная раскладка) |
| `backend/media-service`, `notification-service`, `bot-service`, `admin-service` | 📝 заглушки с описанием ответственности и планируемого API |
| `clients/desktop` | 🟡 Electron-оболочка с логотипом, настройкой адреса/порта и установщиком Windows (скрипт установщика не компилировался, см. `clients/desktop/README.md`) |
| `clients/windows` | 🟡 **нативный клиент для Windows** (C# / WPF, без Electron): чаты, группы, realtime, поиск, установщик Inno Setup; не компилировался, см. `clients/windows/README.md` |
| `clients/android` | 🟡 WebView-оболочка (Android Studio / Gradle) с настройкой адреса и порта сервера; не компилировалась, см. `clients/android/README.md` |
| `clients/ios` | 📝 заглушка с описанием API-контракта |
| `db/migrations`, `proto`, `docs/api` | 📝 целевая схема Postgres, gRPC-контракт и OpenAPI (dev-сервер их не использует) |
| `infrastructure/*` | 📝 Dockerfile, compose, k8s, CI, Prometheus — написаны, но **не запускались** |

## Важные ограничения dev-реализации

- Хранилище — JSON-файл в памяти процесса, realtime-хаб тоже в памяти: **один экземпляр сервера**, горизонтально не масштабируется.
  Переход на PostgreSQL + Redis pub/sub описан в `docs/architecture/README.md`.
- Сообщения не шифруются end-to-end; транспорт нужно закрывать TLS на уровне ingress/прокси.
- SSE принимает токен в query-параметре (ограничение `EventSource`); за прокси настройте, чтобы URL с `token=` не попадал в логи.
- Веб-клиент проверен синтаксически и через API-тесты, но **в реальном браузере не запускался**.

## Структура

```
clients/        web (готов), windows (WPF, нативный), desktop (Electron, устаревший), android (WebView-оболочка, не компилировалась), ios (заглушка)
backend/        api-gateway, auth-, messaging-, search-service (готовы); остальные — заглушки
infrastructure/ docker, k8s, ci-cd, monitoring
db/             migrations (целевая схема Postgres), scripts
docs/           api (OpenAPI), architecture, onboarding
libs/js/        общие библиотеки: jwt, password, http-роутер, store, hub
proto/          gRPC/Protobuf
tests/e2e/      сквозные тесты
configs/        примеры конфигурации окружений
scripts/        вспомогательные скрипты
assets/         логотип (logo.png)
```

Документация: [`docs/architecture`](docs/architecture/README.md) · [`docs/onboarding`](docs/onboarding/README.md) · [`docs/api/openapi.yaml`](docs/api/openapi.yaml)
