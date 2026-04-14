import { Readable } from "stream";
import { insertConversation } from "../database/queries.js";
import { getGuild } from "../database/queries.js";

/**
 * VoicePipeline — orquesta el pipeline completo:
 *   OpusStream → Resample → STT → Mostrar en consola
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
    if (!pcmBuffer || pcmBuffer.length === 0) {
      console.warn(`[Pipeline] Buffer vacío para userID=${userID}`);
      return;
    }

    const t0 = Date.now();

    // ── STT ──────────────────────────────────────────────────────────────────
    let transcript = "";
    try {
      console.log(`[Pipeline] Iniciando STT para userID=${userID} buffer=${pcmBuffer.length} bytes`);
      transcript = await this.stt.transcribe(pcmBuffer, userID);
      const elapsed = Date.now() - t0;
      console.log(`[Pipeline] STT completado en ${elapsed}ms para userID=${userID}`);
    } catch (err) {
      console.error(`[Pipeline] Error STT userID=${userID}: ${err.message}`);
      return;
    }

    if (!transcript || !transcript.trim()) {
      console.log(`[Pipeline] No se detectó transcripción para userID=${userID}`);
      return;
    }

    // Mostrar transcripción en consola
    console.log(`\n[Transcription] User: ${userID}\nText: "${transcript}"\n`);

    // Guardar en base de datos si es necesario
    try {
      if (this.config.database && this.config.database.enabled !== false) {
        await insertConversation({
          guildId,
          userID,
          timestamp: new Date(),
          type: "user_speech",
          content: transcript,
        });
      }
    } catch (err) {
      console.warn(`[Pipeline] Error guardando en DB: ${err.message}`);
    }
  }
}

