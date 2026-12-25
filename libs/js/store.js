'use strict';
// Простое хранилище в памяти с атомарной записью в JSON-файл.
// Это dev-реализация: в проде заменяется на PostgreSQL (см. /db/migrations).
const fs = require('node:fs');
const path = require('node:path');

class Store {
  constructor(file) {
    this.file = file || null;
    this.data = { users: [], chats: [], messages: [] };
    this._timer = null;
    if (this.file && fs.existsSync(this.file)) {
      try {
        const loaded = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        this.data = { users: [], chats: [], messages: [], ...loaded };
      } catch (err) {
        console.error(`[store] не удалось прочитать ${this.file}: ${err.message}`);
      }
    }
  }

  get users() { return this.data.users; }
  get chats() { return this.data.chats; }
  get messages() { return this.data.messages; }

  // Отложенное сохранение (схлопывает частые записи).
  save() {
    if (!this.file) return;
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.flush(), 200);
    this._timer.unref?.();
  }

  flush() {
    if (!this.file) return;
    clearTimeout(this._timer);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { Store };
