CREATE TABLE IF NOT EXISTS guilds (
  guild_id        TEXT PRIMARY KEY,
  listen_mode     TEXT DEFAULT 'wake_word',
  wake_word       TEXT DEFAULT 'bot',
  stt_provider    TEXT DEFAULT 'speaches',
  tts_provider    TEXT DEFAULT 'edge-tts',
  llm_base_url    TEXT,
  llm_model       TEXT,
  mod_enabled     INTEGER DEFAULT 1,
  log_channel_id  TEXT,
  updated_at      TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS conversations (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id        TEXT REFERENCES guilds(guild_id),
  channel_id      TEXT,
  user_id         TEXT,
  user_transcript TEXT,
  bot_response    TEXT,
  stt_provider    TEXT,
  llm_model       TEXT,
  latency_ms      INTEGER,
  created_at      TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS mod_logs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id        TEXT REFERENCES guilds(guild_id),
  channel_id      TEXT,
  user_id         TEXT,
  trigger_text    TEXT,
  rule_matched    TEXT,
  action_taken    TEXT,
  created_at      TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_mod_guild_user ON mod_logs(guild_id, user_id);
CREATE INDEX IF NOT EXISTS idx_mod_created ON mod_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_conv_guild_channel ON conversations(guild_id, channel_id);
CREATE INDEX IF NOT EXISTS idx_conv_user ON conversations(user_id);
CREATE INDEX IF NOT EXISTS idx_conv_created ON conversations(created_at);
