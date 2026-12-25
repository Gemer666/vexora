'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Главный процесс принимает server:save только от локальной страницы настройки (file://).
contextBridge.exposeInMainWorld('desktop', {
  getServer: () => ipcRenderer.invoke('server:get'),
  saveServer: (url) => ipcRenderer.invoke('server:save', url),
});
