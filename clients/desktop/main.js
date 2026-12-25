'use strict';
// Десктоп-оболочка (Electron): открывает веб-клиент с вашего сервера в отдельном окне.
// Адрес сервера хранится в config.json в папке данных приложения.
const { app, BrowserWindow, Menu, ipcMain, shell, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { buildServerUrl, parseBadge } = require('./lib');

// Папка данных фиксирована: именно сюда установщик Windows пишет первоначальный config.json
// (%APPDATA%\VEXORA\config.json), поэтому путь не должен зависеть от имени пакета.
app.setPath('userData', path.join(app.getPath('appData'), 'VEXORA'));

const configPath = () => path.join(app.getPath('userData'), 'config.json');

// До переименования в VEXORA настройка лежала в %APPDATA%\Messenger: переносим один раз.
function migrateOldConfig() {
  try {
    const old = path.join(app.getPath('appData'), 'Messenger', 'config.json');
    if (!fs.existsSync(configPath()) && fs.existsSync(old)) {
      fs.mkdirSync(path.dirname(configPath()), { recursive: true });
      fs.copyFileSync(old, configPath());
    }
  } catch {
    /* не получилось — приложение просто спросит адрес заново */
  }
}
migrateOldConfig();

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    return {};
  }
}

function writeConfig(config) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(config));
}

let win = null;
let serverOrigin = null;
let lastBadge = 0;

function showSetup(error) {
  win.loadFile(path.join(__dirname, 'setup.html'), { query: error ? { error } : {} });
}

function showApp() {
  win.loadURL(serverOrigin);
}

// Страницами окна считаем только экран настройки (file://) и выбранный сервер.
function isInternal(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'file:' || u.origin === serverOrigin;
  } catch {
    return false;
  }
}

// Внешние ссылки открываем в обычном браузере, и только http/https.
function openExternal(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'http:' || u.protocol === 'https:') shell.openExternal(u.toString());
  } catch {
    /* некорректный URL игнорируем */
  }
}

function buildMenu() {
  const template = [
    {
      label: 'Файл',
      submenu: [
        { label: 'Сменить сервер…', click: () => win && showSetup() },
        { type: 'separator' },
        { role: 'quit', label: 'Выход' },
      ],
    },
    { label: 'Правка', role: 'editMenu' },
    {
      label: 'Вид',
      submenu: [
        { role: 'reload', label: 'Перезагрузить' },
        { role: 'togglefullscreen', label: 'Полный экран' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Масштаб 100%' },
        { role: 'zoomIn', label: 'Увеличить' },
        { role: 'zoomOut', label: 'Уменьшить' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 360,
    minHeight: 480,
    title: 'VEXORA',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#12141a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Заголовок «(N) VEXORA» → бейдж; мигаем окном, если пришло новое, а окно не в фокусе.
  win.on('page-title-updated', (_event, title) => {
    const count = parseBadge(title);
    app.setBadgeCount(count); // macOS и часть Linux; на Windows не поддерживается
    if (count > lastBadge && !win.isFocused()) win.flashFrame(true);
    lastBadge = count;
  });
  win.on('focus', () => win.flashFrame(false));

  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (isInternal(url)) return;
    event.preventDefault();
    openExternal(url);
  });
  win.webContents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
    // -3 = ERR_ABORTED (обычная отмена навигации), её не считаем ошибкой.
    if (isMainFrame && code !== -3 && serverOrigin) {
      showSetup(`Не удалось открыть ${serverOrigin}: ${description}`);
    }
  });

  // config.json: { "server": "адрес", "port": "порт или пусто" } — пишется установщиком или экраном настройки.
  const saved = readConfig();
  try {
    serverOrigin = saved.server ? buildServerUrl(saved.server, saved.port) : null;
  } catch {
    serverOrigin = null;
  }
  if (serverOrigin) showApp();
  else showSetup();
}

// Для предзаполнения формы настройки: то, что сохранено (в т. ч. установщиком).
ipcMain.handle('server:get', () => {
  const saved = readConfig();
  return { address: saved.server || '', port: saved.port == null ? '' : String(saved.port) };
});

// Сохранять адрес может только локальная страница настройки, а не загруженный сайт.
ipcMain.handle('server:save', (event, payload) => {
  if (!event.senderFrame?.url.startsWith('file://')) return { ok: false, error: 'Запрещено' };
  const address = String(payload?.address ?? '');
  const port = String(payload?.port ?? '');
  let origin;
  try {
    origin = buildServerUrl(address, port);
  } catch (err) {
    return { ok: false, error: err.message };
  }
  serverOrigin = origin;
  writeConfig({ server: address.trim(), port: port.trim() });
  showApp();
  return { ok: true, origin };
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(() => {
    // Веб-клиенту не нужны камера, микрофон, геолокация и т. п.
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    buildMenu();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
