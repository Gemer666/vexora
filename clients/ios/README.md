# iOS (Swift / SwiftUI) — заглушка

**Статус:** не реализован.

Клиент работает с тем же API, что и веб: контракт — `docs/api/openapi.yaml`, события realtime — `docs/architecture/README.md`.

**Подсказки по реализации**
- Realtime: `URLSession` с `bytes(for:)` и разбором SSE-кадров (или перейти на WebSocket после изменения gateway).
- Токен хранить в Keychain.
- Push — через APNs, когда появится `notification-service`.
