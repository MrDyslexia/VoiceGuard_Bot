import { Readable } from "stream";
import { insertConversation } from "../database/queries.js";
import { getGuild } from "../database/queries.js";

/**
 * VoicePipeline — orquesta el pipeline completo:
 *   AudioProcessor → Transcripción → STT (ya hecha por Vosk) → Guardar en DB
 *
 * NOTA: Con AudioProcessor integrado, las transcripciones ya vienen completas desde Vosk.
 * Este pipeline maneja el post-procesamiento y almacenamiento.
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
   * Procesa una transcripción completada.
   *
   * @param {string} guildId
   * @param {string} userID
   * @param {string} transcript - Transcripción completa de Vosk
   */
  async process(guildId, userID, transcript) {
    if (!transcript || !transcript.trim()) {
      console.log(`[Pipeline] Transcripción vacía para userID=${userID}`);
      return;
    }

    const t0 = Date.now();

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

    const elapsed = Date.now() - t0;
    console.log(`[Pipeline] Pipeline completado en ${elapsed}ms`);
  }
}

