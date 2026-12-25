'use strict';
// Хаб realtime-соединений (Server-Sent Events). Хранит подписчиков по userId.

class Hub {
  constructor() {
    this.clients = new Map(); // userId -> Set<res>
    this.onPresence = null; // (userId, online) => void
  }

  isOnline(userId) {
    return (this.clients.get(userId)?.size || 0) > 0;
  }

  get connections() {
    let n = 0;
    for (const set of this.clients.values()) n += set.size;
    return n;
  }

  subscribe(userId, res) {
    let set = this.clients.get(userId);
    const wasOffline = !set || set.size === 0;
    if (!set) {
      set = new Set();
      this.clients.set(userId, set);
    }
    set.add(res);
    if (wasOffline) this.onPresence?.(userId, true);
    return () => {
      set.delete(res);
      if (set.size === 0) {
        this.clients.delete(userId);
        this.onPresence?.(userId, false);
      }
    };
  }

  publish(userIds, event, data) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const userId of new Set(userIds)) {
      for (const res of this.clients.get(userId) || []) res.write(frame);
    }
  }

  heartbeat() {
    for (const set of this.clients.values()) {
      for (const res of set) res.write(': ping\n\n');
    }
  }
}

module.exports = { Hub };
