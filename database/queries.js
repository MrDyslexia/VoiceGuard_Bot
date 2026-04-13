import { getDB } from "./db.js";

// ─── Guild ───────────────────────────────────────────────────────────────────

export function getGuild(guildId) {
  return getDB().prepare("SELECT * FROM guilds WHERE guild_id = ?").get(guildId);
}

export function upsertGuild(guildId) {
  getDB()
    .prepare(
      "INSERT OR IGNORE INTO guilds (guild_id) VALUES (?)"
    )
    .run(guildId);
  return getGuild(guildId);
}

export function updateGuildField(guildId, field, value) {
  const allowed = [
    "listen_mode", "wake_word", "stt_provider", "tts_provider",
    "llm_base_url", "llm_model", "mod_enabled", "log_channel_id",
  ];
  if (!allowed.includes(field)) throw new Error(`Campo no permitido: ${field}`);
  getDB()
    .prepare(
      `UPDATE guilds SET ${field} = ?, updated_at = datetime('now') WHERE guild_id = ?`
    )
    .run(value, guildId);
}

// ─── Conversations ────────────────────────────────────────────────────────────

export function insertConversation(data) {
  const { guild_id, channel_id, user_id, user_transcript, bot_response,
          stt_provider, llm_model, latency_ms } = data;
  getDB()
    .prepare(
      `INSERT INTO conversations
        (guild_id, channel_id, user_id, user_transcript, bot_response,
         stt_provider, llm_model, latency_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(guild_id, channel_id, user_id, user_transcript, bot_response,
         stt_provider, llm_model, latency_ms);
}

// ─── Mod logs ─────────────────────────────────────────────────────────────────

export function insertModLog(data) {
  const { guild_id, channel_id, user_id, trigger_text, rule_matched, action_taken } = data;
  getDB()
    .prepare(
      `INSERT INTO mod_logs
        (guild_id, channel_id, user_id, trigger_text, rule_matched, action_taken)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(guild_id, channel_id, user_id, trigger_text, rule_matched, action_taken);
}

export function getModLogs(guildId, userId = null, limit = 20) {
  if (userId) {
    return getDB()
      .prepare(
        "SELECT * FROM mod_logs WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT ?"
      )
      .all(guildId, userId, limit);
  }
  return getDB()
    .prepare(
      "SELECT * FROM mod_logs WHERE guild_id = ? ORDER BY created_at DESC LIMIT ?"
    )
    .all(guildId, limit);
}

// ─── Metrics helpers ──────────────────────────────────────────────────────────

export function countConversations() {
  return getDB().prepare("SELECT COUNT(*) as n FROM conversations").get().n;
}

export function countModLogs() {
  return getDB().prepare("SELECT COUNT(*) as n FROM mod_logs").get().n;
}
