import vosk from "vosk";
import { STTProvider } from "./base.js";

/**
 * Proveedor STT basado en Vosk client-side
 *
 * Arquitectura:
 *  - Vosk realiza speech recognition en tiempo real sin servidor externo
 *  - Un recognizer por usuario mantiene estado entre frames
 *  - Detección automática de fin de utterance por silencio
 *  - Muy baja latencia (<200ms) y sin dependencias de servidor Python
 */
export class VoskSTT extends STTProvider {
  constructor(config) {
    super();

    this.config = config || {};
    this.modelPath = this.config.model_path || "./models/vosk-model-es-0.42";
    this.language = this.config.language || "es";

    // Cargar modelo Vosk
    this.model = null;
    this._initializeModel();
  }

  _initializeModel() {
    try {
      console.log(`[VoskSTT] Cargando modelo desde: ${this.modelPath}`);
      this.model = new vosk.Model(this.modelPath);
      console.log(`[VoskSTT] Modelo Vosk cargado exitosamente`);
    } catch (err) {
      console.error(`[VoskSTT] Error cargando modelo: ${err.message}`);
      throw err;
    }
  }

  /**
   * Obtiene el modelo Vosk para AudioProcessor
   * @returns {vosk.Model}
   */
  getModel() {
    return this.model;
  }

  /**
   * En la nueva arquitectura, Vosk ya maneja la transcripción en tiempo real.
   * Este método no se usa directamente, pero lo mantenemos por compatibilidad.
   *
   * @param {Buffer} pcmBuffer - PCM s16le 16kHz mono (no se usa en cliente-side)
   * @param {string} userID
   * @returns {Promise<string>}
   */
  async transcribe(pcmBuffer, userID) {
    // Con AudioProcessor, este método no debería ser llamado
    throw new Error("VoskSTT client-side: transcribe() no debe ser llamado. Usa AudioProcessor en su lugar.");
  }

  /**
   * Obtener información del proveedor.
   */
  getInfo() {
    return {
      name: "Vosk (Client-side)",
      version: "0.3.45",
      modelPath: this.modelPath,
      language: this.language,
      architecture: "client-side (realtime)",
      isReady: this.model !== null,
    };
  }

  /**
   * Destruir el proveedor (cleanup).
   */
  destroy() {
    if (this.model) {
      this.model.free?.();
      this.model = null;
    }
  }
}
