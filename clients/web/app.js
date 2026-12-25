'use strict';
// Веб-клиент: чистый JS без сборки. Весь пользовательский текст выводится через textContent
// (никакого innerHTML), поэтому XSS через сообщения исключён.
(() => {
  const state = {
    token: localStorage.getItem('token'),
    me: null,
    chats: [],
    activeId: null,
    messages: {}, // chatId -> Message[]
    hasMore: {}, // chatId -> boolean
    typing: {}, // chatId -> timestamp, до которого показываем «печатает…»
    es: null,
    query: '',
    found: [],
    foundFor: null,
  };
  const ui = {};
  const root = document.getElementById('app');

  // ---------- утилиты ----------
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value == null || value === false) continue;
      if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
      else if (key === 'class') el.className = value;
      else if (key === 'text') el.textContent = value;
      else el.setAttribute(key, value === true ? '' : value);
    }
    for (const child of children.flat()) {
      if (child == null || child === false) continue;
      el.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return el;
  }

  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch(`/api${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(state.token ? { authorization: `Bearer ${state.token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && state.token && !path.startsWith('/auth/')) logout();
      throw new Error(data.error || `Ошибка ${res.status}`);
    }
    return data;
  }

  const COLORS = ['#e57373', '#f06292', '#ba68c8', '#7986cb', '#4fc3f7', '#4db6ac', '#81c784', '#ffb74d', '#a1887f', '#90a4ae'];
  function colorOf(id) {
    let n = 0;
    for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
    return COLORS[n % COLORS.length];
  }
  function avatar(id, name, online) {
    const first = Array.from(String(name).trim())[0] || '?';
    const el = h('div', { class: 'avatar' }, first.toUpperCase(), online ? h('span', { class: 'dot' }) : null);
    el.style.background = colorOf(id);
    return el;
  }

  const fmtTime = (ts) => new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  const fmtListTime = (ts) =>
    sameDay(ts, Date.now()) ? fmtTime(ts) : new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  const fmtDay = (ts) =>
    sameDay(ts, Date.now()) ? 'Сегодня' : new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

  const chatById = (id) => state.chats.find((c) => c.id === id) || null;
  const nameIn = (chat, userId) => chat.members.find((m) => m.id === userId)?.displayName || '?';
  const lastTs = (c) => c.lastMessage?.createdAt ?? c.createdAt;
  const sortChats = () => state.chats.sort((a, b) => lastTs(b) - lastTs(a));

  function upsertChat(chat) {
    const i = state.chats.findIndex((c) => c.id === chat.id);
    if (i >= 0) state.chats[i] = chat;
    else state.chats.push(chat);
    sortChats();
  }

  // ---------- авторизация ----------
  function field(label, input) {
    return h('div', { class: 'field' }, h('label', { text: label }), input);
  }

  function renderAuth(mode = 'login') {
    const isReg = mode === 'register';
    const err = h('div', { class: 'error' });
    const username = h('input', { type: 'text', autocomplete: 'username', autocapitalize: 'none', required: true });
    const display = h('input', { type: 'text', autocomplete: 'nickname', maxlength: '64' });
    const pass = h('input', {
      type: 'password',
      autocomplete: isReg ? 'new-password' : 'current-password',
      required: true,
    });
    const submit = h('button', { class: 'btn', type: 'submit', text: isReg ? 'Создать аккаунт' : 'Войти' });

    const form = h(
      'form',
      {
        class: 'auth-card',
        onsubmit: async (e) => {
          e.preventDefault();
          err.textContent = '';
          submit.disabled = true;
          try {
            const body = { username: username.value, password: pass.value };
            if (isReg) body.displayName = display.value;
            const data = await api(isReg ? '/auth/register' : '/auth/login', { method: 'POST', body });
            state.token = data.token;
            localStorage.setItem('token', data.token);
            state.me = data.user;
            await startApp();
          } catch (ex) {
            err.textContent = ex.message;
          } finally {
            submit.disabled = false;
          }
        },
      },
      h('img', { class: 'logo', src: '/icon.png', alt: '', width: '72', height: '72' }),
      h('h1', { text: 'VEXORA' }),
      h('p', { class: 'tagline', text: 'Цифровая связь будущего' }),
      h('p', { class: 'sub', text: isReg ? 'Создайте аккаунт' : 'Войдите в аккаунт' }),
      field('Логин', username),
      isReg ? field('Имя (необязательно)', display) : null,
      field(isReg ? 'Пароль (не короче 8 символов)' : 'Пароль', pass),
      err,
      submit,
      h('button', {
        class: 'link',
        type: 'button',
        text: isReg ? 'Уже есть аккаунт? Войти' : 'Нет аккаунта? Зарегистрироваться',
        onclick: () => renderAuth(isReg ? 'login' : 'register'),
      }),
    );
    root.replaceChildren(h('div', { class: 'auth' }, form));
    username.focus();
  }

  function logout() {
    closeEvents();
    state.token = null;
    state.me = null;
    state.chats = [];
    state.activeId = null;
    state.messages = {};
    state.hasMore = {};
    state.typing = {};
    state.query = '';
    state.found = [];
    state.foundFor = null;
    localStorage.removeItem('token');
    document.title = 'VEXORA';
    renderAuth('login');
  }

  // ---------- каркас приложения ----------
  async function startApp() {
    buildShell();
    await loadChats();
    connectEvents();
  }

  function buildShell() {
    ui.search = h('input', { type: 'search', placeholder: 'Поиск чатов и людей', oninput: onSearchInput });
    ui.list = h('div', { class: 'list' });
    ui.chat = h('section', { class: 'chat' });
    ui.shell = h(
      'div',
      { class: 'shell' },
      h(
        'aside',
        { class: 'sidebar' },
        h(
          'div',
          { class: 'side-head' },
          h('div', { class: 'me' }, state.me.displayName, h('small', { text: `@${state.me.username}` })),
          h(
            'div',
            {},
            h('button', { class: 'link', onclick: openGroupDialog, text: '＋ Группа' }),
            h('button', { class: 'link', onclick: logout, text: 'Выйти' }),
          ),
        ),
        h('div', { class: 'side-search' }, ui.search),
        ui.list,
      ),
      ui.chat,
    );
    root.replaceChildren(ui.shell);
    renderList();
    renderChat();
  }

  async function loadChats() {
    try {
      const data = await api('/chats');
      state.chats = data.chats;
      if (state.activeId && !chatById(state.activeId)) closeChat();
      renderList();
      renderStatus();
    } catch (ex) {
      ui.list.replaceChildren(h('div', { class: 'empty', text: ex.message }));
    }
  }

  // ---------- список чатов и поиск ----------
  let searchTimer;
  function onSearchInput() {
    state.query = ui.search.value;
    state.found = [];
    state.foundFor = null;
    renderList();
    clearTimeout(searchTimer);
    const q = state.query.trim();
    if (q.length < 2) return;
    searchTimer = setTimeout(async () => {
      try {
        const data = await api(`/users?q=${encodeURIComponent(q)}`);
        if (state.query.trim() === q) {
          state.found = data.users;
          state.foundFor = q.toLowerCase();
          renderList();
        }
      } catch {
        /* ошибка поиска не критична */
      }
    }, 250);
  }

  function renderList() {
    const q = state.query.trim().toLowerCase();
    const chats = q ? state.chats.filter((c) => c.title.toLowerCase().includes(q)) : state.chats;
    const nodes = [];
    if (chats.length) {
      if (q) nodes.push(h('div', { class: 'list-title', text: 'Чаты' }));
      chats.forEach((c) => nodes.push(chatRow(c)));
    }
    if (q.length >= 2 && state.foundFor === q) {
      nodes.push(h('div', { class: 'list-title', text: 'Люди' }));
      if (state.found.length) state.found.forEach((u) => nodes.push(userRow(u)));
      else nodes.push(h('div', { class: 'empty', text: 'Никого не найдено' }));
    }
    if (!nodes.length) {
      nodes.push(h('div', { class: 'empty', text: 'Чатов пока нет. Найдите человека через поиск и напишите ему.' }));
    }
    ui.list.replaceChildren(...nodes);

    const unread = state.chats.reduce((n, c) => n + c.unread, 0);
    document.title = unread ? `(${unread}) VEXORA` : 'VEXORA';
  }

  function chatRow(c) {
    const online = c.type === 'direct' && c.members.some((m) => m.id !== state.me.id && m.online);
    const last = c.lastMessage;
    let preview = 'Нет сообщений';
    if (last) {
      const who = last.senderId === state.me.id ? 'Вы: ' : c.type === 'group' ? `${nameIn(c, last.senderId)}: ` : '';
      preview = who + last.text;
    }
    return h(
      'button',
      { class: `row${c.id === state.activeId ? ' active' : ''}`, onclick: () => openChat(c.id) },
      avatar(c.id, c.title, online),
      h(
        'div',
        { class: 'row-main' },
        h(
          'div',
          { class: 'row-top' },
          h('span', { class: 'row-title', text: c.title }),
          last ? h('span', { class: 'row-time', text: fmtListTime(last.createdAt) }) : null,
        ),
        h(
          'div',
          { class: 'row-bottom' },
          h('span', { class: 'row-last', text: preview }),
          c.unread ? h('span', { class: 'badge', text: c.unread > 99 ? '99+' : String(c.unread) }) : null,
        ),
      ),
    );
  }

  function userRow(u) {
    return h(
      'button',
      { class: 'row', onclick: () => startDirect(u.id) },
      avatar(u.id, u.displayName, false),
      h(
        'div',
        { class: 'row-main' },
        h('div', { class: 'row-title', text: u.displayName }),
        h('div', { class: 'row-last', text: `@${u.username}` }),
      ),
    );
  }

  async function startDirect(userId) {
    try {
      const data = await api('/chats', { method: 'POST', body: { userId } });
      upsertChat(data.chat);
      state.query = '';
      state.found = [];
      state.foundFor = null;
      ui.search.value = '';
      openChat(data.chat.id);
    } catch (ex) {
      flash(ex.message);
    }
  }

  // ---------- окно чата ----------
  function openChat(id) {
    state.activeId = id;
    ui.shell.classList.add('has-chat');
    renderList();
    renderChat();
    if (!state.messages[id]) loadMessages(id);
    else markReadIfNeeded(id);
  }

  function closeChat() {
    state.activeId = null;
    if (ui.shell) ui.shell.classList.remove('has-chat');
    renderList();
    renderChat();
  }

  let lastTypingSent = 0;
  function onTyping() {
    const now = Date.now();
    if (!state.activeId || !ui.input.value || now - lastTypingSent < 2500) return;
    lastTypingSent = now;
    api(`/chats/${state.activeId}/typing`, { method: 'POST' }).catch(() => {});
  }

  function renderChat() {
    const chat = chatById(state.activeId);
    if (!chat) {
      ui.chat.replaceChildren(h('div', { class: 'chat-empty', text: 'Выберите чат слева' }));
      ui.messages = ui.status = ui.input = null;
      return;
    }
    ui.status = h('div', { class: 's' });
    ui.messages = h('div', { class: 'messages' });
    ui.input = h('input', {
      type: 'text',
      placeholder: 'Сообщение',
      autocomplete: 'off',
      maxlength: '4000',
      oninput: onTyping,
    });
    ui.chat.replaceChildren(
      h(
        'div',
        { class: 'chat-head' },
        h('button', { class: 'link back', onclick: closeChat, text: '←' }),
        avatar(chat.id, chat.title, false),
        h('div', { class: 'titles' }, h('div', { class: 't', text: chat.title }), ui.status),
      ),
      ui.messages,
      h('form', { class: 'composer', onsubmit: onSend }, ui.input, h('button', { class: 'btn', type: 'submit', text: 'Отправить' })),
    );
    renderStatus();
    renderMessages({ forceBottom: true });
    ui.input.focus();
  }

  function renderStatus() {
    const chat = chatById(state.activeId);
    if (!chat || !ui.status) return;
    let text;
    if ((state.typing[chat.id] || 0) > Date.now()) text = 'печатает…';
    else if (chat.type === 'group') text = `Участников: ${chat.members.length}`;
    else text = chat.members.some((m) => m.id !== state.me.id && m.online) ? 'в сети' : 'не в сети';
    ui.status.textContent = text;
  }

  function flash(message) {
    if (!ui.status) return;
    ui.status.textContent = message;
    ui.status.style.color = 'var(--danger)';
    setTimeout(() => {
      if (ui.status) ui.status.style.color = '';
      renderStatus();
    }, 3000);
  }

  function messageNode(chat, m) {
    const mine = m.senderId === state.me.id;
    const ticks = mine ? (m.readBy.length > 1 ? ' ✓✓' : ' ✓') : '';
    return h(
      'div',
      { class: `msg${mine ? ' mine' : ''}` },
      !mine && chat.type === 'group' ? h('div', { class: 'author', text: nameIn(chat, m.senderId) }) : null,
      m.text,
      h('div', { class: 'meta', text: fmtTime(m.createdAt) + ticks }),
    );
  }

  function renderMessages({ forceBottom = false, keepOffset = false } = {}) {
    if (!ui.messages) return;
    const chat = chatById(state.activeId);
    const msgs = state.messages[state.activeId];
    const el = ui.messages;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    const prevHeight = el.scrollHeight;
    const prevTop = el.scrollTop;

    const nodes = [];
    if (!msgs) {
      nodes.push(h('div', { class: 'empty', text: 'Загрузка…' }));
    } else {
      if (state.hasMore[chat.id]) {
        nodes.push(h('button', { class: 'link more', onclick: loadOlder, text: 'Показать более ранние' }));
      }
      if (!msgs.length) nodes.push(h('div', { class: 'empty', text: 'Сообщений пока нет. Напишите первым!' }));
      let prev = null;
      for (const m of msgs) {
        if (!prev || !sameDay(prev.createdAt, m.createdAt)) nodes.push(h('div', { class: 'day', text: fmtDay(m.createdAt) }));
        nodes.push(messageNode(chat, m));
        prev = m;
      }
    }
    el.replaceChildren(...nodes);

    if (keepOffset) el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
    else if (forceBottom || nearBottom) el.scrollTop = el.scrollHeight;
  }

  async function loadMessages(chatId) {
    try {
      const data = await api(`/chats/${chatId}/messages?limit=50`);
      state.messages[chatId] = data.messages;
      state.hasMore[chatId] = data.hasMore;
      if (chatId === state.activeId) {
        renderMessages({ forceBottom: true });
        markReadIfNeeded(chatId);
      }
    } catch (ex) {
      flash(ex.message);
    }
  }

  async function loadOlder() {
    const id = state.activeId;
    const msgs = state.messages[id];
    if (!id || !msgs?.length) return;
    try {
      const data = await api(`/chats/${id}/messages?limit=50&before=${encodeURIComponent(msgs[0].id)}`);
      state.messages[id] = [...data.messages, ...msgs];
      state.hasMore[id] = data.hasMore;
      if (id === state.activeId) renderMessages({ keepOffset: true });
    } catch (ex) {
      flash(ex.message);
    }
  }

  async function onSend(e) {
    e.preventDefault();
    const chat = chatById(state.activeId);
    const input = ui.input;
    const text = input.value.trim();
    if (!chat || !text) return;
    input.value = '';
    try {
      const data = await api(`/chats/${chat.id}/messages`, { method: 'POST', body: { text } });
      addMessage(data.message);
    } catch (ex) {
      input.value = text;
      flash(ex.message);
    }
  }

  // Единая точка добавления сообщения (из ответа API и из SSE; дубликаты отбрасываются).
  function addMessage(m) {
    const chat = chatById(m.chatId);
    if (!chat) {
      loadChats();
      return;
    }
    const known = chat.lastMessage && (chat.lastMessage.id === m.id || chat.lastMessage.createdAt > m.createdAt);
    if (!known) {
      chat.lastMessage = m;
      if (m.senderId !== state.me.id) chat.unread += 1;
    }
    const list = state.messages[m.chatId];
    if (list && !list.some((x) => x.id === m.id)) list.push(m);
    sortChats();

    if (m.chatId === state.activeId) {
      renderMessages({ forceBottom: m.senderId === state.me.id });
      markReadIfNeeded(m.chatId);
    }
    renderList();
  }

  function markReadIfNeeded(chatId) {
    const chat = chatById(chatId);
    if (!chat || chatId !== state.activeId || chat.unread === 0 || document.visibilityState !== 'visible') return;
    chat.unread = 0;
    renderList();
    api(`/chats/${chatId}/read`, { method: 'POST' }).catch(() => {});
  }

  document.addEventListener('visibilitychange', () => state.activeId && markReadIfNeeded(state.activeId));
  window.addEventListener('focus', () => state.activeId && markReadIfNeeded(state.activeId));

  // ---------- новая группа ----------
  function openGroupDialog() {
    const peers = new Map();
    for (const c of state.chats) {
      if (c.type !== 'direct') continue;
      for (const m of c.members) if (m.id !== state.me.id) peers.set(m.id, m);
    }
    const title = h('input', { type: 'text', placeholder: 'Название группы', maxlength: '64' });
    const err = h('div', { class: 'error' });
    const boxes = [...peers.values()].map((u) => {
      const cb = h('input', { type: 'checkbox' });
      return { id: u.id, cb, row: h('label', { class: 'pick' }, cb, avatar(u.id, u.displayName, false), u.displayName) };
    });
    const close = () => bg.remove();
    const bg = h(
      'div',
      { class: 'modal-bg', onclick: (e) => e.target === bg && close() },
      h(
        'form',
        {
          class: 'modal',
          onsubmit: async (e) => {
            e.preventDefault();
            err.textContent = '';
            const memberIds = boxes.filter((b) => b.cb.checked).map((b) => b.id);
            try {
              const data = await api('/chats', { method: 'POST', body: { title: title.value, memberIds } });
              upsertChat(data.chat);
              close();
              openChat(data.chat.id);
            } catch (ex) {
              err.textContent = ex.message;
            }
          },
        },
        h('h2', { text: 'Новая группа' }),
        title,
        boxes.length
          ? h('div', {}, boxes.map((b) => b.row))
          : h('div', { class: 'empty', text: 'Сначала начните хотя бы один личный чат' }),
        err,
        h(
          'div',
          { class: 'actions' },
          h('button', { class: 'btn ghost', type: 'button', onclick: close, text: 'Отмена' }),
          h('button', { class: 'btn', type: 'submit', text: 'Создать' }),
        ),
      ),
    );
    document.body.append(bg);
    title.focus();
  }

  // ---------- realtime (SSE) ----------
  function closeEvents() {
    if (state.es) state.es.close();
    state.es = null;
  }

  function connectEvents() {
    closeEvents();
    if (!state.token) return;
    const es = new EventSource(`/api/events?token=${encodeURIComponent(state.token)}`);
    state.es = es;
    const on = (name, fn) => es.addEventListener(name, (ev) => fn(JSON.parse(ev.data)));

    // При каждом (пере)подключении досинхронизируем состояние, чтобы не потерять события.
    on('ready', async () => {
      await loadChats();
      if (state.activeId) loadMessages(state.activeId);
    });
    on('message', ({ message }) => addMessage(message));
    on('chat', ({ chat }) => {
      upsertChat(chat);
      renderList();
    });
    on('read', ({ chatId, userId, messageIds }) => {
      const list = state.messages[chatId];
      if (list) {
        for (const m of list) {
          if (messageIds.includes(m.id) && !m.readBy.includes(userId)) m.readBy.push(userId);
        }
      }
      const chat = chatById(chatId);
      if (chat && userId === state.me.id) chat.unread = 0;
      if (chatId === state.activeId) renderMessages();
      renderList();
    });
    on('typing', ({ chatId, userId }) => {
      if (userId === state.me.id) return;
      state.typing[chatId] = Date.now() + 3000;
      if (chatId === state.activeId) {
        renderStatus();
        setTimeout(renderStatus, 3100);
      }
    });
    on('presence', ({ userId, online }) => {
      for (const c of state.chats) for (const m of c.members) if (m.id === userId) m.online = online;
      renderList();
      renderStatus();
    });

    es.onerror = async () => {
      // Браузер переподключается сам, пока соединение не закрыто окончательно (например, ответ 401/5xx).
      if (state.es !== es || es.readyState !== EventSource.CLOSED) return;
      try {
        await api('/me'); // при 401 api() сам выполнит logout()
      } catch {
        /* сеть недоступна */
      }
      if (state.token && state.es === es) setTimeout(connectEvents, 3000);
    };
  }

  // ---------- старт ----------
  (async () => {
    if (!state.token) return renderAuth('login');
    try {
      const data = await api('/me');
      state.me = data.user;
      await startApp();
    } catch {
      if (state.token) renderAuth('login'); // сервер недоступен: токен сохраняем, показываем форму входа
    }
  })();
})();
