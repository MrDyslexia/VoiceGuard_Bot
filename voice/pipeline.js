import { Readable } from "stream";
import { insertConversation } from "../database/queries.js";
import { getGuild } from "../database/queries.js";

/**
 * VoicePipeline — orquesta el pipeline completo:
 *   VAD speechEnd → STT → filtro wake_word → ModerationEngine → LLM → TTS → play
 */
export class VoicePipeline {
  constructor({ sttProvider, ttsProvider, llmClient, modEngine, config, bot }) {
    this.stt = sttProvider;
    this.tts = ttsProvider;
    this.llm = llmClient;
    this.mod = modEngine;
    this.config = config;
    this.bot = bot;

    // Map<guildId, boolean> — true si el bot está reproduciendo audio
    this._speaking = new Map();
  }

  /**
   * Procesa un utterance completo.
   *
   * @param {string} guildId
   * @param {string} userID
   * @param {Buffer} pcmBuffer - PCM s16le 16kHz mono
   * @param {object} connection - VoiceConnection de Dysnomia
   */
  async process(guildId, userID, pcmBuffer, connection) {
    const t0 = Date.now();

    // Leer config por guild (SQLite tiene precedencia sobre config.toml)
    const guildConfig = getGuild(guildId);
    const listenMode = guildConfig?.listen_mode ?? this.config.voice.listen_mode;
    const wakeWord = (guildConfig?.wake_word ?? this.config.voice.wake_word).toLowerCase();
    const sttProvider = guildConfig?.stt_provider ?? this.config.stt.provider;
    const ttsProvider = guildConfig?.tts_provider ?? this.config.tts.provider;
    const modEnabled = guildConfig?.mod_enabled ?? (this.config.moderation.enabled ? 1 : 0);
    const logChannelId = guildConfig?.log_channel_id ?? null;

    // ── STT ──────────────────────────────────────────────────────────────────
    let transcript = "";
    try {
      transcript = await this.stt.transcribe(pcmBuffer, userID);
    } catch (err) {
      console.error(`[Pipeline] STT error userID=${userID}: ${err.message}`);
      return;
    }

    if (!transcript.trim()) return;

    console.log(`[Pipeline] guild=${guildId} user=${userID} transcript="${transcript}"`);

    // ── Wake word filter ──────────────────────────────────────────────────────
    if (listenMode === "wake_word") {
      if (!transcript.toLowerCase().includes(wakeWord)) {
        console.log(`[Pipeline] Ignorado (no wake word "${wakeWord}")`);
        return;
      }
    }

    // ── Moderación ────────────────────────────────────────────────────────────
    if (modEnabled) {
      try {
        const guild = this.bot.guilds.get(guildId);
        const infraction = await this.mod.evaluate(
          transcript, userID, guildId, null, guild, logChannelId
        );
        if (infraction?.action === "mute") {
          return; // No responder si fue muteado
        }
      } catch (err) {
        console.error(`[Pipeline] Mod error: ${err.message}`);
      }
    }

    // ── Barge-in: si el bot está hablando, detenerlo ──────────────────────────
    if (this.config.voice.barge_in && this._speaking.get(guildId)) {
      try {
        connection.stopPlaying?.();
      } catch (_) {}
      this._speaking.set(guildId, false);
    }

    // ── LLM ──────────────────────────────────────────────────────────────────
    let reply = "";
    try {
      // Usar el canal de voz como channelId para el historial
      const vcChannelId = connection.channelID ?? guildId;
      reply = await this.llm.chat(guildId, vcChannelId, transcript);
    } catch (err) {
      console.error(`[Pipeline] LLM error: ${err.message}`);
      reply = "Lo siento, tuve un problema al procesar tu mensaje.";
    }

    const latencyMs = Date.now() - t0;
    console.log(`[Pipeline] Latencia STT+LLM: ${latencyMs}ms reply="${reply}"`);

    // ── Persistir conversación ────────────────────────────────────────────────
    try {
      insertConversation({
        guild_id: guildId,
        channel_id: connection.channelID ?? null,
        user_id: userID,
        user_transcript: transcript,
        bot_response: reply,
        stt_provider: sttProvider,
        llm_model: this.config.llm.model,
        latency_ms: latencyMs,
      });
    } catch (err) {
      console.error(`[Pipeline] DB error: ${err.message}`);
    }

    // ── TTS ───────────────────────────────────────────────────────────────────
    let audioBuffer = null;
    try {
      audioBuffer = await this.tts.synthesize(reply);
    } catch (err) {
      console.error(`[Pipeline] TTS error: ${err.message}`);
      return;
    }

    const totalLatencyMs = Date.now() - t0;
    console.log(`[Pipeline] Latencia total (utterance→audio): ${totalLatencyMs}ms`);

    // ── Reproducir en canal de voz ────────────────────────────────────────────
    try {
      this._speaking.set(guildId, true);
      const readable = Readable.from(audioBuffer);
      connection.play(readable, { format: "ogg" });

      readable.on("end", () => this._speaking.set(guildId, false));
      readable.on("error", () => this._speaking.set(guildId, false));
    } catch (err) {
      console.error(`[Pipeline] Play error: ${err.message}`);
      this._speaking.set(guildId, false);
    }
  }
}
