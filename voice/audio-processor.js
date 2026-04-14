import { EventEmitter } from "events";
import Prism from "prism-media";
import vosk from "vosk";

/**
 * AudioProcessor — gestiona la captura de audio en tiempo real de usuarios
 * usando Vosk para transcripción.
 *
 * Arquitectura basada en discord_assistant con adaptaciones para voiceguard_bot.
 *
 * Emite:
 *   - transcription(userID, text) - transcripción final detectada
 *   - partial(userID, partial) - resultado parcial (para UI)
 *   - error(err) - error durante procesamiento
 */
export class AudioProcessor extends EventEmitter {
  constructor(config = {}) {
    super();

    this.config = config;
    this.sampleRate = 16000;
    this.maxSilenceMs = config.silence_ms ?? 2000;

    // Estado por usuario: Map<userID, { recognizer, decoder, silenceTimer, lastActivity }>
    this.userStates = new Map();

    // Modelo Vosk será cargado cuando sea necesario
    this.voskModel = null;
  }

  /**
   * Configura el modelo Vosk
   * @param {vosk.Model} model - Instancia del modelo
   */
  setVoskModel(model) {
    this.voskModel = model;
  }

  /**
   * Procesa un paquete Opus de Discord para un usuario
   * @param {Buffer} opusData - Datos Opus codificados
   * @param {string} userID - ID del usuario
   * @returns {void}
   */
  processOpusPacket(opusData, userID) {
    if (!opusData || !userID || !this.voskModel) {
      return;
    }

    try {
      // Obtener o crear estado del usuario
      if (!this.userStates.has(userID)) {
        this._initializeUser(userID);
      }

      const state = this.userStates.get(userID);

      // Decodificar Opus → PCM 48kHz stereo
      state.decoder.write(opusData);

      // Procesar todos los frames PCM disponibles
      let pcm48;
      while ((pcm48 = state.decoder.read())) {
        // Resamplear 48kHz stereo → 16kHz mono
        const pcm16 = this._resample48to16(pcm48);

        // Detectar si hay voz (VAD manual)
        if (!this._isSpeech(pcm16)) {
          continue;
        }

        // Enviar a Vosk
        const endOfUtterance = state.recognizer.acceptWaveform(pcm16);

        if (endOfUtterance) {
          // Vosk detectó fin de utterance internamente
          if (state.silenceTimer) {
            clearTimeout(state.silenceTimer);
            state.silenceTimer = null;
          }
          this._flushUser(userID);
        } else {
          // Resultado parcial
          const partial = state.recognizer.partialResult().partial;
          if (partial && partial.trim() !== "") {
            this.emit("partial", userID, partial);
          }

          // Reiniciar timer de silencio
          this._resetSilenceTimer(userID, state);
        }
      }
    } catch (err) {
      console.error(`[AudioProcessor] Error procesando paquete de ${userID}: ${err.message}`);
      this.emit("error", err);
    }
  }

  /**
   * Inicializa el estado de un usuario
   * @private
   */
  _initializeUser(userID) {
    this.userStates.set(userID, {
      recognizer: new vosk.Recognizer({
        model: this.voskModel,
        sampleRate: this.sampleRate,
      }),
      decoder: new Prism.opus.Decoder({
        frameSize: 960,
        channels: 2,
        rate: 48000,
      }),
      silenceTimer: null,
      lastActivity: Date.now(),
    });

    console.log(`[AudioProcessor] Usuario ${userID.slice(-6)} inicializado`);
  }

  /**
   * Detecta si hay voz en el buffer (VAD manual basado en RMS)
   * @private
   */
  _isSpeech(buffer) {
    let sum = 0;
    for (let i = 0; i < buffer.length; i += 2) {
      sum += Math.abs(buffer.readInt16LE(i));
    }
    const rms = sum / (buffer.length / 2);
    return rms > 400; // Umbral de amplitud
  }

  /**
   * Resamplea de 48kHz stereo a 16kHz mono
   * @private
   */
  _resample48to16(buffer) {
    const output = Buffer.alloc(Math.floor(buffer.length / 6));
    for (let i = 0, j = 0; i < buffer.length; i += 12) {
      const left = buffer.readInt16LE(i);
      const right = buffer.readInt16LE(i + 2);
      output.writeInt16LE(Math.floor((left + right) / 2), j);
      j += 2;
    }
    return output;
  }

  /**
   * Reinicia el timer de silencio para detectar fin de utterance
   * @private
   */
  _resetSilenceTimer(userID, state) {
    if (state.silenceTimer) {
      clearTimeout(state.silenceTimer);
    }

    state.silenceTimer = setTimeout(() => {
      state.silenceTimer = null;
      this._flushUser(userID);
    }, this.maxSilenceMs);

    state.lastActivity = Date.now();
  }

  /**
   * Obtiene el resultado final de Vosk para un usuario
   * @private
   */
  _flushUser(userID) {
    const state = this.userStates.get(userID);
    if (!state) return;

    // Forzar resultado final en Vosk
    const final = state.recognizer.finalResult();
    if (final && final.text && final.text.trim().length > 1) {
      console.log(`[AudioProcessor] Final transcription [${userID.slice(-6)}]: "${final.text}"`);
      this.emit("transcription", userID, final.text);
    }

    state.recognizer.reset();
  }

  /**
   * Limpia el estado de un usuario (cuando abandona el canal)
   * @public
   */
  cleanupUser(userID) {
    const state = this.userStates.get(userID);
    if (!state) return;

    if (state.silenceTimer) {
      clearTimeout(state.silenceTimer);
    }

    // Obtener último resultado antes de limpiar
    this._flushUser(userID);

    state.recognizer.free();
    state.decoder.destroy();
    this.userStates.delete(userID);

    console.log(`[AudioProcessor] Usuario ${userID.slice(-6)} limpiado`);
  }

  /**
   * Limpia todos los usuarios
   * @public
   */
  cleanup() {
    for (const [userID] of this.userStates) {
      this.cleanupUser(userID);
    }
    this.userStates.clear();
  }

  /**
   * Obtiene número de usuarios activos
   * @public
   */
  getActiveUserCount() {
    return this.userStates.size;
  }
}
