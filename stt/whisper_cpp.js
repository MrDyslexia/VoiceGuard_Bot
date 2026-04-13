import { STTProvider } from "./base.js";
import { pcmToWav } from "../voice/buffer.js";

/**
 * Proveedor STT basado en Whisper.cpp
 * 
 * Whisper.cpp es una implementación de C/C++ de OpenAI Whisper que ofrece:
 * - Transcripción totalmente local (sin dependencias de cloud)
 * - Bajo consumo de memoria (~388MB modelo base)
 * - Soporte multiidioma (99+ idiomas)
 * - Altamente eficiente (aceleración CPU/GPU disponible)
 * 
 * El servidor Whisper.cpp debe estar ejecutándose en:
 * http://[host]:[port] (por defecto http://localhost:8000)
 * 
 * API esperada:
 * - POST /inference
 *   body: FormData con archivo "audio" (WAV)
 *   response: { "result": "texto transcrito" }
 * 
 * Para iniciar el servidor:
 * /opt/whisper-cpp/start-server.sh
 */
export class WhisperCppSTT extends STTProvider {
  constructor(config) {
    super();
    
    // Configuración
    this.baseUrl = (config.url || "http://localhost:8000").replace(/\/$/, "");
    this.language = config.language ?? "es";
    this.timeout = config.timeout ?? 30000; // 30 segundos por defecto
    
    console.log(`[STT/whisper-cpp] Iniciado`);
    console.log(`  - URL: ${this.baseUrl}`);
    console.log(`  - Idioma: ${this.language}`);
    console.log(`  - Timeout: ${this.timeout}ms`);
  }

  /**
   * Transcribe audio PCM a texto usando Whisper.cpp server
   * 
   * @param {Buffer} pcmBuffer - PCM s16le 16kHz mono
   * @param {string} userID - Discord user ID (para logging)
   * @returns {Promise<string>} Texto transcrito
   */
  async transcribe(pcmBuffer, userID) {
    if (!pcmBuffer || pcmBuffer.length === 0) {
      console.warn(`[STT/whisper-cpp] userID=${userID} → Buffer PCM vacío`);
      return "";
    }

    try {
      // 1. Convertir PCM a WAV
      const wavBuffer = pcmToWav(pcmBuffer, 16000);
      
      // 2. Crear FormData con el archivo de audio
      // Nota: Fetch API soporta FormData en Node.js desde v18.10+
      const formData = new FormData();
      const blob = new Blob([wavBuffer], { type: "audio/wav" });
      formData.append("audio", blob, "audio.wav");
      
      // 3. Parámetros de la API
      // Whisper.cpp server acepta:
      // - language: Código de idioma ISO 639-1 (ej: "es", "en", "fr")
      // - translate: Traducir a inglés (por defecto false)
      const params = new URLSearchParams({
        language: this.language,
        translate: "false", // Mantener idioma original
      });

      // 4. Llamar al servidor HTTP
      const url = `${this.baseUrl}/inference?${params.toString()}`;
      const t0 = Date.now();
      
      const response = await Promise.race([
        fetch(url, {
          method: "POST",
          body: formData,
          signal: AbortSignal.timeout(this.timeout),
        }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Timeout")), this.timeout)
        ),
      ]);

      if (!response.ok) {
        const error = await response.text();
        throw new Error(
          `HTTP ${response.status}: ${error.substring(0, 100)}`
        );
      }

      const json = await response.json();
      const elapsed = Date.now() - t0;

      // 5. Extraer resultado
      const text = json.result ?? "";
      
      if (text.trim()) {
        console.log(
          `[STT/whisper-cpp] userID=${userID} elapsed=${elapsed}ms → "${text}"`
        );
      } else {
        console.log(
          `[STT/whisper-cpp] userID=${userID} elapsed=${elapsed}ms → (silencio)`
        );
      }

      return text?.trim() ?? "";
      
    } catch (err) {
      // Error handling
      const errorMsg = err.message || String(err);
      
      if (errorMsg.includes("ECONNREFUSED")) {
        console.error(
          `[STT/whisper-cpp] ❌ No se puede conectar a ${this.baseUrl}`
        );
        console.error(
          `[STT/whisper-cpp] Asegúrate de que el servidor está ejecutándose:`
        );
        console.error(`[STT/whisper-cpp] /opt/whisper-cpp/start-server.sh`);
      } else if (errorMsg.includes("Timeout")) {
        console.error(
          `[STT/whisper-cpp] ⏱️  Timeout (${this.timeout}ms) transcribiendo audio`
        );
      } else {
        console.error(
          `[STT/whisper-cpp] ❌ Error transcribiendo: ${errorMsg}`
        );
      }
      
      throw err;
    }
  }
}
