-- 001_init: core schema for The Digital Dollhouse.
-- All user-owned rows carry user_id with ON DELETE CASCADE so account deletion is complete.
-- Timestamps are ISO-8601 UTC strings; "day" columns are local calendar dates (YYYY-MM-DD).

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  display_name  TEXT NOT NULL,
  onboarded     INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL
);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,          -- SHA-256 of the session token, never the token itself
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE user_preferences (
  user_id              TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme                TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light','dark','system')),
  timezone             TEXT NOT NULL DEFAULT 'UTC',
  availability_json    TEXT NOT NULL,     -- {"weekday":{"start":"08:00","end":"22:00"},"weekend":{...}}
  daily_load_minutes   INTEGER NOT NULL DEFAULT 240 CHECK (daily_load_minutes BETWEEN 30 AND 960),
  disabled_quests_json TEXT NOT NULL DEFAULT '[]',
  notifications_json   TEXT NOT NULL DEFAULT '{"reminders":true,"achievements":true}',
  reduced_motion       INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE user_goals (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  category   TEXT NOT NULL,
  target_date TEXT,
  achieved   INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_goals_user ON user_goals(user_id);

CREATE TABLE avatars (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  config_json TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE avatar_presets (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  config_json TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  UNIQUE (user_id, name)
);

CREATE TABLE rooms (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme_id    TEXT NOT NULL,
  wall_color  TEXT NOT NULL,
  wallpaper   TEXT NOT NULL,
  floor_color TEXT NOT NULL,
  flooring    TEXT NOT NULL,
  rug_color   TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- Placement and appearance of each object (core furniture and placed decor) in a user's room.
CREATE TABLE room_objects (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL,              -- core key ("desk") or decor item id ("decor_globe")
  x          REAL NOT NULL,
  y          REAL NOT NULL,
  color      TEXT,
  flipped    INTEGER NOT NULL DEFAULT 0,
  visible    INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, object_key)
);

-- Progression state, written only by the rules engine.
CREATE TABLE room_object_progress (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL,
  level      INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 5),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, object_key)
);

CREATE TABLE room_layouts (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  layout_json TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  UNIQUE (user_id, name)
);

CREATE TABLE activities (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  description      TEXT NOT NULL DEFAULT '',
  category         TEXT NOT NULL,
  frequency        TEXT NOT NULL CHECK (frequency IN ('once','daily','weekly')),
  days_of_week     TEXT NOT NULL DEFAULT '[]',   -- JSON array of 0..6 (Sun..Sat) for weekly
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 720),
  target           TEXT NOT NULL DEFAULT '',
  priority         TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  start_time       TEXT,                         -- HH:MM local
  start_date       TEXT NOT NULL,                -- first scheduled day (or the day for one-time)
  end_date         TEXT,
  due_date         TEXT,
  notes            TEXT NOT NULL DEFAULT '',
  archived         INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX idx_activities_user ON activities(user_id, archived);

-- One row per completed occurrence. The UNIQUE constraint is the core duplicate-reward guard:
-- a recurring activity can be completed once per scheduled day; a one-time activity once ever.
CREATE TABLE activity_completions (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_id      TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  occurrence_key   TEXT NOT NULL,   -- YYYY-MM-DD for recurring, 'once' for one-time
  day              TEXT NOT NULL,   -- local day the completion counts for
  category         TEXT NOT NULL,   -- snapshot, so analytics survive later edits
  duration_minutes INTEGER NOT NULL,
  notes            TEXT NOT NULL DEFAULT '',
  completed_at     TEXT NOT NULL,
  event_id         TEXT NOT NULL,
  UNIQUE (activity_id, occurrence_key)
);
CREATE INDEX idx_completions_user_day ON activity_completions(user_id, day);

CREATE TABLE habit_streaks (
  activity_id     TEXT PRIMARY KEY REFERENCES activities(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  current_streak  INTEGER NOT NULL DEFAULT 0,
  longest_streak  INTEGER NOT NULL DEFAULT 0,
  last_occurrence TEXT,
  updated_at      TEXT NOT NULL
);

CREATE TABLE sleep_logs (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  night      TEXT NOT NULL,       -- the date the night started
  hours      REAL NOT NULL CHECK (hours BETWEEN 0 AND 16),
  bedtime    TEXT,
  quality    INTEGER CHECK (quality BETWEEN 1 AND 5),
  created_at TEXT NOT NULL,
  UNIQUE (user_id, night)
);

CREATE TABLE journal_entries (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        TEXT NOT NULL,
  mood       INTEGER CHECK (mood BETWEEN 1 AND 5),
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_journal_user ON journal_entries(user_id, day);

-- Aggregate counters that drive progression. Only the rules engine writes here.
CREATE TABLE user_stats (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stat    TEXT NOT NULL,
  value   REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, stat)
);

-- Distinct-day markers so "days with X" stats can only grow once per day.
CREATE TABLE user_stat_days (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stat    TEXT NOT NULL,
  day     TEXT NOT NULL,
  PRIMARY KEY (user_id, stat, day)
);

CREATE TABLE xp_transactions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  track      TEXT NOT NULL,
  amount     INTEGER NOT NULL CHECK (amount >= 0),
  requested  INTEGER NOT NULL,          -- amount before the daily cap was applied
  reason     TEXT NOT NULL,
  day        TEXT NOT NULL,
  event_id   TEXT NOT NULL,
  rule_id    TEXT NOT NULL,
  dedupe_key TEXT,                      -- optional "once per X" key
  created_at TEXT NOT NULL
);
CREATE INDEX idx_xp_user_day ON xp_transactions(user_id, day, track);
CREATE UNIQUE INDEX idx_xp_dedupe ON xp_transactions(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE achievements (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL,
  stat        TEXT NOT NULL,
  threshold   REAL NOT NULL,
  reward_item TEXT REFERENCES unlockable_items(id),
  icon        TEXT NOT NULL
);

CREATE TABLE user_achievements (
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL REFERENCES achievements(id),
  unlocked_at    TEXT NOT NULL,
  event_id       TEXT NOT NULL,
  PRIMARY KEY (user_id, achievement_id)
);

CREATE TABLE unlockable_items (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('decor','avatar')),
  slot        TEXT,
  is_default  INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL
);

CREATE TABLE inventory (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL REFERENCES unlockable_items(id),
  source      TEXT NOT NULL,               -- 'default' | 'achievement:<id>'
  acquired_at TEXT NOT NULL,
  seen        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, item_id)
);

