-- Целевая схема PostgreSQL (dev-сервер хранит данные в JSON и эту схему не применяет).
-- Соответствует модели из docs/architecture/README.md.

BEGIN;

CREATE TABLE users (
  id            uuid PRIMARY KEY,
  username      text        NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9_]{3,32}$'),
  display_name  text        NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 64),
  password_hash text        NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chats (
  id         uuid PRIMARY KEY,
  type       text        NOT NULL CHECK (type IN ('direct', 'group')),
  title      text        CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 64),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((type = 'group') = (title IS NOT NULL))
);

CREATE TABLE chat_members (
  chat_id   uuid        NOT NULL REFERENCES chats (id) ON DELETE CASCADE,
  user_id   uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, user_id)
);
CREATE INDEX chat_members_user_idx ON chat_members (user_id);

CREATE TABLE messages (
  id         uuid PRIMARY KEY,
  chat_id    uuid        NOT NULL REFERENCES chats (id) ON DELETE CASCADE,
  sender_id  uuid        NOT NULL REFERENCES users (id),
  text       text        NOT NULL CHECK (char_length(text) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Выборка страницы истории: WHERE chat_id = $1 AND (created_at, id) < ($2, $3) ORDER BY created_at DESC, id DESC
CREATE INDEX messages_chat_created_idx ON messages (chat_id, created_at DESC, id DESC);
CREATE INDEX messages_text_fts_idx ON messages USING gin (to_tsvector('simple', text));

CREATE TABLE message_reads (
  message_id uuid        NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
  user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  read_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX message_reads_user_idx ON message_reads (user_id);

COMMIT;
