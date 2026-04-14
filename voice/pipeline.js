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

    // ── STT ──────────────────────────────────────────────────────────────────
    let transcript = "";
    try {
      transcript = await this.stt.transcribe(pcmBuffer, userID);
    } catch (err) {
      console.error(`[STT] Error userID=${userID}: ${err.message}`);
      return;
    }

    if (!transcript.trim()) return;

    // Mostrar transcripción en consola
    console.log(`[Transcription] User: ${userID} | "${transcript}"`);
  }
}