CREATE TABLE quests (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL,
  period_key  TEXT NOT NULL,              -- YYYY-MM-DD for daily, YYYY-Www for weekly
  progress    REAL NOT NULL DEFAULT 0,
  target      REAL NOT NULL,
  completed_at TEXT,
  UNIQUE (user_id, template_id, period_key)
);

-- Append-only log of every domain event. idempotency_key makes re-delivery a no-op.
CREATE TABLE domain_events (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type            TEXT NOT NULL,
  payload_json    TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  caused_by       TEXT,                    -- parent event id for derived events
  created_at      TEXT NOT NULL,
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX idx_events_user_type ON domain_events(user_id, type, created_at);

CREATE TABLE rule_definitions (
  id          TEXT PRIMARY KEY,
  version     INTEGER NOT NULL,
  description TEXT NOT NULL,
  triggers    TEXT NOT NULL,              -- JSON array of event types
  enabled     INTEGER NOT NULL DEFAULT 1
);

-- A rule runs at most once per event: the second guard against duplicate effects.
CREATE TABLE rule_executions (
  id           TEXT PRIMARY KEY,
  rule_id      TEXT NOT NULL REFERENCES rule_definitions(id),
  event_id     TEXT NOT NULL REFERENCES domain_events(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  effects_json TEXT NOT NULL,
  executed_at  TEXT NOT NULL,
  UNIQUE (rule_id, event_id)
);

CREATE TABLE notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  event_id   TEXT,
  read       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_notifications_user ON notifications(user_id, read, created_at);

CREATE TABLE ai_conversations (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE ai_messages (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content         TEXT NOT NULL,
  provider        TEXT,
  created_at      TEXT NOT NULL
);
CREATE INDEX idx_ai_messages_conv ON ai_messages(conversation_id, created_at);

-- Structured suggestions. Nothing is applied until the user accepts.
CREATE TABLE ai_recommendations (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  title       TEXT NOT NULL,
  rationale   TEXT NOT NULL,
  action_json TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','dismissed')),
  created_at  TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX idx_ai_recs_user ON ai_recommendations(user_id, status);
