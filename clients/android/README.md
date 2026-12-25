# VEXORA для Android

WebView-оболочка над веб-клиентом VEXORA (как `clients/desktop`): при первом запуске спрашивает адрес и порт сервера,
запоминает их; «Сменить сервер» — в меню. Токен хранится в localStorage WebView, realtime (SSE) работает штатно.

## Сборка APK
**Android Studio:** File → Open → эта папка → дождаться Gradle Sync → Build → Build APK(s).
Итог: `app/build/outputs/apk/debug/app-debug.apk`.

**Командная строка** (JDK 17, Android SDK, Gradle 8.7): `gradle :app:assembleDebug`.

**GitHub:** залить папку в репозиторий → Actions → «Android APK» → Run workflow → скачать artifact.

Запуск сервера для теста: `npm start` в корне проекта. Эмулятор видит ваш ПК по `10.0.2.2:3000`, телефон — по IP ПК в локальной сети.
Приложение разрешает http (для dev-сервера); для продакшена используйте https.
